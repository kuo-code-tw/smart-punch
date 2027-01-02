'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const engine=require('../attendance/v6-engine.js');
globalThis.P79AttendanceV6=engine;
const alert=require('../assets/port79-home-early-punch-alert.js');
const now=clock=>Date.parse('2026-11-10T'+clock+'+08:00');
const punch=(emp,status,clock)=>({id:emp+'-'+status+'-'+clock,empId:emp,attNo:emp==='E1'?'001':'002',
 name:emp==='E1'?'早班測試甲':'早班測試乙',status,timeStr:'2026/11/10 '+clock});
const in1=punch('E1','上班簽到','08:00:00'),out1=punch('E1','下班簽退','16:03:00');
const in2=punch('E2','上班簽到','08:00:00'),out2=punch('E2','下班簽退','16:00:00');
const worker1=()=>({empId:'E1',attNo:'001',name:'早班測試甲',group:'A組',schedule:{'2026-11-10':'早'}});
const worker2=()=>({empId:'E2',attNo:'002',name:'早班測試乙',schedule:{'2026-11-10':'早'}});
const verify=(records,clock,people=[worker1(),worker2()],leaveRecords=[])=>alert.analyze({records},{schedules:people},'2026-11',{now:now(clock),leaveData:{leaveRecords}});
let report=verify([in2,out2],'08:29:59');assert.equal(report.count,0,'no alert before start grace');
report=verify([in2,out2],'08:31:00');assert.equal(report.count,1,'missing clock-in appears after 08:30');
assert.equal(report.details[0].reason,'缺少上班卡');
assert.equal(report.details[0].name,'早班測試甲');
assert.equal(report.details[0].shift,'早');
report=verify([in2,out2],'17:01:00');assert.equal(report.count,0,'zero-punch completed day is not proven missed duty');
assert.equal(report.unknownDays,1,'zero-punch day stays unverified until calendar rest audit');
const confirmedRest={complete:true,absenceConfirmedDays:{'E1|2026-11-10':true},days:{'E1|2026-11-10':{state:'rest'}}};
report=alert.analyze({records:[in2,out2]},{schedules:[worker1(),worker2()]},'2026-11',
 {now:now('17:01:00'),leaveData:{leaveRecords:[]},restEvidence:confirmedRest});
assert.equal(report.count,0,'confirmed rest does not become a missing punch');
assert.equal(report.unknownDays,0,'confirmed rest clears the pending uncertainty');
report=alert.analyze({records:[in2,out2]},{schedules:[worker1(),worker2()]},'2026-11',
 {now:now('17:01:00'),leaveData:{leaveRecords:[]},
 restEvidence:{...confirmedRest,days:{'E1|2026-11-10':{state:'unknown'}}}});
assert.equal(report.count,0,'disputed rest not alleged missing');
assert.equal(report.unknownDays,1,'disputed rest stays unverified');
report=verify([in1,in2,out2],'16:59:59');assert.equal(report.count,0,'never flag a checkout before 17:00');
report=verify([in1,in2,out2],'17:01:00');assert.equal(report.count,1);
assert.equal(report.details[0].reason,'缺少下班卡');
assert.match(report.details[0].clockIn,/08:00:00/);
report=verify([out1,in2,out2],'17:01:00');assert.equal(report.count,1);
assert.equal(report.details[0].reason,'缺少上班卡');
report=verify([in1,out1,in2,out2],'17:01:00');assert.equal(report.count,0,'complete shift is clear');
report=verify([],'17:01:00',[worker1()]);assert.equal(report.count,0,'empty cloud feed does not accuse everyone');
assert.equal(report.unknownDays,1,'no day coverage stays uncertain');
report=verify([in2,out2],'17:01:00',[{...worker1(),schedule:{'2026-11-10':'休'}},worker2()]);
assert.equal(report.count,0,'rest day is not early duty');
report=verify([in2,out2],'17:01:00',[{...worker1(),schedule:{'2026-11-10':'早',__meta:{'2026-11-10':{approvedLeave:true}}}},worker2()]);
assert.equal(report.count,0,'approved leave suppresses false warnings');
const extended={...worker1(),schedule:{'2026-11-10':'早',__meta:{'2026-11-10':{overtime:true,overtimeEnd:'20:00'}}}};
report=verify([in1,in2,out2],'17:01:00',[extended,worker2()]);
assert.equal(report.count,0,'approved overtime extends checkout window');
report=verify([in1,in2,out2],'21:01:00',[extended,worker2()]);
assert.equal(report.count,1,'extension is reviewed after 60-min grace');
const duplicateRoster=[worker1(),{...worker1()},worker2()];
report=verify([in2,out2],'08:31:00',duplicateRoster);
assert.equal(report.count,1,'current-shift person/date deduped');
report=verify([in1,out1,in2,out2],'17:01:00',[worker1(),worker2()]);
assert.equal(report.count,0);
report=alert.analyze({records:[]},null,'2026-11',{now:now('17:01:00'),leaveData:{leaveRecords:[]}});
assert.equal(report.count,null,'unloaded roster is not a misleading zero');
const emptyData={records:[in2,out2]},rosterData={schedules:[worker1(),worker2()]};
const before=JSON.stringify([emptyData,rosterData]);
alert.analyze(emptyData,rosterData,'2026-11',{now:now('17:01:00'),leaveData:{leaveRecords:[]}});
assert.equal(JSON.stringify([emptyData,rosterData]),before,'audit never mutates source');

// The official leave feed is required; a failed read must NEVER turn into
// an apparently confirmed zero or accuse a person with approved leave.
report=alert.analyze({records:[in2,out2]},{schedules:[worker1(),worker2()]},'2026-11',{now:now('17:01:00')});
assert.equal(report.count,null,'no official leave response means unverified');
const officialLeave=(emp='E1',date='2026-11-10',days=1)=>({
 id:'L-'+emp,empId:emp,status:'已核准',startDate:date,endDate:date,approvedDays:days
});
report=verify([in2,out2],'17:01:00',[worker1(),worker2()],[officialLeave()]);
assert.equal(report.count,0,'approved full-day leave suppresses missing IN and OUT');
report=verify([in2,out2],'17:01:00',[worker1(),worker2()],[officialLeave('E1','2026-11-10',.5)]);
assert.equal(report.count,0,'partial approved leave must not be labeled plain missing punches');
assert.equal(report.unknownDays,1,'partial leave requires human review');
report=verify([in2,out2],'08:31:00',[worker1(),worker2()],[{...officialLeave(),status:'審核中'}]);
assert.equal(report.count,1,'pending leave is not the same as approved full-day leave');
report=verify([in2,out2],'08:31:00',[worker1(),worker2()],[{...officialLeave(),deleted:true}]);
assert.equal(report.count,1,'revoked/deleted leave is not an approved day off');
const midPerson={...worker1(),schedule:{'2026-11-10':'中'}};
report=verify([in2,out2],'16:29:59',[midPerson,worker2()]);
assert.equal(report.count,0,'middle shift is not late at 16:29');
report=verify([in2,out2],'16:31:00',[midPerson,worker2()]);
assert.equal(report.count,1,'middle shift missing IN after 16:30');
assert.equal(report.details[0].shift,'中');
const punchAt=(emp,type,value)=>({id:emp+'-'+type+'-'+value,empId:emp,attNo:emp==='E1'?'001':'002',
 name:emp==='E1'?'早班測試甲':'早班測試乙',status:type==='IN'?'上班簽到':'下班簽退',timeStr:value});
const midIn=punchAt('E1','IN','2026/11/10 16:04:00');
const nextDayCoverage=punchAt('E2','IN','2026/11/11 00:30:00');
report=alert.analyze({records:[midIn,nextDayCoverage]},{schedules:[midPerson]},'2026-11',
 {now:Date.parse('2026-11-11T01:01:00+08:00'),leaveData:{leaveRecords:[]}});
assert.equal(report.count,1,'middle shift missing OUT appears after next-day grace');
assert.equal(report.details[0].reason,'缺少下班卡');
const night={...worker1(),schedule:{'2026-11-10':'晚'}};
const nextTime=atTime=>Date.parse('2026-11-11T'+atTime+'+08:00');
const nightAudit=(records,clock)=>alert.analyze({records},{schedules:[night]},'2026-11',
 {now:nextTime(clock),leaveData:{leaveRecords:[]}});
report=nightAudit([nextDayCoverage],'00:29:00');
assert.equal(report.count,0,'night shift next-day 00:29 is inside check-in grace');
report=nightAudit([nextDayCoverage],'00:31:00');
assert.equal(report.count,1,'night shift missing IN is checked against next day');
assert.equal(report.details[0].shift,'晚');
assert.equal(report.details[0].date,'2026-11-10','late shift belongs to previous roster date');
const nightIn=punchAt('E1','IN','2026/11/10 23:35:00');
const nightOut=punchAt('E1','OUT','2026/11/11 07:55:00');
report=nightAudit([nightIn,nightOut,nextDayCoverage],'09:01:00');
assert.equal(report.count,0,'cross-midnight complete late shift is not missing a punch');
report=nightAudit([nightIn,nextDayCoverage],'08:59:00');
assert.equal(report.count,0,'night checkout grace lasts to 09:00');
report=nightAudit([nightIn,nextDayCoverage],'09:01:00');
assert.equal(report.count,1,'late shift absent checkout is flagged after 09:00');
assert.equal(report.details[0].reason,'缺少下班卡');
report=nightAudit([nightIn],'09:01:00');
assert.equal(report.count,0,'missing next-day official coverage is never proof of absent checkout');
assert.equal(report.unknownDays,1);
report=nightAudit([nightIn,nextDayCoverage],'09:01:00');
// Approved leave outranks any single punch and never counts as missing.
const onLeave=alert.analyze({records:[nightIn,nextDayCoverage]},{schedules:[night]},'2026-11',
 {now:nextTime('09:01:00'),leaveData:{leaveRecords:[officialLeave()]}});
assert.equal(onLeave.count,0,'approved night leave prevents a false late-shift missing OUT claim');

report=verify([in2,out2],'15:59:59');assert.equal(report.count,1);
report=verify([in2,out2],'16:00:00');assert.equal(report.count,0,'zero-punch early duty ends at 16:00');
report=verify([in2,out2],'16:01:00',[extended,worker2()]);assert.equal(report.count,0,'planned extension alone does not prolong no-punch alert');
report=nightAudit([nextDayCoverage],'07:59:59');assert.equal(report.count,1);assert.equal(report.details[0].expiresAt,nextTime('08:00:00'));
report=nightAudit([nextDayCoverage],'08:00:00');assert.equal(report.count,0);assert.equal(report.unknownDays,1,'no unverified rest write');
report=alert.analyze({records:[nextDayCoverage]},{schedules:[midPerson]},'2026-11',{now:Date.parse('2026-11-11T00:00:00+08:00'),leaveData:{leaveRecords:[]}});
assert.equal(report.count,0,'zero-punch middle duty ends at midnight');
report=alert.analyze({records:[in1,in2,out2]},{schedules:[worker1(),worker2()]},'2026-11',{now:now('17:01:00'),leaveData:{leaveRecords:[]},restEvidence:confirmedRest});
assert.equal(report.count,1,'actual single punch not hidden by conflicting rest evidence');
assert.equal(report.details[0].reason,'缺少下班卡');

const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
assert(!html.includes('依正式班表核對早班 08–16、中班 16–24、晚班次日 00–08；'));
assert(!alert.analyze({records:[in2,out2]},rosterData,'2026-11',{now:now('16:01:00'),leaveData:{leaveRecords:[]}}).reason.includes('部分日期休息狀態或跨日考勤尚未核實'));
const css=fs.readFileSync(path.join(__dirname,'../assets/port79-monthly-dashboard.css'),'utf8');
const js=fs.readFileSync(path.join(__dirname,'../assets/port79-monthly-dashboard.js'),'utf8');
assert(html.includes('id="p79DashEarlyPunchTrigger"'));
assert(html.includes('id="p79DashEarlyPunchCount"'));
assert(html.includes('id="p79DashEarlyPunchDialog"'));
assert(html.includes('assets/port79-home-early-punch-alert.js?v=20261121-punch-visible-v6'));
assert(html.includes('port79-monthly-dashboard.js?v=20261121-punch-visible-v6'), 'dashboard version assertion matches current production asset');
const block=html.slice(html.indexOf('<section class="p79d-section p79d-attendance"'),html.indexOf('<dialog id="p79DashEarlyPunchDialog"'));
const head=block.slice(0,block.indexOf('<div class="p79d-kpis">'));
const cards=block.slice(block.indexOf('<div class="p79d-kpis">'));
assert.equal((cards.match(/class="p79d-kpi(?:\s|")/g)||[]).length,5,'five existing full-size KPI cards including overtime report');
assert(cards.includes('class="p79d-kpi p79d-early-alert"'),'fourth card is ONE standalone early-punch alert');
assert(cards.includes('id="p79HomeOvertimeReport"'),'existing fifth overtime report card retained');
assert(!block.includes('p79d-kpi-combined')&&!block.includes('p79d-kpi-subcard'),'no cramped nested KPI card');
assert(head.includes('id="p79DashPendingReviewTrigger"'),'pending-review link remains in section heading');
assert(head.includes('id="p79DashAnomalies"')&&head.includes('id="p79DashReviewHint"'),'pending-review count and details retained');
assert(!cards.includes('id="p79DashPendingReviewTrigger"'),'pending review does not consume or clutter the fourth KPI');
assert(cards.includes('id="p79DashEarlyPunchTrigger"'),'early alert remains independently clickable');
assert(/#p79Dashboard \.p79d-attendance \.p79d-kpis\{[\s\S]*?repeat\(4,minmax\(0,1fr\)\)!important;/.test(css),'desktop is explicitly four columns');
assert(/#p79Dashboard \.p79d-attendance \.p79d-kpis\{[\s\S]*?overflow:visible!important;/.test(css),'desktop four-card row has no inner scrollbar');
assert(!css.includes('grid-template-columns:repeat(5,minmax(0,1fr))'),'existing desktop four-column layout retained');
assert(!css.includes('p79d-kpi-combined'),'old nested-card layout fully removed');
assert(css.includes('min-height:84px!important;height:84px!important'),'equal KPI heights, content fits');
assert(css.includes('repeat(4,minmax(190px,1fr))'),'narrow screens stay in one scrollable row');
assert(js.includes('root.P79HomeEarlyPunchAlert?.render('),'homepage renders from its official data');
assert(js.includes('P79ScheduleRestEvidence.create('),'home uses same rest audit');
assert(js.includes("requestOfficialAttendanceAudit('getAttendanceMonthRaw'"),'home verifies independent raw punches');
assert(html.includes('port79-schedule-rest-evidence.js?v=20261111-home-rest-proof-v1'),'home loads shared audit');
assert(js.includes('root.P79HomeEarlyPunchAlert?.bind(async()=>'),'card opens fresh official comparison');
assert(js.includes('requestApprovedLeave(token,attempt===0?16000:30000)'),'homepage and dialog use the official getLeaveData source');
assert(js.includes('leaveSnapshot=data'),'monthly card waits for approved leave before verification');
assert(html.includes('早／中／晚班表出勤待核明細'),'dialog covers all scheduled shifts');
new vm.Script(fs.readFileSync(path.join(__dirname,'../assets/port79-home-early-punch-alert.js'),'utf8'));
new vm.Script(js);
delete globalThis.P79AttendanceV6;
console.log('PASS 早班漏卡警示：08:30 上班、17:00 下班、加班延長、休假排除、空資料保護、重複排班、早中晚班、跨午夜、核准請假排除、既有五卡與四欄配置與唯讀核對');
