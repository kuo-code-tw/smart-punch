const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),html=fs.readFileSync('schedule/index.html','utf8'),source=fs.readFileSync('assets/port79-schedule-transfer-roles.js','utf8');
const people=[{id:'FIXTURE-A',name:'甲',role:'AQC',group:'A',lockType:'ROTATION'},{id:'FIXTURE-B',name:'乙',role:'ARMG',group:'B',lockType:'ROTATION'},{id:'FIXTURE-C',name:'丙',role:'F/L',group:'C',lockType:'ROTATION'}];
function base(){const c={window:null,console:{...console,error(){}},Set,Map,Date,JSON,alert:x=>c.alerts.push(x),alerts:[],document:{getElementById:id=>({value:'2026-10'})},employees:JSON.parse(JSON.stringify(people)),getDaysInMonth:()=>31,getRolePriority:r=>['AQC','ARMG','F/L'].indexOf(r),getGroupPriority:()=>0,p79ScheduleVerifyTransferTitles:async()=> 'verified-title-policy',p79ScheduleSourceState:{month:'2026-10',kind:'live'},p79ScheduleGroupHistoryUnverifiedMonth:'',p79SpecialOvertimeRulesReady:true,scheduleTaipeiTodayKey:()=> '2026-10-31',p79ScheduleRestClient:()=>({status:()=>({evidence:{complete:true,days:{}}}),refreshIfStale:async()=>{}}),currentScheduleMonthKey:()=> '2026-10',p79ScheduleTitleHidden:()=>false,p79ScheduleTitleVerifiedAt:0,p79ScheduleHiddenJobTitles:new Set(),p79ScheduleOvertimeExportRows_:()=>({detail:[],totals:[]}),p79ScheduleCanSelectLeave:()=>false,p79ScheduleAllowedEditShift:x=>['早','中','晚','休','例','國'].includes(x),approvedLeaveForEmployee:()=>null,p79LeaveCoverOnDay:()=>[]};c.monthlyScheduleData={};c.monthlyScheduleMeta={};c.leaveRecords=[];c.window=c;vm.createContext(c);vm.runInContext(source,c);
 for(const name of ['normalizeScheduleDate','p79SchedulePhysicalSource','p79SchedulePhysicalLeaveDetails','p79SchedulePhysicalDayDetails']){
  const a=html.indexOf('    function '+name+'('),b=html.indexOf('\n    }',a);
  assert(a>=0&&b>a,'missing '+name);vm.runInContext(html.slice(a,b+6),c);
 }return c;}
const exp=html.slice(html.indexOf('    function p79ScheduleExportGroups('),html.indexOf('    function p79ScheduleOvertimeExportRows_('))+'\n'+html.slice(html.indexOf('    function p79BuildOfficialScheduleExport('),html.indexOf('\n    }',html.indexOf('    function p79BuildOfficialScheduleExport('))+6)+'\n'+html.slice(html.indexOf('    async function exportScheduleToExcel('),html.indexOf('    window.exportScheduleToExcel ='));
const imp=html.slice(html.indexOf('    function normalizeImportedScheduleShift('),html.indexOf('    function p79ScheduleLeaveExportCode('));
async function exportCase(picked){const c=base();let writes=0,output,filename;c.P79ScheduleTransferRoles.select=async()=>picked;c.p79ScheduleExportCellCode=selected=>selected.visibleCode;c.p79ScheduleDisplayContext=()=>({typhoonDays:new Set(),typhoonToday:'2026-10-31',attendanceEvidence:{complete:true}});c.p79ScheduleDisplayDay=(e,d)=>({eligible:true,visibleCode:e.id+'|'+d,rosterShift:'早',shownShift:'早',approvedLeaveCode:'',ownApprovedLeave:null,attendanceState:'worked',dayMeta:{}});c.p79TyphoonDates=()=>[];c.p79ScheduleTyphoonHasWork=()=>false;c.XLSX={utils:{json_to_sheet:(rows,options)=>{if(options)output={rows,options};return{}},aoa_to_sheet:()=>({}),book_new:()=>({}),book_append_sheet(){}},writeFile:(wb,name)=>{writes++;filename=name;}};vm.runInContext(exp,c);await c.exportScheduleToExcel();return{c,writes,output,filename};}
// Export the actual roster model and cell mapper with a deterministic month
// snapshot. The same person's date is invariant under title selection.
async function pendingExport(picked,{complete=true,showOvertime=true,fail=false}={}){
 const c=base(),evidence={complete,days:{}};let refreshes=0,output,sourceNotes,seen=[];
 c.P79ScheduleTransferRoles.select=async()=>({roles:picked,showOvertime});
 c.p79ScheduleRestClient=()=>({status:()=>({evidence,error:fail?'offline':''}),refreshIfStale:async()=>{refreshes++;if(fail)throw Error('offline');}});
 c.p79ScheduleDisplayContext=(emp,month,allocation,snapshot)=>{
  assert.equal(snapshot,evidence,'all selected employees share one evidence snapshot');seen.push(emp.id);
  return {typhoonDays:new Set(),typhoonToday:'2026-10-31',attendanceEvidence:snapshot};
 };
 c.p79ScheduleDisplayDay=(emp,d,ctx)=>{
  const day=Number(d.slice(-2)),rosterShift=day===1?'休':day===2?'早':day===3?'例':'中';
  return {eligible:true,rosterShift,shownShift:complete&&day<3?'打卡待核':rosterShift,
   visibleCode:day===3?'例08-16':complete&&day<3?'打卡待核':rosterShift,
   punchPending:complete&&day===1,normalAbsence:complete&&day===2,attendanceState:complete?'missing':'unknown',dayMeta:{}};
 };
 c.p79TyphoonDates=()=>[];c.p79ScheduleTyphoonHasWork=()=>false;
 c.XLSX={utils:{json_to_sheet:(rows,options)=>{if(options)output=rows;return{}},aoa_to_sheet:rows=>{sourceNotes=rows;return{}},book_new:()=>({}),book_append_sheet(){}},writeFile(){}};
 const start=html.indexOf('    function p79ScheduleExportCellCode('),end=html.indexOf('    function p79ScheduleExportGroups(',start);
 vm.runInContext(html.slice(start,end),c);vm.runInContext(exp,c);
 const before=JSON.stringify([c.employees,c.monthlyScheduleData,c.monthlyScheduleMeta]);
 await c.exportScheduleToExcel();
 assert.equal(JSON.stringify([c.employees,c.monthlyScheduleData,c.monthlyScheduleMeta]),before,'export cannot mutate original roster or reports');
 assert.equal(refreshes,1,'one month-wide refresh per export, not per role/person');
 assert.equal(seen.length,output.length);
 assert(!output.some(row=>Object.values(row).includes('打卡待核')));
 return {output,sourceNotes};
}
async function importCase(picked,{month='2026-10',allowed=true,saveOk=true,scopeChanges=false}={}){const c=base(),input={files:[{arrayBuffer:async()=>new ArrayBuffer(0)}],dataset:{roleSelection:JSON.stringify(picked),importMonth:month},value:'fixture.xlsx'};let saves=0,mutations=0,queued=0;c.monthlyScheduleData=Object.fromEntries(people.map(e=>[e.id,{'2026-10-01':'早'}]));c.monthlyScheduleMeta=Object.fromEntries(people.map(e=>[e.id,{'2026-10-02':{overtimeReport:{id:'EXISTING-'+e.id,category:'國'}}}]));const rows=people.map(e=>({'工號':e.id,'姓名':e.name,'職稱':e.role==='AQC'?'ARMG':'AQC','組別':'NEW','排班屬性':'固定鎖定','1':'晚','2':'中'}));Object.assign(c,{canManageSchedule:()=>allowed,scheduleCanEditNow:()=>true,availableGroups:['A','B','C'],savePersonnelOverrideForCurrentMonth(){},saveAllDataToLocalStorage(){},buildRoleTabsAndRender(){},p79MarkScheduleLocalMutation:()=>{mutations++;},p79ScheduleWriteScope:()=>({token:'fixture',source:'offline',epoch:scopeChanges&&queued?2:1,client:'fixture'}),runScheduleCloudWrite:async task=>{queued++;return task();},scheduleSaveTimer:null,personnelSaveTimer:null,saveScheduleMonthToCloud:async()=>{saves++;return saveOk;},lastScheduleCloudError:'',XLSX:{read:()=>({SheetNames:['班表'],Sheets:{班表:{}}}),utils:{sheet_to_json:()=>rows}}});vm.runInContext(imp,c);await c.handleScheduleImportFile({target:input});return{c,input,saves,mutations,queued};}
(async()=>{
 const c=base();assert.deepEqual(Array.from(c.P79ScheduleTransferRoles.filter(c.employees,['AQC','ARMG']),e=>e.id),['FIXTURE-A','FIXTURE-B']);assert.equal(c.P79ScheduleTransferRoles.role({jobTitle:' 指揮手 '}),'指揮手');assert.equal(c.P79ScheduleTransferRoles.filter(c.employees,[]).length,0);
 let r=await exportCase(['AQC','ARMG']);assert.equal(r.writes,1);assert.deepEqual(Array.from(r.output.rows,e=>e['工號']),['FIXTURE-A','FIXTURE-B']);assert.equal(r.output.options.header.length,36);assert.equal(r.output.rows[0]['31'],'FIXTURE-A|2026-10-31');assert.match(r.filename,/AQC_ARMG/);
 r=await exportCase(['F/L']);assert.match(r.filename,/F-L/);assert.equal(r.filename.includes('/'),false);r=await exportCase(null);assert.equal(r.writes,0,'cancel never exports');
 let x=await importCase(['AQC']);assert.equal(x.saves,1);assert.equal(x.mutations,1);assert.equal(x.queued,1);assert.equal(x.c.monthlyScheduleData['FIXTURE-A']['2026-10-01'],'晚');assert.equal(x.c.employees[0].group,'NEW');assert.equal(x.c.employees[0].lockType,'FIXED_LOCKED');assert.equal(x.c.monthlyScheduleMeta['FIXTURE-A']['2026-10-02'].overtimeReport.id,'EXISTING-FIXTURE-A','selected role import cannot replace a formal overtime day');assert.equal(x.c.monthlyScheduleData['FIXTURE-A']['2026-10-02'],undefined);
 for(const e of x.c.employees.slice(1)){assert.equal(x.c.monthlyScheduleData[e.id]['2026-10-01'],'早');assert.equal(x.c.monthlyScheduleMeta[e.id]['2026-10-02'].overtimeReport.id,'EXISTING-'+e.id);assert.equal(e.group,people.find(p=>p.id===e.id).group);assert.equal(e.lockType,'ROTATION');}assert.equal(x.input.dataset.roleSelection,undefined,'selection consumed after file processing');assert.match(x.c.alerts.at(-1),/職稱：AQC/);
 x=await importCase(['AQC','ARMG']);assert.equal(x.c.monthlyScheduleData['FIXTURE-B']['2026-10-01'],'晚');assert.equal(x.c.monthlyScheduleData['FIXTURE-C']['2026-10-01'],'早');
 for(const opt of [{picked:[]},{picked:['AQC'],month:'2026-09'},{picked:['AQC'],allowed:false}]){x=await importCase(opt.picked,opt);assert.equal(x.saves,0);assert.equal(x.mutations,0);assert(x.c.employees.every(e=>e.group!=='NEW'));assert.equal(x.c.monthlyScheduleData['FIXTURE-A']['2026-10-01'],'早');}
 x=await importCase(['AQC'],{saveOk:false});assert.equal(x.saves,1);assert.equal(x.mutations,1);assert.equal(x.c.monthlyScheduleData['FIXTURE-A']['2026-10-01'],'晚');assert.match(x.c.alerts.at(-1),/尚未存進 Google 雲端/);
 x=await importCase(['AQC'],{scopeChanges:true});assert.equal(x.saves,0);assert.equal(x.mutations,1);assert.equal(x.queued,1);assert.match(x.c.alerts.at(-1),/登入、月份或資料來源已變更/);
 const all=await pendingExport(['AQC','ARMG','F/L']);
 const subset=await pendingExport(['AQC','F/L']);
 for(const row of subset.output)assert.equal(JSON.stringify(row),JSON.stringify(all.output.find(x=>x['工號']===row['工號'])));
 assert.equal(all.output[0]['1'],'休');assert.equal(all.output[0]['2'],'早');assert.equal(all.output[0]['3'],'例08-16');
 assert.equal(all.sourceNotes.find(row=>row[0]==='待核班表格數')[1],6);
 const offline=await pendingExport(['AQC'],{complete:false,fail:true});
 assert.equal(JSON.stringify(offline.output[0]),JSON.stringify(all.output[0]),'unavailable evidence never changes pending roster cell');
 assert.match(offline.sourceNotes.find(row=>row[0]==='考勤核對狀態')[1],/尚未完整核對/);
 const regular=await pendingExport(['AQC'],{showOvertime:false});
 assert.equal(regular.output[0]['1'],'休');assert.equal(regular.output[0]['2'],'早');assert.equal(regular.output[0]['3'],'例');
 console.log('PASS actual transfer handlers: multi-role export, full 31-day columns, safe filenames, cancel, HR-role import filtering, unselected schedules/reports/groups/lock types preserved, no-selection/month/access guards');
})().catch(e=>{console.error(e);process.exit(1)});
