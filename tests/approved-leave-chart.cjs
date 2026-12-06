'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),api=require('../assets/port79-approved-leave-summary.js');
const employees=[{empId:'E1',jobTitle:'AQC',dept:'一',unit:'甲單位'},{empId:'E2',jobTitle:'指揮手',dept:'二',unit:'乙單位'},{empId:'E3',jobTitle:'其他',dept:'二',unit:'丙單位'}];
const row=(id,more={})=>({id,empId:'E1',status:'已核准',startDate:'2026-10-01',endDate:'2026-10-01',days:1,...more});
const leaves=[row('A'),row('A'),row('HALF',{days:.5,empId:'E2'}),row('CROSS',{startDate:'2026-09-30',endDate:'2026-10-02',days:3}),row('PENDING',{status:'待審核'}),row('CANCEL',{status:'已取消'}),row('DEL',{deleted:true}),row('OTHER',{startDate:'2026-11-01',endDate:'2026-11-01'}),row('DAILY',{empId:'E2',startDate:'2026-09-30',endDate:'2026-10-01',days:1.5,approvedDailyDays:{'2026-09-30':1,'2026-10-01':.5}})];
let report=api.aggregate({employees,leaveRecords:leaves,month:'2026-10'});a.deepEqual(report.rows,[{title:'AQC',days:3},{title:'指揮手',days:1}]);a.deepEqual([...report.unitRows].sort((x,y)=>x.unit.localeCompare(y.unit)),[{unit:'丙單位',days:0},{unit:'乙單位',days:1},{unit:'甲單位',days:3}].sort((x,y)=>x.unit.localeCompare(y.unit)));a.equal(report.issues.length,0);
report=api.aggregate({employees,month:'2026-10',leaveRecords:[row('AMB',{startDate:'2026-09-30',endDate:'2026-10-01',days:.5}),row('STALE',{updatedAt:'2026-10-01'}),row('STALE',{status:'已取消',updatedAt:'2026-10-02'}),row('CONFLICT'),row('CONFLICT',{days:.5})]});a.equal(report.rows.length,0);a.equal(report.issues.length,2,'ambiguous allocation and duplicate versions are not guessed');
a.equal(api.aggregate({employees,leaveRecords:leaves,month:'2026-09'}).rows.find(r=>r.title==='AQC').days,1);
const html=fs.readFileSync('index.html','utf8'),js=fs.readFileSync('assets/port79-reference-dashboard.js','utf8'),monthly=fs.readFileSync('assets/port79-monthly-dashboard.js','utf8');
a(html.includes('id="p79DashAttendancePages"'));
// Main commit cceb632d intentionally reordered these existing pages; preserve its approved layout.
a(html.includes('id="p79DashAttendanceChartTitle">本月各職稱核准請假天數'),'first page is approved leave by job');
for(const name of ['p79DashChartPrevious','p79DashChartNext','p79DashChartPage'])a(html.includes('id="'+name+'"'),'pagination remains in same card');
a(js.includes('function renderAttendancePage()')&&js.includes("chartPage=0")&&js.includes("chartPage=1"));
a(js.includes('function setOvertimeReport(report)')&&js.includes('function setLeaveReport(report)'));
a(js.includes('const ot=chartPage===1;')&&js.includes('本月員工職稱加班時數統計'),'second page keeps official employee overtime by title');
a(!js.includes('本月各單位核准請假天數'),'approved leave is still by job title, not unit');
a(monthly.includes("getLeaveData")&&monthly.includes('P79ApprovedLeaveSummary.aggregate'),'leave GET read is restored');
console.log('PASS approved leave aggregator; homepage first page approved job-title leave and second page employee overtime with arrows');
