'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('assets/port79-overtime-report.js','utf8');
const root={};vm.runInNewContext(source,{window:root,Date,Intl,Map,Set});
root.P79AttendanceV6=require('../attendance/v6-engine.js');
const api=root.P79Overtime,date='2026-12-12',next='2026-12-13';
const start=source.indexOf('   let submissionBusy=false;'),end=source.indexOf('\n   };',start);
assert(start>=0&&end>start);
const errorText=source.slice(source.indexOf(' function overtimeDialogErrorText('),source.indexOf(' function chosenMatchesLeaveSplit('));
const handler=source.slice(start,end)+'\n   };';
const mid=['延','延24-04',4,6.02,'16','24','24','04','after','平日延時加班'];
const early=['延','延16-20',4,6.02,'08','16','16','20','after','平日延時加班'];
const dawn=['延','延04-08',4,6.02,'08','16','04','08','before','平日延時加班'];
const candidate={workDate:next,overtimeDate:date,position:'before',normalStart:'08',normalEnd:'16',overtimeStart:'04',overtimeEnd:'08',declaredHours:4};
const wrongCover=['代','代24-04',4,6.02,'','','24','04','full','休假代班加班'];
const expected={overtimeStart:'16',overtimeEnd:'20',declaredHours:4,sameDayCover:true};
async function submit({chosen=mid,shift='中',editing=false,capabilities={},failSave=false,actualCoverCandidate=null,independent=chosen===mid||chosen===wrongCover}={}){
 const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',disabled:false});return nodes.get(id);};
 const el={isConnected:true,open:true,querySelector:node};
 const calls={preflight:[],posts:[],advance:[]};
 const c={el,editingOriginal:editing,prefill:{date,workDate:date,overtimeDate:date,coverDate:date,empId:'E',forEmpId:'L',leaveHandoffId:'L1',sameDayCover:true,expectedSplitRule:expected,actualCoverCandidate,independentOvertime:independent,...(editing?{savedReport:true,reportId:'REPORT-ID'}:{})},
  dateInput:node('#p79OtDate'),empSelect:node('#p79OtEmp'),kind:node('#p79OtKind'),select:node('#p79OtCode'),forSelect:node('#p79OtForEmp'),
  manualPlanDateIssue:()=>'',calendarRange:null,planToday:()=> '2026-12-14',selectedRow:()=>chosen,approvedDates:[date],people:[{empId:'E'},{empId:'L'}],
  selectedLeaveWorkDate:api.selectedLeaveWorkDate,matchesActualLeaveCover:api.matchesActualLeaveCover,chosenMatchesLeaveSplit:api.chosenMatchesLeaveSplit,independentShiftOvertimeIssue:api.independentShiftOvertimeIssue,
  verifyPlannedReviewSelection:()=>false,isElectionRule:()=>false,
  prepareSaveValidation:async req=>{calls.preflight.push({...req});return {cloud:{records:actualCoverCandidate?[{id:'IN',empId:'E',timeStr:next+' 03:45:00',status:'IN'},{id:'OUT',empId:'E',timeStr:next+' 15:50:00',status:'OUT'}]:[],schedules:[{empId:'E',schedule:{[date]:shift,[next]:shift}}],capabilities},rules:{rows:[chosen],config:{}}};},
  activeReportRows:r=>r,typeOptions:()=>[{name:api.ruleType(chosen)}],ruleType:api.ruleType,report:api.report,specialTypes:[],
  validateLeaveLinkedOvertimeDate:()=>{},reportPair:()=>({forEmpId:'L',forName:'Leave'}),auth:()=>({url:'fixture'}),
  crypto:{randomUUID:()=> 'REPORT-ID'},sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},KEY:'fixture',
  awaitOvertimeSaveConfirmation:x=>x,verifySavedReport:(d,r)=>api.verifySavedReport(d,r),
  closeConfirmedReportDialog:e=>{e.open=false;e.isConnected=false;},
  advanceLeaveHandoff:(draft,prefill)=>{calls.advance.push({draft,prefill});return{};},
  global:{p79OvertimeContext:{saveReport:async draft=>{calls.posts.push({...draft});if(failSave)throw Error('正式出勤配對不足');return{ok:true,directOvertimeSaved:true,id:draft.id,report:{...draft.rule,id:draft.id,overtimeDate:draft.overtimeDate,coverDate:draft.coverDate,leaveId:draft.leaveHandoffId,forEmpId:draft.forEmpId}};}}}
 };
 c.dateInput.value=date;c.empSelect.value='E';c.forSelect.value='L';c.kind.value='平日延時加班';c.select.value='0';
 Object.assign(c,{CustomEvent:class{constructor(type,opts){this.type=type;this.detail=opts.detail}},compactLeaveReview:false,attendanceBound:false,calendarRange:null,planToday:()=> '2026-12-31',isElectionRule:api.isElectionRule,overtimeFilingRelation:api.overtimeFilingRelation,formalIndependentReceipt:api.formalIndependentReceipt,ruleAttendanceIssue:api.ruleAttendanceIssue,reportAttendanceIssueDetail:api.reportAttendanceIssueDetail,reportAttendancePairs:api.reportAttendancePairs,selectedLeaveWorkDate:api.selectedLeaveWorkDate,matchesActualLeaveCover:api.matchesActualLeaveCover,independentShiftOvertimeIssue:api.independentShiftOvertimeIssue,chosenMatchesLeaveSplit:api.chosenMatchesLeaveSplit,manualPlanDateIssue:()=>''});
 vm.createContext(c);vm.runInContext(errorText+handler,c);await node('#p79OtStage').onclick();
 return {...calls,status:node('#p79OtStatus').textContent,open:el.open};
}
(async()=>{
 let t=await submit();
 assert.equal(t.preflight.length,1);assert.equal(t.posts.length,1);assert.equal(t.posts[0].rule.code,'延24-04');
 assert.equal(t.posts[0].date,date);assert.equal(t.posts[0].overtimeDate,date);assert.equal(t.posts[0].leaveHandoffId,'');assert.equal(t.posts[0].forEmpId,'');assert.equal(t.posts[0].coverPeriodMode,undefined);
 assert.equal(t.advance.length,1);assert.equal(t.advance[0].draft.leaveHandoffId,'');assert.equal(t.open,false);
 t=await submit({independent:false,failSave:true});assert.equal(t.posts.length,0,'without explicit opt-in, same-day capability is required; no silent independent filing');assert.match(t.status,/同日兩位各 4 小時/);
 t=await submit({shift:'早'});assert.equal(t.posts.length,0);assert.match(t.status,/08-16/);
 t=await submit({chosen:wrongCover});assert.equal(t.posts.length,0);assert.match(t.status,/代班類型必須符合/);
 t=await submit({editing:true});assert.equal(t.posts.length,0);assert.match(t.status,/未覆蓋原申報/);
 t=await submit({chosen:early,shift:'早'});assert.equal(t.posts.length,0);assert.match(t.status,/同日兩位各 4 小時/);
 t=await submit({chosen:early,shift:'早',capabilities:{sameDayCoverFourHourV1:true}});assert.equal(t.posts.length,1);assert.equal(t.posts[0].leaveHandoffId,'L1');assert.equal(t.posts[0].coverPeriodMode,'same-day');
 t=await submit({failSave:true});assert.equal(t.posts.length,1);assert.equal(t.advance.length,0);assert.equal(t.open,true);
 t=await submit({chosen:dawn,shift:'早',actualCoverCandidate:candidate,capabilities:{nightCoverOvertimeAccountingV1:true}});
 assert.equal(t.preflight.length,1);assert.equal(t.preflight[0].date,next);assert.equal(t.posts.length,1);
 assert.equal(t.posts[0].date,next);assert.equal(t.posts[0].overtimeDate,date);assert.equal(t.posts[0].leaveHandoffId,'L1');
 assert.equal(t.posts[0].forEmpId,'L');assert.equal(t.posts[0].coverPeriodMode,undefined);
 assert.equal(t.advance[0]?.prefill.workDate,date,'original pending plan date remains intact');
 t=await submit({chosen:dawn,shift:'中',actualCoverCandidate:candidate,capabilities:{nightCoverOvertimeAccountingV1:true}});assert.equal(t.posts.length,0);assert.match(t.status,/16-24/);
 t=await submit({chosen:dawn,shift:'早',actualCoverCandidate:candidate,capabilities:{nightCoverOvertimeAccountingV1:true},failSave:true});assert.equal(t.posts.length,1);assert.equal(t.advance.length,0);assert.equal(t.open,true);
 const pf={date,workDate:date,empId:'E',leaveHandoffId:'L1',sameDayCover:true,expectedSplitRule:expected,actualCoverCandidate:candidate};
 assert.equal(api.selectedLeaveWorkDate(pf,dawn,'E'),next);
 assert.equal(api.matchesActualLeaveCover(pf,dawn,'E'),true);
 assert.equal(api.matchesActualLeaveCover(pf,mid,'E'),false);
 assert.equal(api.matchesActualLeaveCover(pf,dawn,'OTHER'),false);
 assert.equal(api.matchesActualLeaveCover(pf,dawn,'E',true),false);
 assert.equal(api.selectedLeaveWorkDate(pf,dawn,'OTHER'),date);
 assert.equal(api.selectedLeaveWorkDate(pf,dawn,'E',true),date);
 assert.equal(api.selectedLeaveWorkDate(pf,mid,'E'),date);
 assert.equal(api.selectedLeaveWorkDate({...pf,actualCoverCandidate:null},dawn,'E'),date);
 assert.equal(api.selectedLeaveWorkDate({...pf,date:'2026-12-31',workDate:'2026-12-31',actualCoverCandidate:{...candidate,workDate:'2027-01-01'}},dawn,'E'),'2027-01-01');
 console.log('PASS independent override and verified linked next-day 04–08: workdate 13, credit 12, exact worker/period, roster mismatch and cloud rejection');
})().catch(e=>{console.error(e);process.exitCode=1;});
