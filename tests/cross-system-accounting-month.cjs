'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const v6=require('../attendance/v6-engine.js');
const plain=x=>JSON.parse(JSON.stringify(x));
function fn(html,name){
 const m=new RegExp('^([ \\t]*)(?:async )?function '+name+'\\(','m').exec(html);
 assert(m,'missing actual production function: '+name);
 const e=html.indexOf('\n'+m[1]+'}',m.index);
 assert(e>m.index,name);return html.slice(m.index,e+m[1].length+2);
}
function load(c,html,names){for(const name of names)vm.runInContext(fn(html,name),c,{filename:name});}
const attendance=fs.readFileSync('attendance/index.html','utf8'),work=fs.readFileSync('work-hours/index.html','utf8'),schedule=fs.readFileSync('schedule/index.html','utf8');
const employees=[
 {empId:'APQA001',attNo:'9001',name:'測試員工甲',company:'AP',dept:'QA-A',group:'A組',jobTitle:'ARMG'},
 {empId:'ANQA002',attNo:'9002',name:'測試員工乙',company:'AN',dept:'QA-B',group:'B組',jobTitle:'AQC'},
 {empId:'APQA003',attNo:'9003',name:'測試員工丙',company:'AP',dept:'QA-A',group:'C組',jobTitle:'F/L'}];
const raw=(id,e,status,time)=>({id:'QA-'+id,empId:e.empId,attNo:e.attNo,name:e.name,dept:e.dept,status:status==='IN'?'上班簽到':'下班簽退',timeStr:time});
const pair=(prefix,e,a,b,linked=false)=>{
 const i=raw(prefix+'-I',e,'IN',a),o=raw(prefix+'-O',e,'OUT',b);
 if(linked){i.v5PairTargetId=o.id;o.v5PairTargetId=i.id;}
 return [i,o];
};
const [A,B,C]=employees;
const records=[...pair('N',A,'2026/11/01 00:00:17','2026/11/01 07:51:23'),
 ...pair('D',B,'2026/10/31 07:40:11','2026/10/31 15:51:29'),
 raw('SINGLE',C,'IN','2026/11/01 07:31:19')];
const inputBefore=JSON.stringify({records,employees});
const now=Date.parse('2026-11-03T00:00:00+08:00');
function base(){const c={window:null,console,Date,Map,Set,WeakMap,Math,JSON,Array,Object,String,Number,employees:structuredClone(employees)};c.window=c;c.P79AttendanceV6=v6;vm.createContext(c);return c;}
const a=base();a.p79AttendanceEmployeeLookupCache=new WeakMap();
load(a,attendance,['getAttendanceDateKey','getAttendanceEmployeeLookupIndex','p79AttendanceDisplayPairingRecords','attendanceRowAccountingMonthKey','p79AttendanceSessionWorkDate','p79SelectAttendanceExportShifts','normalizeRecordFilterDate','attendanceRowDateIso','shiftAttendanceMonthKey','p79AttendanceAvailableMonths','updateAttendanceMonthOptionsFromCloud']);
a.getAttendanceTimestamp=r=>Date.parse(String(r?.timeStr||'').replaceAll('/','-').replace(' ','T')+'+08:00');
load(a,attendance,['p79AttendanceRowAssessment']);
const w=base();
load(w,work,['getAttendanceDateKey','p79WorkhoursDisplayPairingRows','p79WorkhoursAssessAttendanceRow','p79WorkhoursListAttendanceShifts','p79WorkhoursFilterAttendanceRows','attendanceRowAccountingMonthKey','p79AttendanceSessionWorkDate','normalizeRecordFilterDate','attendanceRowDateIso','getAttendanceTimestamp','p79WorkhoursAvailableMonths','getAttendanceRecordFilterRows']);
w.records=records;
const values={filterMonthSelect:{value:'2026-10'},recordDateFilter:{value:''},recordDateEndFilter:{value:''},recordStatusFilter:{value:'ALL'}};
w.document={getElementById:id=>values[id]};
// Data/authorization boundary only; exercise actual pairing, assessment and filtering.
w.canCurrentAdminViewDataRow=r=>r.empId!==B.empId;
const ar=v6.buildShifts(a.p79AttendanceDisplayPairingRecords(records,employees));
a.canCurrentAdminViewDataRow=r=>r.empId!==B.empId;
assert.deepEqual(plain(a.p79AttendanceAvailableMonths('2026-12',[],records.slice(0,2))),['ALL','2026-12','2026-11','2026-10'],'attendance month selector includes prior accounting month without physical October punches');
assert.deepEqual(plain(a.p79AttendanceAvailableMonths('2026-12',['2026-09'],records.slice(0,2))),['ALL','2026-12','2026-11','2026-10','2026-09'],'cloud list retains accounting month');
assert.deepEqual(plain(a.p79AttendanceAvailableMonths('2026-12',[],[records[0]])),['ALL','2026-12','2026-11'],'unpaired card must not invent prior accounting month');
assert.deepEqual(plain(a.p79AttendanceAvailableMonths('2026-12',[],records.slice(2,4))),['ALL','2026-12'],'out-of-scope cards cannot add month choices');
a.records=records.slice(0,2);
const monthSelect={value:'2026-10',dataset:{p79MonthInitialized:'1'},innerHTML:''};
a.document={getElementById:id=>id==='filterMonthSelect'?monthSelect:null};
a.getRequestedAttendanceCloudMonth=()=> '2026-10';
a.renderAttendanceMonthTabs=(months,selected)=>{assert(months.includes('2026-10'));assert.equal(selected,'2026-10');};
a.updateAttendanceMonthOptionsFromCloud(['2026-11']);
assert.equal(monthSelect.value,'2026-10');assert(monthSelect.innerHTML.includes('value="2026-10"'));
// A partial cloud response while browsing a historical month must not remove
// the current calendar month, even without any locally loaded current punches.
const calendarNow=new Date();
const calendarMonth=`${calendarNow.getFullYear()}-${String(calendarNow.getMonth()+1).padStart(2,'0')}`;
const historicalMonth=calendarMonth==='2024-01'?'2023-01':'2024-01';
const otherMonth=calendarMonth==='2024-02'?'2023-02':'2024-02';
a.records=[];
monthSelect.value=historicalMonth;
a.getRequestedAttendanceCloudMonth=()=>historicalMonth;
a.renderAttendanceMonthTabs=(months,selected)=>{
 assert(months.includes(calendarMonth),'actual calendar month remains selectable after a partial historical cloud refresh');
 assert(months.includes(historicalMonth),'selected request month is retained');
 assert(months.includes(otherMonth),'cloud month remains selectable');
 assert.equal(selected,historicalMonth);
};
a.updateAttendanceMonthOptionsFromCloud([otherMonth]);
assert.equal(monthSelect.value,historicalMonth);
assert(monthSelect.innerHTML.includes('value="'+calendarMonth+'"'));
 // Exercise the actual local redraw immediately following the cloud response.
 // A valid selected historical month can contain zero records.
const monthTabs={innerHTML:''};
a.document={getElementById:id=>id==='filterMonthSelect'?monthSelect:id==='attendanceMonthTabs'?monthTabs:null};
a.repairAttendanceNamesInMemory=()=>({changed:0,unresolved:0});
a.getAdminVisibleEmployees=()=>[];
a.updateRecordEmployeeFilterOptions=()=>{};
a.updateLiveEmpOptions=()=>{};
load(a,attendance,['initDropdowns','renderAttendanceMonthTabs']);
a.initDropdowns();
assert.equal(monthSelect.value,historicalMonth,'local redraw after empty historical response must retain selected month');
assert(monthSelect.innerHTML.includes('value="'+historicalMonth+'"'));
assert(monthSelect.innerHTML.includes('value="'+calendarMonth+'"'));
assert(monthTabs.innerHTML.includes("selectAttendanceMonth('"+historicalMonth+"')"),'selected month tab remains available');
monthSelect.value='ALL';
a.initDropdowns();
assert.equal(monthSelect.value,'ALL','explicit all-month selection is retained');
monthSelect.value=historicalMonth;
monthSelect.dataset={};
a.initDropdowns();
assert.equal(monthSelect.value,calendarMonth,'uninitialized selector starts at current calendar month');

const wr=w.p79WorkhoursListAttendanceShifts(records);
const night=ar.find(r=>r.empId===A.empId),whNight=wr.find(r=>r.empId===A.empId);
assert.equal(night.accountingDateKey,'2026-10-31');assert.equal(night.actualDateKey,'2026-11-01');
assert.equal(night.clockIn.timeStr,'2026/11/01 00:00:17');assert.equal(night.clockOut.timeStr,'2026/11/01 07:51:23');
assert.equal(a.attendanceRowAccountingMonthKey(night),'2026-10');
assert.equal(w.attendanceRowAccountingMonthKey(whNight),'2026-10','work-hours must use accounting month, not physical IN month');
assert.deepEqual(plain(w.p79WorkhoursAvailableMonths([whNight],'2026-12',records.slice(0,2))),['ALL','2026-12','2026-11','2026-10'],'when only November physical cards exist, October accounting month must be selectable');
assert.deepEqual(plain(w.p79WorkhoursAvailableMonths([],'2026-12',[])),['ALL','2026-12'],'empty dataset must retain current month');
assert.deepEqual(plain(w.p79WorkhoursAvailableMonths([whNight,whNight],'2026-10',records.slice(0,2))),['ALL','2026-11','2026-10'],'accounting month choices are deduplicated');
assert.equal(a.attendanceRowDateIso(night),w.attendanceRowDateIso(whNight));
assert.deepEqual(plain(w.getAttendanceRecordFilterRows()).map(r=>r.empId),[A.empId],'October includes prior-workday night and excludes out-of-scope worker');
const scopedRows=w.p79WorkhoursListAttendanceShifts(records.filter(w.canCurrentAdminViewDataRow));
assert.deepEqual(plain(w.getAttendanceRecordFilterRows(scopedRows)),plain(w.getAttendanceRecordFilterRows()),'dropdown reuse must preserve scoped filtering without repeating pairing');
values.filterMonthSelect.value='2026-11';
assert.deepEqual(plain(w.getAttendanceRecordFilterRows()).map(r=>r.empId),[C.empId],'November must not duplicate October night');
values.recordDateFilter.value='2026-10-31';values.recordDateEndFilter.value='2026-10-31';
assert.deepEqual(plain(w.getAttendanceRecordFilterRows()).map(r=>r.empId),[A.empId],'date and month scope use same workday');
assert.equal(a.p79SelectAttendanceExportShifts([], '2026-10',undefined,undefined,[night]).length,2);
assert.equal(a.p79SelectAttendanceExportShifts([], '2026-11',undefined,undefined,[night]).length,0);
assert.equal(wr.find(r=>r.empId===C.empId).accountingDateKey,'2026-11-01','unpaired card stays on physical day');
assert.equal((w.getAttendanceTimestamp(whNight.clockOut)-w.getAttendanceTimestamp(whNight.clockIn))/60000,471.1);
for(const yearBoundary of [['2027/01/01 00:00:17','2027/01/01 07:51:23','2026-12'],['2026/11/01 05:35:12','2026/11/01 08:00:00','2026-11']]){
 const [i,o,month]=yearBoundary;const row=v6.buildShifts(pair('BOUND',A,i,o))[0];
 assert.equal(a.attendanceRowAccountingMonthKey(row),month);assert.equal(w.attendanceRowAccountingMonthKey(row),month);
}
const overlapRaw=[...pair('U1',A,'2026/10/01 23:40:00','2026/10/02 01:00:00',true),...pair('U2',A,'2026/10/01 23:36:00','2026/10/02 02:00:00',true)];
const overlaps=v6.buildShifts(overlapRaw);
assert.equal(overlaps.length,2);assert(overlaps.every(r=>r.overlapIssue===true));
for(const row of overlaps){
 assert.equal(a.p79AttendanceRowAssessment(row,now).status,'同人班次重疊待核');
 assert.equal(w.p79WorkhoursAssessAttendanceRow(row,now).attendanceStatus,'同人班次重疊待核');
 assert.equal(w.p79WorkhoursAssessAttendanceRow(row,now).attendanceAssessment,'ABNORMAL');
}
assert.equal(w.p79WorkhoursFilterAttendanceRows(overlaps.map(r=>w.p79WorkhoursAssessAttendanceRow(r,now)),'NORMAL').length,0);
assert.equal(w.p79WorkhoursAssessAttendanceRow({...night,pairingIssue:true},now).attendanceStatus,'班次配對異常');
const conflict={...records[0],id:'QA-CONFLICT',attNo:B.attNo};
assert(a.p79AttendanceDisplayPairingRecords([conflict],employees)[0].__p79PairIdentity);
assert(w.p79WorkhoursDisplayPairingRows([conflict],employees)[0].__p79PairIdentity);
assert.equal(JSON.stringify({records,employees}),inputBefore,'attendance and workhours do not mutate raw records or employee master');
console.log('PASS cross-page attendance/work-hours: actual source month/date filters, cross-year, 08:00 cutoff, second precision, identity conflict, unresolved overlap and scope');

// Execute actual schedule day resolver and workbook builder with one common
// evidence snapshot derived from the real V6 engine. No fake display labels.
const sc=base();
sc.employees=employees.map(e=>({...e,id:e.empId,role:e.jobTitle,lockType:'FIXED_LOCKED'}));
sc.monthlyScheduleData=Object.fromEntries(employees.map(e=>[e.empId,Object.fromEntries(Array.from({length:31},(_,i)=>['2026-10-'+String(i+1).padStart(2,'0'),'早']))]));
sc.monthlyScheduleData[A.empId]['2026-10-31']='休';
sc.monthlyScheduleData[B.empId]['2026-10-31']='晚';
sc.monthlyScheduleMeta=Object.fromEntries(employees.map(e=>[e.empId,{}]));
Object.assign(sc,{p79EmployeeDateEligible:()=>true,approvedLeaveForEmployee:()=>null,p79LeaveCoverOnDay:()=>[],p79ScheduleRestBalance:()=>({ledger:[]}),p79TyphoonDates:()=>[],scheduleTaipeiTodayKey:()=> '2026-11-03',p79EmploymentStartDate:()=>'',p79EmploymentEndDate:()=>'',p79ScheduleRestLeaveDates:()=>[],getRolePriority:()=>0,getGroupPriority:()=>0});
for(const file of ['port79-rest-allocation.js','port79-rest-attendance.js','port79-schedule-punch-restore.js'])vm.runInContext(fs.readFileSync('assets/'+file,'utf8'),sc,{filename:file});
const epoch=r=>r?Date.parse(r.timeStr.replaceAll('/','-').replace(' ','T')+'+08:00'):null;
const evidence=sc.P79RestAttendance.build({complete:true,month:'2026-10',now,schedules:Object.entries(sc.monthlyScheduleData).map(([empId,schedule])=>({empId,schedule})),sessions:ar.map(r=>({empId:r.empId,start:epoch(r.clockIn),end:epoch(r.clockOut),workDate:r.accountingDateKey}))});
evidence.actualShifts={};evidence.actualWorkedMinutes={};
for(const row of ar.filter(r=>r.clockIn&&r.clockOut&&!r.overlapIssue&&!r.pairingIssue&&!r.timePrecisionIssue)){
 const key=row.empId+'|'+row.accountingDateKey;
 const shift=sc.P79SchedulePunchRestore.displayShiftFromClockIn(row.clockIn,row.clockOut);
 if(shift)evidence.actualShifts[key]=shift.shift;
 evidence.actualWorkedMinutes[key]=(epoch(row.clockOut)-epoch(row.clockIn))/60000;
}
sc.p79ScheduleRestClient=()=>({status:()=>({evidence})});
load(sc,schedule,['getDaysInMonth','p79RestAutomaticExcludedDates','p79RestAutomaticPlan','p79AutomaticRestMetadata','p79ScheduleDisplayContext','p79ScheduleDisplayDay','p79ScheduleHasVerifiedPunch','p79ConfirmedOvertimeReport','p79ScheduleNoPunchRest','p79CoverageShift','p79SubstituteShiftLabel','p79ScheduleLeaveExportCode','scheduleLeaveTypeText','p79SpecialAttendanceDecision','p79SpecialCalendarAttendanceDecision','p79ScheduleSpecialNoPunchCode','p79SpecialNightDisplayCode','p79SpecialNightRosterDate','p79OvertimePeriodLabel','p79CompactOvertimeCode','p79ScheduleConfirmedOvertime','p79ScheduleMixedRestPreview','p79AuditNationalPeriodLabel','p79VisibleRestKind','p79ScheduleExportCellCode','p79ScheduleTyphoonHasWork','p79BuildOfficialScheduleExport']);
const rosterBefore=JSON.stringify({data:sc.monthlyScheduleData,meta:sc.monthlyScheduleMeta});
const m='2026-10',d='2026-10-31',personA=sc.employees[0],personB=sc.employees[1];
const displayA=sc.p79ScheduleDisplayDay(personA,d),displayB=sc.p79ScheduleDisplayDay(personB,d);
assert.equal(displayA.verifiedRestAttendance,true,'paired holiday attendance identified without changing saved rest');
assert.equal(displayA.visibleCode,'晚');assert.equal(displayA.visibleRestKind,'');
assert.equal(displayB.visibleCode,'早');assert.equal(displayB.attendanceRosterConflict,true);
const report=sc.p79BuildOfficialScheduleExport(m,[personA,personB],true);
assert.equal(report.exportHeaders.length,36);assert.equal(report.exportRows.length,2);
for(const [emp,cell]of [[personA,displayA],[personB,displayB]])assert.equal(report.exportRows.find(r=>r['工號']===emp.id)['31'],cell.visibleCode);
const pending={...evidence,complete:false,days:{},actualShifts:{}};
const context=sc.p79ScheduleDisplayContext(personB,m);context.attendanceEvidence=pending;context.attendanceSnapshot={attendanceEvidence:pending};
assert.equal(sc.p79ScheduleDisplayDay(personB,d,context).visibleCode,'晚','loading does not invent attendance or rest');
assert.equal(JSON.stringify({data:sc.monthlyScheduleData,meta:sc.monthlyScheduleMeta}),rosterBefore,'shared display and export are read-only');
console.log('PASS cross-page schedule: real V6 evidence, rest attendance, actual shift priority, month grid/export parity, loading and preserved original roster');
