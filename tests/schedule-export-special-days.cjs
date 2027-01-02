const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
function body(name){const a=html.indexOf('    function '+name+'('),b=html.indexOf('\n    }',a)+6;assert(a>=0&&b>a,'function not found: '+name);return html.slice(a,b);}
const now={value:'2026-10-24'},status={state:'rest',complete:true},shifts={
 '2026-10-22':'早','2026-10-23':'晚','2026-10-25':'晚'
};
let approved=false;
const c={
 window:null,Set,Date,
 scheduleTaipeiTodayKey:()=>now.value,
 p79TyphoonDates:()=>['2026-10-23'],
 P79SpecialOvertime:{electionDates:()=>['2026-10-25']},
 P79OfficialCalendar:{get:()=>null},
 p79ScheduleRestClient:()=>({status:()=>({evidence:{complete:status.complete,days:{}}})}),
 P79RestAttendance:{state:()=>status.state,verifiedNoWork:()=>status.complete&&status.state==='rest'&&status.finished!==false},
 p79EmployeeDateEligible:()=>true,
 approvedLeaveForEmployee:()=>approved?{type:'特休假'}:null,
 scheduleLeaveTypeText:()=> '特休假',
 p79ScheduleLeaveExportCode:value=>value==='特休假'?'年':String(value||''),
 monthlyScheduleData:{E:shifts},
 monthlyScheduleMeta:{E:{}},
 p79AutomaticRestMetadata:()=>c.monthlyScheduleMeta.E,
 p79CoverageShift:()=>'',
 p79LeaveCoverOnDay:()=>[],
 p79ScheduleHasVerifiedPunch:()=>false,
 p79ScheduleRestBalance:()=>({ledger:[]}),
 p79SubstituteShiftLabel:(id,date)=>c.monthlyScheduleMeta.E[date]?.overtimeReport?.code||(/^颱\\d/.test(shifts[date]||'')?shifts[date]:''),
};
c.window=c;vm.createContext(c);
vm.runInContext(fs.readFileSync('assets/port79-normal-shift-audit.js','utf8'),c);
vm.runInContext(require('./schedule-display-fixture.js')(html),c);
for(const name of ['p79ConfirmedOvertimeReport','p79OvertimePeriodLabel','p79CompactOvertimeCode','p79ScheduleConfirmedOvertime','p79ScheduleSpecialNoPunchCode','p79ScheduleNoPunchRest','p79VisibleRestKind','p79ScheduleExportDay','p79ScheduleExportCellCode','p79ScheduleDisplayContext','p79ScheduleDisplayDay'])vm.runInContext(body(name),c);
const emp={id:'E',name:'測試'};
assert.equal(c.p79ScheduleExportDay(emp,'2026-10-23'),'颱','without IN/OUT, typhoon day must export 颱');
assert.equal(c.p79ScheduleExportDay(emp,'2026-10-22'),'打卡待核','ordinary no-punch completed shift is an attendance exception');
status.state='missing';
assert.equal(c.p79ScheduleExportDay(emp,'2026-10-23'),'打卡待核','a single-sided punch is pending; not a confirmed night shift or typhoon rest');
status.state='worked';
assert.equal(c.p79ScheduleExportDay(emp,'2026-10-23'),'晚','actual attendance retains shift');
shifts['2026-10-23']='颱08-11';
assert.equal(c.p79ScheduleExportDay(emp,'2026-10-23'),'颱08-11','recorded typhoon overtime code must survive export');
shifts['2026-10-23']='晚';status.state='rest';
approved=true;
assert.equal(c.p79ScheduleExportDay(emp,'2026-10-23'),'年','approved leave keeps its code');
approved=false;status.complete=false;
assert.equal(c.p79ScheduleExportDay(emp,'2026-10-23'),'晚','incomplete attendance evidence shows the original scheduled night shift provisionally; never invent rest or a missing punch');
status.complete=true;status.state='rest';status.finished=false;
assert.equal(c.p79ScheduleExportDay(emp,'2026-10-25'),'晚','future absence must not be labeled election');
now.value='2026-10-26';status.finished=true;
assert.equal(c.p79ScheduleExportDay(emp,'2026-10-25'),'打卡待核','election-day absence cannot invent election attendance');
assert(html.includes("let shownShift=p79SpecialNightDisplayCode(typhoonScheduledRest?'颱':specialNoPunch||approvedLeaveCode||"),'web and export use one shared resolver');
assert(html.includes('return p79ScheduleDisplayDay(emp,dayStr,context).visibleCode;'));
assert(html.includes('const selected=p79ScheduleDisplayDay(emp,dayStr,displayContext);'));
assert(html.includes('row[String(d)]=p79ScheduleExportCellCode(selected,showOvertime)'),'actual export uses shared resolver and display conversion');
console.log('PASS: typhoon and election no-punch export, partial/full punches, approved leave, overtime code, evidence guard and web parity');

for(const state of ['rest','open','worked','missing']){
 status.state=state;
 for(const prefix of ['颱','選']){
  c.monthlyScheduleMeta.E['2026-10-23']={overtimeReport:{id:'SAVED-'+prefix,code:prefix+'24-08',category:'國'}};
  const selected=c.p79ScheduleDisplayDay(emp,'2026-10-23');
  if(state==='rest'){assert.equal(selected.unworkedOvertime,true);assert.equal(c.monthlyScheduleMeta.E['2026-10-23'].overtimeReport.id,'SAVED-'+prefix);}
  else {assert.equal(selected.visibleCode,prefix+'24-08');assert.equal(c.p79ScheduleExportCellCode(selected,true),prefix==='選'?'晚':'颱24-08');}
  assert.equal(c.p79ScheduleSpecialNoPunchCode('E','2026-10-23','晚',null),'');
 }
 c.monthlyScheduleMeta.E={};shifts['2026-10-23']='颱24-01';
 assert.equal(c.p79ScheduleExportDay(emp,'2026-10-23'),state==='missing'?'打卡待核':'颱24-01',
   'single-sided punch stays pending; valid special overtime stays visible otherwise');
 shifts['2026-10-23']='晚';
}
console.log('PASS saved overnight reports override stale no-punch evidence across all attendance states');
