'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
const start=html.indexOf('    function p79CompactOvertimeCode('),end=html.indexOf('    function p79LeaveCoverBadge(',start);
const meta={e:{'2026-11-08':{overtimeReport:{id:'saved',category:'延',code:'延04-16',overtimeStart:'04',overtimeEnd:'08',overtimeDate:'2026-11-07',workDate:'2026-11-08',declaredHours:4}}}};
const cover={kind:'worker',data:{mode:'two',workerIds:['other','e'],leaveEmpId:'leave'}};
const c={monthlyScheduleMeta:meta,monthlyScheduleData:{e:{'2026-11-07':'早','2026-11-08':'早'},leave:{'2026-11-07':'晚'}},p79LeaveCoverOnDay:()=>[cover]};
vm.createContext(c);vm.runInContext(html.slice(start,end),c);
const before=JSON.stringify(c.monthlyScheduleMeta);
assert.equal(c.p79SubstituteShiftLabel('e','2026-11-07'),'延04-08');
assert.equal(c.p79SubstituteShiftLabel('e','2026-11-08'),'');
assert.equal(c.monthlyScheduleData.e['2026-11-08'],'早');
assert.equal(JSON.stringify(c.monthlyScheduleMeta),before,'display must not move saved record');
meta.e['2026-11-08'].overtimeRevocations=[{reportId:'saved',confirmed:true}];
assert.equal(c.p79SubstituteShiftLabel('e','2026-11-07'),'','revoked report cannot return through cover fallback');
delete meta.e['2026-11-08'];
assert.equal(c.p79SubstituteShiftLabel('e','2026-11-07'),'','cover-only must not invent 代12-16');
meta.e['2026-11-07']={overtimeReport:{id:'cancelled',code:'代12-16'},overtimeExcluded:true};
assert.equal(c.p79SubstituteShiftLabel('e','2026-11-07'),'','excluded report stays excluded with active cover');
meta.e={'2026-12-01':{overtimeReport:{id:'month-edge',category:'延',code:'延04-16',overtimeStart:'04',overtimeEnd:'08',overtimeDate:'2026-11-30'}}};
assert.equal(c.p79SubstituteShiftLabel('e','2026-11-30'),'延04-08');
console.log('PASS accounting-date display, unchanged normal roster, no synthetic cover overtime, cancellation and adjacent-date metadata');

// Short special-day night shifts use their original roster date, not the
// next-day statutory accounting date. Neither duration nor source moves.
for(const code of ['選24-06','選24-08','颱24-04','選00-06','選24-07:30']){
 const report={id:'short-night',category:'國',code,workDate:'2026-11-27',overtimeDate:'2026-11-28',overtimeStart:'24',overtimeEnd:code.split('-')[1]};
 meta.e={'2026-11-27':{overtimeReport:report}};
 const before=JSON.stringify(meta);
 assert.equal(c.p79SpecialNightRosterDate(report,'2026-11-27'),'2026-11-27');
 assert.equal(c.p79SubstituteShiftLabel('e','2026-11-27'),c.p79OvertimePeriodLabel(report));
 assert.equal(c.p79SubstituteShiftLabel('e','2026-11-28'),'');
 assert.equal(JSON.stringify(meta),before,'do not change accounting date, period or source data');
}
for(const code of ['選24-00','選24-09','選08-16','延24-06']){
 assert.equal(c.p79SpecialNightRosterDate({code,workDate:'2026-11-27',overtimeDate:'2026-11-28'},'2026-11-27'),'');
}
assert.equal(c.p79SpecialNightRosterDate({code:'選24-06',workDate:'2026-11-28',overtimeDate:'2026-11-28'},'2026-11-27'),'');
console.log('PASS shortened special-day overnight reports retain roster date and accounting date separately');
