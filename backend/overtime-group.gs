// Only request-local data is shared. All employee scope checks still run.
function p79GroupValue_(group,key,read){
 if(!group)return read();
 if(!group.cache.has(key))group.cache.set(key,read());
 return group.cache.get(key);
}
function p79GroupRead_(params){
 const items=JSON.parse(params.otGroup),group={cache:new Map()},start=Date.now();
 if(!Array.isArray(items)||!items.length||items.length>40)throw Error('批次筆數無效');
 group.ss=getSpreadsheet_(true);
 group.session=gcRequireActionPermission_(group.ss,params.gcToken||params.token,'workhours','overtime.report');
 const revision=()=>[getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_()].join(':');
 const version=revision();
 const contexts=items.map(([empId,date,coverDate,overtimeDate,leaveHandoffId])=>{
  try{return p79GetOvertimeReportContext_({empId,date,coverDate,overtimeDate,leaveHandoffId,token:params.token},group);}
  catch(e){return {ok:false,error:e.message};}
 });
 if(version!==revision())throw Error('讀取期間班表異動，請重新核對');
 return {ok:true,contexts,elapsedMs:Date.now()-start};
}
function p79GroupWrite_(ss,data,lock){
 const items=data.otGroup,month=String(data.date).slice(0,7),start=Date.now();
 if(!lock||!lock.hasLock()||!Array.isArray(items)||!items.length||items.length>40||!/^\d{4}-\d{2}$/.test(month))throw Error('批次寫入條件不符');
 const token=data.gcToken||data.token;
 const session=gcRequireActionPermission_(ss,token,'workhours','overtime.report');
 const group={session,cache:new Map(),rows:readScheduleMonthOnly_(ss,month)||[]};
 const ids=new Set(),days=new Set();
 const prepared=items.map(item=>{
  try{
   const key=JSON.stringify([normalizeEmpId_(item.empId),item.date]);
   if(!item.id||ids.has(item.id)||days.has(key)||p79DateOnly_(item.date).slice(0,7)!==month)throw Error('重複識別碼、人日或月份錯誤');
   ids.add(item.id);days.add(key);
   const check=p79SaveDirectOvertimeReport_(ss,{...item,token,gcToken:token},lock,group);
   return typeof check==='function'?check:()=>check;
  }catch(e){return ()=>({ok:false,error:e.message});}
 });
 const validated=Date.now();
 if(group.changed){
  if(!lock.hasLock())throw Error('寫入鎖失效');
  const current=[getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),month].join(':');
  if(group.cache.get('revision:'+month)!==current)throw Error('班表或請假資料已更新，請重新讀取再申報');
  PropertiesService.getScriptProperties().setProperty('P79_DIRECT_OVERTIME_ROSTER_CAS_'+month,'1');
  P79_OT_HISTORY_ACTOR_=group.actor;
  syncSchedules_(ss,{month,schedules:group.rows,expectedEmployeeCount:group.rows.length},P79_LEAVE_DELETE_PERMIT_);
  SpreadsheetApp.flush();
 }
 const written=Date.now();
 const verified=group.changed?readScheduleMonthOnly_(ss,month):group.rows;
 const revision=[group.changed?touchScheduleSyncRevision_():getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),month].join(':');
 const results=prepared.map(check=>{
  try{return {...check(verified),revision};}
  catch(e){return {ok:false,error:e.message,uncertain:true};}
 });
 return {ok:true,results,timing:{validate:validated-start,write:written-validated,verify:Date.now()-written}};
}
