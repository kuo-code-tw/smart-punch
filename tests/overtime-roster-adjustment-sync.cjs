'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const backend=fs.readFileSync('backend/night-cover-dual-date-v108-core.gs','utf8');
const ctx={normalizeEmpId_:v=>String(v||'').trim().toUpperCase(),p79AssertOvertimeReportNotRevoked_:()=>{}};
vm.createContext(ctx);vm.runInContext(backend,ctx);
const day='2026-12-06',rule=['延','延16-20',4,6.02,'08','16','16','20','after','平日延時加班'];
const make=()=>{const original={id:'ORIGINAL',planned:true,code:rule[1],category:'延',workDate:day,overtimeDate:day,leaveId:'L1',coverDate:day};return {
 rows:[{empId:'L',schedule:{[day]:'中',__meta:{[day]:{leaveOriginalShift:'中'}}}},{empId:'W',schedule:{[day]:'中', '06':'中',__meta:{[day]:{forEmpId:'L',reportOriginalShift:'中',manualRosterShift:'中',overtimeReport:original}}}},{empId:'OTHER',schedule:{[day]:'晚'}}],
 request:{id:'ORIGINAL',replaceReportId:'ORIGINAL',empId:'W',date:day,month:day.slice(0,7),workDate:day,coverDate:day,overtimeDate:day,planned:false,forEmpId:'L',leaveHandoffId:'L1',manualReviewCoverage:true,adjustedRosterShift:{from:'中',to:'早'},attendanceInId:'I',attendanceOutId:'O'},
 attendance:{start:Date.parse(day+'T07:50:00+08:00'),end:Date.parse(day+'T20:02:00+08:00'),inId:'I',outId:'O'},
 covers:[{leaveId:'L1',leaveEmpId:'L',workerIds:['W','OTHER'],mode:'two',startDate:day,endDate:day}],
 leaves:[{id:'L1',empId:'L',status:'已核准',startDate:day,endDate:day}],rule};};
const plan=x=>ctx.p79PlanDirectReport_(x.rows,x.request,x.rule,x.attendance,x.covers,x.leaves,[]);
let x=make(),r=plan(x),m=r.rows[1].schedule.__meta[day];
assert.equal(r.rows[1].schedule[day],'早');assert.equal(r.rows[1].schedule['06'],'早');assert.equal(m.manualRosterShift,'早');assert.equal(m.reportOriginalShift,'早');assert.equal(m.overtimeOriginalShift,'早');assert.equal(m.overtimeAssignedShift,'早');
assert.equal(r.report.id,'ORIGINAL');assert.equal(r.report.planned,false);assert.equal(r.report.leaveId,'L1');assert.equal(m.forEmpId,'L');assert.equal(r.report.adjustedRosterShift.from,'中');assert.equal(r.report.adjustedRosterShift.to,'早');
assert.equal(JSON.stringify(r.rows[0]),JSON.stringify(x.rows[0]));assert.equal(JSON.stringify(r.rows[2]),JSON.stringify(x.rows[2]));assert.equal(x.rows[1].schedule[day],'中');
x.rows=r.rows;x.attendance=null;assert.equal(plan(x).duplicate,true);
x=make();delete x.request.adjustedRosterShift;assert.equal(plan(x).rows[1].schedule[day],'中','legacy manual filing must not change roster');
for(const modify of [x=>x.request.adjustedRosterShift.to='晚',x=>x.request.adjustedRosterShift.from='晚',x=>x.rows[1].schedule['06']='晚',x=>x.attendance.start=Date.parse(day+'T16:00:00+08:00'),x=>x.attendance.end-=3600000,x=>x.rows[1].schedule.__meta[day].overtimeReport.approvedBy='ADMIN',x=>x.request.manualReviewCoverage=false,x=>x.request.replaceReportId='wrong',x=>x.leaves[0].status='已取消']){x=make();modify(x);assert.throws(()=>plan(x));assert.equal(x.rows[1].schedule[day],'中');}
// Floating vessel start must preserve the original ID, actual paid interval and adjusted roster.
x=make();x.attendance.start=Date.parse(day+'T12:00:00+08:00');r=plan(x);
assert.equal(r.rows[1].schedule[day],'早');assert.equal(r.report.id,'ORIGINAL');assert.equal(r.report.actualMinutes,240);
x=make();x.attendance.start=Date.parse(day+'T10:49:00+08:00');x.attendance.end=Date.parse(day+'T19:45:00+08:00');assert.throws(()=>plan(x));
// Match the actual reported 07:34–19:45 edge case. Keep raw actual minutes,
 // while the approved declaration uses the existing 45-minute cutoff.
for(const [out,ok] of [['19:44:59',false],['19:45:00',true],['19:46:00',true]]){
 x=make();x.attendance.start=Date.parse(day+'T07:34:00+08:00');x.attendance.end=Date.parse(day+'T'+out+'+08:00');
 if(!ok){assert.throws(()=>plan(x));assert.equal(x.rows[1].schedule[day],'中');continue;}
 r=plan(x);assert.equal(r.rows[1].schedule[day],'早');assert.equal(r.report.declaredHours,4);assert.equal(r.report.id,'ORIGINAL');assert.equal(r.report.actualMinutes,out==='19:45:00'?225:226);
}
// Explicit administrator-selected adjusted shift does not use minute cutoffs.
for(const out of ['19:30:00','19:44:59','19:45:00','20:00:00']){
 x=make();x.request.manualAdjustedPeriod=true;x.attendance.start=Date.parse(day+'T07:34:00+08:00');x.attendance.end=Date.parse(day+'T'+out+'+08:00');
 r=plan(x);assert.equal(r.rows[1].schedule[day],'早');assert.equal(r.report.declaredHours,4);assert.equal(r.report.manualAdjustedPeriod,true);assert.equal(r.report.id,'ORIGINAL');assert.equal(r.report.leaveId,'L1');assert.equal(r.report.actualMinutes,Math.min(240,Math.floor((x.attendance.end-Date.parse(day+'T16:00:00+08:00'))/60000)));
}
for(const modify of [x=>delete x.request.adjustedRosterShift,x=>x.attendance.end=Date.parse(day+'T16:00:00+08:00'),x=>x.attendance.start=Date.parse(day+'T16:00:00+08:00'),x=>delete x.attendance.inId,x=>x.rows[1].schedule.__meta[day].overtimeReport.approvedBy='ADMIN']){x=make();x.request.manualAdjustedPeriod=true;modify(x);assert.throws(()=>plan(x));}
const html=fs.readFileSync('work-hours/index.html','utf8');
assert(html.includes('adjustedRosterShift={from:shift,to:target}'));assert(html.includes('result.rosterShift!==draft.adjustedRosterShift.to'));assert(html.includes("source:'adjusted-overtime-verified'"));
console.log('PASS atomic adjusted roster and original overtime, leave link, full punches, aliases, idempotence and no-write guards');

x=make();
const punches=[
 {empId:'W',id:'I',kind:'IN',epoch:x.attendance.start},
 {empId:'W',id:'O',kind:'OUT',epoch:x.attendance.end}
];
const properties=new Map();
const session={empId:'ADMIN',name:'管理員',systemPermissions:{schedule:'manage'}};
let cloudRows=x.rows,hasWriteLock=false,canManageEmployee=false,writes=0;
Object.assign(ctx,{
 SHEET_LEAVE:'leave',P79_LEAVE_DELETE_PERMIT_:{},
 gcRequireActionPermission_:()=>session,
 normalizeSystemPermissionLevel_:v=>v||'none',
 p79DateOnly_:v=>String(v||'').slice(0,10),
 p79GetEmployeeMasterCached_:()=>[{empId:'W'}],
 p79CanReadScopedEmployee_:(_actor,system)=>system==='workhours'||canManageEmployee,
 readScheduleMonthOnly_:()=>JSON.parse(JSON.stringify(cloudRows)),
 getScheduleSyncRevision_:()=> 'S',getLeaveSyncRevision_:()=> 'L',getEmployeeAuthRevision_:()=> 'A',
 scheduleReadEditLock_:()=>{throw Error('申報不應讀取班表編輯鎖');},
 PropertiesService:{getScriptProperties:()=>({setProperty:(key,value)=>properties.set(key,value)})},
 getSystemConfig_:()=>({overtimeConversionRowsV1:[x.rule]}),
 Utilities:{formatDate:()=>day},
 getAttendanceMonthData_:()=>({records:punches}),
 p79MergeAttendanceV108_:records=>records,
 attendanceCanonicalEpoch_:record=>record.epoch,
 attendanceRecordTypeCode_:record=>record.kind,
 p79ReadLeaveCoverAssignments_:()=>x.covers,readLeaveRecords_:()=>x.leaves,
 syncSchedules_:(_ss,payload)=>{writes++;cloudRows=payload.schedules;}
});
const writeLock={hasLock:()=>hasWriteLock};
const ss={getSheetByName:()=>({getLastRow:()=>2})};
const request={...x.request,category:rule[0],code:rule[1],expectedRevision:'S:L:A:2026-12'};
assert.throws(()=>ctx.p79SaveDirectOvertimeReport_(ss,request,writeLock),/正式調班權限/);
canManageEmployee=true;
assert.throws(()=>ctx.p79SaveDirectOvertimeReport_(ss,request,writeLock),/雲端寫入鎖/);
assert.equal(writes,0);
assert.equal(properties.size,0);
hasWriteLock=true;
const saved=ctx.p79SaveDirectOvertimeReport_(ss,request,writeLock);
assert.equal(writes,1);
assert.equal(saved.rosterShift,'早');
assert.equal(saved.report.id,'ORIGINAL');
assert.equal(properties.get('P79_DIRECT_OVERTIME_ROSTER_CAS_2026-12'),'1');
assert.equal(punches[0].epoch,x.attendance.start);
assert.equal(punches[1].epoch,x.attendance.end);
console.log('PASS adjusted filing uses official punches and write lock without consulting the schedule editing lock');
