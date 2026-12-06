const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync('attendance/index.html','utf8');
function fn(name){let a=html.indexOf('function '+name+'(');assert(a>=0,name);if(html.slice(a-6,a)==='async ')a-=6;return html.slice(a,html.indexOf('\n        }',a)+10);}
const elements={exportAttendanceStart:{value:'2026-10-01'},exportAttendanceEnd:{value:'2026-10-31'},exportAttendanceMonth:{value:'2026-10'},exportCompanyFilter:{value:'ALL'},exportIncludeSchedule:{checked:false},exportPreferCache:{checked:true},filterMonthSelect:{value:'2026-09'},p79AttendanceExportProgress:{textContent:''},exportRecordsModal:{querySelector:()=>null,classList:{remove(){},add(){}}}};
const fields=[{checked:true,value:'time',getAttribute:()=> '打卡時間'},{checked:true,value:'empId',getAttribute:()=> '工號'}];
const rows=[{empId:'AP1',timeStr:'2026/09/30 23:50'},{empId:'AP1',timeStr:'2026/10/01 00:10'},{empId:'AN2',timeStr:'115/10/12 07:30'},{empId:'AN2',timeStr:'2026/11/01 00:00'},{empId:'HIDDEN',timeStr:'2026/10/12 07:31'}];
let saved,toasts=[];
const c={console,p79LoadXlsxLibrary:async()=>true,getActiveGasUrl:()=> 'https://test.invalid/',p79ReadAttendanceExportMonth:async()=>rows,p79ReadAttendanceExportScope:async(month,options={})=>({records:rows.filter(r=>{const day=c.getAttendanceDateKey(r.timeStr).replaceAll('/','-');return day.slice(0,7)===month&&(!options.start||day>=options.start)&&(!options.end||day<=options.end)}),source:rows,centerCount:rows.filter(r=>c.p79AttendanceExportMatchesMonth(r,month)).length}),p79AuditAttendanceExportPairs:()=>[],records:rows,employees:[{empId:'HIDDEN',adminRole:'admin'}],document:{getElementById:id=>elements[id],querySelector:selector=>selector==='#exportRecordsModal button[onclick="exportSelectedRecordsExcel()"]'?elements.exportRecordsModal.querySelector():null,querySelectorAll:()=>fields},requireAdminAction:()=>true,normalizeAdminRole:role=>role||'employee',getTodayAttendanceIso:()=> '2026-10-12',updateExportFieldCount(){},normalizeAttendanceStatsAttNo:v=>String(v),ensureExcelLibrary:()=>true,findEmployeeForAttendanceIdentity:()=>null,getAttendanceIdentityEmployeePool:()=>[],formatDateTime:v=>v,formatAttendanceLocationDisplay:v=>v,sysConfig:{companyName:'測試'},defaultConfig:{},showToast:(...x)=>toasts.push(x),XLSX:{utils:{aoa_to_sheet:rows=>({rows}),book_new:()=>({}),book_append_sheet:(w,s)=>w.sheet=s},writeFile:(w,name)=>saved={w,name}}};
let exportToken='test-export-session';
Object.assign(c,{setTimeout,Intl,getAttendanceEmployeeMasterToken:()=>exportToken,isCurrentViewerSuperAdmin:()=>false,isAdminLoggedIn:true,getAttendanceEmployeeLookupIndex:()=>new Map(),normalizeAdminIds:()=>[],URL,location:{href:'https://fixture.invalid/attendance/'},clearTimeout,setInterval:fn=>setInterval(fn,1),clearInterval});
c.window=c;vm.createContext(c);for(const name of ['getAttendanceDateKey','p79AttendanceExportMatchesMonth','p79ResetExportDateRange','openExportRecordsModal','closeExportRecordsModal','p79PrepareAttendanceExportRows','canCurrentAdminViewEmployee','canCurrentAdminViewDataRow','getAdminAttendanceEmployees','p79ReadOfficialRosterExport','exportSelectedRecordsExcel'])vm.runInContext(fn(name),c);
c.p79SelectAttendanceExportShifts=(source,month,start,end)=>source.filter(r=>{const day=c.getAttendanceDateKey(r.timeStr).replaceAll('/','-');return day.slice(0,7)===month&&day>=start&&day<=end;});
(async()=>{
c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved.w.sheet.rows.length,3);assert(saved.name.includes('2026-10'));assert.deepEqual(Array.from(saved.w.sheet.rows.slice(1),r=>r[1]),['AP1','AN2']);
// Verify a credential change while reading blocks file generation, without disabling the production guard.
const initialScopeReader=c.p79ReadAttendanceExportScope;
saved=null;c.p79ReadAttendanceExportScope=async(...args)=>{const data=await initialScopeReader(...args);exportToken='changed-test-session';return data;};
await c.exportSelectedRecordsExcel();assert.equal(saved,null,'changed credential must not generate workbook');assert(toasts.at(-1)[0].includes('登入、權限或篩選條件已變更'));
c.p79ReadAttendanceExportScope=initialScopeReader;exportToken='test-export-session';
for(const change of [
 ()=>{elements.exportCompanyFilter.value='AN';return()=>{elements.exportCompanyFilter.value='ALL'}},
 ()=>{elements.exportAttendanceMonth.value='2026-11';return()=>{elements.exportAttendanceMonth.value='2026-10'}},
 ()=>{elements.exportAttendanceStart.value='2026-10-02';return()=>{elements.exportAttendanceStart.value='2026-10-01'}},
 ()=>{elements.exportAttendanceEnd.value='2026-10-30';return()=>{elements.exportAttendanceEnd.value='2026-10-31'}},
 ()=>{fields[0].checked=false;return()=>{fields[0].checked=true}},
 ()=>{elements.exportPreferCache.checked=false;return()=>{elements.exportPreferCache.checked=true}},
 ()=>{elements.exportIncludeSchedule.checked=true;return()=>{elements.exportIncludeSchedule.checked=false}}
]){
 let restore;saved=null;c.p79ReadAttendanceExportScope=async(...args)=>{const result=await initialScopeReader(...args);restore=change();return result};
 await c.exportSelectedRecordsExcel();assert.equal(saved,null,'changed export selection must not produce a file');assert.match(toasts.at(-1)[0],/登入、權限或篩選條件已變更/);restore();
}
c.p79ReadAttendanceExportScope=initialScopeReader;
elements.exportCompanyFilter.value='AP';c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved.w.sheet.rows.length,2);
elements.exportAttendanceMonth.value='2026-09';elements.exportCompanyFilter.value='ALL';c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved.w.sheet.rows.length,2);assert.equal(saved.w.sheet.rows[1][0],'2026/09/30 23:50');
saved=null;elements.exportAttendanceMonth.value='';c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved,null);
elements.exportAttendanceMonth.value='2026-12';c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved,null);assert(toasts.at(-1)[0].includes('2026-12'));assert(elements.p79AttendanceExportProgress.textContent.includes('2026-12-01'));assert(elements.p79AttendanceExportProgress.textContent.includes('未產生檔案'));
c.openExportRecordsModal();assert.equal(elements.exportAttendanceMonth.value,'2026-09');elements.filterMonthSelect.value='ALL';c.openExportRecordsModal();assert.equal(elements.exportAttendanceMonth.value,'2026-10');
// Export reads exactly one authoritative endpoint with a bounded single attempt.
const reads=[],reader={Date,URL,encodeURIComponent,getActiveGasUrl:()=> 'https://test.invalid/',getAttendanceEmployeeMasterToken:()=> 'test',normalizeAttendanceRecordIdentifiers:r=>r,fetchGasJsonWithRetry:async(url,label,attempts,timeout)=>{const u=new URL(url);reads.push({action:u.searchParams.get('action'),attempts,timeout});return {ok:true,month:u.searchParams.get('month'),records:[]};}};
vm.createContext(reader);for(const name of ['p79ReadAttendanceExportSource','p79ReadAttendanceExportMonth'])vm.runInContext(fn(name),reader);
const today=new Date(),current=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0');await reader.p79ReadAttendanceExportMonth(current);assert.equal(reads.length,1);assert.equal(reads[0].action,'getAttendanceMonthRaw');assert.equal(reads[0].attempts,1);assert.equal(reads[0].timeout,60000);
reader.fetchGasJsonWithRetry=async()=>({ok:true,month:current,records:[{name:'測試',timeStr:current.replace('-','/')+'/01'}]});await assert.rejects(reader.p79ReadAttendanceExportMonth(current),/缺少時分/);reader.fetchGasJsonWithRetry=async()=>({ok:true,month:current,records:[{timeStr:current.replace('-','/')+'/01 00:00'}]});assert.equal((await reader.p79ReadAttendanceExportMonth(current)).length,1,'real midnight is retained');reader.fetchGasJsonWithRetry=async(url,label,attempts,timeout)=>{const u=new URL(url);reads.push({action:u.searchParams.get('action'),attempts,timeout});return {ok:true,month:u.searchParams.get('month'),records:[]};};
await reader.p79ReadAttendanceExportMonth('2020-09');assert.equal(reads[1].action,'getAttendanceMonthRaw');reader.fetchGasJsonWithRetry=async()=>({ok:false,error:'offline'});await assert.rejects(reader.p79ReadAttendanceExportMonth(current),/offline/);
reader.fetchGasJsonWithRetry=async()=>{const e=Error('signal is aborted without reason');e.name='AbortError';throw e;};await assert.rejects(reader.p79ReadAttendanceExportMonth(current),/60 秒.*尚未產生檔案/);
// Combined export uses the real schedule page's shared cell and workbook model,
// through the actual attendance iframe reader. Only network/DOM and XLSX I/O
// boundaries are simulated; no obsolete duplicated attendance roster builder.
elements.exportIncludeSchedule.checked=true;elements.exportAttendanceMonth.value='2026-10';elements.exportCompanyFilter.value='AP';
const people=[{empId:'AP1',attNo:'1',name:'甲',jobTitle:'ARMG',group:'A組'},
 {empId:'AN2',attNo:'2',name:'乙',jobTitle:'F/L'},
 {empId:'AP2',name:'其他組別',group:'B組'},{empId:'APX3',name:'其他公司'},
 {empId:'AP4',name:'管理員',adminRole:'admin'}];
c.employees=[...people,{empId:'HIDDEN',adminRole:'admin'}];
c.getAttendanceIdentityEmployeePool=()=>people;
c.p79RequireScheduleExport=()=>true;
let scopeExcluded=new Set(['AP2']);
c.p79OrgScope={selection:()=>({group:'A組'}),matches:row=>!scopeExcluded.has(row.empId)};
const originalScopeRead=c.p79ReadAttendanceExportScope;
c.p79ReadAttendanceExportScope=async(month,options)=>{
 if(elements.exportIncludeSchedule.checked)assert.equal(options.preferCache,false,'combined roster must use fresh official attendance');
 return originalScopeRead(month,options);
};
const scheduleHtml=fs.readFileSync('schedule/index.html','utf8');
function scheduleFn(name){
 const pattern=new RegExp('^([ \\t]*)(?:async )?function '+name+'\\(','m'),match=pattern.exec(scheduleHtml);
 assert(match,'missing shared schedule helper '+name);
 const start=match.index,end=scheduleHtml.indexOf('\n'+match[1]+'}',start);
 assert(end>start,name);return scheduleHtml.slice(start,end+match[1].length+2);
}
const month='2026-10',rosterPeople=people.map(p=>({id:p.empId,name:p.name,role:p.jobTitle||'AQC',group:p.group||'',lockType:'FIXED_LOCKED'}));
const sc={window:null,console,Date,Map,Set,Math,JSON,Array,Object,String,Number,
 employees:rosterPeople,monthlyScheduleData:{AP1:{...Object.fromEntries(Array.from({length:31},(_,i)=>[month+'-'+String(i+1).padStart(2,'0'),'早'])),'2026-10-01':'晚','2026-10-02':'休'}},
 monthlyScheduleMeta:{AP1:{'2026-10-02':{restCategory:'例',restCategoryLocked:true}}},
 p79EmployeeDateEligible:()=>true,approvedLeaveForEmployee:()=>null,p79LeaveCoverOnDay:()=>[],
 p79ScheduleRestClient:()=>({status:()=>({evidence:{complete:true,days:{}}})}),
 p79ScheduleRestBalance:()=>({ledger:[]}),p79TyphoonDates:()=>[],
 scheduleTaipeiTodayKey:()=> '2026-10-31',p79EmploymentStartDate:()=>'',p79EmploymentEndDate:()=> '',
 p79ScheduleRestLeaveDates:()=>[],getRolePriority:()=>0,getGroupPriority:()=>0};
sc.window=sc;vm.createContext(sc);
for(const file of ['port79-rest-allocation.js','port79-rest-attendance.js'])vm.runInContext(fs.readFileSync('assets/'+file,'utf8'),sc);
for(const name of ['getDaysInMonth','p79RestAutomaticExcludedDates','p79RestAutomaticPlan','p79AutomaticRestMetadata',
 'p79ScheduleDisplayContext','p79ScheduleDisplayDay','p79ScheduleHasVerifiedPunch','p79ConfirmedOvertimeReport',
 'p79ScheduleNoPunchRest','p79CoverageShift','p79SubstituteShiftLabel','p79ScheduleLeaveExportCode','scheduleLeaveTypeText',
 'p79SpecialAttendanceDecision','p79SpecialCalendarAttendanceDecision','p79ScheduleSpecialNoPunchCode','p79SpecialNightDisplayCode',
 'p79SpecialNightRosterDate','p79OvertimePeriodLabel','p79CompactOvertimeCode','p79ScheduleConfirmedOvertime',
 'p79ScheduleMixedRestPreview','p79AuditNationalPeriodLabel','p79VisibleRestKind','p79ScheduleExportCellCode',
 'p79ScheduleTyphoonHasWork','p79BuildOfficialScheduleExport'])vm.runInContext(scheduleFn(name),sc);
let rosterMode='ok',frameRemoved=0,lastAllowed=[];
const makeReport=(requestedMonth,ids)=>{
 lastAllowed=Array.from(ids);
 const model=sc.p79BuildOfficialScheduleExport(requestedMonth,sc.employees.filter(emp=>ids.includes(emp.id)),true);
 const report={month:requestedMonth,headers:model.exportHeaders,rows:model.exportRows,notes:model.exportTyphoonNotes};
 if(rosterMode==='unauthorized')report.rows.push({...report.rows[0],'工號':'AP2'});
 if(rosterMode==='duplicate')report.rows.push({...report.rows[0]});
 if(rosterMode==='bad-header')report.headers=report.headers.slice(0,-1);
 if(rosterMode==='scope-change')scopeExcluded.add('AP1');
 return report;
};
c.document.createElement=tag=>{
 assert.equal(tag,'iframe');
 const frame={setAttribute(){},remove(){frameRemoved++;}};
 frame.contentWindow={P79OfficialRosterExportReady:Promise.resolve(rosterMode==='offline'?{error:'排班讀取失敗'}:{month:rosterMode==='wrong-month'?'2026-11':month,build:ids=>makeReport(month,ids)})};
 return frame;
};
c.document.body={appendChild(frame){const url=new URL(frame.src);assert.equal(url.searchParams.get('p79RosterExport'),'1');assert.equal(url.searchParams.get('month'),month);assert.equal(frame.hidden,true);}};
c.XLSX.utils.book_new=()=>({sheets:[]});
c.XLSX.utils.book_append_sheet=(w,s,name)=>w.sheets.push({s,name});
c.XLSX.utils.json_to_sheet=(items,{header})=>({rows:[Array.from(header),...Array.from(items,row=>Array.from(header,h=>row[h]))]});
c.XLSX.utils.encode_cell=({r,c})=>r+':'+c;
c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();
assert.deepEqual(saved.w.sheets.map(s=>s.name),['考勤紀錄','2026-10職稱班表'],'only authoritative roster, no redundant daily sheet');
assert.deepEqual(lastAllowed,['AP1'],'same exact company prefix, organization scope and admin role guard apply to roster');
assert.equal(saved.w.sheets[1].s.rows.length,2);
assert.deepEqual(saved.w.sheets[1].s.rows[0].slice(0,8),['工號','姓名','職稱','組別','排班屬性','1','2','3']);
assert.deepEqual(saved.w.sheets[1].s.rows[1].slice(0,7),['AP1','甲','ARMG','A組','固定鎖定','晚','例']);
assert.equal(saved.w.sheets[1].s.rows[0].length,36,'complete 31-day schedule uses same day 1..31 layout');
assert(!saved.w.sheets.some(x=>x.name==='排班與每日考勤'));
for(const excluded of ['AN2','AP2','APX3','AP4'])assert(!JSON.stringify(saved.w).includes(excluded),'scope excluded '+excluded);
for(const mode of ['unauthorized','duplicate','bad-header','wrong-month','scope-change','offline']){
 rosterMode=mode;saved=null;const removed=frameRemoved;
 await c.exportSelectedRecordsExcel();assert.equal(saved,null,mode+' must not produce any partial workbook');
 assert.equal(frameRemoved,removed+1,'iframe cleaned on '+mode);
 scopeExcluded=new Set(['AP2']);
}
rosterMode='ok';
// Filtering attendance dates must not silently truncate the official month roster.
elements.exportAttendanceStart.value='2026-10-02';elements.exportAttendanceEnd.value='2026-10-02';
await c.exportSelectedRecordsExcel();
assert.equal(saved.w.sheets[1].s.rows[0].length,36);
assert.equal(saved.w.sheets[1].s.rows[0][5],'1');
assert(!saved.w.sheets.some(item=>item.name==='排班與每日考勤'));
saved=null;elements.exportAttendanceStart.value='2026-10-03';
await c.exportSelectedRecordsExcel();assert.equal(saved,null);assert(toasts.at(-1)[0].includes('結束日期'));
c.p79ResetExportDateRange();
// Real shift selector keeps next-month clock-out with its selected work date.
const selector={window:{P79AttendanceV6:{buildShifts:()=>[
 {accountingDateKey:'2026/10/31',clockIn:{id:'in'},clockOut:{id:'out',timeStr:'2026/11/01 07:00'}},
 {accountingDateKey:'2026/09/30',clockIn:{id:'old'}}
]}}};
vm.createContext(selector);vm.runInContext(fn('p79SelectAttendanceExportShifts'),selector);
assert.deepEqual(Array.from(selector.p79SelectAttendanceExportShifts([], '2026-10','2026-10-31','2026-10-31'),r=>r.id),['in','out']);
// Shared official model: historical role, saved cover code and approved leave
// are displayed by the same production function used on the schedule screen.
sc.employees=[{...rosterPeople[0],role:'AQC'}];
sc.monthlyScheduleData={AP1:{...Object.fromEntries(Array.from({length:31},(_,i)=>[month+'-'+String(i+1).padStart(2,'0'),'早'])),'2026-10-01':'休','2026-10-02':'早','2026-10-03':'早'}};
sc.monthlyScheduleMeta={AP1:{'2026-10-01':{restCategory:'例',restCategoryLocked:true},'2026-10-02':{overtimeReport:{id:'OT1',code:'代16-20'}}}};
sc.approvedLeaveForEmployee=(id,date)=>id==='AP1'&&date==='2026-10-03'?{leaveType:'特休假'}:null;
sc.p79ScheduleRestLeaveDates=()=>['AP1|2026-10-03'];
const before=JSON.stringify({data:sc.monthlyScheduleData,meta:sc.monthlyScheduleMeta});
let checked=sc.p79BuildOfficialScheduleExport(month,sc.employees,true).exportRows[0];
assert.deepEqual([checked['1'],checked['2'],checked['3']],['例','代16-20','年']);
assert.equal(checked['職稱'],'AQC');
assert.equal(JSON.stringify({data:sc.monthlyScheduleData,meta:sc.monthlyScheduleMeta}),before,'official roster display is read-only');
const originalAllocate=sc.p79AllocateRestMonth;
assert.throws(()=>originalAllocate({'2026-10-01':'休'},{},month),/未排班日期/,'incomplete roster must not be allocated');
// Separate, complete and unlocked fixture. Reserve the four 例 and five 休
// first, so the real allocator has a legitimate 國 quota for day 1.
delete sc.monthlyScheduleMeta.AP1['2026-10-01'];
for(const d of [4,5,6,7])sc.monthlyScheduleData.AP1[month+'-'+String(d).padStart(2,'0')]='例';
for(const d of [8,9,10,11,12]){
 const date=month+'-'+String(d).padStart(2,'0');
 sc.monthlyScheduleData.AP1[date]='休';
 sc.monthlyScheduleMeta.AP1[date]={restCategory:'休',restCategoryLocked:true};
}
const beforeAllocation=JSON.stringify({data:sc.monthlyScheduleData,meta:sc.monthlyScheduleMeta});
let allocationCalls=0;
sc.p79AllocateRestMonth=(schedule,metadata,exportMonth,...args)=>{
 allocationCalls++;assert.equal(exportMonth,month);
 return originalAllocate(schedule,metadata,exportMonth,...args);
};
checked=sc.p79BuildOfficialScheduleExport(month,sc.employees,true).exportRows[0];
assert.equal(allocationCalls,1,'real shared schedule allocator invoked once per staff');
assert.equal(checked['1'],'國','export consumes actual shared allocation result');
assert.equal(JSON.stringify({data:sc.monthlyScheduleData,meta:sc.monthlyScheduleMeta}),beforeAllocation,'export allocation does not modify official roster');
sc.p79AllocateRestMonth=originalAllocate;
// Conflicting versions are verified in attendance-export-roster-bridge-guard.cjs
// against the actual authenticated bridge before its builder is permitted.
// Verify the same schedule cloud special-day reader still uses the secure
// endpoint, rather than a duplicate attendance-side configuration.
let specialService,requestedUrl;
const specialStart=scheduleHtml.indexOf('    window.P79SpecialDaysEditor.configure({'),specialEnd=scheduleHtml.indexOf('\n    });',specialStart);
assert(specialStart>=0&&specialEnd>specialStart);
const specialCtx={window:{P79SpecialDaysEditor:{configure:service=>{specialService=service}}},
 currentPort79SsoToken:()=> 'fixture-token',GAS_URL:'https://test.invalid/',
 scheduleLockFetch:async url=>{requestedUrl=new URL(url);return{}},
 readScheduleSsoJson:async()=>({ok:true,source:'cloud',schemaVersion:1,revision:'REV',rows:[{date:'2026-10-29',kind:'typhoon'}]})};
vm.runInNewContext(scheduleHtml.slice(specialStart,specialEnd+7),specialCtx);
assert.equal((await specialService.read()).rows[0].kind,'typhoon');assert.equal(requestedUrl.searchParams.get('action'),'getScheduleSpecialDays');assert.equal(requestedUrl.searchParams.get('gcToken'),'fixture-token');
reader.fetchGasJsonWithRetry=async()=>({ok:true,month:'2026-11',schedules:[{empId:'AP1',month:'2026-10'}]});
await assert.rejects(reader.p79ReadAttendanceExportSource('getScheduleDataSecure','2026-10'),/其他月份/);
// Cached exports label their source and Taipei timestamp in the actual workbook.
elements.exportIncludeSchedule.checked=false;
c.p79ReadAttendanceExportScope=async(month,options)=>{assert.equal(options.preferCache,true,'standalone export keeps cache option');options.sources.push({action:'getAttendanceMonthRaw',month,source:'本機快取',savedAt:Date.parse('2026-10-24T08:00:00Z')});return originalScopeRead(month,options);};
c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved.w.sheets.at(-1).name,'資料來源與快取時間');assert.equal(saved.w.sheets.at(-1).s.rows[1][2],'本機快取');assert(saved.w.sheets.at(-1).s.rows[1][3].includes('16:00:00'));
elements.exportIncludeSchedule.checked=true;
saved=null;rosterMode='offline';c.p79ReadAttendanceExportScope=originalScopeRead;c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved,null,'no partially populated workbook on schedule failure');
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
console.log('PASS: generated Excel excludes other months; ROC dates, company and permission filters, empty/invalid months, default selection and script syntax');

})().catch(error=>{console.error(error);process.exitCode=1});
