const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync('attendance/index.html','utf8');
function fn(name){let a=html.indexOf('function '+name+'(');assert(a>=0,name);if(html.slice(a-6,a)==='async ')a-=6;return html.slice(a,html.indexOf('\n        }',a)+10);}
const elements={exportAttendanceStart:{value:'2026-10-01'},exportAttendanceEnd:{value:'2026-10-31'},exportAttendanceMonth:{value:'2026-10'},exportCompanyFilter:{value:'ALL'},filterMonthSelect:{value:'2026-09'},p79AttendanceExportProgress:{textContent:''},exportRecordsModal:{querySelector:()=>null,classList:{remove(){},add(){}}}};
const fields=[{checked:true,value:'time',getAttribute:()=> '打卡時間'},{checked:true,value:'empId',getAttribute:()=> '工號'}];
const rows=[{empId:'AP1',timeStr:'2026/09/30 23:50'},{empId:'AP1',timeStr:'2026/10/01 00:10'},{empId:'AN2',timeStr:'115/10/12 07:30'},{empId:'AN2',timeStr:'2026/11/01 00:00'},{empId:'HIDDEN',timeStr:'2026/10/12 07:31'}];
let saved,toasts=[];
const c={console,setTimeout,clearTimeout,setInterval,clearInterval,URL,location:{href:'https://test.invalid/attendance/'},getAttendanceEmployeeMasterToken:()=> 'token',isCurrentViewerSuperAdmin:()=>true,isAdminLoggedIn:true,normalizeAdminIds:()=>[],getAttendanceEmployeeLookupIndex:()=>new Map(),p79LoadManualStatus:async()=>({ready:true,rows:new Map()}),p79TimingPrepare:async()=>{},p79StatusKey:()=>'',p79StatusAssessment:()=>({status:'正常'}),getAdminAttendanceEmployees:()=>[],canCurrentAdminViewEmployee:()=>true,P79StatusXlsx:{write:(xlsx,w,name)=>xlsx.writeFile(w,name)},p79LoadXlsxLibrary:async()=>true,getActiveGasUrl:()=> 'https://test.invalid/',p79ReadAttendanceExportMonth:async()=>rows,p79ReadAttendanceExportScope:async(month,options)=>{const records=rows.filter(r=>c.p79AttendanceExportMatchesMonth(r,month));return {records,source:rows,shifts:[],centerCount:records.length}},p79AuditAttendanceExportPairs:()=>[],records:rows,employees:[],document:{getElementById:id=>elements[id],querySelectorAll:()=>fields,querySelector:()=>null},requireAdminAction:()=>true,canCurrentAdminViewDataRow:r=>r.empId!=='HIDDEN',getTodayAttendanceIso:()=> '2026-10-12',updateExportFieldCount(){},normalizeAttendanceStatsAttNo:v=>String(v),ensureExcelLibrary:()=>true,findEmployeeForAttendanceIdentity:()=>null,getAttendanceIdentityEmployeePool:()=>[],formatDateTime:v=>v,formatAttendanceLocationDisplay:v=>v,sysConfig:{companyName:'測試'},defaultConfig:{},showToast:(...x)=>toasts.push(x),XLSX:{utils:{aoa_to_sheet:rows=>({rows}),book_new:()=>({}),book_append_sheet:(w,s)=>w.sheet=s},writeFile:(w,name)=>saved={w,name}}};
c.window=c;vm.createContext(c);for(const name of ['getAttendanceDateKey','p79AttendanceExportMatchesMonth','p79ResetExportDateRange','openExportRecordsModal','closeExportRecordsModal','p79PrepareAttendanceExportRows','exportSelectedRecordsExcel'])vm.runInContext(fn(name),c);
c.p79SelectAttendanceExportShifts=(source,month,start,end)=>source.filter(r=>{const day=c.getAttendanceDateKey(r.timeStr).replaceAll('/','-');return day.slice(0,7)===month&&day>=start&&day<=end;});
(async()=>{
c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved.w.sheet.rows.length,3);assert(saved.name.includes('2026-10'));assert.deepEqual(Array.from(saved.w.sheet.rows.slice(1),r=>r[1]),['AP1','AN2']);
elements.exportCompanyFilter.value='AP';c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved.w.sheet.rows.length,2);
elements.exportAttendanceMonth.value='2026-09';elements.exportCompanyFilter.value='ALL';c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved.w.sheet.rows.length,2);assert.equal(saved.w.sheet.rows[1][0],'2026/09/30 23:50');
saved=null;elements.exportAttendanceMonth.value='';c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved,null);
elements.exportAttendanceMonth.value='2026-12';c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved,null);assert(elements.p79AttendanceExportProgress.textContent.includes('2026-12'));
c.openExportRecordsModal();assert.equal(elements.exportAttendanceMonth.value,'2026-09');elements.filterMonthSelect.value='ALL';c.openExportRecordsModal();assert.equal(elements.exportAttendanceMonth.value,'2026-10');
// Export reads exactly one authoritative endpoint with a bounded single attempt.
const reads=[],reader={Date,URL,encodeURIComponent,getActiveGasUrl:()=> 'https://test.invalid/',getAttendanceEmployeeMasterToken:()=> 'test',normalizeAttendanceRecordIdentifiers:r=>r,fetchGasJsonWithRetry:async(url,label,attempts,timeout)=>{const u=new URL(url);reads.push({action:u.searchParams.get('action'),attempts,timeout});return {ok:true,month:u.searchParams.get('month'),records:[]};}};
reader.window=reader;vm.createContext(reader);for(const name of ['p79ReadAttendanceExportSource','p79ReadAttendanceExportMonth'])vm.runInContext(fn(name),reader);
const today=new Date(),current=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0');await reader.p79ReadAttendanceExportMonth(current);assert.equal(reads.length,1);assert.equal(reads[0].action,'getAttendanceMonthRaw');assert.equal(reads[0].attempts,1);assert.equal(reads[0].timeout,60000);
reader.fetchGasJsonWithRetry=async()=>({ok:true,month:current,records:[{name:'測試',timeStr:current.replace('-','/')+'/01'}]});await assert.rejects(reader.p79ReadAttendanceExportMonth(current),/缺少時分/);reader.fetchGasJsonWithRetry=async()=>({ok:true,month:current,records:[{timeStr:current.replace('-','/')+'/01 00:00'}]});assert.equal((await reader.p79ReadAttendanceExportMonth(current)).length,1,'real midnight is retained');reader.fetchGasJsonWithRetry=async(url,label,attempts,timeout)=>{const u=new URL(url);reads.push({action:u.searchParams.get('action'),attempts,timeout});return {ok:true,month:u.searchParams.get('month'),records:[]};};
await reader.p79ReadAttendanceExportMonth('2020-09');assert.equal(reads[1].action,'getAttendanceMonthRaw');reader.fetchGasJsonWithRetry=async()=>({ok:false,error:'offline'});await assert.rejects(reader.p79ReadAttendanceExportMonth(current),/offline/);
reader.fetchGasJsonWithRetry=async()=>{const e=Error('signal is aborted without reason');e.name='AbortError';throw e;};await assert.rejects(reader.p79ReadAttendanceExportMonth(current),/60 秒.*尚未產生檔案/);
// Optional combined export uses the SAME columns and month-wide row layout as the schedule system.
elements.exportIncludeSchedule={checked:true};elements.exportAttendanceMonth.value='2026-10';elements.exportCompanyFilter.value='AP';
const people=[{empId:'AP1',attNo:'1',name:'甲',jobTitle:'ARMG',group:'A組'},
 {empId:'AN2',attNo:'2',name:'乙',jobTitle:'F/L'}];
c.getAdminAttendanceEmployees=()=>people;c.p79RequireScheduleExport=()=>true;
const originalScopeRead=c.p79ReadAttendanceExportScope;
const headers=['工號','姓名','職稱','組別','排班屬性',...Array.from({length:31},(_,i)=>String(i+1))];
const officialRow=Object.assign(Object.fromEntries(headers.map(h=>[h,''])),{'工號':'AP1','姓名':'甲','職稱':'ARMG','組別':'A組','排班屬性':'固定鎖定','1':'晚','2':'例','3':'年'});
let report={month:'2026-10',headers,rows:[officialRow],notes:[]},scopeReads=0,framesRemoved=0,rosterIds=[];
const orig=JSON.stringify(report);
c.document.createElement=()=>({setAttribute(){},remove(){framesRemoved++},contentWindow:{P79OfficialRosterExportReady:Promise.resolve({month:'2026-10',build:ids=>{rosterIds=Array.from(ids);return report;}})}});
c.document.body={appendChild:()=>{scopeReads++}};
c.XLSX.utils.book_new=()=>({sheets:[]});
c.XLSX.utils.book_append_sheet=(w,s,name)=>w.sheets.push({s,name});
c.XLSX.utils.json_to_sheet=(rows,{header})=>({rows:[header,...rows.map(r=>header.map(h=>r[h]))]});
vm.runInContext(fn('p79ReadOfficialRosterExport'),c);
c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();
assert.deepEqual(saved.w.sheets.map(s=>s.name),['考勤紀錄','2026-10職稱班表'],'only authoritative roster, no redundant daily sheet');
assert.equal(saved.w.sheets[1].s.rows.length,2);
assert.deepEqual(Array.from(saved.w.sheets[1].s.rows[0].slice(0,8)),['工號','姓名','職稱','組別','排班屬性','1','2','3']);
assert.deepEqual(Array.from(saved.w.sheets[1].s.rows[1].slice(0,7)),['AP1','甲','ARMG','A組','固定鎖定','晚','例']);
assert.equal(saved.w.sheets[1].s.rows[0].length,36,'complete 31-day schedule uses same day 1..31 layout');
assert(!saved.w.sheets.some(x=>x.name==='排班與每日考勤'));

assert(!JSON.stringify(saved.w).includes('AN2'),'company scope applies to schedule');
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
// The attendance exporter now delegates classification to the canonical schedule page.
// Test the real bridge's month, full roster column set and allowed staff boundary.
assert.equal(scopeReads,2);assert.equal(framesRemoved,2);assert.deepEqual(rosterIds,['AP1']);
assert.equal(JSON.stringify(report),orig,'official roster data never mutated by attendance export');
const good=report;
for(const invalid of [{...good,month:'2026-11'},{...good,headers:headers.slice(0,-1)},{...good,rows:[{...officialRow,'工號':'AN2'}]},{...good,rows:[{'工號':'AP1'}]}]){
 report=invalid;await assert.rejects(c.p79ReadOfficialRosterExport('2026-10',['AP1']),/不完整|範圍不符/);
}
report=good;
reader.fetchGasJsonWithRetry=async()=>({ok:true,month:'2026-11',schedules:[{month:'2026-11'}]});
await assert.rejects(reader.p79ReadAttendanceExportSource('getScheduleDataSecure','2026-10'),/其他月份/);
// Cached exports label their source and Taipei timestamp in the actual workbook.
elements.exportIncludeSchedule.checked=false;
c.p79ReadAttendanceExportScope=async(month,options)=>{options.sources.push({action:'getAttendanceMonthRaw',month,source:'雲端增量核對',savedAt:Date.parse('2026-10-24T08:00:00Z'),cacheSavedAt:Date.parse('2026-10-23T08:00:00Z')});return originalScopeRead(month,options);};
c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved.w.sheets.at(-1).name,'資料來源與快取時間');assert.equal(saved.w.sheets.at(-1).s.rows[1][2],'雲端增量核對');assert(saved.w.sheets.at(-1).s.rows[1][3].includes('16:00:00'));
elements.exportIncludeSchedule.checked=true;
saved=null;c.p79ReadOfficialRosterExport=async()=>{throw Error('排班讀取失敗')};c.p79ResetExportDateRange();await c.exportSelectedRecordsExcel();assert.equal(saved,null,'no partially populated workbook on schedule failure');
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
console.log('PASS: generated Excel excludes other months; ROC dates, company and permission filters, empty/invalid months, default selection and script syntax');

})().catch(error=>{console.error(error);process.exitCode=1});
