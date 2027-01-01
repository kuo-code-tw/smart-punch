const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'leave/index.html'),'utf8');
const extract=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const NOW=Date.parse('2027-01-02T21:00:00+08:00');
class Clock extends Date{constructor(...a){super(...(a.length?a:[NOW]))}static now(){return NOW}}
const ctx={console:{warn(){},log(){},info(){}},Intl,Date:Clock,crypto:require('node:crypto').webcrypto,TextEncoder};
ctx.window=ctx;vm.createContext(ctx);
for(const file of ['attendance/v6-engine.js','assets/port79-overtime-report.js','assets/port79-overtime-shift-match.js'])vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),ctx);
vm.runInContext([
 extract('function normalizeLeaveFilterDate(','\n'),
 extract('function p79LeaveCoverage(','function p79OvertimeIsLinked('),
 extract('function p79LeaveReportDates(','// An independently paid'),
 extract('function p79LeaveUnitKey(','function p79LeaveWorkerState('),
 extract('async function p79ReceiptHash(','function p79ReceiptTerminal('),
 extract('function p79LeaveReviewCandidates(','// Only byte-equivalent'),
 extract('function p79OriginalCoverEditPrefill(','async function p79OpenLeaveAssociationReview('),
 extract('function p79AutomaticFullCoverRule(','async function p79OpenLeaveBatchReview('),
 extract('function p79AssertLeavePlannedReview(','async function p79SaveWorkOvertimeDraft('),
 extract('const P79_AUTO_LEAVE_START=','let p79LeaveReceiptTimer='),
].join('\n'),ctx);
const date='2027-01-01',worker='W001',target='W002',id='L1';
const leave={id,empId:target,status:'已核准',startDate:date,endDate:date};
const cover={leaveId:id,leaveEmpId:target,startDate:date,endDate:date,mode:'one',workerIds:[worker]};
const fresh={ok:true,leaveRecords:[leave],leaveCoverAssignments:[cover],leaveCoverCancellations:[]};
const coverage=ctx.p79LeaveCoverage(leave,[cover],[]),unit=coverage.units[0],key=ctx.p79LeaveUnitKey(unit);
const api=ctx.P79Overtime,rule=['休','休08-16',8,12.7,'','','08','16','full','休息日加班'];
const record=(id,status,time)=>({id,empId:worker,status,timeStr:date+'T'+time+'+08:00'});
const records=[record('in','IN','07:45:00'),record('out','OUT','15:46:00')];
const row=(empId,shift,meta={})=>({empId,schedule:{[date]:shift,__meta:{[date]:meta}}});
const base={ok:true,empId:worker,date,revision:'r1',records,schedules:[row(worker,'休'),row(target,'年',{leaveOriginalShift:'早'})],leaveCoverAssignments:[cover],config:{[api.CONFIG]:[rule]}};
const entry={...unit,coverDate:date,overtimeDate:date};
const prep=(cloud=base)=>ctx.p79MakeAutomaticLeaveDraft(id,entry,{state:'pending',other:[]},cloud,fresh,api,ctx.P79AttendanceV6.buildShifts,()=> 'new-id',true);
const draft=prep();assert.equal(draft.rule.code,'休08-16');assert.equal(draft.automaticFullCover,true);assert.equal(draft.id,'new-id');
assert.equal(draft.expectedInId,'in');assert.equal(draft.expectedOutId,'out');
for(const cloud of [
 {...base,records:records.slice(0,1)},
 {...base,records:[records[0],record('out','OUT','15:44:00')]},
 {...base,schedules:[row(worker,'早'),row(target,'年',{leaveOriginalShift:'早'})]},
 {...base,schedules:[row(worker,'休'),row(target,'年',{leaveOriginalShift:'中'})]},
 {...base,leaveCoverAssignments:[]},
 {...base,config:{[api.CONFIG]:[rule,[...rule.slice(0,3),13,...rule.slice(4,9),'另外換算']],overtimeReportTypesV1:[['休息日加班','休'],['另外換算','休']]}},
 {...base,schedules:[row(worker,'休',{overtimeRevocations:[{confirmed:true,reportId:'old'}]}),row(target,'年',{leaveOriginalShift:'早'})]},
].entries())assert.throws(()=>prep(cloud[1]),undefined,"case "+cloud[0]);
const plan={...api.report(rule),id:'original-plan',planned:true,workDate:date,overtimeDate:date,coverDate:date,leaveId:id,forEmpId:target};
const plannedCloud={...base,schedules:[row(worker,'休',{overtimeReport:plan,forEmpId:target}),row(target,'年',{leaveOriginalShift:'早'})]};
const planned=ctx.p79MakeAutomaticLeaveDraft(id,entry,{state:'planned',report:plan,date},plannedCloud,fresh,api,ctx.P79AttendanceV6.buildShifts,()=> 'never-use',true);
assert.equal(planned.id,'original-plan');assert.equal(planned.plannedReview,true);assert.equal(planned.originalAutomaticSnapshot,JSON.stringify(plan));
const asRow=(state,receipt)=>({signature:coverage.signature,states:{[key]:state},receipts:receipt?{[key]:receipt}:{}});
for(const state of ['reported','independent','cover-waived','no-cover','unverified','cover-conflict','outside-cover'])assert.equal(ctx.p79AutoLeaveCandidates(leave,coverage,asRow(state),'2027-01-02').length,0);
assert.equal(ctx.p79AutoLeaveCandidates(leave,coverage,asRow('pending'),'2026-12-31').length,0);
assert.equal(ctx.p79AutoLeaveCandidates(leave,{...coverage,units:[{...unit,date:'2026-12-31'}]},asRow('pending'),'2027-01-02').length,0);
assert.equal(ctx.p79AutoLeaveCandidates(leave,{...coverage,units:[{...unit,mode:'rest'}]},asRow('pending'),'2027-01-02').length,0);
assert.equal(ctx.p79AutoLeaveCandidates({...leave,status:'待審核'},coverage,asRow('pending'),'2027-01-02').length,0);
assert.equal(ctx.p79AutoLeaveCandidates(leave,coverage,{...asRow('pending'),signature:'mismatch'},'2027-01-02').length,0);
const candidates=ctx.p79AutoLeaveCandidates(leave,coverage,asRow('pending'),'2027-01-02');assert.equal(candidates.length,1);
let writes=[],fetches=0,allowed=true,resolved={state:'pending',other:[]},readback=asRow('pending'),cloud=base;
Object.assign(ctx,{
 p79FetchScopedLeaveOvertime:async(_id,e,t,lane,capture)=>{fetches++;await lane(async()=>capture(date,cloud));return resolved},
 p79ReadOfficialLeaveWithRetry:async()=>fresh,p79FetchCloudLeaveReceipts:async()=>({rows:[{leaveId:id,...readback}]}),
 p79SubmitLeaveBatchItem:async(item,guard)=>{assert(guard());writes.push(item)},
 p79LeaveReceiptDirty:new Set(),p79LeaveReceiptChecked:new Map()
});
(async()=>{
 const run=scope=>ctx.p79AutoFileLeaveCandidates(candidates,'token',()=>allowed,scope);
 assert.equal(await run('a'),true);assert.equal(writes.length,1);const first=writes[0].draft.id;
 assert.equal(writes[0].backgroundProof.revision,'r1');assert(ctx.p79LeaveReceiptDirty.has(id));
 assert.equal(await run('a'),false);assert.equal(writes.length,1);assert.equal(fetches,1);
 assert.equal(await run('b'),true);assert.equal(writes[1].draft.id,first,'stable report ID across reload/account');
 readback=asRow('cover-waived');assert.equal(await run('c'),false);assert.equal(writes.length,2);
 readback=asRow('pending');resolved={state:'reported',report:{id:first}};assert.equal(await run('d'),false);assert.equal(writes.length,2);
 resolved={state:'pending',other:[]};cloud={...base,records:records.slice(0,1)};assert.equal(await run('e'),false);
 cloud=base;allowed=false;assert.equal(await run('f'),false);assert.equal(writes.length,2);
 allowed=true;cloud=plannedCloud;resolved={state:'planned',report:plan,date};readback=asRow('planned',{date,report:plan});
 const plannedItems=ctx.p79AutoLeaveCandidates(leave,coverage,readback,'2027-01-02');
 assert.equal(await ctx.p79AutoFileLeaveCandidates(plannedItems,'token',()=>allowed,'planned'),true);
 assert.equal(writes[2].draft.id,plan.id);assert.equal(writes[2].draft.plannedReview,true);
 assert.match(html,/await Promise.all\(\[worker\(\),worker\(\)\]\);\s*if\(autoCandidates.length&&current\(\)\)/);
 assert.match(html,/navigator\.locks\.request\('port79-leave-auto-file'/);
 console.log('PASS: background filing, complete original punches, unique full-cover rule, authorized state, waiver/revocation, stable ID, cooldown and existing report skip');
})().catch(e=>{console.error(e);process.exitCode=1});
