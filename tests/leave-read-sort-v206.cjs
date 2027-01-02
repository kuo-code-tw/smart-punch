'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const {apply}=require('../scripts/apply-gas-leave-read-sort-v206.cjs');
// V205 function fixture: no employee data or production credentials.
const fixture=`function getLeaveData_(token) {
  const ss = getSpreadsheet_(true);
  const session = userRequireTokenCore_(ss, token);
  const role = normalizeText_(session.adminRole).toLowerCase();
  const isManager = role === 'admin' || role === 'superadmin';
  const viewerEmpId = normalizeEmpId_(session.empId);
  const leaveRevision = getLeaveSyncRevision_();
  const employeeRevision = getEmployeeAuthRevision_();
  const accessLevel = normalizeSystemPermissionLevel_((session.systemPermissions || {}).leave, 'none');
  const cacheKey = 'LEAVE_DATA_V3_' + leaveRevision + '_' + employeeRevision + '_' +
    (isManager ? ('M_' + accessLevel) : ('E_' + viewerEmpId));

  const cached = p79FastCacheGetJson_(cacheKey);
  if (cached && Array.isArray(cached.employees) && Array.isArray(cached.leaveRecords)) {
    cached.cached = true;
    cached.revision = getSyncRevision_();
    cached.serverTime = Date.now();
    return jsonOutput(cached);
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    return jsonOutput({ ok:false, retryable:true, error:'雲端目前正在更新資料，請稍後自動重試' });
  }

  try {
    const leaveSheet = getSheetFast_(ss, SHEET_LEAVE, LEAVE_HEADERS);
    let employees = p79GetEmployeeMasterCached_(ss).filter(function(emp) {
      const id = normalizeEmpId_(emp.empId);
      return isManager ? true : id === viewerEmpId;
    }).map(function(emp) {
      const normalized = Object.assign({}, emp);
      delete normalized.password;
      return normalized;
    });

    let leaveRecords = [];
    if (isManager && (accessLevel === 'view' || accessLevel === 'manage')) {
      leaveRecords = readLeaveRecords_(leaveSheet);
    }
    const result = {
      ok:true,action:'getLeaveData',revision:getSyncRevision_(),serverTime:Date.now(),
      employeeCount:employees.length,employees:employees,leaveRecords:leaveRecords,
      leaveCoverAssignments:isManager&&accessLevel!=='none'?p79ReadLeaveCoverAssignments_(ss):[],
      leaveCoverCancellations:isManager&&accessLevel!=='none'?p79LinkedCancellationViewsV102_(ss):[],
      applyOnly:!isManager,cached:false
    };
    p79FastCachePutJson_(cacheKey, result, 120);
    return jsonOutput(result);
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}
function p79LinkedCancellationViewsV102_(ss){
  var raw=p79LinkedRawCoversV102_(ss),active=p79ReadLeaveCoverAssignments_(ss),out=[];
  return raw;
}
function port79AttendanceSortTimeTrigger() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return {ok:true, skipped:true, reason:'資料寫入中，下輪再整理'};
  try { return sortPort79AttendanceSheetByTime_(); }
  finally { lock.releaseLock(); }
}
function sortPort79AttendanceSheetByTime_() {
  const punchLock=LockService.getUserLock(),owns=!punchLock.hasLock();
  if(owns&&!punchLock.tryLock(1000))return {ok:true,skipped:true,reason:'員工正在打卡，下輪再排序'};
  try {
  const ss=getSpreadsheet_(true), sheet=ss.getSheetByName(SHEET_RECORDS);
  if (!sheet) return {ok:false,skipped:true,reason:'尚無考勤紀錄工作表'};
  const count=sheet.getLastRow()-1;
  if(count<=1) return {ok:true,sorted:Math.max(0,count)};
  const lastCol=sheet.getLastColumn();
  const headers=sheet.getRange(1,1,1,lastCol).getDisplayValues()[0];
  const col=headers.indexOf('完整考勤時間')+1;
  if(!col) throw new Error('找不到完整考勤時間欄，停止排序');
  const rg=sheet.getRange(2,col,count,1), vals=rg.getValues(), shows=rg.getDisplayValues();
  const keys=vals.map(function(row,i){return [p79AttendanceTimeSortKey_(row[0],shows[i][0])];});
  const helper=lastCol+1;
  sheet.insertColumnAfter(lastCol);
  try {
    sheet.getRange(1,helper).setValue('__P79_TEMP_SORT_KEY__');
    sheet.getRange(2,helper,count,1).setValues(keys);
    sheet.getRange(2,1,count,helper).sort({column:helper,ascending:false});
    SpreadsheetApp.flush();
  } finally { sheet.deleteColumn(helper); }
  return {ok:true,sorted:count,newestFirst:true,dateColumn:col,invalidTimeRows:keys.filter(function(k){return !k[0]}).length};
  }finally{if(owns)punchLock.releaseLock();}
}
`;
const code=apply(fixture),plain=x=>JSON.parse(JSON.stringify(x));
function setup({role='admin',access='manage',drift=false,busyAt=0,times=[9,8,7],failRead=false}={}){
 let lock=false,punch=false,tries=0,revision=1,leave=0,covers=0,raw=0,cacheWrites=0,insert=0,deleted=0,sortRange=null,keys=[],cache=new Map();
 const sl={tryLock(){tries++;if(tries===busyAt)return false;assert(!lock);lock=true;return true;},releaseLock(){assert(lock);lock=false;}};
 const ul={hasLock:()=>punch,tryLock(){punch=true;return true;},releaseLock(){punch=false;}};
 const sheet={getLastRow:()=>times.length+1,getLastColumn:()=>2,
 getRange(row,col,n){return {getValues:()=>times.map(v=>[v]),getDisplayValues:()=>row===1?[['完整考勤時間','ID']]:times.map(v=>[String(v)]),setValue(){assert(lock&&punch);},setValues(v){assert(lock&&punch);keys=plain(v);},sort(){assert(lock&&punch);sortRange=[row,n];times.splice(row-2,n,...times.slice(row-2,row-2+n).sort((a,b)=>b-a));}};},
 insertColumnAfter(){assert(lock&&punch);insert++;},deleteColumn(){assert(lock&&punch);deleted++;}};
 const ctx={getSpreadsheet_:()=>({getSheetByName:()=>sheet}),userRequireTokenCore_:(_ss,t)=>{if(t==='invalid')throw Error('invalid token');return {adminRole:role,empId:'SELF',systemPermissions:{leave:access}};},
 normalizeText_:String,normalizeEmpId_:String,normalizeSystemPermissionLevel_:v=>v,getLeaveSyncRevision_:()=>String(revision),getEmployeeAuthRevision_:()=>1,getScheduleSyncRevision_:()=>1,getSyncRevision_:()=>String(revision),jsonOutput:x=>x,LockService:{getScriptLock:()=>sl,getUserLock:()=>ul},
 SHEET_LEAVE:'leave',LEAVE_HEADERS:[],SHEET_RECORDS:'attendance',getSheetFast_:()=>{assert(lock);return {};},
 p79GetEmployeeMasterCached_:()=>{assert(lock);return [{empId:'SELF',password:'x'},{empId:'OTHER',password:'y'}];},
 readLeaveRecords_:()=>{assert(!lock);leave++;if(drift)revision++;if(failRead)throw Error('read failed');return [{id:'existing'}];},
 p79ReadLeaveCoverAssignments_:()=>{assert(!lock);covers++;return [];},p79LinkedRawCoversV102_:()=>{assert(!lock);raw++;return [];},
 p79FastCacheGetJson_:k=>cache.get(k),p79FastCachePutJson_:(k,v)=>{assert(!lock);cacheWrites++;cache.set(k,v);},p79AttendanceTimeSortKey_:x=>Number(x)||0,SpreadsheetApp:{flush(){assert(lock&&punch);}}};
 vm.createContext(ctx);vm.runInContext(code,ctx);
 return {ctx,state:()=>({tries,lock,punch,leave,covers,raw,cacheWrites,insert,deleted,sortRange,keys,times})};
}
{
 const x=setup(),r=x.ctx.getLeaveData_('valid');assert(r.ok);assert.equal(r.leaveRecords[0].id,'existing');assert.equal(r.employees[0].password,undefined);assert.deepEqual(x.state(),{tries:2,lock:false,punch:false,leave:1,covers:1,raw:1,cacheWrites:1,insert:0,deleted:0,sortRange:null,keys:[],times:[9,8,7]});
 assert(x.ctx.getLeaveData_('valid').cached);assert.equal(x.state().tries,2);assert.equal(x.state().leave,1);
}
for(const opts of [{drift:true},{busyAt:1},{busyAt:2}]){
 const x=setup(opts),r=x.ctx.getLeaveData_('valid');assert(!r.ok&&r.retryable);assert.equal(x.state().cacheWrites,0);assert(!x.state().lock);
}
{
 const x=setup({failRead:true});assert.throws(()=>x.ctx.getLeaveData_('valid'),/read failed/);assert(!x.state().lock);assert.equal(x.state().cacheWrites,0);
}
for(const opts of [{role:'employee'},{role:'admin',access:'none'}]){
 const x=setup(opts),r=x.ctx.getLeaveData_('valid');assert(r.ok);assert.equal(r.leaveRecords.length,0);assert.equal(x.state().covers,0);if(opts.role==='employee')assert.equal(r.employees.length,1);
 assert.throws(()=>x.ctx.getLeaveData_('invalid'),/invalid token/);
}
{
 const x=setup({times:[9,8,8,0]});assert(x.ctx.port79AttendanceSortTimeTrigger().alreadySorted);assert.equal(x.state().tries,0);assert.equal(x.state().insert,0);
}
{
 const x=setup({times:[9,6,8,5,0]});assert(x.ctx.port79AttendanceSortTimeTrigger().ok);assert.deepEqual(x.state().sortRange,[3,2]);assert.deepEqual(x.state().times,[9,8,6,5,0]);assert.equal(x.state().insert,1);assert.equal(x.state().deleted,1);assert(!x.state().lock&&!x.state().punch);
}
{
 const x=setup({times:[9,8,7,0,12]});assert(x.ctx.port79AttendanceSortTimeTrigger().ok);assert.deepEqual(x.state().sortRange,[2,5]);assert.deepEqual(x.state().times,[12,9,8,7,0]);
}
{
 const x=setup({times:[9,6,8,5],busyAt:1});assert(x.ctx.port79AttendanceSortTimeTrigger().skipped);assert.equal(x.state().insert,0);
}
{
 const x=setup(),interval=x.ctx.p79AttendanceSortIntervalV206_;
 for(let i=0;i<500;i++){const a=Array.from({length:20},(_,j)=>[(i*19+j*13+j*j*7)%23]);const target=a.map(x=>x[0]).sort((a,b)=>b-a),r=interval(a),b=a.map(x=>x[0]);if(r)b.splice(r.first,r.count,...b.slice(r.first,r.last+1).sort((a,b)=>b-a));assert.deepEqual(b,target);}
}
const htmlPath=path.join(root,'leave/index.html'),assetPath=path.join(root,'assets/port79-leave-reference-visual.js');
if(fs.existsSync(htmlPath)){
 const html=fs.readFileSync(htmlPath,'utf8'),visual=fs.readFileSync(assetPath,'utf8');
 assert(html.includes('Math.min(fresh?40000:36000,remaining-1000)'));
 assert(html.includes('deadlineMs:requireFresh?82000:75000'));
 assert(html.includes('p79LeaveSyncEndpoint!==endpoint'));
 assert(html.includes('syncNotice=20270102-v206'));
 assert(visual.includes('updateStats(rs,m,unverified&&!lastSync)'));
 assert(visual.includes('統計為上次已核對資料'));
}
console.log('PASS: V206 revision fence, read-only cache, scope, sort preflight and partial-sort interval');
