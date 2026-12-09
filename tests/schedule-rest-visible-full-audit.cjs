const fs=require('fs'),vm=require('vm'),a=require('node:assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
const extract=n=>{
 const i=html.indexOf('    function '+n+'('),j=html.indexOf('\n    }',i);
 a(i>=0&&j>i,'missing '+n);return html.slice(i,j+6);
};
const month='2026-10',day=d=>month+'-'+String(d).padStart(2,'0');
const restDays=[1,2,7,8,13,15,19,21,27,28,30];
const classes={例:[2,13,19,27],休:[1,8,15,21,30],國:[7,28]};
const employees=Array.from({length:83},(_,i)=>({id:'E'+i,name:'測試員工'+i,company:'合成公司'+(1+(i&1)),department:'合成單位'+(1+((i>>1)&1)),group:'合成組別'+(1+((i>>2)&1))}));
const monthlyScheduleData={},monthlyScheduleMeta={};
for(const e of employees){
 monthlyScheduleData[e.id]=Object.fromEntries(Array.from({length:31},(_,i)=>[day(i+1),restDays.includes(i+1)?'休':'早']));
 monthlyScheduleMeta[e.id]=Object.fromEntries(Object.entries(classes).flatMap(([kind,days])=>days.map(n=>[day(n),{restCategory:kind,restAllocationSource:'auto-v1'}])));
}
const initial=JSON.stringify(monthlyScheduleMeta);
const c={window:null,Map,Set,Array,Number,Object,Date,Math,JSON,String,console,
 employees,monthlyScheduleData,monthlyScheduleMeta,activeCompanyFilter:'合成公司1',activeGroupFilter:'合成組別1',activeRoleTab:'合成單位1',
 p79RestQuota:()=>({days:31,counts:{例:4,休:5,國:2}}),
 p79AllocateRestMonth:(roster,meta)=>({meta,quota:{例:4,休:5,國:2},unresolved:[]}),
 p79EmploymentStartDate:()=>'',p79EmployeeDateEligible:()=>true,approvedLeaveRecordsOnDate:d=>d===day(27)?[{empId:'E0'}]:[],
 approvedLeaveForEmployee:(id,d)=>id==='E0'&&d===day(27)?{leaveType:'颱風假'}:null,
 p79LeaveCoverOnDay:()=>[],p79ScheduleRestBalance:()=>({ledger:[]}),
 p79ScheduleRestClient:()=>({status:()=>({evidence:{complete:false,days:{}}})}),
 p79TyphoonDates:()=>[],scheduleTaipeiTodayKey:()=>day(25),
 p79ScheduleNoPunchRest:()=>false,p79CoverageShift:()=>'',p79SubstituteShiftLabel:(id,date)=>/^[例休國]\d/.test(String(monthlyScheduleData[id]?.[date]||''))?monthlyScheduleData[id][date]:'',p79ScheduleSpecialNoPunchCode:()=> '',
 p79ScheduleLeaveExportCode:x=>x==='颱風假'?'颱':'',scheduleLeaveTypeText:x=>x.leaveType||''};
c.window=c;c.P79RestAttendance={state:()=> 'unknown'};
c.P79SpecialOvertime={electionDates:()=>[]};
vm.createContext(c);
const {displayDependencies,quotaDependencies}=require('./helpers/schedule-functions.cjs');
vm.runInContext(displayDependencies(html)+'\n'+quotaDependencies(fs.readFileSync('assets/port79-rest-allocation.js','utf8')),c);
for(const n of ['p79ScheduleEmploymentDate','p79EmploymentEndDate','p79ScheduleRestLeaveDates','p79ScheduleSpecialSummaryColumns','p79ScheduleElectionSummaryDates','p79ScheduleHasVerifiedPunch','p79VisibleRestKind','p79ScheduleDisplayContext','p79ScheduleDisplayDay','p79VisibleRestDayAudit','p79DailyRestCount','p79RestAutomaticExcludedDates','p79RestAutomaticPlan','p79RestQuotaAuditSnapshot','p79ScheduleRestCountCells'])vm.runInContext(extract(n),c);
let raw=c.p79DailyRestCount(employees[0],month,monthlyScheduleMeta.E0);
a.equal(raw.counts.例,3,'daily counter must follow the displayed typhoon-leave override, not four hidden markers');
let visible=c.p79VisibleRestDayAudit(employees[0],month,monthlyScheduleMeta.E0);
a.equal(visible.例.length,3,'approved typhoon covers one of four assigned examples');
a.deepEqual([...visible.例].map(d=>d.slice(-2)),['02','13','19']);
const result=c.p79RestQuotaAuditSnapshot(month);
a.equal(result.totals.checked,83,'must audit all 83 staff not just selected role');
a.equal(result.totals.unresolved,1);
a.equal(result.totals.needsUpdate,1);
a.equal(result.totals.complete,82);
a(result.findings.some(line=>line.includes('測試員工0')&&line.includes('例3天(02、13、19)')&&line.includes('例少1天')),'audit must explain whose example was hidden, dates and shortage');
a.equal(JSON.stringify(monthlyScheduleMeta),initial,'audit must be read-only');
// Reproduce one visible quota shortfall in each company/unit/group combination.
const originalLeaveRecords=c.approvedLeaveRecordsOnDate;
const originalApprovedLeave=c.approvedLeaveForEmployee;
const crossScopePeople=employees.slice(0,8);
const affectedIds=new Set(crossScopePeople.map(emp=>emp.id));
c.approvedLeaveRecordsOnDate=d=>d===day(27)?crossScopePeople.map(emp=>({empId:emp.id})):[];
c.approvedLeaveForEmployee=(id,d)=>affectedIds.has(id)&&d===day(27)?{leaveType:'颱風假'}:null;
const beforeAudit=JSON.stringify({employees,monthlyScheduleData,monthlyScheduleMeta});
const crossScope=c.p79RestQuotaAuditSnapshot(month);
a.equal(new Set(crossScopePeople.map(e=>[e.company,e.department,e.group].join('|'))).size,8);
a.deepEqual({...crossScope.totals},{checked:83,complete:75,needsUpdate:8,unresolved:8,blocked:0});
a.equal(crossScope.findings.length,8);
for(const emp of crossScopePeople){
 a(crossScope.findings.some(line=>line.startsWith(emp.name+'：')&&line.includes('例少1天')),emp.name+' must be found outside the selected filters too');
}
a.equal(JSON.stringify({employees,monthlyScheduleData,monthlyScheduleMeta}),beforeAudit,'cross-scope audit is read-only');
c.approvedLeaveRecordsOnDate=originalLeaveRecords;
c.approvedLeaveForEmployee=originalApprovedLeave;
// Regression: 宋文豪 had 國16-24 plus another visible 國, but old code showed 1/0.
// The same omission affected timed 例 and 休, including verified working shifts.
const first=monthlyScheduleData.E0;
first[day(1)]='國16-24';first[day(8)]='休08-16';first[day(13)]='例08-16';first[day(28)]='早';
let selected=c.p79VisibleRestDayAudit(employees[0],month,monthlyScheduleMeta.E0);
a.deepEqual([...selected.國].map(d=>d.slice(-2)),['01','07'],'a timed 國 plus ordinary 國 must both count');
a(selected.休.includes(day(8)),'timed 休 must count');
a(selected.例.includes(day(13)),'timed 例 must count');
let totals=c.p79DailyRestCount(employees[0],month,monthlyScheduleMeta.E0);
for(const kind of ['例','休','國'])a.equal(totals.counts[kind],selected[kind].length,'full-month '+kind+' must equal selected cells');
c.scheduleEscapeHtml=x=>String(x||'');
let cells=c.p79ScheduleRestCountCells(employees[0],month,monthlyScheduleMeta.E0,[],[],selected);
a.match(cells,/<span>2\/0<\/span>/,'國 should show 2/0, not 1/0');
const normalRest=selected.休.length;
cells=c.p79ScheduleRestCountCells(employees[0],month,monthlyScheduleMeta.E0,[day(8)],[],selected);
a(cells.includes('<span>'+(normalRest-1)+'/'),'a 颱 day must not count again as 休');
// Verify actual clock-in evidence cannot hide a timed visible holiday label.
c.p79ScheduleRestClient=()=>({status:()=>({evidence:{complete:true,actualShifts:{['E0|'+day(1)]:'中'},days:{}}})});
c.P79RestAttendance.state=(_snapshot,id,date)=>id==='E0'&&date===day(1)?'worked':'unknown';
selected=c.p79VisibleRestDayAudit(employees[0],month,monthlyScheduleMeta.E0);
a(selected.國.includes(day(1)),'paired attendance does not erase the selected 國16-24');
console.log('PASS all 83 people + timed 例/休/國, verified attendance, typhoon dedupe, month-wide category parity');
