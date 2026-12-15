'use strict';
// Runs the checked-in GAS batch adapter with an in-memory Sheets double.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const date='2026-12-12',next='2026-12-13',month='2026-12';
const clone=structuredClone,people=Array.from({length:9},(_,i)=>'E'+i);
const attendance=people.map(empId=>({empId,in:empId+'-IN',out:empId+'-OUT'}));
const beforeAttendance=clone(attendance);
const existing={id:'ORIGINAL',planned:false};
const assignment={leaveId:'KEEP',workers:['E0','E1'],start:'20:00',end:'24:00'};
const initial=people.map(empId=>({empId,schedule:{[date]:'晚',__meta:{[date]:{assignment:clone(assignment)}}}}));
initial[8].schedule.__meta[date].overtimeReport=existing;
let persisted=clone(initial),revision=1,writes=0,flushes=0;
const lock={hasLock:()=>true},ss={};
const version=()=>[revision,1,1,month].join(':');
const gas={
 getSpreadsheet_:()=>ss,
 gcRequireActionPermission_:(_,token)=>{assert.equal(token,'TEST');return {empId:'MANAGER'};},
 getScheduleSyncRevision_:()=>revision,getLeaveSyncRevision_:()=>1,getEmployeeAuthRevision_:()=>1,
 touchScheduleSyncRevision_:()=>++revision,
 normalizeEmpId_:v=>String(v).trim().toUpperCase(),p79DateOnly_:d=>d,
 readScheduleMonthOnly_:(_,m)=>{assert.equal(m,month);return clone(persisted);},
 PropertiesService:{getScriptProperties:()=>({setProperty(){}})},
 P79_LEAVE_DELETE_PERMIT_:Symbol(),SpreadsheetApp:{flush(){flushes++;}},
 syncSchedules_:(_,data)=>{assert.equal(data.expectedEmployeeCount,initial.length);persisted=clone(data.schedules);writes++;},
 p79GetOvertimeReportContext_:(request,group)=>{
  const schedules=gas.p79GroupValue_(group,'month',()=>gas.readScheduleMonthOnly_(ss,month));
  return {ok:true,...request,schedules:schedules.filter(r=>r.empId===request.empId),revision:version()};
 },
 // The direct planner's input/output contract. Its attendance and rule
 // verification is covered by the report tests.
 p79SaveDirectOvertimeReport_:(_,item,held,group)=>{
  assert(held.hasLock());
  const row=group.rows.find(r=>r.empId===item.empId);
  const day=row.schedule.__meta[date],previous=day.overtimeReport;
  if(previous?.id===item.id)return {ok:true,id:item.id,duplicate:true};
  if(previous)throw Error('原申報保留');
  const pair=attendance.find(a=>a.empId===item.empId);
  if(item.attendanceInId!==pair.in||item.attendanceOutId!==pair.out)throw Error('打卡不符');
  assert.equal(item.expectedRevision,version());
  group.cache.set('revision:'+month,version());
  day.overtimeReport={...item,planned:false};
  group.changed=true;
  return verified=>{
   const saved=verified.find(r=>r.empId===item.empId).schedule.__meta[date].overtimeReport;
   assert.equal(saved.id,item.id);
   return {ok:true,id:item.id,report:saved};
  };
 }
};
vm.runInNewContext(fs.readFileSync('backend/overtime-group.gs','utf8'),gas);
const item=(i,overtimeDate=date)=>({empId:people[i],date,workDate:date,overtimeDate,coverDate:date,id:'OT-'+i,
 expectedRevision:version(),attendanceInId:attendance[i].in,attendanceOutId:attendance[i].out});
const batch=otGroup=>gas.p79GroupWrite_(ss,{token:'TEST',date,otGroup},lock);
const single=batch([item(0,next)]);
const result=batch([...people.slice(1,8).map((_,i)=>item(i+1)),item(8)]);
assert.equal(single.results[0].report.overtimeDate,next);
assert.equal(result.results.filter(r=>r.ok).length,7);
assert.match(result.results[7].error,/原申報保留/);
assert.equal(batch([item(0,next)]).results[0].duplicate,true);
assert.equal(writes,2);
assert.equal(flushes,2);
const reread=gas.p79GroupRead_({token:'TEST',otGroup:JSON.stringify(people.map((id,i)=>[id,date,date,i===0?next:date,'']))});
assert.equal(reread.contexts.length,9);
for(const [i,entry] of reread.contexts.entries()){
 const roster=entry.schedules[0].schedule,meta=roster.__meta[date];
 assert.equal(roster[date],'晚');
 assert.deepEqual(meta.assignment,assignment);
 assert.equal(entry.revision,version());
 if(i===8)assert.deepEqual(meta.overtimeReport,existing);
 else{
  assert.equal(meta.overtimeReport.id,'OT-'+i);
  assert.equal(meta.overtimeReport.workDate,date);
  assert.equal(meta.overtimeReport.overtimeDate,i===0?next:date);
 }
}
assert.deepEqual(attendance,beforeAttendance);
console.log('PASS GAS batch adapter with Sheets double: one row, batch, cross-day, duplicate, persisted readback and original data');
