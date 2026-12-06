const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const engine=require('../attendance/v6-engine.js');
const html=fs.readFileSync('schedule/index.html','utf8');
const ctx={window:{P79AttendanceV6:engine},Date,Map,Set,Promise,Intl,console};
vm.createContext(ctx);
for(const file of ['assets/port79-schedule-punch-restore.js','assets/port79-rest-attendance.js','assets/port79-schedule-rest-evidence.js'])
 vm.runInContext(fs.readFileSync(file,'utf8'),ctx,{filename:file});
const people=[{id:'E1',attNo:'0011',company:'甲',group:'C'},{id:'E2',attNo:'0012',company:'乙',group:'D'}];
const date='2026-10',records=[
 {id:'E1-IN24',empId:'E1',attNo:'0011',timeStr:'2026/10/24 08:05:00',status:'上班簽到'},
 {id:'E1-OUT24',empId:'E1',attNo:'0011',timeStr:'2026/10/24 16:05:00',status:'下班簽退'},
 {id:'E1-IN25',empId:'E1',attNo:'0011',timeStr:'2026/10/25 16:06:00',status:'上班簽到'},
 {id:'E1-OUT25',empId:'E1',attNo:'0011',timeStr:'2026/10/26 00:06:00',status:'下班簽退'},
 {id:'E2-IN24',empId:'E2',attNo:'0012',timeStr:'2026/10/24 08:04:00',status:'上班簽到'}
];
const schedule=[{empId:'E1',schedule:{'2026-10-24':'休'}},{empId:'E2',schedule:{}}];
const parse=record=>Date.parse(record.timeStr.replaceAll('/','-').replace(' ','T')+'+08:00');
const client=ctx.window.P79ScheduleRestEvidence.create({
 now:()=>Date.parse('2026-10-27T18:00:00+08:00'),token:()=> 'TEST',employees:()=>people,schedules:()=>schedule,
 buildShifts:engine.buildShifts,timestamp:parse,leaveDates:()=>[],
 shiftForSession:row=>ctx.window.P79SchedulePunchRestore.shiftFromClockIn(row.clockIn,row.clockOut),
 read:async month=>({ok:true,month,records:month===date?records:[]}),update:()=>{}
});
(async()=>{
 const evidence=await client.refresh(date);
 assert.equal(evidence.complete,true);
 assert.equal(evidence.actualShifts['E1|2026-10-24'],'早','Saturday complete punch overrides stale rest');
 assert.equal(evidence.actualShifts['E1|2026-10-25'],'中','Sunday cross-midnight OUT yields Sunday work shift');
 assert.equal(evidence.actualShifts['E2|2026-10-24'],undefined,'lone punch never auto-assigns a shift');
 assert.equal(ctx.window.P79RestAttendance.state({attendanceEvidence:evidence},'E1','2026-10-24'),'worked');
 const start=html.indexOf('    function p79ScheduleNoPunchRest('),end=html.indexOf('    // On-demand full staff check',start);
 const nightStart=html.indexOf('    function p79SpecialNightDisplayCode('),nightEnd=html.indexOf('    function p79OvertimePeriodLabel(',nightStart);
 assert(start>=0&&end>start&&nightStart>=0&&nightEnd>nightStart);
 const monthlyScheduleData=Object.fromEntries(schedule.map(x=>[x.empId,x.schedule]));
 const env={monthlyScheduleData,monthlyScheduleMeta:{},window:ctx.window,approvedLeaveForEmployee:()=>null,p79EmployeeDateEligible:()=>true,p79LeaveCoverOnDay:()=>[],p79CoverageShift:()=>'',p79SubstituteShiftLabel:()=>'',p79ScheduleLeaveExportCode:()=>'',scheduleLeaveTypeText:()=>'',p79ScheduleSpecialNoPunchCode:()=>'',scheduleTaipeiTodayKey:()=> '2026-10-27'};
 const resolve=Function('env','with(env){'+html.slice(nightStart,nightEnd)+'\n'+html.slice(start,end)+';return p79ScheduleDisplayDay;}')(env);
 const view={automaticRestMeta:{},restBalance:{ledger:[]},attendanceEvidence:evidence,attendanceSnapshot:{attendanceEvidence:evidence},typhoonDays:new Set(),electionDays:new Set(),typhoonToday:'2026-10-27'};
 const before=JSON.stringify(monthlyScheduleData);
 for(const [person,day,code] of [[people[0],'2026-10-24','早'],[people[0],'2026-10-25','中'],[people[1],'2026-10-24','打卡待核']]){
   const result=resolve(person,day,view);
   assert.equal(result.visibleCode,code,person.id+' '+day);
   assert.equal(result.visibleRestKind,'','worked/pending never count as rest');
 }
 assert.equal(JSON.stringify(monthlyScheduleData),before,'original roster untouched');
 assert(!html.includes('補卡後修正排班'),'manual button removed');
 assert(!html.includes('p79RecheckCorrectedAttendance'),'manual workflow removed');
 console.log('PASS actual work shift override 10/24 and 10/25; paired night-out, pending punch guard, rest quota and automatic reconciliation');
})().catch(e=>{console.error(e);process.exitCode=1;});
