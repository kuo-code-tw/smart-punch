'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
function extract(name){
 const a=html.indexOf('    function '+name+'('),b=html.indexOf('\n    }',a);
 assert(a>=0&&b>a,'missing '+name);return html.slice(a,b+6);
}
const d='2026-12-13',p='2026-12-12',ms=x=>Date.parse(x+'+08:00');
const leaveRecords=[
 {id:'L',empId:'L',status:'已核准',leaveType:'事假',startDate:p,endDate:p},
 {id:'X',empId:'X',status:'已核准',leaveType:'事假',startTime:d+' 10:00:00',endTime:d+' 12:00:00'},
 {id:'M',empId:'M',status:'已核准',leaveType:'特休假',startDate:'2026-11-30',endDate:'2026-11-30'},
 {id:'P',empId:'P',status:'待審核',startDate:p,endDate:p},
 {id:'U',empId:'U',status:'已核准',startDate:p,endDate:p}
];
const monthlyScheduleData={L:{[p]:'事',[d]:'早'},E:{[d]:'早'},H:{[p]:'中',[d]:'休'},M:{'2026-11-30':'晚'},P:{[p]:'晚'},U:{[p]:'事'},X:{[d]:'早'}};
const early={id:'E1',category:'延',code:'延04-16',position:'before',planned:false,workDate:d,overtimeDate:p,overtimeStart:'04',overtimeEnd:'08'};
const night={id:'H1',category:'延',code:'延16-04',position:'after',normalEnd:'24',workDate:p,overtimeDate:p,overtimeStart:'24',overtimeEnd:'04'};
const monthlyScheduleMeta={L:{[p]:{leaveOriginalShift:'晚'}},E:{[d]:{overtimeReport:early,overtimeReports:[early]}},H:{[p]:{overtimeReport:night}}};
const c={leaveRecords,monthlyScheduleData,monthlyScheduleMeta};
vm.createContext(c);
for(const name of ['normalizeScheduleDate','p79SpecialNightDisplayCode','p79OvertimePeriodLabel','p79SchedulePhysicalSource','p79SchedulePhysicalLeaveDetails','p79SchedulePhysicalDayDetails'])vm.runInContext(extract(name),c);
const evidence={complete:true,calendarPairedDetails:{
 ['E|'+d]:[{startEpoch:ms(d+'T03:50:00'),endEpoch:ms(d+'T16:03:00')}],
 ['H|'+d]:[{startEpoch:ms(p+'T15:50:00'),endEpoch:ms(d+'T04:02:00')}],
 ['X|'+d]:[{startEpoch:ms(d+'T08:00:00'),endEpoch:ms(d+'T11:00:00')}]
}};
const before=JSON.stringify({leaveRecords,monthlyScheduleData,monthlyScheduleMeta});
const view=(id,date=d,shift='休',ev=evidence)=>c.p79SchedulePhysicalDayDetails(id,date,shift,ev,c.p79SchedulePhysicalSource(id));
assert.equal(view('L').leaves[0].label,'跨日請假 00:00–08:00');
assert.equal(view('L').leaves[0].credit,p);
assert.equal(view('L',p).leaves.length,0,'night leave is physically next morning');
assert.equal(view('E',d,'早').normal,'正常班 08–16（原排）');
assert.equal(view('E').punches[0],'03:50–16:03');
assert.equal(view('E').overtime.length,1,'same report ID never duplicates its physical segment');
assert.equal(view('E').overtime[0].label,'延時加班 04–08');
assert.equal(view('E').overtime[0].credit,p);
assert.equal(view('E').overtime[0].creditOnly,true,'next-day physical audit survives while visible code belongs only to credit day');
assert.equal(view('H').overtime[0].creditOnly,false,'other physical overtime is not suppressed');
assert.equal(view('E').overtime.filter(o=>!o.creditOnly||o.credit===d).length,0,'next day normal cell has no repeated overtime label');
assert.equal(view('E',d,'早').punches.length,1,'physical workday punches remain available');
assert(html.includes('physical.overtime.filter(o=>o.creditOnly&&o.credit!==dayStr)'));
assert(html.includes('const visibleCode=String(creditOnlyDisplay?creditedOvertime:'));
assert(html.includes('earlyExtensionWithRegularShift:earlyExtensionWithRegularShift&&!creditOnlyDisplay'));
assert(html.includes("const shiftVal=normalAbsence?'打卡待核':noPunchRest?")&&html.includes('workDays++;'),'attendance count remains separate from display label');
assert.equal(view('H').overtime[0].label,'延時加班 00–04');
assert.equal(view('H',p).overtime.length,0);
assert.equal(view('X').leaves[0].label,'請假 10:00–12:00');
assert.equal(view('X').leaves[0].conflict,true);
assert.equal(view('M','2026-12-01').leaves[0].label,'跨日請假 00:00–08:00');
assert.equal(view('P').leaves.length,0);
assert.equal(view('U').leaves.length,0,'unknown roster must not invent hours');
assert.equal(view('E',d,'早',{complete:false}).punches.length,0);
assert.equal(JSON.stringify({leaveRecords,monthlyScheduleData,monthlyScheduleMeta}),before,'all original records immutable');
monthlyScheduleMeta.H[p].overtimeRevocations=[{reportId:'H1',confirmed:true}];
assert.equal(view('H').overtime.length,0);
assert(html.includes('const physicalSource=p79SchedulePhysicalSource(emp.id)'));
assert(html.includes('const physicalSource=p79SchedulePhysicalSource(displayEmp.id)'));
assert(html.includes('if(showOvertime)for(const o of physical.overtime)'));
console.log('PASS physical-date leave, normal shift, paired attendance, overtime credit, cross-month, unknown roster, conflict, duplicate and cancellation');
