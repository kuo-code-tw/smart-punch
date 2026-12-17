'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const core=fs.readFileSync('backend/night-cover-dual-date-v108-core.gs','utf8');
const front=fs.readFileSync('assets/port79-overtime-report.js','utf8');
const ctx={normalizeEmpId_:v=>String(v||'').trim().toUpperCase(),p79AssertOvertimeReportNotRevoked_:()=>{}};
vm.createContext(ctx);vm.runInContext(core,ctx);
const window={};vm.runInNewContext(front,{window,Date,Intl,Map,Set});
const day='2026-12-11',next='2026-12-12',rule=['延','延16-20',4,6.02,'08','16','16','20','after','平日延時加班'];
const fixture=()=>{const old={id:'R',planned:true,leaveId:'L1',forEmpId:'L',coverDate:day,workDate:day,overtimeDate:day,code:'old',category:'延'};return {
rows:[{empId:'L',schedule:{[day]:'年',__meta:{[day]:{leaveOriginalShift:'中'}}}},{empId:'W',schedule:{[day]:'中',__meta:{[day]:{forEmpId:'L',overtimeReport:old}}}}],
request:{actualPunchCoverV1:true,id:'R',replaceReportId:'R',empId:'W',date:day,month:day.slice(0,7),workDate:day,coverDate:day,overtimeDate:day,forEmpId:'L',leaveHandoffId:'L1',planned:false,attendanceInId:'I',attendanceOutId:'O'},
attendance:{start:Date.parse(day+'T07:35:00+08:00'),end:Date.parse(day+'T19:47:00+08:00'),inId:'I',outId:'O'},
covers:[{leaveId:'L1',leaveEmpId:'L',startDate:day,endDate:day,mode:'two',workerIds:['W','X']}],
leaves:[{id:'L1',empId:'L',startDate:day,endDate:day,status:'已核准'}]};};
const run=x=>ctx.p79PlanDirectReport_(x.rows,x.request,rule,x.attendance,x.covers,x.leaves,[]);
let x=fixture(),before=JSON.stringify(x),r=run(x);
assert.equal(r.report.id,'R');assert.equal(r.report.leaveId,'L1');assert.equal(r.report.planned,false);
assert.equal(r.report.adjustedCoverReview,true);
assert.equal(r.rows[1].schedule[day],'中');assert.equal(r.rows[1].schedule.__meta[day].reportOriginalShift,'早');
assert.equal(JSON.stringify(x),before);
x.rows=r.rows;x.attendance=null;assert.equal(run(x).duplicate,true);
x=fixture();x.rows[1].schedule.__meta[day]={};x.request.id='NEW';delete x.request.replaceReportId;assert.equal(run(x).report.id,'NEW');
x=fixture();delete x.request.leaveHandoffId;delete x.request.forEmpId;
assert.equal(run(x).report.leaveId,'L1');
x=fixture();x.request.leaveHandoffId='OTHER';
assert.throws(()=>run(x),/修改不得變更/);
x=fixture();x.rows[0].schedule.__meta[day].leaveOriginalShift='晚';assert.throws(()=>run(x),/不在原請假班段/);
x=fixture();x.attendance.end=Date.parse(day+'T19:44:00+08:00');assert.throws(()=>run(x),/打卡與所選/);
x=fixture();x.attendance.outId='OTHER';assert.throws(()=>run(x),/唯一完整/);
x=fixture();x.leaves[0].status='已取消';assert.throws(()=>run(x),/對應請假/);
x=fixture();x.rows[1].schedule.__meta[day].overtimeReport.approvedBy='manager';assert.throws(()=>run(x),/原申報已變更/);
x=fixture();x.request.overtimeDate=next;assert.throws(()=>run(x),/歸屬日/);
x=fixture();x.rows.push({empId:'X',schedule:{[day]:'早',__meta:{[day]:{overtimeReport:{id:'OTHER',planned:false,leaveId:'L1',coverDate:day,workDate:day,category:'延',code:rule[1],declaredHours:4,normalStart:'08',normalEnd:'16',overtimeStart:'16',overtimeEnd:'20',position:'after'}}}}});assert.throws(()=>run(x),/重疊/);
const api=window.P79Overtime,start=Date.parse(day+'T07:35:00+08:00'),end=Date.parse(day+'T19:47:00+08:00');
assert(api.actualPunchExtensionRule(start,end,day,[rule]));
assert(!api.actualPunchExtensionRule(start,end,day,[rule,[...rule.slice(0,3),7,...rule.slice(4)]]));
assert(!api.actualPunchExtensionRule(start,NaN,day,[rule]));
console.log('PASS actual-punch cover: exact rule, immutable source, idempotence, overlap, leave scope, and incomplete/ambiguous punches');

const formalFixture=()=>{const x=fixture(),r=x.rows[1].schedule.__meta[day].overtimeReport;
 Object.assign(r,{planned:false,attendanceInId:'I',attendanceOutId:'O',leaveId:'',forEmpId:'',coverDate:''});
 delete x.rows[1].schedule.__meta[day].forEmpId;
 x.request.actualPunchFormalEditV1=true;x.request.adjustedRosterShift={from:'中',to:'早'};
 return x;};
let y=formalFixture(),saved=run(y);
assert.equal(saved.report.id,'R');assert.equal(saved.report.leaveId,'L1');assert.equal(saved.report.planned,false);
assert.equal(saved.report.actualPunchFormalEditV1,true);assert.equal(saved.rows[1].schedule[day],'早');
assert.equal(saved.rows[1].schedule.__meta[day].reportOriginalShift,'早');
assert.equal(saved.rows[0].schedule[day],'年');assert.equal(y.rows[1].schedule[day],'中');
y.rows=saved.rows;y.attendance=null;assert.equal(run(y).duplicate,true);
y=formalFixture();y.rows[1].schedule[day]='早';delete y.request.adjustedRosterShift;assert.equal(run(y).report.actualPunchFormalEditV1,true);
y=formalFixture();y.covers[0].periodMode='same-day';assert.equal(run(y).report.actualPunchFormalEditV1,true);
y=formalFixture();y.rows[1].schedule.__meta[day].overtimeReport.leaveId='OTHER';assert.throws(()=>run(y),/修改不得變更|正式原申報|正式調班/);
y=formalFixture();y.rows[1].schedule.__meta[day].overtimeReport.adjustedIndependentFrom={leaveId:'L1'};assert.throws(()=>run(y),/正式調班|正式原申報/);
y=formalFixture();y.rows[1].schedule.__meta[day].overtimeReport.approvedBy='manager';assert.throws(()=>run(y),/正式調班|正式原申報/);
y=formalFixture();y.rows[1].schedule.__meta[day].overtimeReport.attendanceOutId='OTHER';assert.throws(()=>run(y),/正式調班|正式原申報/);
y=formalFixture();y.covers.push({...y.covers[0],leaveId:'OTHER'});assert.throws(()=>run(y),/不唯一/);
y=formalFixture();y.rows[0].schedule.__meta[day].leaveOriginalShift='晚';assert.throws(()=>run(y),/不在原請假班段/);
y=formalFixture();y.attendance.end=Date.parse(day+'T19:44:00+08:00');assert.throws(()=>run(y),/實際打卡未完整|完整打卡/);
y=formalFixture();delete y.request.adjustedRosterShift;assert.throws(()=>run(y),/須同步核對/);
y=formalFixture();y.rows[1].schedule.__meta[day].overtimeReport.revoked=true;assert.throws(()=>run(y),/正式調班|正式原申報/);
y=formalFixture();y.covers[0].workerIds.reverse();y.covers[0].periodMode='same-day';assert.throws(()=>run(y),/不符合已儲存/);
console.log('PASS formal saved receipt: exact punch reclassification, original ID, authorized roster request, immutable source, same-day guard and conflicting/approved/revoked refusal');

// V173: the actual paid work is independent if it cannot prove original cover.
const independentFixture=()=>{const z=formalFixture();z.request.actualPunchFormalIndependentV1=true;z.rows[0].schedule.__meta[day].leaveOriginalShift='晚';return z;};
let z=independentFixture(),initial=JSON.stringify(z),fixed=run(z),rr=fixed.report,mm=fixed.rows[1].schedule.__meta[day];
assert.equal(rr.id,'R');assert.equal(rr.actualPunchFormalIndependentV1,true);assert.equal(rr.planned,false);
assert.equal(rr.leaveId,'');assert.equal(rr.coverDate,'');assert.equal(mm.forEmpId,'');assert.equal(rr.overtimeDate,day);
assert.equal(rr.adjustedIndependentFrom.leaveId,'L1');assert.equal(rr.adjustedIndependentFrom.forEmpId,'L');assert.equal(rr.adjustedIndependentFrom.coverDate,day);assert.equal(rr.adjustedIndependentFrom.reason,'actual-punch-outside-cover');
assert.equal(rr.attendanceInId,'I');assert.equal(rr.attendanceOutId,'O');assert.equal(fixed.rows[1].schedule[day],'早');assert.equal(fixed.rows[0].schedule[day],'年');assert.equal(JSON.stringify(z),initial);
const draft={id:'R',preventReplace:true,date:day,overtimeDate:day,coverDate:day,forEmpId:'L',leaveHandoffId:'L1',rule:api.report(rule)};
assert.equal(api.formalIndependentReceipt(draft,rr),true);assert.equal(api.verifySavedReport(draft,{report:rr}),true);
assert.equal(api.formalIndependentReceipt(draft,{...rr,adjustedIndependentFrom:{...rr.adjustedIndependentFrom,leaveId:'OTHER'}}),false);
assert.equal(api.formalIndependentReceipt(draft,{...rr,leaveId:'L1'}),false);
assert.equal(api.formalIndependentReceipt(draft,{...rr,actualPunchFormalIndependentV1:false}),false);
z.rows=JSON.parse(JSON.stringify(fixed.rows));z.attendance=null;assert.equal(run(z).duplicate,true);
z=independentFixture();z.rows[0].schedule.__meta[day].leaveOriginalShift='中';assert.equal(run(z).report.leaveId,'L1');
z=independentFixture();z.covers[0].periodMode='same-day';z.covers[0].workerIds.reverse();assert.equal(run(z).report.actualPunchFormalIndependentV1,true);
z=independentFixture();Object.assign(z.rows[1].schedule.__meta[day].overtimeReport,{leaveId:'L1',coverDate:day});z.rows[1].schedule.__meta[day].forEmpId='L';assert.equal(run(z).report.leaveId,'');
z=independentFixture();z.request.overtimeDate=next;z.rows[1].schedule.__meta[day].overtimeReport.overtimeDate=next;assert.equal(run(z).report.overtimeDate,day);assert.equal(run(z).report.adjustedIndependentFrom.overtimeDate,next);
z=independentFixture();z.rows[1].schedule.__meta[next]={overtimeReport:{...rr,id:'DUPLICATE',workDate:next}};assert.throws(()=>run(z),/同一實際打卡/);
for(const mutate of [x=>x.attendance.outId='OTHER',x=>x.attendance.end=Date.parse(day+'T19:44:00+08:00'),x=>x.rows[1].schedule.__meta[day].overtimeReport.approvedBy='manager',x=>x.rows[1].schedule.__meta[day].overtimeReport.revoked=true,x=>x.covers.push({...x.covers[0],leaveId:'OTHER'}),x=>x.leaves[0].status='已取消',x=>delete x.request.adjustedRosterShift]){
 z=independentFixture();mutate(z);initial=JSON.stringify(z);assert.throws(()=>run(z));assert.equal(JSON.stringify(z),initial);
}
console.log('PASS V173: independent correction, same ID, punch/shift and origin audit, receipt verification, exact replay, unchanged leave, duplicate prevention and rejection safeguards');


 // Formal cross-midnight report: old full-session and new overtime-only codes
 // are aliases for the same paid rule, not two competing physical shifts.
 const crossDay='2026-12-13',crossNext='2026-12-14';
 const crossStart=Date.parse(crossDay+'T19:51:00+08:00'),crossEnd=Date.parse(crossNext+'T07:48:00+08:00');
 const crossRule=['延','延20-24',4,6.02,'24','08','20','24','before','平日延時加班'];
 const crossLegacy=['延','延20-08',4,6.02,'24','08','20','24','before','平日延長加班'];
 const cfg={overtimeConversionRowsV1:[crossRule,crossLegacy],overtimeReportTypesV1:[['平日延時加班','延']],overtimeArchivedRuleKeysV1:[]};
 const cover={leaveId:'L1',leaveEmpId:'L',startDate:crossDay,endDate:crossDay,mode:'two',workerIds:['X','W'],periodMode:'same-day'};
 const cloud={config:cfg,leaveCoverAssignments:[cover],capabilities:{actualPunchFormalEditV1:true,actualPunchFormalIndependentV1:true}};
 const pair={start:crossStart,end:crossEnd,row:{clockIn:{id:'I'},clockOut:{id:'O'}}};
 const prev={id:'R',planned:false,attendanceInId:'I',attendanceOutId:'O'};
 const crossDraft={id:'R',preventReplace:true,date:crossDay,coverDate:crossDay,overtimeDate:crossDay,empId:'W',forEmpId:'L',leaveHandoffId:'L1',rule:api.report(crossRule)};
 assert.equal(api.actualPunchExtensionRule(crossStart,crossEnd,crossDay,[crossRule,crossLegacy]),null);
 const proof=api.formalActualCoverEditRequest(crossDraft,cloud,[pair],prev,{[crossDay]:'晚'});
 assert.equal(proof.actualPunchFormalEditV1,true);
 assert.equal(proof.actualPunchFormalIndependentV1,true);
 assert.equal(proof.adjustedRosterShift,undefined);
 assert.throws(()=>api.formalActualCoverEditRequest(crossDraft,{...cloud,config:{...cfg,overtimeConversionRowsV1:[crossRule,[...crossLegacy.slice(0,3),7,...crossLegacy.slice(4)]]}},[pair],prev,{[crossDay]:'晚'}),/唯一證實/);
 assert.throws(()=>api.formalActualCoverEditRequest(crossDraft,cloud,[{...pair,end:Date.parse(crossNext+'T07:44:00+08:00')}],prev,{[crossDay]:'晚'}),/唯一證實/);
 assert.throws(()=>api.formalActualCoverEditRequest(crossDraft,{...cloud,config:{...cfg,overtimeConversionRowsV1:[crossLegacy]}},[pair],prev,{[crossDay]:'晚'}),/唯一證實/);
 assert.throws(()=>api.formalActualCoverEditRequest(crossDraft,cloud,[pair,{...pair}],prev,{[crossDay]:'晚'}),/唯一核對/);
 const crossRows=[{empId:'L',schedule:{[crossDay]:'年',__meta:{[crossDay]:{leaveOriginalShift:'中'}}}},{empId:'W',schedule:{[crossDay]:'晚',__meta:{[crossDay]:{forEmpId:'L',overtimeReport:{...prev,leaveId:'L1',forEmpId:'L',coverDate:crossDay,workDate:crossDay,overtimeDate:crossDay,category:'延',code:'延20-24'}}}}}];
 const crossRequest={...proof,id:'R',replaceReportId:'R',empId:'W',date:crossDay,month:crossDay.slice(0,7),workDate:crossDay,coverDate:crossDay,overtimeDate:crossDay,forEmpId:'L',leaveHandoffId:'L1',planned:false,attendanceInId:'I',attendanceOutId:'O',coverPeriodMode:'same-day'};
 const crossAtt={start:crossStart,end:crossEnd,inId:'I',outId:'O'};
 const crossLeaves=[{id:'L1',empId:'L',startDate:crossDay,endDate:crossDay,status:'已核准'}];
 const crossSaved=ctx.p79PlanDirectReport_(crossRows,crossRequest,crossRule,crossAtt,[cover],crossLeaves,[]);
 assert.equal(crossSaved.report.id,'R');
 assert.equal(crossSaved.report.declaredHours,4);
 assert.equal(crossSaved.report.convertedHours,6.02);
 assert.equal(crossSaved.report.leaveId,'L1');
 assert.equal(api.verifySavedReport(crossDraft,{report:crossSaved.report}),true);
 assert.equal(ctx.p79PlanDirectReport_(crossSaved.rows,crossRequest,crossRule,null,[cover],crossLeaves,[]).duplicate,true);
 console.log('PASS cross-midnight alias correction: exact selected cloud rule, screenshot timestamps, original ID, saved readback, duplicate and conflict guards');

// V174: reconcile a previously independent legacy receipt with stale active
// leave metadata, preserving the original receipt and historical source.
const oldLegacy=()=>{const x=independentFixture(),m=x.rows[1].schedule.__meta[day],r=m.overtimeReport;
 Object.assign(r,{manualAdjustedPeriod:true,adjustedIndependentFrom:{leaveId:'L1',forEmpId:'L',coverDate:day,overtimeDate:day},
  leaveId:'L1',leaveHandoffId:'L1',forEmpId:'L',coverDate:day,code:'延16-20'});
 m.forEmpId='L';x.rows[1].schedule[day]='早';delete x.request.adjustedRosterShift;
 x.attendance.end=Date.parse(day+'T19:48:00+08:00');
 Object.assign(x.request,{expectedOriginalCode:' 延16-20 ',expectedOriginalCategory:'延',expectedPunchStart:String(x.attendance.start),expectedPunchEnd:x.attendance.end});
 return x;
};
// Integrate actual generated GAS receipts with the leave management UI and
// queue, not just the submission dialog's successful save verification.
const leaveHTML=fs.readFileSync('leave/index.html','utf8');
const leaveUI=vm.createContext({Date,Map,Set,normalizeLeaveFilterDate:v=>String(v||'').slice(0,10)});
vm.runInContext(leaveHTML.slice(leaveHTML.indexOf('function p79LeaveReportDates('),leaveHTML.indexOf('function p79ApplyCompletion(')),leaveUI);
vm.runInContext(leaveHTML.slice(leaveHTML.indexOf('function p79LeaveHandoffMatchesOvertime('),leaveHTML.indexOf('async function p79ReconcileLeaveHandoff(')),leaveUI);
for(const shift of ['中','晚']){
 let f=oldLegacy();f.rows[0].schedule.__meta[day].leaveOriginalShift=shift;
 const snapshot=JSON.stringify(f),plan=run(f),r=plan.report;
 assert.equal(r.id,'R');assert.equal(r.actualPunchFormalIndependentV1,true);assert.equal(r.leaveId,'');assert.equal(r.coverDate,'');
 assert.equal(plan.rows[1].schedule[day],'早');assert.equal(plan.rows[1].schedule.__meta[day].forEmpId,'');
 assert.equal(r.declaredHours,4);assert.equal(r.convertedHours,6.02);assert.equal(JSON.stringify(f),snapshot);
 assert.equal(api.formalIndependentReceipt(draft,r),true);
 assert.equal(r.adjustedIndependentFrom.reason,shift==='中'?'legacy-independent-reconciliation':'actual-punch-outside-cover');
 const entry={empId:'W',forEmpId:'L',date:day,coverDate:day,overtimeDate:day,code:r.code};
 const cloud={schedules:plan.rows,leaveCoverAssignments:f.covers};
 const months=new Map([[day.slice(0,7),cloud]]);
 const resolve=()=>leaveUI.p79ResolveLeaveOvertime('L1',entry,months);
 const queue=()=>leaveUI.p79LeaveHandoffEntryState({id:'L1'},entry,cloud,true);
 assert.equal(resolve().state,'independent','both verified GAS receipt reasons must resolve as personal, not unresolved cover');
 assert.equal(resolve().report.id,'R');
 assert.equal(queue(),'independent-reported','verified personal report must not remain in the original filing queue');
 assert.equal(leaveUI.p79LeaveFilingComplete(resolve().state),true);
 const m=plan.rows[1].schedule.__meta[day];
 for(const invalid of [
  {...r,actualPunchFormalIndependentV1:false},{...r,actualPunchFormalEditV1:false},
  {...r,attendanceOutId:''},{...r,forEmpId:'L'},
  {...r,planned:true},{...r,revoked:true},{...r,deleted:true},
  {...r,adjustedIndependentFrom:{...r.adjustedIndependentFrom,reason:'unknown'}},
  {...r,adjustedIndependentFrom:{...r.adjustedIndependentFrom,leaveId:'OTHER'}},
  {...r,adjustedIndependentFrom:{...r.adjustedIndependentFrom,forEmpId:'OTHER'}},
  {...r,adjustedIndependentFrom:{...r.adjustedIndependentFrom,coverDate:next}}
 ]){
  m.overtimeReport=invalid;
  assert.notEqual(resolve().state,'independent');assert.notEqual(queue(),'independent-reported');
 }
 m.overtimeReport=r;m.overtimeRevocations=[{confirmed:true,reportId:r.id}];
 assert.notEqual(resolve().state,'independent');assert.notEqual(queue(),'independent-reported');
 delete m.overtimeRevocations;
 f.rows=plan.rows;f.attendance=null;assert.equal(run(f).duplicate,true);
}
for(const mutate of [x=>x.request.expectedOriginalCode='other',x=>x.request.expectedPunchEnd++,
 x=>x.rows[1].schedule.__meta[day].overtimeReport.adjustedIndependentFrom.leaveId='OTHER',
 x=>x.rows[1].schedule.__meta[day].overtimeReport.approvedBy='manager',
 x=>x.rows[1].schedule.__meta[day].overtimeReport.revoked=true]){
 let f=oldLegacy();mutate(f);const snapshot=JSON.stringify(f);assert.throws(()=>run(f));assert.equal(JSON.stringify(f),snapshot);
}
console.log('PASS V174 legacy independent audit: restored link cleared, exact original ID, 07:35–19:48, unchanged source, replay and conflict checks');


// V175: exact historical active link with an older independent audit but no
// manualAdjustedPeriod flag. The night shift before-midnight alias is a
// personal report when the original leave shift is early, not duplicate cover.
{
 const night=['延','延20-08',4,6.02,'24','08','20','24','before','平日延時加班'];
 const factory=()=>{const x=oldLegacy(),m=x.rows[1].schedule.__meta[day],r=m.overtimeReport;
 delete r.manualAdjustedPeriod;
 Object.assign(r,{status:'已核對出勤',declaredHours:4,code:night[1],normalStart:'24',normalEnd:'08',overtimeStart:'20',overtimeEnd:'24',position:'before'});
 x.rows[1].schedule[day]='晚';x.rows[0].schedule.__meta[day].leaveOriginalShift='早';
 x.attendance.start=Date.parse(day+'T19:42:00+08:00');x.attendance.end=Date.parse(next+'T07:48:00+08:00');
 Object.assign(x.request,{expectedOriginalCode:night[1],expectedPunchStart:x.attendance.start,expectedPunchEnd:x.attendance.end});
 return x;};
 const submit=x=>ctx.p79PlanDirectReport_(x.rows,x.request,night,x.attendance,x.covers,x.leaves,[]);
 const f=factory(),snapshot=JSON.stringify(f),out=submit(f);
 assert.equal(out.report.id,'R');assert.equal(out.report.actualPunchFormalIndependentV1,true);
 assert.equal(out.report.adjustedIndependentFrom.reason,'actual-punch-outside-cover');
 assert.equal(out.report.declaredHours,4);assert.equal(out.report.actualMinutes,240);
 assert.equal(out.report.leaveId,'');assert.equal(out.rows[1].schedule.__meta[day].forEmpId,'');
 assert.equal(JSON.stringify(f),snapshot);
 f.rows=out.rows;f.attendance=null;assert.equal(submit(f).duplicate,true);
 for(const mutate of [
  x=>x.rows[1].schedule.__meta[day].overtimeReport.adjustedIndependentFrom.forEmpId='OTHER',
  x=>x.rows[1].schedule.__meta[day].overtimeReport.status='預排待出勤',
  x=>x.rows[1].schedule.__meta[day].overtimeReport.declaredHours=8,
  x=>x.rows[1].schedule.__meta[day].overtimeReport.adjustedIndependentFrom.reason='unknown',
  x=>x.request.attendanceOutId='OTHER',
  x=>x.rows[1].schedule.__meta[day].overtimeReport.approvedBy='manager',
  x=>x.rows[1].schedule.__meta[day].overtimeReport.revoked=true,
  x=>x.covers.push({...x.covers[0],leaveId:'OTHER'})
 ]){const y=factory();mutate(y);const before=JSON.stringify(y);assert.throws(()=>submit(y));assert.equal(JSON.stringify(y),before);}
 console.log('PASS V175 legacy missing manual flag: same night receipt, personal 4h, immutable original and rejection guards');
}
