const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'leave/index.html'),'utf8');
const ctx={console,Intl,Date};ctx.window=ctx;vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root,'attendance/v6-engine.js'),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(root,'assets/port79-overtime-report.js'),'utf8'),ctx);
const extract=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
vm.runInContext([
 extract('function normalizeLeaveFilterDate(','\n'),
 extract('function p79LeaveCoverage(','function p79OvertimeIsLinked('),
 extract('function p79LeaveReportDates(','// An independently paid'),
 extract('function p79LeaveReviewCandidates(','// Only byte-equivalent'),
 extract('function p79OriginalCoverEditPrefill(','async function p79OpenLeaveAssociationReview('),
 extract('function p79MakeAutomaticLeaveDraft(','async function p79OpenLeaveBatchReview('),
 extract('function p79AssertLeavePlannedReview(','async function p79SaveWorkOvertimeDraft('),
].join('\n'),ctx);
const api=ctx.P79Overtime,date='2026-12-19',worker='W001',second='W003',target='W002',leaveId='L001';
const early=['延','延16-20',4,6.02,'08','16','16','20','after','平日延時加班'];
const night=['延','延20-24',4,6.02,'24','08','20','24','before','平日延時加班'];
const wrong=['延','延24-04',4,6.02,'16','24','24','04','after','平日延時加班'];
const leave={id:leaveId,empId:target,status:'已核准',startDate:date,endDate:date};
const cover={leaveId,leaveEmpId:target,startDate:date,endDate:date,mode:'two',workerIds:[worker,second]};
const fresh={ok:true,leaveRecords:[leave],leaveCoverAssignments:[cover]};
const employee=(id,shift,meta={})=>({empId:id,schedule:{[date]:shift,__meta:{[date]:meta}}});
const records=(id,from,to)=>[{empId:id,id:id+'in',status:'IN',timeStr:from},{empId:id,id:id+'out',status:'OUT',timeStr:to}];
const base={ok:true,date,revision:'r1',capabilities:{sameDayCoverFourHourV1:true,actualPunchFormalEditV1:true,manualOvertimeCoverageV1:true,roundedManualCoverageV1:true},config:{[api.CONFIG]:[early,night,wrong]},leaveCoverAssignments:[cover]};
const clock1=records(worker,date+'T07:44:00+08:00',date+'T19:45:00+08:00');
const clock2=records(second,date+'T19:36:00+08:00','2026-12-20T07:45:00+08:00');
const original={...api.report(early),id:'formal1',planned:false,workDate:date,overtimeDate:date,attendanceInId:worker+'in',attendanceOutId:worker+'out',note:'本人加班（非代班）'};
const cloud1={...base,empId:worker,records:clock1,schedules:[employee(worker,'中',{overtimeReport:original}),employee(target,'晚'),employee(second,'晚')]};
const plan={...api.report(night),id:'plan2',planned:true,workDate:date,overtimeDate:date,coverDate:date,leaveId,note:'請假代班'};
const cloud2={...base,empId:second,records:clock2,schedules:[employee(second,'晚',{overtimeReport:plan,forEmpId:target}),employee(target,'晚'),employee(worker,'早')]};
const entry=(empId)=>({empId,name:empId,date,coverDate:date,forEmpId:target,periodMode:'same-day'});
const assoc=ctx.p79MakeLeaveAssociationDraft(leaveId,entry(worker),{primary:true,date,report:original},cloud1,fresh,api);
assert.equal(assoc.rule.code,'延16-20');
assert.equal(assoc.coverPeriodMode,'same-day');assert.equal(assoc.expectedRosterAdjustment.to,'早');assert.equal(assoc.id,'formal1');
const prepare=(id,res,c)=>ctx.p79MakeAutomaticLeaveDraft(leaveId,entry(id),res,c,fresh,api,ctx.P79AttendanceV6.buildShifts,()=> 'new-id');
const planned=prepare(second,{state:'planned',report:plan,date},cloud2);
assert.equal(planned.id,'plan2');assert.equal(planned.rule.code,'延20-24');assert.equal(planned.coverPeriodMode,'same-day');
assert.equal(planned.actualNormalShift,'晚');assert.equal(planned.plannedReview,true);
// Regression: a legacy full-attendance alias may be archived while its identical
// overtime-only interval remains enabled. Preserve the original plan ID and code
// for compare-and-swap, but submit the enabled rule from fresh cloud metadata.
const legacyNight=[...night];legacyNight[1]='延20-08';
const legacyPlan={...plan,...api.report(legacyNight)};
const archiveKey='named:平日延時加班|延20-08';
const legacyCloud={...cloud2,config:{[api.CONFIG]:[early,night,legacyNight,wrong],overtimeReportTypesV1:[['平日延時加班','延']],overtimeArchivedRuleKeysV1:[archiveKey],overtimeManagerHiddenRuleKeysV1:[archiveKey],overtimeDeletedBuiltinTypesV1:[]},schedules:[employee(second,'晚',{overtimeReport:legacyPlan,forEmpId:target}),employee(target,'晚'),employee(worker,'早')]};
const recovered=prepare(second,{state:'planned',report:legacyPlan,date},legacyCloud);
assert.equal(recovered.id,legacyPlan.id);assert.equal(recovered.expectedOriginalCode,'延20-08');assert.equal(recovered.rule.code,'延20-24');assert.equal(recovered.rule.convertedHours,6.02);assert.equal(recovered.originalAutomaticSnapshot,JSON.stringify(legacyPlan));
assert.equal(legacyPlan.code,'延20-08');
assert.throws(()=>prepare(second,{state:'planned',report:legacyPlan,date},{...legacyCloud,config:{...legacyCloud.config,overtimeArchivedRuleKeysV1:[archiveKey,'named:平日延時加班|延20-24']}}),/正式加班規則已異動/);
const badPlan={...plan,...api.report(wrong),id:'badPlan'};
const corrected=prepare(worker,{state:'planned',report:badPlan,date},{...cloud1,schedules:[employee(worker,'中',{overtimeReport:badPlan,forEmpId:target}),employee(target,'晚')]});
assert.equal(corrected.id,'badPlan');assert.equal(corrected.rule.code,'延16-20');assert.equal(corrected.adjustedRosterShift.to,'早');
const pendingCloud={...cloud1,schedules:[employee(worker,'早'),employee(target,'晚')]};
const pending=prepare(worker,{state:'pending',other:[]},pendingCloud);
assert.equal(pending.id,'new-id');assert.equal(pending.rule.code,'延16-20');assert.equal(pending.preventReplace,false);
assert.throws(()=>prepare(worker,{state:'pending',other:[]},cloud1),/尚無可唯一確認/);
assert.throws(()=>prepare(worker,{state:'pending',other:[]},{...pendingCloud,records:clock1.slice(0,1)}),/尚無可唯一確認/);
assert.throws(()=>prepare(worker,{state:'pending',other:[]},{...pendingCloud,leaveCoverAssignments:[{...cover,workerIds:[second,worker]}]}),/尚無可唯一確認/);
assert.throws(()=>ctx.p79CheckAutomaticLeaveDraft({...pending,batchExpectedRevision:'stale'},pendingCloud,undefined,{},api.reportAttendancePairs(clock1,worker,date,pending.rule),api),/正式紀錄已變更/);
// Run actual backend core for same-day original formal reassociation and roster correction.
const backend=fs.readFileSync(path.join(root,'backend/night-cover-dual-date-v108-core.gs'),'utf8');
const methods=backend.slice(backend.indexOf('function p79DirectActualPunchCoverV1_('),backend.indexOf('function p79DirectCoverCheckV107_('));
const bctx={Date,normalizeEmpId_:s=>String(s||'').trim().toUpperCase()};vm.createContext(bctx);
vm.runInContext(backend.slice(backend.indexOf('function p79DirectMinute_('),backend.indexOf('function p79DirectResolvedRule_('))+backend.slice(backend.indexOf('function p79DirectDeclarationEndV1_('),backend.indexOf('function p79DirectRosterAdjustmentV1_('))+backend.slice(backend.indexOf('function p79DirectCoverShiftV107_('),backend.indexOf('// Adjusted-shift review:'))+methods,bctx);
const caseReq={id:assoc.id,replaceReportId:assoc.id,empId:worker,forEmpId:target,leaveHandoffId:leaveId,date,coverDate:date,overtimeDate:date,planned:false,actualPunchCoverV1:true,actualPunchFormalEditV1:true,coverPeriodMode:'same-day',adjustedRosterShift:assoc.expectedRosterAdjustment,attendanceInId:original.attendanceInId,attendanceOutId:original.attendanceOutId,expectedPunchStart:assoc.expectedPunchStart,expectedPunchEnd:assoc.expectedPunchEnd};
const review={old:{overtimeReport:original},attendance:{start:assoc.expectedPunchStart,end:assoc.expectedPunchEnd,inId:original.attendanceInId,outId:original.attendanceOutId}};
assert.equal(bctx.p79DirectActualPunchCoverV1_(cloud1.schedules,caseReq,early,cover,date,review).shift,'早');
assert.throws(()=>bctx.p79DirectActualPunchCoverV1_(cloud1.schedules,{...caseReq,coverPeriodMode:''},early,cover,date,review),/原代班保留待核/);
// Vessel 10:49–20:00: ordinary early shift with all four extension hours.
const vesselDate='2026-12-21',vesselStart=Date.parse(vesselDate+'T10:49:00+08:00'),vesselEnd=Date.parse(vesselDate+'T20:00:00+08:00');
assert.equal(api.actualPunchExtensionRule(vesselStart,vesselEnd,vesselDate,[early,night,wrong])?.[1],'延16-20');
assert.equal(api.actualPunchExtensionRule(vesselStart,vesselEnd-15*60000,vesselDate,[early,night,wrong]),null);
assert.equal(api.actualPunchExtensionRule(Date.parse(vesselDate+'T16:00:00+08:00'),vesselEnd,vesselDate,[early,night,wrong]),null);
const floatingClock=records(worker,date+'T10:49:00+08:00',date+'T20:00:00+08:00');
const floatingCloud={...cloud1,records:floatingClock};
const floatingAssoc=ctx.p79MakeLeaveAssociationDraft(leaveId,entry(worker),{primary:true,date,report:original},floatingCloud,fresh,api);
assert.equal(floatingAssoc.id,original.id);assert.equal(floatingAssoc.rule.code,'延16-20');
const floatingPending=prepare(worker,{state:'pending',other:[]},{...pendingCloud,records:floatingClock});
assert.equal(floatingPending.rule.code,'延16-20');
const floatingReq={...caseReq,expectedPunchStart:floatingAssoc.expectedPunchStart,expectedPunchEnd:floatingAssoc.expectedPunchEnd};
const floatingReview={...review,attendance:{...review.attendance,start:floatingAssoc.expectedPunchStart,end:floatingAssoc.expectedPunchEnd}};
assert.equal(bctx.p79DirectActualPunchCoverV1_(floatingCloud.schedules,floatingReq,early,cover,date,floatingReview).shift,'早');
for(const att of [{...floatingReview.attendance,end:floatingReview.attendance.end-15*60000},{...floatingReview.attendance,start:Date.parse(date+'T16:00:00+08:00')},{...floatingReview.attendance,inId:'wrong'}]){
 assert.throws(()=>bctx.p79DirectActualPunchCoverV1_(floatingCloud.schedules,{...floatingReq,expectedPunchStart:att.start,expectedPunchEnd:att.end},early,cover,date,{...floatingReview,attendance:att}));
}
assert.throws(()=>bctx.p79DirectActualPunchCoverV1_(floatingCloud.schedules,floatingReq,early,{...cover,workerIds:[second,worker]},date,floatingReview),/原代班保留待核/);
(async()=>{
 let running=0,max=0,seen=[];const items=[{draft:assoc,entry:entry(worker)},{draft:planned,entry:entry(second)},{draft:pending,entry:entry(worker)}];
 const outcome=await ctx.p79RunLeaveBatch(items,()=>true,async item=>{running++;max=Math.max(max,running);seen.push(item.draft.id);running--;if(item.draft.id==='plan2')throw Error('busy');return {id:item.draft.id};},()=>{});
 assert.equal(max,1);assert.deepEqual(seen,['formal1','plan2','new-id']);assert.equal(outcome.filter(x=>x.ok).length,2);assert.equal(outcome[1].error,'busy');
 const stopped=await ctx.p79RunLeaveBatch(items,()=>false,async()=>{throw Error('must not submit');},()=>{});
 assert.equal(stopped.every(x=>!x.ok),true);
 assert.match(html,/data-batch class="btn btn-pri"/);assert.match(html,/safeBatch.length<2/);
 console.log('PASS: actual early/night shifts, old late-cover association, original planned-ID correction, safe pending, batch sequential/partial failure');
})().catch(e=>{console.error(e);process.exitCode=1});
