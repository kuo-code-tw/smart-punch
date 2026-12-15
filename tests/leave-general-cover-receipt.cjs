'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('leave/index.html','utf8');
const window={},ctx=vm.createContext({window,Date,Intl,console});
for(const path of ['attendance/v6-engine.js','assets/port79-overtime-report.js'])vm.runInContext(fs.readFileSync(path,'utf8'),ctx);
vm.runInContext(html.slice(html.indexOf('function p79LeaveReportDates('),html.indexOf('function p79ApplyCompletion(')),ctx);
const day='2026-12-03',prev='2026-12-02',next='2026-12-04';
function fixture(mode='two'){
 const single=mode==='one',entry={date:day,empId:'W',forEmpId:'P',approvedLeave:{start:day,end:day}};
 const report={id:'R',planned:false,category:single?'休':'延',code:single?'休08-16':'延16-20',typeName:single?'休息日加班':'平日延時加班',declaredHours:single?8:4,convertedHours:single?10:6.02,normalStart:single?'':'08',normalEnd:single?'':'16',overtimeStart:single?'08':'16',overtimeEnd:single?'16':'20',position:single?'full':'after',note:'請假支援代班',workDate:day,overtimeDate:day,attendanceInId:'I',attendanceOutId:'O'};
 const records=[{id:'I',empId:'W',timeStr:day+' 07:50:00',status:'上班簽到'},{id:'O',empId:'W',timeStr:day+(single?' 16:00:00':' 20:00:00'),status:'下班簽退'}];
 const cover={leaveId:'L',leaveEmpId:'P',mode,workerIds:single?['W']:['W','X'],startDate:day,endDate:day};
 const contexts=new Map([prev,day,next].map(date=>[date,{ok:true,date,empId:'W',revision:'1:2:3:2026-12',records,leaveCoverAssignments:[cover],report:date===day?report:null,schedules:[{empId:'W',schedule:{[date]:single?'休':'早',__meta:{[date]:date===day?{overtimeReport:report}:{}}}},{empId:'P',schedule:{[day]:single?'早':'中',__meta:{}}}]}]));
 return {entry,report,contexts,cover};
}
const resolve=x=>ctx.p79ReadScopedLeaveOvertime('L',x.entry,d=>x.contexts.get(d));
(async()=>{
 for(const mode of ['one','two']){
  const x=fixture(mode),before=JSON.stringify([...x.contexts]);const result=await resolve(x);
  assert.equal(result.state,'reported',mode+' '+JSON.stringify(result));assert.equal(result.report.id,'R');assert.equal(JSON.stringify([...x.contexts]),before);
 }
 const stale=fixture();stale.contexts.get(day).schedules[0].schedule[day]='中';
 assert.equal((await resolve(stale)).state,'reported');
 for(const change of [x=>x.contexts.get(day).records[0].timeStr=day+' 11:30:00',x=>x.report.note='本人加班（非代班）',x=>x.report.note='',x=>x.report.leaveId='OTHER',x=>x.report.coverDate=prev,x=>x.report.attendanceOutId='WRONG',x=>x.report.planned=true,x=>x.cover.workerIds.reverse(),x=>x.contexts.get(day).leaveCoverAssignments.push({...x.cover,leaveId:'OTHER'}),x=>x.contexts.get(day).schedules[1].schedule[day]='晚',x=>x.report.adjustedIndependentFrom={leaveId:'L'}]){
  const x=fixture();change(x);assert.notEqual((await resolve(x)).state,'reported');
 }
 console.log('PASS general historical cover attribution, no adjacent receipt required, immutable reports and negative guards');
})().catch(e=>{console.error(e);process.exitCode=1});
