'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const engine=require('../attendance/v6-engine.js');
const scope={window:{P79AttendanceV6:engine},Date,console};
vm.createContext(scope);
for(const name of ['port79-schedule-punch-restore.js','port79-rest-attendance.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../assets',name),'utf8'),scope);
const restore=scope.window.P79SchedulePunchRestore,rest=scope.window.P79RestAttendance;
const month='2026-10',date=n=>month+'-'+String(n).padStart(2,'0');
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),copy=x=>structuredClone(x);
function reject(status,message){const e=Error(message);e.status=status;throw e;}
function assert(ok,message,status=400){if(!ok)reject(status,message);}
const validId=id=>typeof id==='string'&&/^QA-[A-Z0-9-]{1,40}$/.test(id);
const validDate=d=>typeof d==='string'&&/^2026-10-(?:0[1-9]|[12]\d|3[01])$/.test(d);
const epoch=r=>r?Date.parse(r.timeStr.replaceAll('/','-').replace(' ','T')+'+08:00'):null;
function createStore(mode){
 function seed(){
  const employees=[
   {empId:'QA-001',attNo:'9001',name:'測試員工甲',company:'QA-A',dept:'測試單位一',group:'QA-A1',jobTitle:'ARMG'},
   {empId:'QA-002',attNo:'9002',name:'測試員工乙',company:'QA-B',dept:'測試單位二',group:'QA-B1',jobTitle:'AQC'},
   {empId:'QA-003',attNo:'9003',name:'測試員工丙',company:'QA-A',dept:'測試單位一',group:'QA-A2',jobTitle:'F/L'}
  ];
  const schedules=Object.fromEntries(employees.map(e=>[e.empId,Object.fromEntries(Array.from({length:31},(_,i)=>[date(i+1),'休']))]));
  schedules['QA-002'][date(25)]='晚';
  return {employees,schedules,records:[{id:'QA-IN-1',empId:'QA-001',timeStr:'2026/10/24 08:00:05',status:'上班簽到'},{id:'QA-OUT-1',empId:'QA-001',timeStr:'2026/10/24 16:00:09',status:'下班簽退'}],leave:[],overtime:[],vessels:[{id:'QA-VESSEL-1',name:'模擬船舶一',completionMonth:month,moves:120}],audit:[]};
 }
 let state=seed(),revision=1;
 function view(){
  const people=new Map(state.employees.map(e=>[e.empId,e]));
  const rows=engine.buildShifts(state.records.map(r=>({...r,...people.get(r.empId)})));
  const evidence=rest.build({complete:true,month,now:Date.parse('2026-11-02T12:00:00+08:00'),schedules:Object.entries(state.schedules).map(([empId,schedule])=>({empId,schedule})),sessions:rows.filter(r=>!r.timePrecisionIssue&&!r.overlapIssue&&!r.pairingIssue).map(r=>({empId:r.empId,start:epoch(r.clockIn),end:epoch(r.clockOut),workDate:r.accountingDateKey})),leaveDates:state.leave.filter(r=>r.status==='approved').map(r=>r.empId+'|'+r.date)});
  // Synthetic presentation uses the real pairing/shift resolver, not an alternative engine.
  // The actual production calendar renderer and overtime payroll rules are NOT exercised here.
  const sessions=rows.map(r=>({empId:r.empId,workDate:r.accountingDateKey,actualDate:r.actualDateKey,inTime:r.clockIn?.timeStr||'',outTime:r.clockOut?.timeStr||'',status:r.attendanceStatus,paired:!!(r.clockIn&&r.clockOut&&!r.overlapIssue&&!r.pairingIssue&&!r.timePrecisionIssue),actualShift:r.clockIn&&r.clockOut?restore.displayShiftFromClockIn(r.clockIn,r.clockOut)?.shift||'':'',minutes:r.clockIn&&r.clockOut?Math.max(0,(epoch(r.clockOut)-epoch(r.clockIn))/60000):0}));
  const calendar=Object.entries(state.schedules).flatMap(([empId,schedule])=>Object.entries(schedule).map(([d,roster])=>{
   const day=sessions.filter(r=>r.empId===empId&&r.workDate===d),paired=day.filter(r=>r.paired);
   const approved=state.leave.find(r=>r.empId===empId&&r.date===d&&r.status==='approved');
   const pending=day.some(r=>!r.paired)||paired.length>1;
   return {empId,date:d,originalShift:roster,actualShift:paired.length===1&&!pending?paired[0].actualShift:'',attendanceState:rest.state({attendanceEvidence:evidence},empId,d),display:approved?(paired.length||pending?'請假與考勤待核':'已核准請假'):pending?'打卡待核':paired.length===1?(['休','例','國'].includes(roster)?'休假日有出勤':paired[0].actualShift||'已出勤'):roster};
  }));
  const workhours=state.employees.map(e=>{const valid=sessions.filter(r=>r.empId===e.empId&&r.paired&&r.workDate.startsWith(month));return {empId:e.empId,pairedSessions:valid.length,workedMinutes:valid.reduce((n,r)=>n+r.minutes,0)};});
  return copy({ok:true,synthetic:true,environment:mode,month,revision,...state,sessions,calendar,workhours});
 }
 function mutate(data){
  assert(data&&Object.getPrototypeOf(data)===Object.prototype,'Invalid fixture body');
  assert(['fixtureReset','fixtureAddPunch','fixtureAddEmployee','fixtureSetRoster','fixtureAddLeave','fixtureAddOvertime'].includes(data.action),'Action not supported in fixture',403);
  if(data.expectedRevision!==undefined)assert(data.expectedRevision===revision,'Fixture revision changed; reload before writing',409);
  if(data.action==='fixtureReset'){state=seed();revision++;return view();}
  const next=copy(state),person=id=>next.employees.some(e=>e.empId===id);
  const audit=(action,id)=>next.audit.push({revision:revision+1,action,id});
  if(data.action==='fixtureAddPunch'){
   const r=data.record;assert(r&&validId(r.id)&&person(r.empId)&&typeof r.timeStr==='string'&&/^2026\/10\/(?:0[1-9]|[12]\d|3[01]) (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(r.timeStr)&&['上班簽到','下班簽退'].includes(r.status),'Synthetic fixture identifiers/times required');
   assert(!next.records.some(x=>x.id===r.id),'Duplicate fixture record',409);
   next.records.push({id:r.id,empId:r.empId,timeStr:r.timeStr,status:r.status});audit(data.action,r.id);
  }else{
   assert(Number.isInteger(data.expectedRevision)&&data.expectedRevision===revision,'Fixture revision changed; reload before writing',409);
   const r=data.record;
   switch(data.action){
    case 'fixtureAddEmployee':
     assert(r&&validId(r.empId)&&/^測試員工[\u4e00-\u9fffA-Z0-9]{1,12}$/.test(r.name)&&/^9\d{3}$/.test(r.attNo)&&['QA-A','QA-B'].includes(r.company)&&['QA-A1','QA-A2','QA-B1'].includes(r.group)&&r.group.startsWith(r.company)&&['ARMG','AQC','F/L'].includes(r.jobTitle),'Synthetic employee required');
     assert(!person(r.empId)&&!next.employees.some(e=>e.attNo===r.attNo),'Duplicate employee or attendance number',409);
     next.employees.push({empId:r.empId,attNo:r.attNo,name:r.name,company:r.company,dept:r.company==='QA-A'?'測試單位一':'測試單位二',group:r.group,jobTitle:r.jobTitle});
     next.schedules[r.empId]=Object.fromEntries(Array.from({length:31},(_,i)=>[date(i+1),'休']));audit(data.action,r.empId);break;
    case 'fixtureSetRoster':
     assert(r&&person(r.empId)&&validDate(r.date)&&['早','中','晚','休','例','國'].includes(r.shift),'Invalid synthetic roster');
     assert(!next.leave.some(x=>x.empId===r.empId&&x.date===r.date&&x.status==='approved'),'Approved leave protected',409);
     next.schedules[r.empId][r.date]=r.shift;audit(data.action,r.empId+'|'+r.date);break;
    case 'fixtureAddLeave':
     assert(r&&validId(r.id)&&person(r.empId)&&validDate(r.date)&&['年假','事假','病假'].includes(r.type),'Invalid synthetic leave');
     assert(!next.leave.some(x=>x.id===r.id||x.empId===r.empId&&x.date===r.date),'Duplicate leave',409);
     next.leave.push({id:r.id,empId:r.empId,date:r.date,type:r.type,status:'approved'});audit(data.action,r.id);break;
    case 'fixtureAddOvertime':
     assert(r&&validId(r.id)&&person(r.empId)&&validDate(r.date)&&['延','休','例','國'].includes(r.category)&&Number.isInteger(r.minutes)&&r.minutes>0&&r.minutes<=480,'Invalid synthetic overtime');
     assert(!next.overtime.some(x=>x.id===r.id||x.empId===r.empId&&x.date===r.date),'Existing report protected',409);
     assert(!next.leave.some(x=>x.empId===r.empId&&x.date===r.date&&x.status==='approved'),'Approved leave conflict requires review',409);
     next.overtime.push({id:r.id,empId:r.empId,date:r.date,category:r.category,minutes:r.minutes,status:'planned'});audit(data.action,r.id);break;
    default:reject(403,'Action not supported in fixture');
   }
  }
  state=next;revision++;return view();
 }
 return {view,mutate};
}
module.exports={createStore};
