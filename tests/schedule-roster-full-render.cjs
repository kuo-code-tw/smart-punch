const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
const start=html.indexOf('    function renderRoleScheduleView()');
const end=html.indexOf('\n    function p79SetScheduleSaving(',start);
assert(start>=0&&end>start,'real monthly roster renderer must be present');
const source=html.slice(start,end);
assert(!/\btyphoonNoPunch\b|\btyphoonProvisional\b/.test(source),'obsolete tooltip variables must never return');
const day=n=>'2026-10-'+String(n).padStart(2,'0');
const month=Object.fromEntries(Array.from({length:31},(_,i)=>[day(i+1),'早']));
const allocatedDates=[2,13,19,27];
allocatedDates.forEach(n=>month[day(n)]='休');
month[day(23)]='晚';month[day(25)]='早';month[day(1)]='休';
const meta=Object.fromEntries(allocatedDates.map(n=>[day(n),{restCategory:'例',restAllocationSource:'auto-v1'}]));
const main={innerHTML:'',firstElementChild:null};
const picker={value:'2026-10'};
const window={
 scrollY:0,scrollTo(){},
 P79OfficialCalendar:{get:()=>null},
 P79SpecialOvertime:{electionDates:()=>['2026-10-25']},
 P79RestAttendance:{state:()=> 'rest'}
};
const c={
 window,Date,Set,Math,String,Object,Array,Number,performance:{now:()=>0},p79ScheduleRenderMetrics:{renders:0,lastMs:0,maxMs:0,slowRenders:0},p79ScheduleLastRenderError:'',p79SpecialWorkTimes:{typhoon:{},election:{}},p79SpecialAttendanceDecision:()=>({label:'',parts:[]}),p79ScheduleRestLeaveDates:()=>[],p79RestElectionQuotaExcluded:()=>false,p79DirectAttendanceTimestamp:()=>NaN,p79SpecialDayLate:()=>false,
 document:{getElementById:id=>id==='app-main-container'?main:id==='month-picker'?picker:null},
 activeRoleTab:'ARMG',activeGroupFilter:'ALL',
 employees:[{id:'E',name:'測試員工',role:'ARMG',group:'A組',lockType:'ROTATION'}],
 monthlyScheduleData:{E:month},
 monthlyScheduleMeta:{E:{}},leaveCoverAssignments:[],leaveRecords:[],NATIONAL_HOLIDAYS:{},
 p79DisposeRosterScroll(){},scheduleEscapeHtml:v=>String(v??''),p79ScheduleHasOfficialData:()=>true,currentScheduleMonthKey:()=> '2026-10',
 p79ScheduleRestClient:()=>({status:()=>({evidence:{complete:true,days:{}}})}),
 p79UpdateTyphoonDayButton(){},getDaysInMonth:()=>31,
 scheduleMonthBounds:()=>['2026-10-01','2026-10-31'],updateScheduleDateRangeSummary(){},
 p79TyphoonDates:()=>['2026-10-23','2026-10-01'],scheduleTaipeiTodayKey:()=> '2026-10-31',
 scheduleEmployeeEligibleForMonth:()=>true,getGroupPriority:()=>0,getRolePriority:()=>0,compareScheduleEmployeeOrder:()=>0,
 isScheduleRoleRosterCollapsed:()=>false,applyScheduleAccessUi(){},sortedScheduleGroups:()=>['A組'],
 p79ScheduleGroupStyle:()=>'',p79AutomaticRestMetadata:()=>meta,
 p79ScheduleRestBalance:()=>({ledger:[]}),p79EmployeeDateEligible:()=>true,
 approvedLeaveForEmployee:(_,d)=>d===day(27)?{leaveType:'颱風假'}:null,p79ScheduleNoPunchRest:()=>false,p79CoverageShift:()=>'',p79SubstituteShiftLabel:()=>'',getSubstituteRecommendation:()=>'',p79ScheduleLeaveExportCode:x=>x==='颱風假'?'颱':'',scheduleLeaveTypeText:x=>x.leaveType||'',p79LeaveCoverBadge:()=>'',p79LeaveCoverOnDay:()=>[],
 p79ScheduleSpecialNoPunchCode:(id,date)=>date==='2026-10-23'?'颱':date==='2026-10-25'?'選':'',
 p79ScheduleTyphoonHasWork:()=>false,
 p79RestQuota:()=>({counts:{例:4,休:5,國:2},days:31}),
 p79DailyRestCount:()=>({counts:{例:4,休:0,國:0},dates:{例:['02','13','19','27'],休:[],國:[]}}),
 canManageSchedule:()=>false,p79OvertimePeriodLabel:()=>'',scheduleCanEditNow:()=>false,
 p79RefreshRoleTabColors(){},p79ConnectRosterScroll(){},
 p79ScheduleLeavePolicy:{ready:false,types:[],token:'SESSION',empId:'E'},
 p79ScheduleLeaveActorId:()=> 'E',
 p79ScheduleCanSelectLeave:()=>c.managerCanEdit===true,
 isScheduleSuperAdmin:()=>c.superAdmin===true,
 currentPort79SsoToken:()=> 'SESSION'
};
vm.createContext(c);
function extract(name){
 const a=html.indexOf('    function '+name+'('),b=html.indexOf('\n    }',a);
 assert(a>=0&&b>a,name+' missing');return html.slice(a,b+6);
}
for(const name of ['normalizeScheduleDate','p79SchedulePhysicalSource','p79SchedulePhysicalLeaveDetails','p79SchedulePhysicalDayDetails','p79ScheduleHasVerifiedPunch','p79VisibleRestKind','p79SpecialNightDisplayCode','p79AuditNationalPeriodLabel','p79ScheduleSpecialSummaryColumns','p79ScheduleElectionSummaryDates','p79CompactScheduleStatusLabels','p79ShortScheduleDayTitle','p79ScheduleDisplayDay','p79ScheduleRestCountCells'])vm.runInContext(extract(name),c);
vm.runInContext(source,c);
c.renderRoleScheduleView();
assert(main.innerHTML.includes('測試員工'),'a populated roster must render, not just its header');
assert(main.innerHTML.includes('data-display-shift="颱"'),'typhoon no-punch cell must render');
assert(main.innerHTML.includes('data-display-shift="選"'),'election no-punch cell must render');
assert(main.innerHTML.includes('颱風日｜無出勤'),'typhoon tooltip should not raise ReferenceError');
assert(main.innerHTML.includes('選舉日｜無出勤'),'election tooltip should not raise ReferenceError');
assert(main.innerHTML.includes('<span>3/1</span>'),'visible 3 例 must show 3/1 even if metadata claims 4');
assert(main.innerHTML.includes('data-rest-date="2026-10-01" data-rest-visible="" data-typhoon-count="off"'),'an originally scheduled 休 still counts as a typhoon event');
assert(main.innerHTML.includes('data-display-shift="颱" data-rest-date="2026-10-01"'),'scheduled rest on a typhoon day displays 颱');
assert(main.innerHTML.includes('>3</span>'),'special-day summary shows only a number');
assert.equal((main.innerHTML.match(/data-rest-visible="例"/g)||[]).length,3);
assert(main.innerHTML.includes('data-rest-date="2026-10-27" data-rest-visible=""'),'approved typhoon leave hides the fourth example');

// Each manager receives their own authorized subset from HR.
// A normal administrator with roster manage rights may use selected leave kinds.
c.activeRoleTab='ARMG';c.activeGroupFilter='ALL';
c.managerCanEdit=false;c.p79ScheduleLeavePolicy={ready:true,types:['年','事','病','公','喪'],token:'SESSION',empId:'E'};
c.renderRoleScheduleView();
for(const type of ['年','事','病','公','喪'])assert(!main.innerHTML.includes('<option value="'+type+'"'),'employee or viewer cannot select '+type);
c.managerCanEdit=true;c.p79ScheduleLeavePolicy={ready:true,types:['年','病'],token:'SESSION',empId:'E'};
c.renderRoleScheduleView();
for(const type of ['年','病'])assert(main.innerHTML.includes('<option value="'+type+'"'),'authorized administrator can select '+type);
for(const type of ['事','公','喪'])assert(!main.innerHTML.includes('<option value="'+type+'"'),'unchecked leave denied '+type);
c.p79ScheduleLeavePolicy={ready:true,types:['年','病'],token:'SESSION',empId:'OTHER'};
c.renderRoleScheduleView();
for(const type of ['年','病'])assert(!main.innerHTML.includes('<option value="'+type+'"'),'another manager permissions never inherited');
c.p79ScheduleLeavePolicy={ready:false,types:['年','事','病','公','喪'],token:'SESSION',empId:'E'};
c.renderRoleScheduleView();
for(const type of ['年','事','病','公','喪'])assert(!main.innerHTML.includes('<option value="'+type+'"'),'unverified HR config fails closed '+type);
console.log('PASS admin HR leave permissions: admin grants only checked types; employee/other account/unverified denied');
console.log('PASS 31-day full roster: allocated 4 例, one approved typhoon overlay gives exactly 3 visible 例 and counter 3/1; full special day tooltips');

// Empty groups still need their transfer selector. Its candidates must include
// people already assigned elsewhere, not only currently unassigned personnel.
c.employees=[
 {id:'E',name:'甲',role:'ARMG',group:'A組'},
 {id:'C',name:'乙',role:'AQC',group:'C組'},
 {id:'U',name:'丙',role:'ARMG',group:'不分組'},
 {id:'LEFT',name:'離職',role:'ARMG',group:'A組',employmentStatus:'resigned'}
];
c.scheduleEmployeeEligibleForMonth=e=>e.employmentStatus!=='resigned';
c.sortedScheduleGroups=()=>['A組','B組','C組','不分組','不輪班'];
for(const target of ['B組','不分組','不輪班']){
 c.activeGroupFilter=target;c.renderRoleScheduleView();
 const select=main.innerHTML.split('id="quick-select-'+target+'"')[1]?.split('</select>')[0];
 assert(select,'transfer selector remains available for '+target);
 assert(select.includes('value="E"'),'already assigned A-group worker is selectable');
 assert(select.includes('value="C"'),'C-group worker remains selectable with their role');
 assert(!select.includes('value="LEFT"'),'inactive worker is not an operational transfer candidate');
 assert.equal(select.includes('value="U"'),target!=='不分組','current target-group members are excluded');
 assert(select.includes('ARMG｜A組'),'candidate label shows current role and group');
}
console.log('PASS transfer lists: empty groups, already assigned staff, all eligible roles, explicit ungrouping and inactive exclusion');
