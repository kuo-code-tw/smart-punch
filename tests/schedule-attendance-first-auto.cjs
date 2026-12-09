const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const engine=require('../attendance/v6-engine.js');
const html=fs.readFileSync('schedule/index.html','utf8');
const {productionFunction,displayDependencies,quotaDependencies}=require('./helpers/schedule-functions.cjs');
const ctx={window:{P79AttendanceV6:engine},Date,Map,Set,Promise,Intl,console};
vm.createContext(ctx);
for(const file of ['assets/port79-schedule-punch-restore.js','assets/port79-rest-attendance.js','assets/port79-schedule-rest-evidence.js'])
 vm.runInContext(fs.readFileSync(file,'utf8'),ctx,{filename:file});
const people=[
 {id:'E1',attNo:'0011',company:'甲',unit:'北',group:'C'},
 {id:'E2',attNo:'0012',company:'乙',unit:'南',group:'D'},
 {id:'E3',attNo:'0013',company:'乙',unit:'北',group:'C'}
];
const date='2026-10',records=[
 {id:'E1-IN24',empId:'E1',attNo:'0011',timeStr:'2026/10/24 08:05:00',status:'上班簽到'},
 {id:'E1-OUT24',empId:'E1',attNo:'0011',timeStr:'2026/10/24 16:05:00',status:'下班簽退'},
 {id:'E1-IN25',empId:'E1',attNo:'0011',timeStr:'2026/10/25 16:06:00',status:'上班簽到'},
 {id:'E1-OUT25',empId:'E1',attNo:'0011',timeStr:'2026/10/26 00:06:00',status:'下班簽退'},
 {id:'E2-IN24',empId:'E2',attNo:'0012',timeStr:'2026/10/24 08:04:00',status:'上班簽到'},
 {id:'E3-IN24',empId:'E3',attNo:'0013',timeStr:'2026/10/24 11:05:00',status:'上班簽到'},
 {id:'E3-OUT24',empId:'E3',attNo:'0013',timeStr:'2026/10/24 12:05:00',status:'下班簽退'}
];
const schedule=[{empId:'E1',schedule:{'2026-10-24':'休','2026-10-25':'休'}},{empId:'E2',schedule:{'2026-10-24':'休'}},{empId:'E3',schedule:{'2026-10-24':'待排班'}}];
const original=JSON.stringify(schedule);
let cloud=[],reads=0;const updates=[];
const parse=record=>Date.parse(record.timeStr.replaceAll('/','-').replace(' ','T')+'+08:00');
const client=ctx.window.P79ScheduleRestEvidence.create({
 now:()=>Date.parse('2026-10-27T18:00:00+08:00'),token:()=> 'TEST',employees:()=>people,schedules:()=>schedule,
 buildShifts:engine.buildShifts,timestamp:parse,leaveDates:()=>[],
 shiftForSession:row=>ctx.window.P79SchedulePunchRestore.shiftFromClockIn(row.clockIn,row.clockOut),
 read:async month=>{reads++;return {ok:true,month,records:month===date?cloud:[]};},update:(month,state)=>updates.push({month,pending:state.pending})
});
(async()=>{
 const before=await client.refresh(date);
 assert.equal(before.actualShifts['E1|2026-10-24'],undefined);
 const previousReads=reads;
 cloud=records;
 let listener,tick,refresh;
 Object.assign(ctx,{currentPort79SsoToken:()=> 'TEST',currentScheduleMonthKey:()=>date,employees:people,
  setTimeout:fn=>{tick=fn;return 1;},clearTimeout(){},
  p79ScheduleRestClient:()=>({refreshAfterWrite:month=>{refresh=client.refreshAfterWrite(month);}})});
 ctx.window.addEventListener=(event,fn)=>{if(event==='storage')listener=fn;};
 const hook=html.slice(html.indexOf('      let attendanceWriteRefreshTimer=null;'),html.indexOf("      window.addEventListener('focus',refreshChangedOvertime)"));
 vm.runInContext(hook,ctx);
 const core=fs.readFileSync('assets/port79-attendance-core.js','utf8');
 ctx.p79ClearMatchingLegacyEdit=()=>{};ctx.payloadRecordId=payload=>payload.record.id;
 ctx.localStorage={setItem:(key,newValue)=>listener({key,newValue})};
 vm.runInContext(productionFunction(core,'p79NotifyAttendanceWrite'),ctx);
 ctx.p79NotifyAttendanceWrite({action:'addRecord',record:records[0]});
 assert.equal(reads,previousReads,'notification coalesces before any network request');
 tick();
 const evidence=await refresh;
 assert(reads>previousReads,'confirmed notice forces a new official read even while cached evidence is fresh');
 assert.equal(updates.at(-1).month,date);
 assert.equal(updates.at(-1).pending,false);
 assert.equal(evidence.complete,true);
 assert.equal(evidence.actualShifts['E1|2026-10-24'],'早','Saturday complete punch overrides stale rest');
 assert.equal(evidence.actualShifts['E1|2026-10-25'],'中','Sunday cross-midnight OUT yields Sunday work shift');
 assert.equal(evidence.actualShifts['E2|2026-10-24'],undefined,'lone punch never auto-assigns a shift');
 assert.equal(ctx.window.P79RestAttendance.state({attendanceEvidence:evidence},'E1','2026-10-24'),'worked');
 Object.assign(ctx,{
  monthlyScheduleData:Object.fromEntries(schedule.map(row=>[row.empId,row.schedule])),monthlyScheduleMeta:{},
  p79EmployeeDateEligible:()=>true,scheduleTaipeiTodayKey:()=> '2026-10-27',
  p79RestQuota:()=>({days:31,counts:{國:2}}),approvedLeaveForEmployee:()=>null,
  p79LeaveCoverOnDay:()=>[],p79CoverageShift:()=>'',p79SubstituteShiftLabel:()=>'',
  p79ScheduleNoPunchRest:()=>false,p79ScheduleLeaveExportCode:()=>'',p79ScheduleSpecialNoPunchCode:()=>'',
  p79ScheduleDisplayContext:()=>({automaticRestMeta:{},restBalance:{ledger:[]},
   attendanceEvidence:evidence,attendanceSnapshot:{attendanceEvidence:evidence},
   typhoonDays:new Set(),electionDays:new Set(),typhoonToday:'2026-10-27'})
 });
 const names=['p79ScheduleHasVerifiedPunch','p79VisibleRestKind','p79ScheduleDisplayDay',
  'p79ShortScheduleDayTitle','p79VisibleRestDayAudit','p79DailyRestCount'];
 vm.runInContext(displayDependencies(html)+'\n'+quotaDependencies(fs.readFileSync('assets/port79-rest-allocation.js','utf8'))+'\n'+
   names.map(name=>productionFunction(html,name)).join('\n'),ctx);
 const day='2026-10-24',results=people.map(emp=>ctx.p79ScheduleDisplayDay(emp,day));
 assert.equal(results[0].visibleCode,'早');
 assert.equal(results[0].shiftSource,'已配對正式考勤推定');
 assert.match(ctx.p79ShortScheduleDayTitle(results[0]),/休假日有出勤/);
 assert.equal(results[1].visibleCode,'打卡待核');
 assert.equal(results[1].actualShift,'','a single punch cannot assign a shift');
 assert.equal(results[2].visibleCode,'已出勤','verified short attendance shows worked without guessing a shift');
 for(const emp of people)assert(!ctx.p79DailyRestCount(emp,date).dates.休.includes('24'),'a worked or pending day must not count as rest');
 assert.equal(evidence.auditSummary.employees,3);
 assert.equal(evidence.auditSummary.workedDays,3);
 assert.equal(evidence.auditSummary.restDayWorked,2);
 assert.equal(evidence.auditSummary.missingDays,1);
 assert.equal(JSON.stringify(schedule),original,'display and counts never overwrite the stored roster');
 assert(html.includes('allowUnmarked:true'),'legacy incorrect roster fixed automatically, not by manual button');
 assert(!html.includes('補卡後修正排班'),'manual button removed');
 assert(!html.includes('p79RecheckCorrectedAttendance'),'manual workflow removed');
 console.log('PASS actual work shift override 10/24 and 10/25; paired night-out, pending punch guard, rest quota and automatic reconciliation');
})().catch(e=>{console.error(e);process.exitCode=1;});
