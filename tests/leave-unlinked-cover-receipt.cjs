'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('leave/index.html','utf8');
const window={};
const context=vm.createContext({window,Date,Intl});
for(const path of ['attendance/v6-engine.js','assets/port79-overtime-report.js'])
 vm.runInContext(fs.readFileSync(path,'utf8'),context);
vm.runInContext(html.slice(html.indexOf('function p79LeaveReportDates('),html.indexOf('function p79ApplyCompletion(')),context);
const day='2026-12-12',previous='2026-12-11',next='2026-12-13';
function fixture(slot){
 const workers=['W1','W2'],empId=workers[slot],shift=slot===0?'早':'晚';
 const entry={date:day,empId,forEmpId:'P',approvedLeave:{start:previous,end:day}};
 const report={id:'CURRENT',planned:false,category:'延',typeName:'平日延時加班',code:slot===0?'延16-20':'延20-24',
  declaredHours:4,convertedHours:6.02,normalStart:slot===0?'08':'24',normalEnd:slot===0?'16':'08',
  overtimeStart:slot===0?'16':'20',overtimeEnd:slot===0?'20':'24',position:slot===0?'after':'before',
  note:'請假代班加班',leaveId:'',coverDate:'',workDate:day,overtimeDate:day,attendanceInId:'I',attendanceOutId:'O'};
 const reference={...report,id:'PRIOR',leaveId:'L',coverDate:previous,workDate:previous,overtimeDate:previous};
 const records=[
  {id:'I',empId,timeStr:day+(slot===0?' 07:35:00':' 19:34:00'),status:'上班簽到'},
  {id:'O',empId,timeStr:slot===0?day+' 19:49:00':next+' 07:46:00',status:'下班簽退'}
 ];
 const contexts=new Map([previous,day,next].map(date=>{
  const m=date===day?{overtimeReport:report}:date===previous?{overtimeReport:reference,forEmpId:'P'}:{};
  return [date,{ok:true,date,empId,revision:'1:2:3:2026-12',records,
   report:m.overtimeReport,leaveCoverAssignments:[{leaveId:'L',leaveEmpId:'P',mode:'two',workerIds:[...workers],startDate:previous,endDate:day}],
   schedules:[{empId,schedule:{[date]:shift,__meta:{[date]:m}}}]}];
 }));
 return {entry,report,reference,contexts};
}
const resolve=x=>context.p79ReadScopedLeaveOvertime('L',x.entry,d=>x.contexts.get(d));
(async()=>{
 for(const slot of [0,1]){
  const x=fixture(slot),before=JSON.stringify([...x.contexts]);
  const result=await resolve(x);
  assert.equal(result.state,'reported',JSON.stringify(result));
  assert.equal(result.associationVerified,true);
  assert.equal(result.report.id,'CURRENT');
  assert.equal(JSON.stringify([...x.contexts]),before);
 }
 const staleRoster=fixture(0);staleRoster.contexts.get(day).schedules[0].schedule[day]='中';
 assert.equal((await resolve(staleRoster)).state,'reported');
 for(const change of [
  x=>x.report.note='本人加班（非代班）',
  x=>x.report.adjustedIndependentFrom={leaveId:'L',forEmpId:'P',coverDate:day},
  x=>x.report.leaveHandoffId='OTHER',
  x=>x.report.coverDate=previous,
  x=>x.reference.convertedHours=4,
  x=>x.reference.workDate=day,
  x=>x.entry.approvedLeave=null,
  x=>x.contexts.get(day).records=[],
  x=>x.contexts.get(day).records[1].id='OTHER',
  x=>x.contexts.get(day).leaveCoverAssignments[0].workerIds.reverse(),
  x=>x.contexts.get(day).leaveCoverAssignments.push({...x.contexts.get(day).leaveCoverAssignments[0],leaveId:'OTHER'}),
  x=>x.contexts.get(day).records[0].timeStr=day+' 11:30:00'
 ]){
  const x=fixture(0);change(x);assert.equal((await resolve(x)).state,'unverified');
 }
 console.log('PASS official leave, assignment slot, linked adjacent receipt, matching punches and immutable attribution');
})().catch(error=>{console.error(error);process.exitCode=1});
