'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const page = fs.readFileSync('work-hours/index.html','utf8');
const start = page.indexOf('async function p79ConfirmMixedOvertime(');
const end = page.indexOf('async function p79ConfirmPlannedOvertimeCandidate(',start);
assert(start >= 0 && end > start);
const date = '2026-11-29', empId = 'SYNTHETIC', id = 'SYN-PLAN';
const rest = ['休','休08-16',8,12.7,'','','08','16','full'];
const extension = ['延','延16-20',4,6.02,'08','16','16','20','after'];
const item = {date,start:1,end:2,rule:rest,report:{id,code:rest[1]},
    row:{empId,clockIn:{id:'SYN-IN'},clockOut:{id:'SYN-OUT'}},
    mixed:{restRule:rest,extensionRule:extension}};
const makeReport = (rule, reportId) => ({id:reportId,category:rule[0],code:rule[1],
    declaredHours:rule[2],convertedHours:rule[3]});
const punchAndDate = {planned:false,workDate:date,overtimeDate:date,
    attendanceInId:'SYN-IN',attendanceOutId:'SYN-OUT'};
const day = {
    overtimeReport:{...makeReport(rest,id),...punchAndDate,mixedOvertimeExtensionId:id+'-MIX-EXT'},
    overtimeReports:[{...makeReport(extension,id+'-MIX-EXT'),...punchAndDate,mixedOvertimeOriginalId:id}],
    overtimeAssignedShift:'早'
};
const roster = meta => ({empId,schedule:{[date]:'早',__meta:{[date]:meta}}});


async function run(mode) {
    const monthly=mode.startsWith('monthly');
    const note=monthly?'跨月補報（2026-12補報，原加班歸屬2026-11）':'';
    const old = roster({overtimeReport:{id,planned:true,code:rest[1],note}});
    const savedDay=monthly?{...day,overtimeReport:{...day.overtimeReport,note,
        mixedMonthlyRestQuota:mode==='monthly-bad-receipt'?undefined:
            {sourceMonth:'2026-11',handlingMonth:'2026-12',category:'休',hours:8}}}:day;
    let posts = 0, reads = 0, scopeActive = true;
    const state = {rows:[old],token:'synthetic-token'};
    const records = [
        {empId,id:'SYN-IN',status:'上班簽到',time:1},
        {empId,id:'SYN-OUT',status:'下班簽退',time:2}
    ];
    if(mode==='duplicate')records.push({...records[0],id:'DUP-IN'});
    if(mode==='changed')records[0].time=3;
    const env = vm.createContext({
        currentPort79SsoToken:()=>'synthetic-token',getActiveGasUrl:()=>'https://example.invalid',
        p79CanReportOvertime:()=>true,p79AssertDirectReportActive:()=>{},
        getAttendanceRecordType:r=>r.status==='上班簽到'?'IN':'OUT',
        p79DirectAttendanceTimestamp:r=>r.time,
        p79WorkOvertimeMonths:new Map([['2026-11',state]]),p79OvertimeCalculationCache:{},
        AbortController,setTimeout,clearTimeout,
        window:{P79Overtime:{
            prepareSaveValidation:async()=>{if(mode==='closed-before-write')scopeActive=false;return {cloud:{revision:'rev',capabilities:{mixedRestExtensionV1:true,mixedLeaveCoverReconciliationV1:mode!=='old-cover-gas',mixedMonthlyRestQuotaV1:mode!=='monthly-old-gas'},
                records,schedules:[++reads===1?old:roster(savedDay)]}};},
            report:rule=>makeReport(rule,''),
            verifySavedReport:(draft,result)=>{
                assert.equal(result.report.id,draft.id);
                for(const key of ['category','code','declaredHours','convertedHours'])assert.equal(result.report[key],draft.rule[key]);
            }
        }},
        fetch:async(_,options)=>{
            posts++;
            const body=JSON.parse(options.body);
            assert.equal(body.id,id);
            assert.equal(body.replaceReportId,id);
            assert.equal(body.mixedRestExtension,true);
            assert.equal(body.expectedRules.length,2);
            assert.equal(body.attendanceInId,'SYN-IN');
            assert.equal(body.attendanceOutId,'SYN-OUT');
            if(mode==='closed-after-write'||mode==='lost-closed')scopeActive=false;
            if(mode==='lost'||mode==='lost-closed')throw new TypeError('synthetic lost response');
            return {ok:true,json:async()=>({ok:true,directOvertimeSaved:true,id,
                day:mode==='partial'?{...day,overtimeReports:[]}:savedDay})};
        }
    });
    vm.runInContext(page.slice(start,end),env);
    const refusedStart=page.indexOf('function p79BatchPrewriteRefusal(');
    const refusedEnd=page.indexOf('function p79BatchPrewriteError(',refusedStart);
    vm.runInContext(page.slice(refusedStart,refusedEnd),env);
    const request=mode==='missing-display-id'?{...item,row:{...item.row,clockIn:{},clockOut:{}}}:item;
    if(mode==='closed-before-write'||mode==='closed-at-write'){
        const progress=stage=>{if(mode==='closed-at-write'&&stage==='正式寫入兩段')scopeActive=false;};
        await assert.rejects(env.p79ConfirmMixedOvertime(request,progress,undefined,undefined,0,()=>scopeActive),/原批次申報視窗已變更/);
        assert.equal(posts,0);
        assert.equal(reads,1,'no readback when no POST was sent');
        assert.equal(state.rows[0],old);
        return;
    }
    if(mode==='duplicate'||mode==='changed'){
        await assert.rejects(env.p79ConfirmMixedOvertime(request),/正式打卡無法唯一確認/);
        assert.equal(posts,0);
        assert.equal(reads,1);
        assert.equal(state.rows[0],old);
        return;
    }
    if(mode==='old-cover-gas'){
        await assert.rejects(env.p79ConfirmMixedOvertime(request),/尚未部署混合加班代班時段核對/);
        assert.equal(posts,0);
        return;
    }
    if(mode==='monthly-old-gas'){
        await assert.rejects(env.p79ConfirmMixedOvertime(request),/尚未部署混合未休假額度核對/);
        assert.equal(posts,0);
        return;
    }
    if(mode==='monthly-bad-receipt'){
        await assert.rejects(env.p79ConfirmMixedOvertime(request),/尚未確認混合加班原未休假額度/);
        assert.equal(posts,1);
        return;
    }
    if(mode==='partial'){
        await assert.rejects(env.p79ConfirmMixedOvertime(request),/尚未確認完整兩段/);
        assert.equal(state.rows[0],old);
    }else{
        await env.p79ConfirmMixedOvertime(request,undefined,undefined,undefined,0,()=>scopeActive);
        assert.equal(state.rows[0].schedule.__meta[date].overtimeReports.length,1);
        assert.equal(state.rows[0].schedule.__meta[date].overtimeReport.planned,false);
    }
    assert.equal(posts,1);
    assert.equal(reads,['lost','lost-closed'].includes(mode)?2:1);
}
// Exercise the existing planned-list button against the same mixed candidate
// used by batch selection. Without a compatible candidate it must never open
// the single-rule editor, where only one of the two segments would be saved.
function verifyPlannedListEntry() {
    const start = page.indexOf('function p79OpenPlannedOvertimeReviewRow(');
    const end = page.indexOf('// Batch confirmation only updates', start);
    const row = {...item.row, reportVerified:true, rosterDate:date,
        overtimeReport:{...item.report,planned:true}};
    let candidate = item;
    const env = vm.createContext({
        p79PlannedBulkBusy:false,p79CanReportOvertime:()=>true,normalizeScheduleDateKey:value=>value,
        p79OvertimeCoverDateWarning:()=>null,p79OvertimeAttendanceIssue:()=>'',
        p79DirectAttendanceTimestamp:punch=>punch===row.clockIn?item.start:item.end,
        p79WorkMixedRestExtensionPreview:()=>item.mixed,p79PlannedBulkCandidate:()=>candidate,
        p79SubmitPlannedOvertimeRow:queued=>{assert.equal(queued,row);return 'submitted';},
        p79PlannedReviewBlockDetail:()=>({detail:'GAS version pending'}),alert:message=>message
    });
    vm.runInContext(page.slice(start,end),env);
    assert.equal(env.p79OpenPlannedOvertimeReviewRow(row),'submitted');
    candidate = null;
    assert.equal(env.p79OpenPlannedOvertimeReviewRow(row),'GAS version pending');
}

async function verifyMultiPersonBatch() {
    const first = {...item,key:'first',mixed:{...item.mixed,attendanceCode:'休08-20'}};
    const second = {...item,key:'second',row:{...item.row,empId:'SYNTHETIC-NIGHT'},
        mixed:{...item.mixed,attendanceCode:'休20-08'}};
    const selected = new Set([first.key,second.key]);
    const writes = [];
    let completed, renders = 0;
    const env = vm.createContext({
        p79PlannedBulkBusy:false,p79CanReportOvertime:()=>true,p79OvertimeWritePriority:0,
        p79OvertimeCalculationCache:{},p79OvertimePlannedFilteredRows:[first,second],
        p79PlannedBulkCandidate:row=>row,p79PlannedBulkSelected:selected,
        currentPort79SsoToken:()=>'token',getActiveGasUrl:()=>'https://example.invalid',document:{getElementById:()=>null,body:{}},
        p79RefreshPlannedBulkControls:()=>{},p79PlannedPunchNotice:()=>{},
        renderOvertimeStats:()=>{renders++;},
        p79ConfirmPlannedOvertimeCandidate:async (candidate,progress,operation,notify,channel,guard)=>{assert.equal(guard(),true);writes.push(candidate.key);},
        window:{P79OtGroup:{run:async(items,attempt,guard)=>{for(const candidate of items){assert.equal(guard(),true);await attempt(candidate);}}},confirm:()=>true,P79MonthlyRest:{showPreplanProgress:()=>({
            update:()=>{},finish:count=>{completed=count;}
        })}}
    });
    const begin = page.indexOf('function p79BatchPrewriteRefusal(');
    const end = page.indexOf('function p79OvertimePendingReason(',begin);
    vm.runInContext(page.slice(begin,end),env);
    await env.p79BatchConfirmPlannedOvertime();
    assert.deepEqual(writes,['first','second']);
    assert.equal(completed,2);
    assert.equal(selected.size,0);
    assert.equal(renders,1);
}


// Ordinary candidates must also stop after the authoritative preflight
// when the source batch has closed, before the shared writer is called.
async function verifyOrdinaryCandidateScope(){
    let open=true,reads=0,writes=0;
    const ctx=vm.createContext({
        currentPort79SsoToken:()=>'token',getActiveGasUrl:()=>'https://example.invalid',
        window:{P79Overtime:{report:rule=>rule,prepareSaveValidation:async(draft,check,onRetry,policy)=>{
            reads++;assert.equal(policy.guard(),true);assert.equal(draft.batchReview,true);
            open=false;return {};
        }}},
        p79SaveWorkOvertimeDraft:async()=>{writes++;},
        p79AssertDirectReportActive:()=>{}
    });
    const begin=page.indexOf('async function p79ConfirmPlannedOvertimeCandidate(');
    const end=page.indexOf('function p79BatchPrewriteRefusal(',begin);
    vm.runInContext(page.slice(begin,end),ctx);
    const ordinary={...item,mixed:null};
    await assert.rejects(ctx.p79ConfirmPlannedOvertimeCandidate(ordinary,()=>{},undefined,undefined,undefined,()=>open),/原批次申報視窗已變更/);
    assert.equal(reads,1);assert.equal(writes,0);
}
// Real candidate function: display IDs and stale local approval text cannot
// prevent scoped official preflight; actual missing punches still cannot file.
function verifyMixedCandidatePreflight() {
    const start=page.indexOf('function p79PlannedBulkCandidate(');
    const end=page.indexOf('function p79RefreshPlannedBulkControls(',start);
    const state={token:'synthetic-token',ready:true,mixedRestExtensionV1:true};
    const env=vm.createContext({
        p79CanReportOvertime:()=>true,normalizeScheduleDateKey:x=>x,
        p79OvertimeCoverDateWarning:()=>null,p79OvertimePendingReason:()=>({code:'review'}),
        p79DirectAttendanceTimestamp:p=>p.time,p79OvertimeAttendanceIssue:()=>'',
        p79WorkOvertimeRoster:()=>({}),p79WorkPlannedElection:()=>null,
        p79WorkMixedRestExtensionPreview:()=>({...item.mixed,convertedTotal:18.72}),
        p79WorkOvertimeMonths:new Map([['2026-11',state]]),
        currentPort79SsoToken:()=>'synthetic-token',p79PlannedBulkKey:()=>id,
        window:{P79Overtime:{activeReportRules:()=>[rest,extension]},P79OvertimeShiftMatch:{}},
        console
    });
    vm.runInContext(page.slice(start,end),env);
    const row={empId,rosterDate:date,reportVerified:true,
        overtimeReport:{id,planned:true,approvalStatus:' ',workDate:date.replaceAll('-','/')},
        clockIn:{time:1},clockOut:{time:2}};
    assert.ok(env.p79PlannedBulkCandidate(row,date)?.mixed);
    assert.equal(env.p79PlannedBulkCandidate({...row,clockOut:null},date),null);
    state.token='other-token';
    assert.equal(env.p79PlannedBulkCandidate(row,date),null);
}

(async()=>{
    verifyMixedCandidatePreflight();
    verifyPlannedListEntry();
    await verifyMultiPersonBatch();
    await verifyOrdinaryCandidateScope();
    for(const mode of ['monthly','old-cover-gas','monthly-old-gas','monthly-bad-receipt','complete','partial','lost','missing-display-id','duplicate','changed','closed-before-write','closed-at-write','closed-after-write','lost-closed'])await run(mode);
    console.log('PASS mixed batch write: one POST, both segments verified, partial receipt refused, lost response recovered by readback');
})().catch(error=>{console.error(error);process.exitCode=1;});
