(function(){
'use strict';
if(window.Port79DataCache)return;

const DB_NAME='port79-system-cache-v1';
const DB_VERSION=2;
const STORE='snapshots';
const SETTINGS='settings';
const FOLDER_LABEL='79號碼頭雲端資料庫';
const CANONICAL_GAS_URL='https://script.google.com/macros/s/AKfycbzPD0v8QQol_7cMuMUFGnjHxo-9jFnRLEwoWQhW-n3g5GlbbHnaL7EhRAtcymUcdYOEzg/exec';
const DOWNLOAD_TIMEOUT_MS=60000;
let recoveredGasUrl='';
let folderHandle=null,folderLoaded=false,folderLoading=null,folderMessage='尚未連接電腦資料夾';
let folderWrites=Promise.resolve();

// PORT79 FAST CORE V2:
// 1) IndexedDB connection reuse
// 2) memory front-cache
// 3) duplicate GET coalescing
// 4) short fresh-cache TTL by endpoint
// 5) 250ms stale fallback instead of waiting ~1s
// 6) mutation stamp invalidates stale read cache
// 7) XLSX loads only when import/export is actually used
const MAX_FALLBACK_AGE_MS=3*60*1000;
const NETWORK_GRACE_MS=250;
const READ_ACTIONS=new Set([
 'getAttendanceCoreData','getAttendanceMonthData','getAttendanceMonths','getAttendanceEmployeeMaster','getAttendanceMainDirect',
 'getLeaveData','getScheduleDataSecure','getScheduleData','getData','gcGetData','getHistoricalDataCatalog',
 'historyGetMonthData','hrGetEmployees','getEmployeeSnapshot'
]);
const SYSTEM_LABELS={attendance:'考勤',workhours:'工時統計',leave:'請假',schedule:'排班',efficiency:'效率',hr:'人資',history:'歷史資料'};
const memoryCache=new Map();
// Explicit management opt-in; punch-only sessions keep their current cache behavior.
const MANAGEMENT_MEMORY_MAX_ENTRIES=12;
const MANAGEMENT_MEMORY_MAX_PAYLOAD_BYTES=8*1024*1024;
const memoryWeights=new Map();
let memoryPayloadBytes=0;
function boundedManagementMemory(){
 // Apply the existing RAM budget to every login, page and native worker.
 // Durable IndexedDB snapshots, revisions, writes and pending jobs are unchanged.
 return true;
}
function forgetMemory(key){
 memoryCache.delete(key);
 if(memoryWeights.has(key)){memoryPayloadBytes-=memoryWeights.get(key);memoryWeights.delete(key);}
}
function memoryPayloadSize(row){
 const size=Number(row?.size);
 // Snapshot producers already measure serialized payload size; reuse it instead of serializing each hit.
 return Number.isFinite(size)&&size>=0?size:safeSize(row?.data??row);
}
function trimManagementMemory(){
 // Account for snapshots admitted before the management session became available.
 for(const [key,row] of memoryCache)if(!memoryWeights.has(key)){
  const size=memoryPayloadSize(row);memoryWeights.set(key,size);memoryPayloadBytes+=size;
 }
 while(memoryCache.size>MANAGEMENT_MEMORY_MAX_ENTRIES||memoryPayloadBytes>MANAGEMENT_MEMORY_MAX_PAYLOAD_BYTES){
  forgetMemory(memoryCache.keys().next().value);
 }
}
function rememberMemory(row){
 if(!row?.key)return;
 const bounded=boundedManagementMemory();
 forgetMemory(row.key);
 if(bounded){
  const size=memoryPayloadSize(row);
  // Large snapshots still persist in IndexedDB and are returned to their caller.
  if(size>MANAGEMENT_MEMORY_MAX_PAYLOAD_BYTES){trimManagementMemory();return;}
  memoryWeights.set(row.key,size);memoryPayloadBytes+=size;
 }
 memoryCache.set(row.key,row);
 if(bounded)trimManagementMemory();
}
function recallMemory(key){
 const bounded=boundedManagementMemory();if(bounded)trimManagementMemory();
 const row=memoryCache.get(key);
 if(row&&bounded){memoryCache.delete(key);memoryCache.set(key,row);}
 return row;
}
function clearMemory(){memoryCache.clear();memoryWeights.clear();memoryPayloadBytes=0;}
window.addEventListener?.('pagehide',()=>{if(boundedManagementMemory())clearMemory();void flushFolder();});
const inflightReads=new Map();
const readVersions=new Map();
let dbPromise=null;
let mutationGeneration=0;

function currentSystem(){
 const p=location.pathname.toLowerCase();
 if(p.includes('/work-hours/'))return 'workhours';if(p.includes('/attendance/'))return 'attendance';
 if(p.includes('/leave/'))return 'leave';if(p.includes('/schedule/'))return 'schedule';
 if(p.includes('/aqc-efficiency/'))return 'efficiency';if(p.includes('/hr/'))return 'hr';
 if(p.includes('/history-data/'))return 'history';return 'attendance';
}
function token(){
 try{const active=window.P79ManagementContext?.token?.();if(active)return String(active).trim()}catch(_){}
 try{return String(sessionStorage.getItem('port79_user_token')||sessionStorage.getItem('port79_admin_token')||sessionStorage.getItem('port79_gc_superadmin_token')||'').trim()}catch(e){return''}
}
function viewerKey(){
 try{
  const s=JSON.parse(sessionStorage.getItem('port79_user_session')||sessionStorage.getItem('admin_session')||'null');
  const id=String(s?.empId||sessionStorage.getItem('aqc_admin_id')||sessionStorage.getItem('port79_leave_emp_id')||'guest').trim().toUpperCase()||'guest';
  const role=String(s?.adminRole||s?.role||sessionStorage.getItem('aqc_admin_role')||'employee').toLowerCase();
  return id+'@'+role;
 }catch(e){return 'guest@employee'}
}
function gasUrl(){
 if(recoveredGasUrl)return recoveredGasUrl;
 try{const active=window.P79ManagementContext?.gas?.();if(validDownloadGasUrl(active))return String(active).trim()}catch(_){}
 try{if(typeof GAS_URL!=='undefined'&&GAS_URL)return String(GAS_URL)}catch(e){}
 try{if(window.GAS_URL)return String(window.GAS_URL)}catch(e){}
 try{for(const k of ['port79_gas_url','gasUrl','GAS_URL']){const v=sessionStorage.getItem(k)||localStorage.getItem(k);if(v&&/script\.google\.com/i.test(v))return v}}catch(e){}
 return '';
}
function validDownloadGasUrl(value){try{const u=new URL(String(value||'').trim());return u.origin==='https://script.google.com'&&/^\/macros\/s\/[\w-]+\/exec$/.test(u.pathname)}catch(_){return false}}
function ymNow(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`}
function openDb(){
 if(dbPromise)return dbPromise;
 dbPromise=new Promise((resolve,reject)=>{
  const r=indexedDB.open(DB_NAME,DB_VERSION);
  r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:'key'});if(!db.objectStoreNames.contains(SETTINGS))db.createObjectStore(SETTINGS,{keyPath:'key'})};
  r.onblocked=()=>{setProgress('請關閉其他舊版系統分頁，再重新開啟。')};
  r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{try{db.close()}catch(e){}dbPromise=null};resolve(db)};
  r.onerror=()=>{dbPromise=null;reject(r.error)};
 });
 return dbPromise;
}
function displayScope(){
 try{const s=JSON.parse(sessionStorage.getItem('port79_user_session')||sessionStorage.getItem('admin_session')||'null');
 return JSON.stringify([s?.systemPermissions||{},s?.dataScope||{},s?.dataScopeJobs||{}]);}catch(_){return '';}
}
async function put(row,options={}){
 if(currentViewerRow(row))row={...row,displayScope:row.displayScope??displayScope(),cacheEndpoint:row.cacheEndpoint??gasUrl()};
 rememberMemory(row);
 const disk=mirrorSnapshot(row);
 try{await putLocal(row,options);return true}catch(error){
  // IndexedDB 失敗時不可等待延後計時器；立刻將待寫資料實際落盤作為備援。
  await loadFolder().catch(()=>null);await Promise.resolve();await flushFolder();if(await disk)return true;throw error
 }
}
async function putLocal(row,options={}){
 const db=await openDb();
 // A verified unchanged full database must not evict the small month preview.
 // A real replacement (including a changed revision) retains existing invalidation.
 const replacingAttendance=!options.preserveAttendancePreview&&row.data?.fullDatabase&&row.key===systemKey('attendance');
 const previewKey=row.key+'|startup-preview';
 if(replacingAttendance)forgetMemory(previewKey);
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);
  store.put(row);
  if(replacingAttendance)store.delete(previewKey);
  tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
async function get(key,{folder=true}={}){
 const cached=recallMemory(key);if(cached)return cached;
 let row=null;
 try{const db=await openDb();row=await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readonly');const r=tx.objectStore(STORE).get(key);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error)})}catch(_){}
 if(!row&&folder)row=await readFolderSnapshot(key);
 if(row)rememberMemory(row);
 return row;
}

// A folder is a read-cache mirror, never an upload queue or a source of cloud writes.
// Only snapshots for the signed-in viewer and exact request key may be restored.
async function folderSetting(value){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(SETTINGS,value===undefined?'readonly':'readwrite'),s=tx.objectStore(SETTINGS);
  if(value===undefined){const r=s.get('folder');r.onsuccess=()=>resolve(r.result?.handle||null);r.onerror=()=>reject(r.error)}
  else{s.put({key:'folder',handle:value});tx.oncomplete=()=>resolve(true)}
  tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
async function loadFolder(){
 if(folderLoading)await folderLoading;
 if(!folderLoaded){folderLoading=(async()=>{try{folderHandle=await folderSetting()}catch(_){}finally{folderLoaded=true;folderLoading=null}})();await folderLoading}
 return folderHandle;
}
async function allowedFolder(){
 const h=await loadFolder();if(!h)return null;
 try{if(await h.queryPermission({mode:'readwrite'})==='granted')return h;
  folderMessage='資料夾需要重新授權，請按「重新授權資料夾」';
 }catch(_){folderMessage='資料夾暫時無法存取，請重新選擇'}
 return null;
}
// Keep the old SHA-256 name only for reading legacy files; new disk writes are
// immediately saved under descriptive Chinese names (no conversion or extra copy).
async function legacyFolderFilename(key){
 const hash=await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')+'.json';
}
const FOLDER_API_NAMES={
 getAttendanceCoreData:['考勤','考勤核心'],getAttendanceMonthData:['考勤','月份資料'],
 getAttendanceMonths:['考勤','月份清單'],getAttendanceEmployeeMaster:['人資','考勤員工主檔'],
 getAttendanceMainDirect:['考勤','原始紀錄'],getLeaveData:['請假','請假紀錄'],
 getScheduleDataSecure:['排班','正式班表'],getScheduleData:['排班','班表資料'],
 getData:['共用資料','資料讀取'],gcGetData:['效率','工作報告'],
 getHistoricalDataCatalog:['歷史資料','月份目錄'],historyGetMonthData:['歷史資料','月份內容'],
 hrGetEmployees:['人資','員工資料'],getEmployeeSnapshot:['人資','員工快照']
};
const FOLDER_HISTORY_TYPES={attendance:'考勤',schedule:'排班',vessel:'船舶',sailing:'船期',routes:'碼頭航線',gate:'碼頭進出站',yard:'碼頭儲量'};
function folderSafePart(value,limit=48){
 const invalid='/:*?"<>|'+String.fromCharCode(92);
 const raw=String(value??'').trim();
 const s=Array.from(raw,ch=>ch.charCodeAt(0)<32||invalid.includes(ch)?'－':ch).join('').replace(/\s+/g,'_').replace(/\.+$/,'').slice(0,limit);
 return s||'未命名';
}
async function folderFilename(key){
 const parts=String(key).split('|'),viewer=folderSafePart(parts.shift(),40),kind=parts.shift();
 let category='系統資料',detail='快取';
 if(kind==='system'){
  const sys=parts.shift();category=SYSTEM_LABELS[sys]||'系統資料';
  const extra=parts.map(p=>p==='export'?'原始匯出':/^\d{4}-\d{2}$/.test(p)?'月份'+p:folderSafePart(p,24));
  detail=extra.length?extra.join('_'):'完整快取';
 }else if(kind==='api'){
  try{
   const url=new URL(parts.join('|')),action=url.searchParams.get('action')||'';
   const names=FOLDER_API_NAMES[action]||['系統資料','雲端讀取'];
   category=names[0];detail=names[1];
   const type=url.searchParams.get('type');
   if(action==='historyGetMonthData'&&type&&FOLDER_HISTORY_TYPES[type])category=FOLDER_HISTORY_TYPES[type];
   const descriptors=[];
   for(const param of ['month','year','type','scope','includeEmployees']){
    const value=url.searchParams.get(param);
    if(value!==null&&value!=='')descriptors.push(({month:'月份',year:'年份',type:'分類',scope:'範圍',includeEmployees:'包含員工'})[param]+folderSafePart(value,24));
   }
   if(descriptors.length)detail+='_'+descriptors.join('_');
  }catch(_){detail='雲端讀取'}
 }
 // Short stable suffix prevents distinct accounts/queries with similar readable
 // labels from overwriting each other; it is not used as the visible category.
 const unique=(await legacyFolderFilename(key)).slice(0,12);
 return folderSafePart(category,20)+'_'+folderSafePart(detail,100)+'_帳號'+viewer+'_'+unique+'.json';
}
async function snapshotDirectory(handle,create=false){return handle.getDirectoryHandle('port79-snapshots-v1',{create})}
function currentViewerRow(row){return !!token()&&row?.key?.startsWith(viewerKey()+'|')&&['api','system'].includes(row.kind)&&row.data&&Number.isFinite(row.savedAt)}
// Folder status records actual completed file writes, independently of cloud activity.
const folderPending=new Map(),folderSyncStates=new Map();
function emitFolderSync(){try{if(typeof window.CustomEvent==='function')window.dispatchEvent?.(new window.CustomEvent('p79-folder-sync-changed'))}catch(_){}}
async function folderSyncSetting(viewer,value){
 const db=await openDb(),key='folder-sync|'+viewer;
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(SETTINGS,value===undefined?'readonly':'readwrite'),table=tx.objectStore(SETTINGS);
  if(value===undefined){const r=table.get(key);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error)}
  else{table.put({...value,key});tx.oncomplete=()=>resolve(true)}
  tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
async function folderSyncState(handle,viewer){
 let state=folderSyncStates.get(viewer);
 if(state?.handle===handle){await state.loaded;return state;}
 state={handle,savedAt:0,failures:{},loaded:null};folderSyncStates.set(viewer,state);
 state.loaded=(async()=>{try{
  const stored=await folderSyncSetting(viewer);
  const same=stored?.handle&&(stored.handle===handle||typeof handle.isSameEntry==='function'&&await handle.isSameEntry(stored.handle));
  if(same){state.savedAt=Number(stored.savedAt)>0&&Number(stored.savedAt)<=Date.now()+60000?Number(stored.savedAt):0;state.failures=stored.failures&&typeof stored.failures==='object'?stored.failures:{};}
 }catch(_){}finally{state.loaded=null}})();
 await state.loaded;return state;
}
async function recordFolderResult(handle,viewer,key,error=''){
 const state=await folderSyncState(handle,viewer);
 if(error)state.failures[key]=error;
 else{state.savedAt=Date.now();delete state.failures[key];}
 emitFolderSync();
 await folderSyncSetting(viewer,{handle,savedAt:state.savedAt,failures:state.failures}).catch(()=>{});
}
async function getFolderSyncStatus(){
 const viewer=viewerKey(),credential=token();
 if(!credential)return {state:'idle',label:'尚未登入',savedAt:0};
 const handle=await loadFolder();
 if(viewer!==viewerKey()||credential!==token())return {state:'idle',label:'登入已變更',savedAt:0};
 if(!handle)return {state:'idle',label:'未連接',savedAt:0};
 const folder=String(handle.name||'電腦資料夾');
 try{if(await handle.queryPermission({mode:'readwrite'})!=='granted')return {state:'permission',label:'需重新授權',folder,savedAt:0};}
 catch(_){return {state:'error',label:'無法存取',folder,savedAt:0};}
 const state=await folderSyncState(handle,viewer);
 if(viewer!==viewerKey()||credential!==token())return {state:'idle',label:'登入已變更',savedAt:0};
 const error=Object.values(state.failures)[0]||'';
 if(error)return {state:'error',label:'保存失敗',folder,savedAt:state.savedAt,error};
 const pending=folderPending.get(viewer)||0;
 if(pending)return {state:'busy',label:'保存中',folder,savedAt:state.savedAt,pending};
 return {state:state.savedAt?'done':'idle',label:state.savedAt?'已保存':'已連接，待保存',folder,savedAt:state.savedAt};
}
// 電腦資料夾是 IndexedDB 的備份鏡像：瀏覽器資料即時保存，硬碟寫入則按鍵合併。
const FOLDER_QUIET_MS=30000,FOLDER_MAX_MS=120000;
const folderQueue=new Map(),folderKnownPayload=new Map();
function rememberFolderPayload(key,entry){
 folderKnownPayload.delete(key);
 if(window.P79ScheduleMemoryBudget===true){
  const limit=2*1024*1024;
  if(entry.data.length*2>limit)return;
  folderKnownPayload.set(key,entry);
  let bytes=0;for(const value of folderKnownPayload.values())bytes+=value.data.length*2;
  while(folderKnownPayload.size>6||bytes>limit){const oldest=folderKnownPayload.keys().next().value;bytes-=folderKnownPayload.get(oldest).data.length*2;folderKnownPayload.delete(oldest);}
 }else folderKnownPayload.set(key,entry);
}
let folderQueueTimer=null,folderQueueSince=0;
function scheduleFolderFlush(){
 if(folderQueueTimer!==null)clearTimeout(folderQueueTimer);
 const remaining=Math.max(0,FOLDER_MAX_MS-(Date.now()-folderQueueSince));
 folderQueueTimer=setTimeout(()=>{folderQueueTimer=null;void flushFolder()},Math.min(FOLDER_QUIET_MS,remaining));
}
function mirrorSnapshot(row){
 if(!currentViewerRow(row))return Promise.resolve(false);
 // Do not queue timers or disk operations at all when no folder is connected.
 // On first use only, restore the saved handle from IndexedDB before deciding.
 if(!folderLoaded)return loadFolder().then(handle=>handle&&currentViewerRow(row)?enqueueFolderSnapshot(row):false).catch(()=>false);
 return folderHandle?enqueueFolderSnapshot(row):Promise.resolve(false);
}
function enqueueFolderSnapshot(row){
 const viewer=viewerKey();
 let entry=folderQueue.get(row.key);
 if(!entry){
  entry={row,viewer,waiters:[]};folderQueue.set(row.key,entry);
  if(!folderQueueSince)folderQueueSince=Date.now();
  folderPending.set(viewer,(folderPending.get(viewer)||0)+1);
  emitFolderSync();
 }else if(Number(row.savedAt)>=Number(entry.row.savedAt))entry.row=row;
 const result=new Promise(resolve=>entry.waiters.push(resolve));
 scheduleFolderFlush();
 return result;
}
async function flushFolder(){
 if(folderQueueTimer!==null){clearTimeout(folderQueueTimer);folderQueueTimer=null}
 const batch=[...folderQueue.values()];
 folderQueue.clear();folderQueueSince=0;
 if(!batch.length)return folderWrites;
 // Only the last version of each key enters the disk queue; waiters receive that result.
 const jobs=batch.map(entry=>writeFolderSnapshot(entry.row).then(ok=>{
  entry.waiters.forEach(resolve=>resolve(ok));return ok;
 }).catch(()=>{entry.waiters.forEach(resolve=>resolve(false));return false}).finally(()=>{
  folderPending.set(entry.viewer,Math.max(0,(folderPending.get(entry.viewer)||1)-1));emitFolderSync();
 }));
 await Promise.all(jobs);
 return folderWrites;
}
function writeFolderSnapshot(row){
 if(!currentViewerRow(row))return Promise.resolve(false);
 const viewer=viewerKey();let writeHandle=null;
 folderPending.set(viewer,(folderPending.get(viewer)||0)+1);emitFolderSync();
 const task=folderWrites.then(async()=>{
  if(!currentViewerRow(row))return false;
  const handle=await allowedFolder();if(!handle)return false;writeHandle=handle;
  const dir=await snapshotDirectory(handle,true),name=await folderFilename(row.key);
  const legacyName=await legacyFolderFilename(row.key);
  const payload=JSON.stringify(row.data);
  // An unchanged cloud result may have a newer download timestamp. Never write it again
  // just to refresh that timestamp. Folder status time must mean a real disk commit.
  const prior=folderKnownPayload.get(row.key);
  if(prior?.handle===handle&&prior.data===payload){prior.savedAt=Math.max(prior.savedAt,Number(row.savedAt)||0);return true;}
  // A newer legacy snapshot must not be replaced by stale browser data.
  // Only the new Chinese file is eligible for deduplication; the old hash file
  // remains unchanged and is used as a read fallback.
  for(const existingName of [name,legacyName]){
   try{
    const old=JSON.parse(await(await(await dir.getFileHandle(existingName)).getFile()).text());
    if(old?.format!=='port79-cache'||old.version!==1||old.row?.key!==row.key)continue;
    if(Number(old.row.savedAt)>Number(row.savedAt))return true;
    if(existingName===name&&old.row.kind===row.kind&&old.row.system===row.system&&JSON.stringify(old.row.data)===payload){
     rememberFolderPayload(row.key,{handle,data:payload,savedAt:Math.max(Number(old.row.savedAt||0),Number(row.savedAt||0))});
     return true;
    }
   }catch(_){}
  }
  const file=await dir.getFileHandle(name,{create:true}),writer=await file.createWritable();
  try{await writer.write(JSON.stringify({format:'port79-cache',version:1,row}));await writer.close()}
  catch(error){try{await writer.abort()}catch(_){}throw error}
  rememberFolderPayload(row.key,{handle,data:payload,savedAt:Number(row.savedAt)||0});
  await recordFolderResult(handle,viewer,row.key);
  folderMessage='已連接：'+handle.name+'；已自動保存至電腦';
  // 成功記錄只更新「電腦」燈號，不再顯示阻擋畫面的綠色通知。
  return true;
 }).catch(async error=>{
  folderMessage='資料夾保存失敗：'+String(error?.message||error);
  if(writeHandle)await recordFolderResult(writeHandle,viewer,row.key,String(error?.message||error));return false;
 }).finally(()=>{folderPending.set(viewer,Math.max(0,(folderPending.get(viewer)||1)-1));emitFolderSync()});
 folderWrites=task;return task;
}
// 離頁時僅嘗試排空已待寫快取；真正原始資料已在 IndexedDB／正式雲端。
document.addEventListener?.('visibilitychange',()=>{if(document.visibilityState==='hidden')void flushFolder()});
async function readFolderSnapshot(key,options={}){
 if(!token()||!key.startsWith(viewerKey()+'|'))return null;
 try{
  const handle=await allowedFolder();if(!handle)return null;
  const dir=await snapshotDirectory(handle);
  let row=null;
  // Prefer the freshest valid cache, including legacy SHA-256 files that
  // existed before Chinese names were introduced. Never enumerate other accounts.
  for(const name of [await folderFilename(key),await legacyFolderFilename(key)]){
   try{
    const file=await(await dir.getFileHandle(name)).getFile();
    if(file.size>64*1024*1024)continue;
    const doc=JSON.parse(await file.text()),candidate=doc?.row;
    if(doc.format!=='port79-cache'||doc.version!==1||candidate?.key!==key||!currentViewerRow(candidate)||candidate.savedAt>Date.now()+60000)continue;
    if(!row||Number(candidate.savedAt)>Number(row.savedAt))row=candidate;
   }catch(_){}
  }
  if(!row)return null;
  if(options.expectedViewer&&options.expectedViewer!==viewerKey()||options.expectedToken&&options.expectedToken!==token())return null;
  if(options.hydrate!==false)await putLocal(row).catch(()=>{});return row;
 }catch(_){return null}
}
// Read the seven known account keys directly; never scan another account's files.
async function restoreFolderSystems(){
 const viewer=viewerKey(),credential=token();if(!credential)return [];
 const restored=[];
 for(const sys of Object.keys(SYSTEM_LABELS)){
  const key=viewer+'|system|'+sys;
  const disk=await readFolderSnapshot(key,{hydrate:false,expectedViewer:viewer,expectedToken:credential});
  if(viewer!==viewerKey()||credential!==token())return [];
  if(!disk)continue;
  const local=await get(key).catch(()=>null);
  if(viewer!==viewerKey()||credential!==token())return [];
  const row=local?.savedAt>disk.savedAt?local:disk;
  rememberMemory(row);await putLocal(row).catch(()=>{});restored.push(sys);
 }
 return restored;
}
function announceFolderRestore(systems){
 try{if(typeof window.CustomEvent==='function')window.dispatchEvent?.(new window.CustomEvent('p79-folder-cache-restored',{detail:{systems}}));}catch(_){}
}
async function connectFolder(){
 if(!token())throw new Error('請先登入系統');
 if(typeof window.showDirectoryPicker!=='function')throw new Error('此裝置請使用「保留手機／瀏覽器資料」');
 // Keep the picker as the first awaited operation to preserve user activation.
 const selected=await window.showDirectoryPicker({id:'port79-cloud-cache',mode:'readwrite',startIn:'documents'});
 folderHandle=selected;folderLoaded=true;emitFolderSync();
 // Finish any pre-connection browser writes once, before enumerating the complete cache.
 await flushFolder();
 let remembered=true;try{await folderSetting(selected)}catch(_){remembered=false}
 const restored=await restoreFolderSystems();
 const rows=await all().catch(()=>[]);let saved=0,failed=0;
 for(const row of rows)if(currentViewerRow(row)){if(await writeFolderSnapshot(row))saved++;else failed++}
 const writable=await allowedFolder();if(!writable)throw new Error(folderMessage);
 if(failed)throw new Error('已連接資料夾，但有 '+failed+' 份快取保存失敗；請確認硬碟空間與權限');
 folderMessage='已連接：'+selected.name+'；已找回 '+restored.length+' 個系統快取；已保存 '+saved+' 份快取'+(remembered?'':'；此分頁關閉後需重新選擇');
 announceFolderRestore(restored);return folderMessage;
}
async function reconnectFolder(){
 const h=await loadFolder();if(!h)return connectFolder();
 if(await h.requestPermission({mode:'readwrite'})!=='granted')throw new Error('尚未授權資料夾，仍使用瀏覽器快取');
 const restored=await restoreFolderSystems();folderMessage='已重新連接：'+h.name+'；已找回 '+restored.length+' 個系統快取';emitFolderSync();announceFolderRestore(restored);return folderMessage;
}
async function disconnectFolder(){
 await flushFolder();await folderWrites;folderHandle=null;folderLoaded=true;
 await folderSetting(null).catch(()=>{});folderMessage='已停止使用資料夾；硬碟檔案仍保留';emitFolderSync();return folderMessage;
}
async function retainDeviceData(){
 const storage=window.navigator?.storage;
 if(!storage?.persist) return '此瀏覽器未提供保留資料功能；仍可使用本機快取';
 const granted=await storage.persist();
 return granted?'已獲准保留本機資料；手動清除網站資料仍會刪除快取':'瀏覽器尚未同意保留；仍可使用快取，建議加入主畫面後再試';
}
async function deviceStatus(){
 const h=await allowedFolder();
 if(h&&(folderMessage==='尚未連接電腦資料夾'||folderMessage.startsWith('資料夾需要重新授權')))folderMessage='已連接：'+h.name;
 let retained=false;try{retained=await window.navigator?.storage?.persisted?.()}catch(_){}
 return {folderSupported:typeof window.showDirectoryPicker==='function',folder:folderMessage,retained:!!retained};
}
async function all(){
 const db=await openDb();
 return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readonly');const r=tx.objectStore(STORE).getAll();r.onsuccess=()=>resolve(r.result||[]);r.onerror=()=>reject(r.error)});
}
async function managementSystemMetadata(){
 const db=await openDb(),viewer=viewerKey();
 return new Promise((resolve,reject)=>{
  const rows=[],tx=db.transaction(STORE,'readonly'),store=tx.objectStore(STORE);
  tx.oncomplete=()=>resolve(rows);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('快取清單讀取中止'));
  // The management summary needs seven current-viewer headers, not every historical payload.
  Object.keys(SYSTEM_LABELS).forEach(system=>{
   const request=store.get(viewer+'|system|'+system);
   request.onsuccess=()=>{
    const r=request.result;if(!r)return;
    rows.push({key:r.key,kind:r.kind,system:r.system,savedAt:r.savedAt,size:r.size});
   };
   request.onerror=()=>reject(request.error);
  });
 });
}
async function clear(){
 try{sessionStorage.removeItem('p79-auto-start-receipt-v2')}catch(_){}
 await flushFolder();clearMemory();
 const db=await openDb();
 return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).clear();tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error)});
}
function safeSize(obj){try{return new Blob([JSON.stringify(obj)]).size}catch(e){return 0}}
function fmtBytes(n){n=Number(n||0);if(n<1024)return n+' B';if(n<1024*1024)return (n/1024).toFixed(1)+' KB';return (n/1024/1024).toFixed(2)+' MB'}
function fmtTime(ts){if(!ts)return'尚未下載';try{return new Date(ts).toLocaleString('zh-TW',{hour12:false})}catch(e){return String(ts)}}
function urlInfo(urlLike){
 try{
  const u=new URL(String(urlLike),location.href);
  return {u,action:u.searchParams.get('action')||''};
 }catch(e){return {u:null,action:''}}
}
function actionKey(urlLike){
 const {u,action}=urlInfo(urlLike);
 if(!u||!READ_ACTIONS.has(action))return null;
 const params=new URLSearchParams(u.searchParams);
 ['token','userToken','gcToken','adminToken','t','_','ts','fresh'].forEach(k=>params.delete(k));
 params.sort();
 return viewerKey()+'|api|'+u.origin+u.pathname+'?'+params;
}
function systemKey(sys){return viewerKey()+'|system|'+sys}
function mutationStamp(){
 try{return Number(sessionStorage.getItem('port79_cache_mutated_at')||0)}catch(e){return 0}
}
function markMutation(){
 const now=Math.max(Date.now(),mutationStamp()+1);
 mutationGeneration++;
 try{sessionStorage.setItem('port79_cache_mutated_at',String(now))}catch(e){}
 clearMemory();
 inflightReads.clear();
}
function cacheFreshTtl(action,urlLike){
 const {u}=urlInfo(urlLike);
 if(action==='getAttendanceEmployeeMaster'||action==='hrGetEmployees'||action==='getEmployeeSnapshot')return 30000;
 if(action==='getAttendanceMonths'||action==='getHistoricalDataCatalog')return 60000;
 if(action==='historyGetMonthData')return 120000;
 if(action==='getAttendanceMonthData'){
  const m=u?.searchParams.get('month')||'';
  return m&&m!==ymNow()?60000:3000;
 }
 if(action==='getScheduleDataSecure'||action==='getLeaveData'||action==='gcGetData')return 5000;
 if(action==='getAttendanceCoreData'||action==='getAttendanceMainDirect'||action==='getData'||action==='getScheduleData')return 2000;
 return 0;
}
function requestAction(input,init){
 try{
  const method=String(init?.method||'GET').toUpperCase();
  if(method==='GET')return urlInfo(typeof input==='string'?input:input?.url).action;
  const b=init?.body;
  if(typeof b==='string'){
   try{return String(JSON.parse(b)?.action||'')}catch(e){}
   try{return String(new URLSearchParams(b).get('action')||'')}catch(e){}
  }
 }catch(e){}
 return '';
}
function isMutationAction(action){
 const a=String(action||'');
 if(!a)return false;
 if(/^(ping|deploymentCheck|verify|login|lookup|get|gcGet|historyGet)/i.test(a))return false;
 if(/Lock|Heartbeat/i.test(a))return false;
 return /save|sync|add|create|update|delete|remove|reset|approve|reject|punch|clock|leave|import|upsert|set/i.test(a);
}

async function getSystemSnapshot(sys){
 if(!token())return null;
 const viewer=viewerKey(),credential=token();
 const row=await get(systemKey(sys));
 return viewer===viewerKey()&&credential===token()&&row&&currentViewerRow(row)&&row.data?row:null;
}
// Display-only data: current account/scope, no intervening edit, no permission from payload.
function displaySnapshotContext(){
 return {scope:displayScope(),viewer:viewerKey(),credential:token(),endpoint:gasUrl()};
}
function validDisplaySnapshot(row,context,options={}){
 const {scope,viewer,credential,endpoint}=context;
 if(!row||!credential||viewer!==viewerKey()||credential!==token()||scope!==displayScope()||endpoint!==gasUrl()||
    row.data?.ok!==true||row.savedAt<mutationStamp()||row.savedAt>Date.now()+60000)return false;
 if(row.displayScope!==undefined&&row.displayScope!==scope)return false;
 if(row.cacheEndpoint&&row.cacheEndpoint!==endpoint)return false;
 // Legacy snapshots predate scope metadata. Only the same superadmin has unrestricted scope.
 if(row.displayScope===undefined&&!viewer.endsWith('@superadmin'))return false;
 if(options.month&&row.scope?.month&&row.scope.month!==options.month)return false;
 if(options.month&&/^\d{4}-\d{2}$/.test(String(row.data.month||''))&&row.data.month!==options.month)return false;
 if(options.month&&row.scope?.year&&String(row.scope.year)!==options.month.slice(0,4))return false;
 return true;
}
async function readDisplaySnapshot(read,options={}){
 const context=displaySnapshotContext();
 let timer,row;
 const timeoutMs=Math.min(10000,Math.max(1500,Number(options.timeoutMs)||1500));
 try{row=await Promise.race([read(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeoutMs)})]);}finally{clearTimeout(timer)}
 return validDisplaySnapshot(row,context,options)?row:null;
}
function getDisplaySnapshot(sys,options={}){
 return readDisplaySnapshot(()=>getSystemSnapshot(sys),options);
}
async function getAttendanceStartupPreview(month,selectRecords){
 const context=displaySnapshotContext();
 if(!context.credential)return null;
 const key=systemKey('attendance')+'|startup-preview';
 const cached=await readDisplaySnapshot(()=>get(key,{folder:false}),{month});
 if(cached)return validDisplaySnapshot(cached,context,{month})?cached.data:null;
 const full=await getDisplaySnapshot('attendance',{timeoutMs:10000});
 if(!validDisplaySnapshot(full,context)||!full.data.fullDatabase||!Array.isArray(full.data.records))return null;
 const data={ok:true,month,months:full.data.months,records:selectRecords(full.data.records)};
 const row={key,kind:'system',system:'attendance',savedAt:full.savedAt,displayScope:context.scope,cacheEndpoint:context.endpoint,data};
 // The folder keeps its full backup. Subsequent launches can read this small IndexedDB row.
 rememberMemory(row);
 void putLocal(row).catch(()=>{});
 return data;
}
// Explicit read-only roster previews: ordinary authoritative fetches still bypass cache.
function schedulePreviewData(data,month,scoped=false){
 if(!data||data.ok!==true||!Array.isArray(data.employees)||!Array.isArray(data.schedules))return null;
 if(data.month&&String(data.month)!==month)return null;
 const schedules=data.schedules.filter(row=>row&&String(row.month||'')===month&&row.schedule&&typeof row.schedule==='object'&&!Array.isArray(row.schedule));
 if(!scoped&&!schedules.length)return null;
 if(scoped&&schedules.length!==data.schedules.length)return null;
 return {ok:true,month,employees:data.employees,schedules,
  leaveRecords:Array.isArray(data.leaveRecords)?data.leaveRecords:[],
  leaveCoverAssignments:Array.isArray(data.leaveCoverAssignments)?data.leaveCoverAssignments:[],
  scheduleGroups:Array.isArray(data.scheduleGroups)?data.scheduleGroups:[]};
}
async function getSchedulePreview(month,options={}){
 if(!/^\d{4}-\d{2}$/.test(month)||!token())return null;
 const viewer=viewerKey(),credential=token(),base=systemKey('schedule'),scope=displayScope(),endpoint=gasUrl();
 const rows=await Promise.all([get(base+'|'+month),get(base)].map(p=>p.catch(()=>null)));
 if(viewerKey()!==viewer||token()!==credential||(options.strict&&(scope!==displayScope()||endpoint!==gasUrl())))return null;
 const candidates=rows.map(row=>{
  if(!row||!currentViewerRow(row)||row.kind!=='system'||row.system!=='schedule'||row.savedAt<=0||row.savedAt>Date.now()+60000)return null;
  // AQC statistics may only reuse same-scope, same-endpoint, unmutated recent previews.
  if(options.strict&&(row.displayScope!==scope||row.cacheEndpoint!==endpoint||(!options.versionCheckOnly&&(row.savedAt<mutationStamp()||Date.now()-row.savedAt>86400000))))return null;
  const scoped=row.key===base+'|'+month&&row.month===month;
  const data=schedulePreviewData(row.data,month,scoped);
  return data?{data,savedAt:row.savedAt}:null;
 }).filter(Boolean).sort((a,b)=>b.savedAt-a.savedAt);
 return candidates[0]||null;
}
async function storeSchedulePreview(month,data,expectedViewer,expectedToken,readAt=Date.now()){
 if(!/^\d{4}-\d{2}$/.test(month)||!token()||viewerKey()!==expectedViewer||token()!==expectedToken)return false;
 const selected=schedulePreviewData(data,month,false);
 // A successful month-scoped response may legitimately contain no schedules yet.
 const payload=selected||(!data?.schedules?.length?schedulePreviewData(data,month,true):null);
 if(!payload)return false;
 const key=systemKey('schedule')+'|'+month;
 // Detach from mutable page state before storing in memory, IndexedDB or the folder.
 const snapshot=JSON.parse(JSON.stringify(payload));
 await put({key,kind:'system',system:'schedule',month,savedAt:readAt,size:safeSize(snapshot),data:snapshot});
 return true;
}
// Explicit export cache: never treat a partial month response as a complete raw export.
const exportSnapshotReads=new Map();
function readExportSnapshotRow(key){
 if(!exportSnapshotReads.has(key)){
  const pending=get(key).catch(()=>null).finally(()=>{if(exportSnapshotReads.get(key)===pending)exportSnapshotReads.delete(key)});
  exportSnapshotReads.set(key,pending);
 }
 return exportSnapshotReads.get(key);
}
function exportSnapshotKey(action,month){return systemKey(action==='getScheduleDataSecure'?'schedule':'attendance')+'|export|'+month;}
function validExportPayload(action,month,data){
 if(data?.ok!==true||String(data.month||'')!==month)return false;
 return action==='getAttendanceMonthRaw'?Array.isArray(data.records):Array.isArray(data.schedules)&&data.schedules.every(r=>String(r.month||'')===month);
}
async function getExportSnapshot(action,month){
 if(!['getAttendanceMonthRaw','getScheduleDataSecure'].includes(action)||!/^\d{4}-\d{2}$/.test(month)||!token())return null;
 const viewer=viewerKey(),credential=token(),valid=row=>row&&currentViewerRow(row)&&row.savedAt>0&&row.savedAt>=mutationStamp()&&row.savedAt<=Date.now()+60000;
 const row=await get(exportSnapshotKey(action,month)).catch(()=>null);
 if(viewer!==viewerKey()||credential!==token())return null;
 const exact=()=>valid(row)&&validExportPayload(action,month,row.data)?{data:row.data,savedAt:row.savedAt}:null;
 if(action==='getScheduleDataSecure'){
  const cached=await getSchedulePreview(month).catch(()=>null);
  if(viewer!==viewerKey()||credential!==token())return null;
  const prior=exact();
  return cached?.savedAt>=mutationStamp()&&cached.data.schedules.length&&(!prior||cached.savedAt>prior.savedAt)?cached:prior;
 }
 const full=await readExportSnapshotRow(systemKey('attendance')),data=full?.data;
 if(viewer!==viewerKey()||credential!==token())return null;
 const prior=exact();
 if(!valid(full)||!data?.fullDatabase||!Array.isArray(data.records)||!Array.isArray(data.months)||!data.months.includes(month)||!data.monthStats?.some(m=>m.month===month&&m.ok===true)||prior&&prior.savedAt>=full.savedAt)return prior;
 const records=data.records.filter(record=>{
  const m=String(record.timeStr||'').match(/^(\d{3,4})[-/](\d{1,2})[-/]/);if(!m)return false;
  const year=Number(m[1])<1911?Number(m[1])+1911:Number(m[1]);
  return year+'-'+m[2].padStart(2,'0')===month;
 });
 return {data:{ok:true,month,records},savedAt:full.savedAt};
}
async function storeExportSnapshot(action,month,data,expectedViewer,expectedToken,readAt=Date.now()){
 if(!/^\d{4}-\d{2}$/.test(month)||!token()||viewerKey()!==expectedViewer||token()!==expectedToken||!['getAttendanceMonthRaw','getScheduleDataSecure'].includes(action))return false;
 const payload={...data,month};if(!validExportPayload(action,month,payload)||readAt<mutationStamp())return false;
 const key=exportSnapshotKey(action,month),snapshot=JSON.parse(JSON.stringify(payload));
 const old=await get(key).catch(()=>null);
 if(viewerKey()!==expectedViewer||token()!==expectedToken||old?.savedAt>readAt)return false;
 await put({key,kind:'system',system:action==='getScheduleDataSecure'?'schedule':'attendance',month,savedAt:readAt,size:safeSize(snapshot),data:snapshot});return true;
}
async function restoreSystemSnapshot(sys,options={}){
 const row=await getSystemSnapshot(sys);
 if(!row?.data)return null;
 if((sys==='attendance'||sys==='workhours')&&typeof window.p79ApplyAttendanceFullCache==='function'){
   await window.p79ApplyAttendanceFullCache(row.data,{showAll:options.showAll!==false,fromIndexedDb:true,silent:options.silent!==false});
 }
 return row;
}
async function storeApi(url,data,sys='',savedAt=Date.now()){
 const key=actionKey(url);
 const row={key,kind:'api',system:sys||currentSystem(),savedAt,size:safeSize(data),data};
 if(key)await put(row);
 if(sys){const u=urlInfo(url).u,scope=Object.fromEntries(['month','year','scope','type'].filter(k=>u?.searchParams.has(k)).map(k=>[k,u.searchParams.get(k)]));await put({key:systemKey(sys),kind:'system',system:sys,scope,savedAt:Date.now(),size:safeSize(data),data});}
}
function jsonResponse(data,cacheState='1'){
 return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json;charset=UTF-8','X-PORT79-CACHE':cacheState}});
}

async function getHistoryPreview(url){
 const info=urlInfo(url),key=actionKey(url),viewer=viewerKey(),credential=token();
 if(!credential||info.action!=='historyGetMonthData'||!key)return null;
 const row=await get(key).catch(()=>null);
 if(!row||viewer!==viewerKey()||credential!==token()||row.data?.ok!==true||row.savedAt<mutationStamp()||row.savedAt>Date.now()+60000)return null;
 // Historical previews are read-through caches, not permanent snapshots. An expired
 // vessel/attendance/schedule month must reach the formal cloud source again.
 const ttl=cacheFreshTtl(info.action,info.u);
 if(!(ttl>0)||Date.now()-row.savedAt>=ttl)return null;
 if(row.data.month&&row.data.month!==info.u.searchParams.get('month'))return null;
 return {...row.data,sourceLabel:'本機歷史快取 · '+fmtTime(row.savedAt)};
}
const rawFetch=window.fetch.bind(window);
function nativeFetch(input,init){
 const url=typeof input==='string'?input:input?.url||String(input);
 const method=String(init?.method||input?.method||'GET').toUpperCase(),info=urlInfo(url);
 const key=method==='GET'?actionKey(url):null;
 const viewer=viewerKey(),credential=token(),generation=mutationGeneration,startedAt=Date.now(),scope=displayScope();
 const requestCredentials=['token','userToken','gcToken','adminToken'].map(k=>info.u?.searchParams.get(k)).filter(Boolean);
 return rawFetch(input,init).then(response=>{
  if(key){
   readVersions.set(info.action,(readVersions.get(info.action)||0)+1);
   if(response.ok){
    // Parsing and both disk stores run in the background, never on the response path.
    void response.clone().json().then(async data=>{
     if(data?.ok!==true||data.retryable||!requestCredentials.length||requestCredentials.some(t=>t!==credential)||viewer!==viewerKey()||credential!==token()||!credential||generation!==mutationGeneration||scope!==displayScope())return;
     const writes=[storeApi(url,data,'',startedAt)];
     const sys={getLeaveData:'leave',hrGetEmployees:'hr',gcGetData:'efficiency',getHistoricalDataCatalog:'history'}[info.action];
     // Preserve the request scope so a downloaded month cannot masquerade as all data.
     if(sys)writes.push(put({key:systemKey(sys),kind:'system',system:sys,savedAt:startedAt,size:safeSize(data),scope:Object.fromEntries(['month','year','scope','type'].filter(k=>info.u.searchParams.has(k)).map(k=>[k,info.u.searchParams.get(k)])),data}));
     const month=info.u.searchParams.get('month');
     if(info.action==='getAttendanceMonthData'&&/^\d{4}-\d{2}$/.test(month||'')&&Array.isArray(data.records)&&(!data.month||data.month===month)){
      for(const target of ['attendance','workhours'])writes.push(put({key:systemKey(target)+'|'+month,kind:'system',system:target,month,savedAt:startedAt,size:safeSize(data),data}));
     }
     await Promise.allSettled(writes);
    }).catch(()=>{});
   }
  }
  return response;
 });
}
function coalescedNetwork(key,input,init,url){
 let p=inflightReads.get(key);
 if(!p){
  p=nativeFetch(input,init).finally(()=>{if(inflightReads.get(key)===p)inflightReads.delete(key)});
  inflightReads.set(key,p);
 }
 return p.then(r=>r.clone());
}

window.fetch=async function(input,init){
 const method=String(init?.method||'GET').toUpperCase();
 let url=typeof input==='string'?input:input?.url;
 const info=urlInfo(url);
 // 舊版 GET 也必須帶登入權杖；限定 Apps Script，不傳送到其他來源。
 if(method==='GET'&&info.u?.origin==='https://script.google.com'&&info.u.pathname.startsWith('/macros/s/')&&!['token','userToken','gcToken','adminToken'].some(k=>String(info.u.searchParams.get(k)||'').trim())){
  const tk=token();if(tk){info.u.searchParams.set('token',tk);url=info.u.toString();input=typeof input==='string'?url:new Request(url,input);}
 }

 if(method!=='GET'){
   const action=requestAction(input,init);
   const mutation=isMutationAction(action);
   if(mutation)markMutation();
   const r=await nativeFetch(input,init);
   if(r.ok&&mutation)markMutation();
   return r;
 }

 // 排班正式讀取帶有月版本與逾時控制；不可共用跨請求的 inflight fetch/快取。
 // 先讓排班專用完整 GET 經由原生 fetch，避免共用請求的 abort/response 影響正式讀取。
 if(window.P79FullRefreshRunning===true || init?.signal || init?.cache==='no-store' || ['getScheduleDataSecure','getAttendanceMainDirect'].includes(info.action)||info.u?.searchParams.get('fresh')==='1')return nativeFetch(input,init);
 const key=actionKey(url);
 if(!key)return nativeFetch(input,init);

 let cached=null;
 try{cached=await Promise.race([get(key),new Promise(resolve=>setTimeout(()=>resolve(null),40))])}catch(e){}
 const stamp=mutationStamp();
 if(cached&&Number(cached.savedAt||0)<stamp)cached=null;

 const action=urlInfo(url).action;
 const age=cached?Date.now()-Number(cached.savedAt||0):Infinity;
 const ttl=cacheFreshTtl(action,url);

 // Very recent data: answer immediately and skip a redundant GAS request.
 if(cached&&ttl>0&&age<=ttl)return jsonResponse(cached.data,'fresh');

 const network=coalescedNetwork(key,input,init,url);
 if(!cached||age>MAX_FALLBACK_AGE_MS)return network;

 const winner=await Promise.race([
  network.then(r=>({type:'network',r})).catch(e=>({type:'error',e})),
  new Promise(resolve=>setTimeout(()=>resolve({type:'cache'}),NETWORK_GRACE_MS))
 ]);
 if(winner.type==='network')return winner.r;
 if(winner.type==='error')return jsonResponse(cached.data,'fallback');
 network.catch(()=>{});
 return jsonResponse(cached.data,'stale');
};

function p79EnsureXlsx(){
 if(window.XLSX)return Promise.resolve(window.XLSX);
 if(window.__p79XlsxPromise)return window.__p79XlsxPromise;
 // 下載只在用到 試算表 時才執行；來源故障時依序備援，下一次可重新嘗試。
 const sources=[
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  'https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'
 ];
 window.__p79XlsxPromise=(async()=>{
  let lastError=null;
  for(const src of sources){
   if(window.XLSX)return window.XLSX;
   try{
    await new Promise((resolve,reject)=>{
     const tag=document.createElement('script');
     tag.src=src;tag.async=true;tag.dataset.p79XlsxLazy='1';
     let settled=false;
     const timer=setTimeout(()=>finish(new Error('試算表 下載超時')),12000);
     function finish(error){
      if(settled)return;
      settled=true;clearTimeout(timer);
      tag.onload=null;tag.onerror=null;
      if(error){tag.remove();reject(error)}
      else resolve();
     }
     tag.onload=()=>window.XLSX?finish(null):finish(new Error('試算表 元件不完整'));
     tag.onerror=()=>finish(new Error('試算表 來源連線失敗'));
     document.head.appendChild(tag);
    });
    if(window.XLSX)return window.XLSX;
   }catch(error){lastError=error}
  }
  throw new Error('所有 試算表 下載來源均無法使用，請檢查網路連線：'+(lastError?.message||''));
 })().catch(error=>{window.__p79XlsxPromise=null;throw error});
 return window.__p79XlsxPromise;
}
window.p79EnsureXlsx=p79EnsureXlsx;

function buildUrl(action,params={}){
 const base=gasUrl();if(!base)throw new Error('找不到 Google Apps Script 網址');
 const u=new URL(base);u.searchParams.set('action',action);Object.entries(params).forEach(([k,v])=>{if(v!==undefined&&v!==null&&v!=='')u.searchParams.set(k,String(v))});
 // Downloads use nativeFetch, so they do not pass through the fetch auth wrapper.
 if(u.origin==='https://script.google.com'&&u.pathname.startsWith('/macros/s/')&&!['token','userToken','gcToken','adminToken'].some(k=>String(u.searchParams.get(k)||'').trim())){
  const t=token();if(t)u.searchParams.set('token',t);
 }
 u.searchParams.set('_',Date.now());return u.toString();
}
async function fetchJson(action,params={},sys='',readOptions={}){
 // Only explicit interactive batches use the short bound; scheduled reads
 // and business operations retain the original 60-second timeout.
 const timeoutMs=readOptions?.interactive===true?30000:DOWNLOAD_TIMEOUT_MS;
 // Startup must not hold the whole desktop session on a slow historical
 // catalog. A real failure is still reported as incomplete, never success.
 const boundedTimeoutMs=action==='getHistoricalDataCatalog'&&readOptions?.resumeExisting===true?
  12000:timeoutMs;
 const viewer=viewerKey(),credential=token();
 if(!credential)throw Object.assign(new Error('請先由首頁重新登入，再下載資料'),{code:'P79_AUTH'});
 let url=buildUrl(action,params),lastError;
 const primary=new URL(url),canonical=new URL(CANONICAL_GAS_URL);
 if(!validDownloadGasUrl(primary.toString()))throw new Error('雲端網址設定不正確，請由首頁重新進入系統');
 const labels={getAttendanceMonths:'考勤月份清單',getAttendanceEmployeeMaster:'員工主檔',getAttendanceMonthData:'考勤月份資料',getAttendanceMainDirect:'考勤主表',getLeaveData:'請假',getScheduleDataSecure:'排班',gcGetData:'效率',hrGetEmployees:'人資',getHistoricalDataCatalog:'歷史資料',historyGetMonthData:'歷史月份資料'};
 const label=labels[action]||'雲端資料';
 for(let attempt=0;attempt<4;attempt++){
  const c=new AbortController();let timedOut=false,data;
  const to=setTimeout(()=>{timedOut=true;c.abort()},boundedTimeoutMs);
  try{
   if(viewerKey()!==viewer||token()!==credential)throw Object.assign(new Error('登入狀態已變更，請重新開啟快取中心'),{code:'P79_AUTH'});
   const r=await rawFetch(url,{method:'GET',cache:'no-store',redirect:'follow',signal:c.signal});
   const raw=await r.text();
   if(!r.ok)throw Object.assign(new Error(label+'：HTTP '+r.status),{status:r.status,retryable:[404,408,429,500,502,503,504].includes(r.status),code:'P79_TRANSPORT'});
   try{data=JSON.parse(raw)}catch(_){throw Object.assign(new Error(label+'：雲端回傳網頁，部署網址可能已失效'),{retryable:true,code:'P79_TRANSPORT'})}
   if(!data||typeof data!=='object')throw new Error(label+'：雲端資料格式不正確');
   if(data.ok===false||data.retryable){
    const message=String(data.error||'雲端暫時無法讀取');
    const auth=/請.*登入|登入.*(?:逾時|過期|不存在|失效|重新)|(?:token|憑證).*(?:失效|過期|不存在)/i.test(message);
    // A transient server lock may be returned without retryable:true by older deployments.
    // GET requests are read-only and safe to retry; never retry auth/permission failures.
    const busyRead=/雲端目前正在(?:更新|處理)|資料(?:更新中|處理中)|cloud (?:busy|updating)/i.test(message);
    const permission=/沒有.*權限|無權|禁止|拒絕|未授權|permission denied/i.test(message);
    const delay=Number(data.retryAfterMs);
    throw Object.assign(new Error(label+'：'+message),{
     code:auth?'P79_AUTH':'P79_CLOUD',
     retryable:!auth&&!permission&&(data.retryable===true||busyRead),
     busyRetry:!auth&&!permission&&busyRead,
     retryAfterMs:Number.isFinite(delay)&&delay>0?Math.min(5000,Math.max(500,delay)):0
    });
   }
   if(viewerKey()!==viewer||token()!==credential)throw Object.assign(new Error('登入狀態已變更，未保存其他帳號資料'),{code:'P79_AUTH'});
  }catch(error){
   if(timedOut||error?.name==='AbortError')error=Object.assign(new Error(label+'：雲端讀取逾時（'+Math.round(boundedTimeoutMs/1000)+' 秒），請稍後重試'),{retryable:true,code:'P79_TRANSPORT'});
   else if(error?.name==='TypeError')error=Object.assign(new Error(label+'：無法連接雲端，請檢查網路'),{retryable:true,code:'P79_TRANSPORT'});
   lastError=error;
   if(!error.retryable||attempt===3||(attempt>=1&&!error.busyRetry))throw error;
   // Only safe reads are retried. A retired deployment may recover through the
   // same official /exec URL used by the system entrance; never change access.
   const next=new URL(url);
   if(error.status===404||/回傳網頁/.test(error.message)){
    next.protocol=canonical.protocol;next.host=canonical.host;next.pathname=canonical.pathname;
   }
   next.searchParams.set('_',String(Date.now()+attempt+1));url=next.toString();
   if(error.busyRetry){
    const waitMs=error.retryAfterMs||[750,1500,2500][attempt];
    setProgress(label+'：雲端更新中，等待後自動重試（'+(attempt+2)+'/4），已成功的本機資料不會清除…');
    await new Promise(resolve=>setTimeout(resolve,waitMs));
   }else setProgress(label+'連線未完成，正在重試一次…');
   continue;
  }finally{clearTimeout(to)}
  readVersions.set(action,(readVersions.get(action)||0)+1);
  // Storage failures must not trigger another cloud request.
  if(typeof readOptions.startupGuard==='function'&&!readOptions.startupGuard())throw Object.assign(new Error('登入狀態已變更，拒絕保存'),{code:'P79_SCOPE'});
  await storeApi(url,data,sys);
  if(new URL(url).pathname!==primary.pathname)recoveredGasUrl=CANONICAL_GAS_URL;
  return data;
 }
 throw lastError;
}
const monthDeltaFields={
 getAttendanceMonthRaw:['records'],
 getAttendanceMonthData:['records'],
 getAttendanceMainDirect:['records'],
 getScheduleDataSecure:['employees','schedules','scheduleGroups','leaveRecords','leaveCoverAssignments','leaveCoverCancellations']
};
function monthRowCanonical(value){
 if(Array.isArray(value))return '['+value.map(monthRowCanonical).join(',')+']';
 if(value!==null&&typeof value==='object')
  return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+monthRowCanonical(value[key])).join(',')+'}';
 return JSON.stringify(value);
}
const monthDeltaUnsupported=new Set();
async function readMonthDelta(action,month,prior,{url,credential,signal,allowMissing=false}={}){
 const fields=monthDeltaFields[action];
 url=url||gasUrl();credential=credential||token();
 if(!fields||!prior||!credential||!validDownloadGasUrl(url)||!window.crypto?.subtle||monthDeltaUnsupported.has(url))return null;
 const viewer=viewerKey(),scope=displayScope(),stamp=mutationStamp(),sessionToken=token();
 const assertContext=()=>{
  if(viewerKey()!==viewer||displayScope()!==scope||mutationStamp()!==stamp||token()!==sessionToken)
   throw Object.assign(Error('帳號、權限或資料已變更，已保留原有快取'),{code:'P79_SCOPE'});
 };
 const manifest={},encoder=new TextEncoder();
 for(const field of fields){
  const rows=prior[field];
  if(!Array.isArray(rows)||!rows.length||rows.length>25000)continue;
  const hashes=[];
  for(let start=0;start<rows.length;start+=256){
   const batch=await Promise.all(rows.slice(start,start+256).map(async row=>{
    const bytes=new Uint8Array(await window.crypto.subtle.digest('SHA-256',encoder.encode(monthRowCanonical(row))));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
   }));
   hashes.push(...batch);
  }
  manifest[field]=hashes;
 }
 if(!Object.keys(manifest).length&&!(allowMissing&&prior.records?.length===0))return null;
 assertContext();
 if(signal?.aborted)throw signal.reason;
 const controller=new AbortController(),interrupt=()=>controller.abort();
 signal?.addEventListener('abort',interrupt,{once:true});
 const timeout=setTimeout(interrupt,45000);
 try{
  const response=await rawFetch(url,{method:'POST',cache:'no-store',redirect:'follow',signal:controller.signal,
   headers:{'Content-Type':'text/plain;charset=UTF-8'},
   body:JSON.stringify({action:'getMonthRowDelta',read:action,month,token:credential,manifest})});
  if(!response.ok)throw Object.assign(Error('雲端增量同步 HTTP '+response.status),{code:response.status===401?'P79_AUTH':response.status===403?'P79_PERMISSION':'P79_TRANSPORT',retryable:[408,429,500,502,503,504].includes(response.status)});
  const data=await response.json();
  assertContext();
  if(data?.ok===false&&/未知操作:\s*\[getMonthRowDelta\]/i.test(String(data.error||''))){
   monthDeltaUnsupported.add(url);return null;
  }
  if(data?.ok!==true||data.retryable){
   const message=String(data?.error||'增量同步回應未完成');
   const auth=/登入.*(?:過期|失效|逾時|重新)|請.*登入|(?:token|憑證).*(?:過期|失效)/i.test(message);
   const denied=/沒有.*權限|無權|禁止|拒絕|未授權|permission denied/i.test(message);
   throw Object.assign(Error(message),{code:auth?'P79_AUTH':denied?'P79_PERMISSION':'P79_CLOUD',retryable:!auth&&!denied&&(data?.retryable===true||/忙碌|更新中|處理中|正在(?:處理|更新)|逾時/i.test(message))});
  }
  // A successful but incompatible delta is not authority to apply changes.
  // Caller may read the exact current month through its established safe GET.
  if(data.month!==month||data.rowDelta?.version!==1)return null;
  const changes=data.rowDelta.changes;
  if(!changes||typeof changes!=='object'||Array.isArray(changes))return null;
  for(const [field,entries] of Object.entries(changes)){
   if(!fields.includes(field)||!Array.isArray(entries)||!manifest[field])return null;
   data[field]=entries.map(entry=>{
    if(typeof entry!=='number'||entry>=0)return entry;
    const index=-entry-1;
    if(!Number.isInteger(index)||index>=prior[field].length)throw Error('本機快取索引不完整');
    return prior[field][index];
   });
  }
  delete data.rowDelta;
  return data;
 }catch(error){
  if(error?.name==='AbortError'||error instanceof TypeError)
   throw Object.assign(Error('雲端增量同步連線未完成，已保留原有快取'),{code:'P79_TRANSPORT',retryable:true});
  throw error;
 }finally{
  clearTimeout(timeout);
  signal?.removeEventListener('abort',interrupt);
 }
}
async function readScheduleMonthDelta(month,options={}){
 if(options.url&&options.url!==gasUrl())return null;
 let timer;
 try{
  const row=await Promise.race([getSchedulePreview(month,{strict:true,versionCheckOnly:true}),
   new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1200);})]);
  return readMonthDelta('getScheduleDataSecure',month,row?.data,options);
 }finally{clearTimeout(timer);}
}
async function saveSystemSnapshot(sys,data,options={}){
 await put({key:systemKey(sys),kind:'system',system:sys,savedAt:Date.now(),size:safeSize(data),data},options);
 return data;
}
function attendanceRecordStableKey(r){
 const id=String(r?.id||'').trim();if(id)return 'id:'+id;
 const sk=String(r?.sourceEventKey||r?.eventKey||'').trim();if(sk)return 'key:'+sk;
 return ['row',String(r?.empId||r?.attNo||r?.name||''),String(r?.timeStr||''),String(r?.type||r?.action||r?.status||'')].join('|');
}
function mergeAttendanceRows(rows){
 const m=new Map();(rows||[]).forEach(r=>{if(!r||typeof r!=='object')return;m.set(attendanceRecordStableKey(r),r)});return [...m.values()];
}
async function applyAttendanceSnapshotToPage(snapshot,showAll=true){
 try{
  if(typeof window.p79ApplyAttendanceFullCache==='function'){
   return await window.p79ApplyAttendanceFullCache(snapshot,{showAll});
  }
 }catch(e){console.warn('套用考勤完整快取失敗',e)}
 return null;
}
const attendanceDownloads=new Map();
function downloadAttendanceDatabase(targetSys='attendance',onProgress,readOptions={}){
 const key=viewerKey()+'|'+token()+'|'+gasUrl();
 if(attendanceDownloads.has(key))return attendanceDownloads.get(key);
 const pending=readAttendanceDatabase(targetSys,onProgress,readOptions).finally(()=>{if(attendanceDownloads.get(key)===pending)attendanceDownloads.delete(key)});
 attendanceDownloads.set(key,pending);return pending;
}
function verifyAttendanceDownloadContext(expected){
 if(typeof expected.guard==='function'&&!expected.guard())throw Object.assign(new Error('背景下載已停止'),{code:'P79_SCOPE'});
 if(expected.token!==token()||expected.viewer!==viewerKey())
  throw Object.assign(new Error('登入帳號或憑證確實已變更；未保存舊帳號的考勤資料，請重新登入'),{code:'P79_AUTH'});
 if(expected.scope!==displayScope()||expected.endpoint!==gasUrl())
  throw Object.assign(new Error('管理權限範圍在下載期間已更新；為避免不同範圍資料混用，請重新核對後再下載'),{code:'P79_SCOPE'});
 if(expected.stamp!==mutationStamp())
  throw Object.assign(new Error('考勤下載期間偵測到其他資料修改，已保留原快取並停止儲存舊版本；請重新下載考勤'),{code:'P79_MUTATION'});
}
async function readAttendanceDatabase(targetSys='attendance',onProgress,readOptions={}){
 const t=token(),viewer=viewerKey(),scope=displayScope(),stamp=mutationStamp();
 const expected={token:t,viewer,scope,stamp,endpoint:gasUrl(),guard:readOptions.startupGuard};
 if(!t)throw new Error('找不到登入 Token，請重新由首頁登入');
 // A full 22-month snapshot can take several seconds to restore from disk.
 let previous=await getDisplaySnapshot('attendance',{timeoutMs:10000}).catch(()=>null);
 // A local mutation invalidates display data, but an older exact-scope snapshot
 // can still be a candidate for a live revision check. Never display it as fresh.
 if(!previous){
  const candidate=await getSystemSnapshot('attendance').catch(()=>null);
  verifyAttendanceDownloadContext(expected);
  if(candidate?.data?.ok===true&&candidate.data.fullDatabase===true&&candidate.displayScope===scope&&
     candidate.cacheEndpoint===gasUrl()&&candidate.savedAt>0&&candidate.savedAt<=Date.now()+60000)previous=candidate;
 }
 const manual=readOptions.allowRollingDownload===true&&readOptions.checkOnly!==true;
 if(readOptions.checkOnly===true&&!previous?.data?.fullDatabase)return {deferred:true};
 const revisionChanged=()=>Object.assign(Error('雲端考勤仍有異動；已保存逐月續傳資料，將自動重新核對'),{code:'P79_ATTENDANCE_REVISION',retryable:true});
 const readMeta=()=>fetchJson('getSyncMeta',{token:t},'',readOptions);
 const readCatalog=()=>fetchJson('getAttendanceMonths',{token:t},'',readOptions);
 const readMaster=()=>fetchJson('getAttendanceEmployeeMaster',{token:t},'',readOptions);
 const before=await readMeta();
 onProgress?.('attendance',0,0,'catalog','核對雲端月份清單（尚未下載月份）');
 const catalog=await readCatalog();
 if(!Array.isArray(catalog?.months))throw new Error('考勤月份清單格式不正確，請重新下載');
 const months=[...new Set((Array.isArray(catalog?.months)?catalog.months:[]).filter(m=>/^\d{4}-\d{2}$/.test(String(m))))].sort();
 if(!months.length)months.push(ymNow());

 onProgress?.('attendance',0,0,'master','核對員工主檔及已下載版本（尚未下載月份）');
 const master=await readMaster();
 if(!Array.isArray(master?.employees))throw new Error('員工主檔格式不正確，已保留原有快取');
 const employees=master.employees;
 // Source-specific checkpoints are delta bases, never proof of current data.
 const cloudRevision=String(before?.revision||'');
 const masterSignature=JSON.stringify(employees);
 const checkpointKey=month=>systemKey('attendance')+'|checkpoint|'+month;
 async function checkpointMonth(month){
  const row=await get(checkpointKey(month)).catch(()=>null);
  verifyAttendanceDownloadContext(expected);
  if(!row||!currentViewerRow(row)||row.kind!=='system'||row.system!=='attendance'||
     row.displayScope!==scope||row.cacheEndpoint!==expected.endpoint||
     row.savedAt<=0||row.savedAt>Date.now()+60000||row.data?.month!==month)return null;
  const d=row.data;
  if([2,3].includes(d.checkpointSchema)&&Array.isArray(d.history)&&Array.isArray(d.direct))return {history:d.history,direct:d.direct,readAt:d.readAt,sourceRevision:d.checkpointSchema===3?String(d.sourceRevision||''):'',masterSignature:d.masterSignature||''};
  if(Array.isArray(d.rows))return {history:d.rows,direct:d.rows};
  return null;
 }
 async function storeMonthCheckpoint(month,result){
  verifyAttendanceDownloadContext(expected);
  const data={ok:true,month,checkpointSchema:3,history:result.history,direct:result.direct,readAt:result.readAt,sourceRevision:result.sourceRevision||'',masterSignature};
  try{await put({key:checkpointKey(month),kind:'system',system:'attendance',savedAt:Date.now(),
    displayScope:scope,cacheEndpoint:expected.endpoint,size:safeSize(data),data});}
  catch(error){console.warn('考勤月份續傳資料暫時無法保存',String(error?.message||error));}
  verifyAttendanceDownloadContext(expected);
 }
 // The catalog alone has no revision. Compare an explicit cloud revision and the
 // authenticated scoped master, never a timestamp or another viewer's folder.
 const old=previous?.data;
 if(before?.revision&&old?.sourceRevision===String(before.revision)&&old.fullDatabase===true&&
    previous.cacheEndpoint===gasUrl()&&previous.displayScope===scope&&
    JSON.stringify(old.months)===JSON.stringify(months)&&JSON.stringify(old.employees)===JSON.stringify(employees)&&
    months.every(month=>old.monthStats?.some(m=>m.month===month&&m.ok===true))&&Array.isArray(old.records)){
  verifyAttendanceDownloadContext(expected);
   const confirmed=await readMeta();
  verifyAttendanceDownloadContext(expected);
   if(String(confirmed?.revision||'')===String(before.revision)){
   // The exact cloud revision, months and scoped roster were checked twice.
   // On automatic startup, a still-valid local full snapshot needs no rewrite.
   // Refresh its timestamp before the 24-hour reuse window expires, or after
   // a local edit; an unchanged verified snapshot does not invalidate the preview.
   const canKeepAttendance=readOptions.checkOnly===true&&previous.savedAt>=stamp&&
    Date.now()-Number(previous.savedAt)<12*60*60*1000;
   if((!Array.isArray(readOptions.authorizedSystems)||readOptions.authorizedSystems.includes('attendance'))&&!canKeepAttendance)
    await saveSystemSnapshot('attendance',old,{preserveAttendancePreview:previous.savedAt>=stamp});
   if(!Array.isArray(readOptions.authorizedSystems)||readOptions.authorizedSystems.includes('workhours')){
    // Startup prepares the real workhours month separately when authorized.
    // Keep the original full mirror behavior for manual downloads and older callers.
    const reuseWorkhours=readOptions.checkOnly===true&&canKeepAttendance&&
     await getDisplaySnapshot('workhours',{timeoutMs:1500}).catch(()=>null);
    verifyAttendanceDownloadContext(expected);
    if(!reuseWorkhours||reuseWorkhours.displayScope!==scope||reuseWorkhours.cacheEndpoint!==expected.endpoint||
       reuseWorkhours.data?.fullDatabase!==true||reuseWorkhours.data?.sourceRevision!==old.sourceRevision||
       !Array.isArray(reuseWorkhours.data?.records)||
       JSON.stringify(reuseWorkhours.data?.months)!==JSON.stringify(months)||
       JSON.stringify(reuseWorkhours.data?.employees)!==JSON.stringify(employees)||
       !Array.isArray(reuseWorkhours.data?.monthStats)||
       reuseWorkhours.data.monthStats.length!==months.length||
       !months.every(m=>reuseWorkhours.data.monthStats.some(x=>x.month===m&&x.ok===true))||
       Date.now()-Number(reuseWorkhours.savedAt)>=12*60*60*1000)
     await saveSystemSnapshot('workhours',old);
   }
   onProgress?.('attendance',months.length,months.length,'reused','雲端版本未變，重用電腦完整快取（未下載月份）');
   if(targetSys==='attendance'||targetSys==='workhours')await applyAttendanceSnapshotToPage(old,true);
   return {...old,reusedCache:true};
   }
 }

 const incrementalOnly=readOptions.checkOnly===true;
 // Existing deployments can lack the new manifest route. Automatic navigation
 // never falls back to scanning every historical month in that case.
 const legacyScanAllowed=readOptions.allowLegacyMonthScan===true||!incrementalOnly;
 if(incrementalOnly&&(!cloudRevision||!window.crypto?.subtle||
    previous?.cacheEndpoint!==gasUrl()||previous?.displayScope!==scope))return {deferred:true};

 // Native Windows: two bounded read-only workers; browser: existing sequential behavior.
 // Each worker makes at most one GAS request at a time and stores no full snapshot
 // until all months and the final account/version checks succeed.
 const oldRecordsByMonth=new Map();
 if(previous?.cacheEndpoint===gasUrl()&&previous?.displayScope===scope&&Array.isArray(old?.records)){
  for(const row of old.records){
   const part=String(row.timeStr||row.date||'').match(/^(\d{4})[-/](\d{1,2})/);
   if(!part)continue;
   const key=part[1]+'-'+part[2].padStart(2,'0');
   if(!oldRecordsByMonth.has(key))oldRecordsByMonth.set(key,[]);
   oldRecordsByMonth.get(key).push(row);
  }
 }
 const workerCount=window.chrome?.webview?.postMessage?2:1;
 const hashPattern=/^[A-Za-z0-9_-]{43}$/;
 async function pairDigest(pair){
  const digest=async rows=>{const bytes=new Uint8Array(await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(monthRowCanonical(rows))));return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
  return {history:await digest(pair.history),direct:await digest(pair.direct)};
 }
 const samePair=(a,b)=>!!a&&!!b&&a.history===b.history&&a.direct===b.direct;
 async function fetchMonthVersions(){
  if(!window.crypto?.subtle||!months.length||months.length>120)return null;
  verifyAttendanceDownloadContext(expected);
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),90000);
  try{
   const r=await rawFetch(expected.endpoint,{method:'POST',cache:'no-store',redirect:'follow',signal:ctl.signal,headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({action:'getMonthRowDelta',read:'getAttendanceMonthVersions',month:months[0],months,token:t})});
   verifyAttendanceDownloadContext(expected);
   if(r.status===401||r.status===403)throw Object.assign(Error('考勤月份版本權限核對失敗'),{code:r.status===401?'P79_AUTH':'P79_PERMISSION'});
   if(!r.ok)return null;
   const d=await r.json();verifyAttendanceDownloadContext(expected);
   if(d?.ok===false&&/登入.*(?:失效|過期|逾時)|請.*登入|沒有.*權限|無權|未授權/.test(String(d.error||'')))throw Object.assign(Error(String(d.error)),{code:'P79_AUTH'});
   if(d?.ok!==true||d.attendanceMonthVersions!==1||!d.versions||Object.keys(d.versions).length!==months.length||!months.every(m=>hashPattern.test(d.versions[m]?.history||'')&&hashPattern.test(d.versions[m]?.direct||'')))return null;
   return d.versions;
  }catch(e){verifyAttendanceDownloadContext(expected);if(['P79_AUTH','P79_PERMISSION','P79_SCOPE','P79_MUTATION'].includes(e?.code))throw e;return null;}
  finally{clearTimeout(timer);}
 }
 let monthVersions=null;
 const checkpoints=await Promise.all(months.map(checkpointMonth));
 // A partial download can already have source checkpoints even before a full
 // snapshot is verified. Use them when resuming after a live revision change.
 if(incrementalOnly||checkpoints.some(Boolean)){
  onProgress?.('attendance',0,0,'catalog','核對考勤月份版本清單（未下載考勤紀錄）');
  monthVersions=await fetchMonthVersions();
  if(!monthVersions&&(!legacyScanAllowed||readOptions.resumeExisting))return {deferred:true,monthVersionsUnavailable:true};
 }
 let monthResults;
 const deltaOnly=incrementalOnly;
 const validMonth=(d,month)=>d?.ok===true&&Array.isArray(d.records)&&(!d.month||String(d.month)===month);
 async function readMonth(month,prior,revision){
  verifyAttendanceDownloadContext(expected);
  const date=new Date(month+'-01T00:00:00Z');
  const adjacent=offset=>new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+offset,1)).toISOString().slice(0,7);
  const base=oldRecordsByMonth.has(month)?[-1,0,1].flatMap(offset=>oldRecordsByMonth.get(adjacent(offset))||[]):null;
  const resume=prior||await checkpointMonth(month);
  // Resume completed months only for the same authenticated revision and master.
  // The initial and final cloud revision checks still bound the entire pass.
  if(revision&&resume?.sourceRevision===revision&&resume.masterSignature===masterSignature&&Number.isFinite(resume.readAt)&&resume.readAt>=stamp){
   return {month,history:resume.history,direct:resume.direct,readAt:resume.readAt,sourceRevision:revision,masterSignature,ok:true,reused:true,rows:mergeAttendanceRows(resume.history.concat(resume.direct))};
  }
  const read=async(action,rows)=>{
   const candidate=Array.isArray(rows)?{records:rows}:base?{records:base}:null;
   const updated=await readMonthDelta(action,month,candidate||(deltaOnly?{records:[]}:null),{allowMissing:deltaOnly});
   if(updated){if(!validMonth(updated,month))throw Error('考勤增量月份格式不正確：'+month);return updated;}
   if(deltaOnly)throw Object.assign(Error('此環境的逐筆同步尚未就緒'),{code:'P79_DELTA_UNAVAILABLE'});
   const data=await fetchJson(action,{month,token:t},'',readOptions);
   if(!validMonth(data,month))throw Error('考勤月份資料格式不正確：'+month);
   return data;
  };
  const d=await read('getAttendanceMonthData',resume?.history),direct=await read('getAttendanceMainDirect',resume?.direct);
  verifyAttendanceDownloadContext(expected);
  const result={month,history:d.records,direct:direct.records,readAt:Date.now(),sourceRevision:revision,masterSignature,ok:true,rows:mergeAttendanceRows(d.records.concat(direct.records))};
  await storeMonthCheckpoint(month,result);return result;
 }
 async function readPass(priors,phase,revision){
  let next=0,completed=0,fatal=null;const results=new Array(months.length),queue=[];
  // Count only changed/missing months as sync work. Matching local sources
  // are used without row-delta or full-month requests.
  for(let i=0;i<months.length;i++){
   const month=months[i],prior=priors?.[i]||await checkpointMonth(month);
   if(monthVersions&&prior&&Array.isArray(prior.history)&&Array.isArray(prior.direct)&&samePair(await pairDigest(prior),monthVersions[month])){
    results[i]={month,history:prior.history,direct:prior.direct,readAt:prior.readAt||Date.now(),sourceRevision:revision,masterSignature,ok:true,reused:true,rows:mergeAttendanceRows(prior.history.concat(prior.direct))};
   }else queue.push({i,month,prior});
  }
  const syncTotal=queue.length;
  if(monthVersions)onProgress?.('attendance',0,syncTotal,'detail','本機沿用 '+(months.length-syncTotal)+'/'+months.length+' 月；'+(syncTotal?'異動或缺少 '+syncTotal+' 月，增量同步':'所有月份版本一致，無須下載'));
  if(!syncTotal)return results;
  async function worker(){
   while(next<syncTotal&&!fatal){
    const {i,month,prior}=queue[next++];
    try{
     onProgress?.('attendance',completed,syncTotal,'month',phase+' '+month+'｜已完成 '+completed+'/'+syncTotal+' 月');
     // If the manifest says this source changed, the global-revision shortcut
     // must not bypass the actual row delta. Compare the resulting fingerprints.
     const candidate=monthVersions&&prior?{...prior,sourceRevision:''}:prior;
     results[i]=await readMonth(month,candidate,revision);
     if(monthVersions&&!samePair(await pairDigest(results[i]),monthVersions[month]))throw revisionChanged();
     completed++;
     onProgress?.('attendance',completed,syncTotal,'monthDone',(results[i].reused?'沿用本機 '+month:phase+' '+month+' 完成')+'｜'+completed+'/'+syncTotal+' 月');
    }catch(error){fatal=fatal||error;return;}
   }
  }
  await Promise.all(Array.from({length:Math.min(workerCount,syncTotal)},()=>worker()));
  if(fatal)throw fatal;verifyAttendanceDownloadContext(expected);return results;
 }
 async function verifyCatalogAndMaster(){
  const c=await readCatalog(),m=await readMaster();
  verifyAttendanceDownloadContext(expected);
  const list=Array.isArray(c?.months)?[...new Set(c.months.filter(v=>/^\d{4}-\d{2}$/.test(String(v))))].sort():null;
  if(list&&!list.length)list.push(ymNow());
  if(!list||!Array.isArray(m?.employees)||JSON.stringify(list)!==JSON.stringify(months)||JSON.stringify(m.employees)!==JSON.stringify(employees))throw revisionChanged();
 }
 try{monthResults=await readPass(checkpoints,incrementalOnly?'增量核對':'讀取',cloudRevision);}
 catch(error){if(error?.code==='P79_DELTA_UNAVAILABLE')return {deferred:true};throw error;}
 let passRevision=cloudRevision,after=await readMeta();
 verifyAttendanceDownloadContext(expected);
 const stable=()=>!!passRevision&&String(after?.revision||'')===passRevision;
 if(!stable()){
  onProgress?.('attendance',months.length,months.length,'detail','雲端版本已更新，保留月份資料並補核異動');
  await verifyCatalogAndMaster();
  // Historical corrections are possible: verify every month with its own
  // source hashes rather than assuming only the current month changed.
  passRevision=String(after?.revision||'');
  monthVersions=await fetchMonthVersions();
  if(!monthVersions&&!readOptions.allowLegacyMonthScan)return {deferred:true,monthVersionsUnavailable:true};
  try{monthResults=await readPass(monthResults,'補核異動',passRevision);}
  catch(error){if(error?.code==='P79_DELTA_UNAVAILABLE')return {deferred:true};throw error;}
  after=await readMeta();verifyAttendanceDownloadContext(expected);
 }
 const monthStats=monthResults.map(x=>({month:x.month,count:x.rows.length,ok:true,readAt:x.readAt}));
 const allRecords=mergeAttendanceRows(monthResults.flatMap(x=>x.rows));
 if(!stable()){
  if(!manual)throw revisionChanged();
  await verifyCatalogAndMaster();
  // A rolling download is kept separate; it must never replace the verified
  // attendance/export snapshot or be applied to the attendance page.
  const rolling={ok:true,action:'port79AttendanceRollingDownload',fullDatabase:false,verificationPending:true,sourceRevision:'',
   generatedAt:Date.now(),months,monthStats,records:allRecords,employees,recordCount:allRecords.length,employeeCount:employees.length};
  await put({key:systemKey('attendance')+'|rolling-download',kind:'system',system:'attendance',
   displayScope:scope,cacheEndpoint:expected.endpoint,savedAt:Date.now(),size:safeSize(rolling),data:rolling});
  verifyAttendanceDownloadContext(expected);
  onProgress?.('attendance',months.length,months.length,'downloaded','所有月份已保存；最新版本待核對（不覆蓋正式快取）');
  return rolling;
 }
 const snapshot={
  sourceRevision:passRevision,
  ok:true,action:'port79AttendanceFullCache',fullDatabase:true,
  generatedAt:Date.now(),months,monthStats,records:allRecords,employees,
  recordCount:allRecords.length,employeeCount:employees.length,
  revision:String(master?.revision||catalog?.revision||'')
 };
 if(!Array.isArray(readOptions.authorizedSystems)||readOptions.authorizedSystems.includes('attendance'))await saveSystemSnapshot('attendance',snapshot);
 if(!Array.isArray(readOptions.authorizedSystems)||readOptions.authorizedSystems.includes('workhours'))await saveSystemSnapshot('workhours',snapshot);
 verifyAttendanceDownloadContext(expected);
 if(targetSys==='attendance'||targetSys==='workhours')await applyAttendanceSnapshotToPage(snapshot,true);
 return snapshot;
}
// Browser/WebView2 quick warm-up: no executable, no external folder and no
// automatic full-history download. The home screen may call preloadCurrent()
// during login; by default it warms only already verified local snapshots.
// Live preloading happens only when the operator explicitly clicks the quick
// prefetch control in the cache centre.
let quickPreloadPromise=null;
function permittedQuickSystems(){
 let session=null;
 try{session=JSON.parse(sessionStorage.getItem('port79_user_session')||
  sessionStorage.getItem('admin_session')||'null')}catch(_){}
 const role=String(session?.adminRole||session?.role||'').toLowerCase();
 if(!session||session.punchOnly===true||!['admin','superadmin'].includes(role)||!token())return [];
 const permissions=session.systemPermissions||{};
 return ['hr','schedule','leave'].filter(sys=>
   role==='superadmin'||['view','edit','manage'].includes(String(permissions[sys]||'').toLowerCase()));
}
function quickPreloadSameContext(ctx){
 return ctx.viewer===viewerKey()&&ctx.token===token()&&ctx.scope===displayScope()&&
   ctx.gas===gasUrl()&&ctx.stamp===mutationStamp()&&
   window.__port79CachedSessionRefreshPending!==true;
}
async function preloadCurrent(options={}){
 const network=options.network===true;
 if(window.__port79CachedSessionRefreshPending===true)return {status:'verifying',results:[]};
 const systems=permittedQuickSystems();
 if(!systems.length)return {status:'denied',results:[]};
 if(network&&quickPreloadPromise)return quickPreloadPromise;
 const ctx={viewer:viewerKey(),token:token(),scope:displayScope(),gas:gasUrl(),stamp:mutationStamp()};
 const task=(async()=>{
  const results=[];
  for(const sys of systems){
   if(!quickPreloadSameContext(ctx))return {status:'changed',results};
   const cached=await getDisplaySnapshot(sys,{timeoutMs:1200,month:sys==='efficiency'?ymNow():undefined}).catch(()=>null);
   if(!quickPreloadSameContext(ctx))return {status:'changed',results};
   if(cached&&(!network||Date.now()-Number(cached.savedAt||0)<30000)){
    options.onProgress?.(sys,'reused');
    results.push({system:sys,ok:true,reused:true});
    continue;
   }
   if(!network){
    results.push({system:sys,ok:false,skipped:true});
    continue;
   }
   options.onProgress?.(sys,'loading');
   try{
    if(window.navigator?.onLine===false)throw Error('瀏覽器目前離線');
    const data=await downloadSystem(sys,null,{interactive:true});
    if(!quickPreloadSameContext(ctx))return {status:'changed',results};
    if(data?.ok!==true)throw Error('雲端尚未回傳完整資料');
    options.onProgress?.(sys,'done');
    results.push({system:sys,ok:true});
   }catch(error){
    if(!quickPreloadSameContext(ctx))return {status:'changed',results};
    const message=String(error?.message||error);
    options.onProgress?.(sys,'error',message);
    results.push({system:sys,ok:false,error:message});
    if(['P79_AUTH','P79_SCOPE'].includes(error?.code))break;
   }
  }
  return {status:network?'completed':'local',results};
 })();
 if(!network)return task;
 quickPreloadPromise=task;
 try{return await task}finally{if(quickPreloadPromise===task)quickPreloadPromise=null}
}
window.addEventListener?.('port79-home-session-refreshed',()=>{void preloadCurrent().catch(()=>{});});
async function downloadSystem(sys,onProgress,readOptions={}){
 const t=token(),m=ymNow();
 if(sys==='attendance'||sys==='workhours')return downloadAttendanceDatabase(sys,onProgress,readOptions);
 if(sys==='leave')return fetchJson('getLeaveData',{token:t},sys,readOptions);
 if(sys==='schedule'){
  const started=Date.now();
  const data=await readScheduleMonthDelta(m);
  if(!data)return fetchJson('getScheduleDataSecure',{token:t,month:m},sys,readOptions);
  await storeSchedulePreview(m,data,viewerKey(),t,started);
  return saveSystemSnapshot(sys,data);
 }
 if(sys==='efficiency')return fetchJson('gcGetData',{token:t,month:m,scope:'month'},sys,readOptions);
 if(sys==='hr')return fetchJson('hrGetEmployees',{token:t},sys,readOptions);
 if(sys==='history'){
  // The seven-system startup is a catalog sync, not a bulk download of every
  // historical category. Existing month snapshots remain intact and the
  // History page fetches a requested month when opened. In particular,
  // one slow vessel month may not turn a valid catalog into endless 6/7.
  const catalog=await fetchJson('getHistoricalDataCatalog',{token:t},sys,readOptions);
  if(!catalog||catalog.ok!==true)throw new Error('歷史月份目錄尚未取得');
  if(readOptions?.prefetchHistoricalMonths===true){
   for(const type of ['attendance','schedule','vessel']){
    try{await fetchJson('historyGetMonthData',{token:t,type,month:m},'',readOptions)}
    catch(e){
     if(['P79_AUTH','P79_SCOPE','P79_TRANSPORT'].includes(e?.code))throw e;
    }
   }
  }
  return catalog;
 }
 throw new Error('未知系統：'+sys);
}
// Successfully downloaded independent systems are persisted in IndexedDB, not
// just in lastAllDownload's page-local three-minute memory.
const SYSTEM_REUSE_MAX_AGE_MS=30*60*1000;
// Automatic app startup must resume verified IndexedDB data instead of
// downloading all seven systems again every 30 minutes. This is a bounded
// offline-first resume (24 h), not a claim that the cloud is unchanged;
// the explicit tray/cloud-center refresh still performs live cloud reads.
const SYSTEM_AUTO_RESUME_MAX_AGE_MS=24*60*60*1000;
async function startupCachedSystem(sys,scopeAtStart){
 if(!['attendance','workhours','leave','schedule','efficiency','hr','history'].includes(sys))return null;
 const snapshot=await getDisplaySnapshot(sys,{timeoutMs:['attendance','workhours'].includes(sys)?10000:3500}).catch(()=>null);
 if(!snapshot||snapshot.data?.ok!==true||snapshot.kind!=='system'||snapshot.system!==sys||
    snapshot.displayScope!==scopeAtStart||!Number.isFinite(Number(snapshot.savedAt)))return null;
 if(Date.now()-Number(snapshot.savedAt)>SYSTEM_AUTO_RESUME_MAX_AGE_MS)return null;
 if(sys==='efficiency'&&(snapshot.scope?.month||snapshot.month||snapshot.data?.month)!==ymNow())return null;
 if(sys==='schedule'&&snapshot.scope?.month&&snapshot.scope.month!==ymNow())return null;
 if(sys==='attendance'||sys==='workhours'){
  const data=snapshot.data;
  if(!data.fullDatabase||!Array.isArray(data.months)||!Array.isArray(data.monthStats)||
     data.monthStats.length!==data.months.length||data.monthStats.some(x=>x.ok!==true))return null;
 }
 return snapshot;
}

async function reusableSystemDownload(sys,scopeAtStart){
 if(!['leave','schedule','efficiency','hr','history'].includes(sys))return null;
 const snapshot=await getDisplaySnapshot(sys,{timeoutMs:3500}).catch(()=>null);
 if(!snapshot||snapshot.data?.ok!==true||snapshot.displayScope!==scopeAtStart)return null;
 if(Date.now()-Number(snapshot.savedAt)>SYSTEM_REUSE_MAX_AGE_MS)return null;
 if(snapshot.system!==sys||snapshot.kind!=='system')return null;
 // The current month is part of scoped, mutable efficiency results.
 if(sys==='efficiency'&&(snapshot.scope?.month||snapshot.month||snapshot.data?.month)!==ymNow())return null;
 return snapshot;
}

function localFirstCandidate(row,sys,ctx){
 if(!row||row.kind!=='system'||row.system!==sys||row.data?.ok!==true||row.data.retryable||row.data.fromCache===true||row.data.provisional||
    row.displayScope!==ctx.scope||row.cacheEndpoint!==ctx.endpoint||!Number.isFinite(row.savedAt)||row.savedAt<=0||row.savedAt>Date.now()+60000)return false;
 const d=row.data,q=row.scope||{},month=ctx.month;
 if(sys==='attendance')return d.fullDatabase===true&&Array.isArray(d.months)&&d.months.length>0&&Array.isArray(d.monthStats)&&
  d.monthStats.length===d.months.length&&d.months.every(m=>d.monthStats.some(x=>x.month===m&&x.ok===true))&&Array.isArray(d.records)&&Array.isArray(d.employees);
 if(sys==='schedule'||sys==='efficiency'){
  const markers=[q.month,row.month,d.month].filter(Boolean);
  if(!markers.length||markers.some(m=>m!==month)||q.year&&String(q.year)!==month.slice(0,4)||q.scope&&q.scope!=='month'||q.type)return false;
  if(sys==='schedule')return Array.isArray(d.employees)&&Array.isArray(d.schedules)&&Array.isArray(d.leaveRecords)&&Array.isArray(d.leaveCoverAssignments)&&d.schedules.every(r=>!r?.month||r.month===month);
  return Array.isArray(d.records)&&Array.isArray(d.shipMasters)&&Array.isArray(d.groups)&&Array.isArray(d.assignments);
 }
 if(Object.keys(q).some(k=>q[k]!==undefined&&q[k]!==''))return false;
 if(sys==='hr')return Array.isArray(d.employees);
 if(sys==='leave')return Array.isArray(d.employees)&&Array.isArray(d.leaveRecords)&&Array.isArray(d.leaveCoverAssignments);
 return false;
}
// The version endpoint also reports the special-day revision. The roster snapshot
// uses the schedule, leave and employee revisions, plus its month.
function scheduleSnapshotRevision(meta,month){
 if(meta?.ok!==true||meta.action!=='getScheduleSyncMeta'||meta.month!==month)return '';
 const parts=[meta.scheduleRevision,meta.leaveRevision,meta.employeeRevision];
 if(parts.some(v=>typeof v!=='string'||!/^\d+$/.test(v)))return '';
 return [...parts,month].join(':');
}
async function reuseLocalFirstSystem(sys,readOptions,ctx,onCheck){
 if(!['leave','schedule','efficiency','hr'].includes(sys))return null;
 const assertContext=()=>{if(!ctx.same())throw Object.assign(Error('登入、權限或資料版本已變更，停止本機續用'),{code:'P79_SCOPE'});};
 // Wait for actual stored snapshot, rather than treating slow disk reads as missing.
 const row=await getSystemSnapshot(sys).catch(()=>null);assertContext();
 if(!localFirstCandidate(row,sys,ctx))return null;
 const clean=row.savedAt>=ctx.stamp;
 const pending=()=>clean?{reused:true,detail:'沿用已下載本機資料（未重抓）；進入系統時核對正式雲端'}:null;
 if(sys==='efficiency'&&String(row.data.revision||'').trim()){
  onCheck?.('只核對效率雲端版本，不重抓作業明細');
  const meta=await fetchJson('gcGetSyncMeta',{gcToken:ctx.token},'',readOptions);assertContext();
  const revision=String(meta?.revision||'').trim();
  if(!revision)return pending();
  if(revision===String(row.data.revision).trim())return {reused:true,detail:'效率雲端版本未變，沿用本機資料（未重抓）'};
  return null;
 }
 if(sys==='schedule'){
  onCheck?.('只核對當月排班版本，不下載完整班表');
  let revision='';
  // Do not hash/upload the saved roster until the lightweight version has been checked.
  try{
   const meta=await fetchJson('getScheduleSyncMeta',{token:ctx.token,month:ctx.month},'',readOptions);assertContext();
   revision=scheduleSnapshotRevision(meta,ctx.month);
  }catch(e){
   assertContext();
   if(!/未知操作|未知 action|不支援/i.test(String(e?.message||'')))throw e;
  }
  if(revision&&revision===String(row.data.revision||'')&&clean)
   return {reused:true,detail:'排班雲端版本未變，直接沿用本機（未下載）'};
  onCheck?.(revision&&revision!==String(row.data.revision||'')?'排班版本已異動，增量同步變更項目':'逐筆核對排班內容');
  const data=await readMonthDelta('getScheduleDataSecure',ctx.month,row.data);assertContext();
  // A known changed version must never be reported as reused if delta is unavailable.
  if(!data)return revision&&revision!==String(row.data.revision||'')?null:pending();
  if(!localFirstCandidate({...row,data},sys,ctx))return null; // Revalidate this month via the established scoped read.
  await storeSchedulePreview(ctx.month,data,ctx.viewer,ctx.token,Date.now());assertContext();
  await saveSystemSnapshot(sys,data);assertContext();
  return {reused:false,detail:'當月排班已核對並同步異動資料'};
 }
 // HR and leave: no confirmed separate revision endpoint. Reuse local display only;
 // their ordinary authenticated page reads still verify official business data.
 return pending();
}

let lastAllDownload=null;
async function downloadAll(onProgress,options={},settledRows=null){
 if(options.autoResume===true)return downloadAllWithAutoResume(onProgress,{...options,autoResume:false});
 // Interactive Windows batches show usable independent system data before the
 // long multi-month attendance scan. The legacy API retains its original order.
 const fastFirst=options?.quickFirst===true;
 const resumeExisting=fastFirst&&options?.resumeExisting===true;
 // Homepage startup is not a request to download all historical attendance.
 // Manual cloud-centre downloads keep the existing complete, verified path.
 const automaticStartup=options?.automaticStartup===true;
 const localFirst=fastFirst&&options?.localFirst===true;
 // Homepage warm-up is a display-cache check, not a request to verify all cloud databases.
 const diskFirst=automaticStartup&&localFirst&&options.preferLocalStartup===true;
 const batchMonth=typeof ymNow==='function'?ymNow():'';
 // Windows does not require a historical catalog to open the management
 // dashboard. History is read on demand for the selected month by the
 // dedicated history-data page, preserving every existing historical cache.
 // Never count optional/unrequested history as a failed 7th system.
 const historyOnDemand=options?.historyOnDemand===true;
 const systems=(fastFirst?['leave','schedule','efficiency','hr','history','attendance','workhours']:
  ['attendance','workhours','leave','schedule','efficiency','hr','history'])
  .filter(sys=>(!historyOnDemand||sys!=='history')&&(!Array.isArray(options.systems)||options.systems.includes(sys)));
 const result=[];
 const readOptions=fastFirst?{interactive:true,...(window.__p79BrowserBackgroundWorker===true&&!automaticStartup&&!resumeExisting?{allowRollingDownload:true}:{}),...(resumeExisting?{resumeExisting:true}:{}),...(typeof options.startupGuard==='function'?{startupGuard:options.startupGuard}:{}),...(Array.isArray(options.systems)?{authorizedSystems:systems}:{})}:{};
 const batchViewer=viewerKey(),batchToken=token(),batchScope=displayScope(),batchGas=gasUrl(),batchStamp=mutationStamp();
 // Within a short same-login retry, keep the six successful snapshots and fetch
 // only modules that actually failed. A new session/scope or later refresh starts fresh.
 const batchKey=[viewerKey(),token(),gasUrl(),displayScope(),mutationStamp(),batchMonth,automaticStartup,options.prepareWorkhours===true,localFirst,diskFirst].join('|');
 const prior=settledRows||(lastAllDownload?.key===batchKey&&Date.now()-lastAllDownload.at<180000&&
             lastAllDownload.result.some(row=>!row.ok)?lastAllDownload.result:null);
 const failureRow=(sys,e,extra={})=>({system:sys,ok:false,error:String(e?.message||e),code:e?.code||'',retryable:e?.retryable,...extra});
 let attendanceSnapshot=null,attendanceError=null,connectionError=null,consecutiveTransportFailures=0;
 const deferredReadRetries=new Map();
 const localContext={viewer:batchViewer,token:batchToken,scope:batchScope,endpoint:batchGas,stamp:batchStamp,month:batchMonth,
  same:()=>batchViewer===viewerKey()&&batchToken===token()&&batchScope===displayScope()&&batchGas===gasUrl()&&batchStamp===mutationStamp()&&
   batchMonth===ymNow()&&(typeof options.startupGuard!=='function'||options.startupGuard())};
 for(let i=0;i<systems.length;i++){
  const sys=systems[i];
  if(typeof options.startupGuard==='function'&&!options.startupGuard())throw Object.assign(new Error('登入狀態已變更，停止背景下載'),{code:'P79_SCOPE'});
  const settled=prior?.find(row=>row.system===sys&&(row.ok&&!row.verificationPending&&(!row.deferred||automaticStartup)||settledRows&&!row.ok));
  if(settled){
   if(batchViewer!==viewerKey()||batchToken!==token()||batchScope!==displayScope()||batchGas!==gasUrl()||batchStamp!==mutationStamp())
    throw Object.assign(Error('登入或資料版本已變更，停止續傳'),{code:'P79_SCOPE'});
   if(settled.ok){
    consecutiveTransportFailures=0;
    result.push({...settled,reused:!settled.deferred});
    onProgress?.(sys,i,systems.length,settled.deferred?'deferred':'reused',null,settled.deferred?'完整歷史按需讀取，保留本機':'此系統先前已完成，沿用快取');
   }else result.push(settled);
   continue;
  }
  // For a reopened homepage, reuse complete, exact-account/scope/endpoint
  // disk snapshots as display data only. Never promote them to live evidence,
  // renew their savedAt, or run a full-history cloud check merely on navigation.
  if(diskFirst&&!connectionError&&['leave','schedule','efficiency','hr','attendance'].includes(sys)){
   const row=await getSystemSnapshot(sys).catch(()=>null);
   if(!localContext.same())throw Object.assign(Error('登入或資料版本已變更，停止沿用本機'),{code:'P79_SCOPE'});
   if(localFirstCandidate(row,sys,localContext)&&row.savedAt>=batchStamp){
    result.push({system:sys,ok:true,reused:true,localOnly:true});
    onProgress?.(sys,i,systems.length,'reused',null,'沿用本機已保存資料（未連雲端）；進入系統時核對最新資料');
    continue;
   }
   if(sys==='attendance'){
    result.push({system:sys,ok:true,deferred:true});
    onProgress?.(sys,i,systems.length,'deferred',null,'考勤按月讀取；保留既有快取，進入考勤時核對當月，不掃描歷史');
    continue;
   }
  }
  // The generic workhours snapshot is only attendance. Prepare the actual
  // versioned overtime month separately, using the same loader as the page.
  if(!connectionError&&sys==='workhours'&&options.prepareWorkhours===true&&typeof window!=='undefined'&&window.P79WorkhoursCache?.prepareForStartup){
   let session=null;try{session=JSON.parse(sessionStorage.getItem('port79_user_session')||'null')}catch(_){}
   const role=String(session?.adminRole||session?.role||'').toLowerCase();
   const allowed=role==='superadmin'||role==='admin'&&['workhours','attendance','schedule'].every(k=>['view','manage'].includes(String(session?.systemPermissions?.[k]||'')));
   if(allowed&&!session?.punchOnly){
    const guard=()=>batchViewer===viewerKey()&&batchToken===token()&&batchScope===displayScope()&&batchGas===gasUrl()&&batchStamp===mutationStamp()&&(typeof options.startupGuard!=='function'||options.startupGuard());
    try{
     if(diskFirst){
      const local=await window.P79WorkhoursCache.prepareForStartup({month:batchMonth,token:batchToken,url:batchGas,guard,localOnly:true});
      if(!guard())throw Object.assign(Error('登入或資料版本已變更'),{code:'P79_SCOPE'});
      if(local?.preview===true){
       result.push({system:sys,ok:true,reused:true,localOnly:true});
       onProgress?.(sys,i,systems.length,'reused',null,'沿用本機完整工時月份；進入工時時核對版本');
       continue;
      }
      // Missing workhours bundles are loaded by the actual workhours page, not
      // by a speculative multi-source download on every dashboard launch.
      result.push({system:sys,ok:true,deferred:true});
      onProgress?.(sys,i,systems.length,'deferred',null,'工時按需讀取；進入工時時準備當月資料');
      continue;
     }
     onProgress?.(sys,i,systems.length,'loading',null,'先核對本月工時版本，有異動才讀取班表與考勤');
     const bundle=await window.P79WorkhoursCache.prepareForStartup({month:ymNow(),token:batchToken,url:batchGas,guard});
     if(!guard()||!bundle||bundle.preview!==false)throw Error('加班月份資料尚未確認');
     const reused=bundle.source==='本機有效快取';result.push({system:sys,ok:true,reused});onProgress?.(sys,i,systems.length,reused?'reused':'done',null,reused?'本月完整加班快取版本未變':'本月完整加班資料已保存本機');
    }catch(e){result.push(failureRow(sys,e));onProgress?.(sys,i,systems.length,'error',e);}
    continue;
   }
  }
  if(localFirst&&!connectionError&&['leave','schedule','efficiency','hr'].includes(sys)){
   try{
    const hit=await reuseLocalFirstSystem(sys,readOptions,localContext,detail=>onProgress?.(sys,i,systems.length,'loading',null,detail));
    if(hit){
     consecutiveTransportFailures=0;result.push({system:sys,ok:true,reused:hit.reused});
     onProgress?.(sys,i,systems.length,hit.reused?'reused':'done',null,hit.detail);continue;
    }
   }catch(e){
    if(['P79_AUTH','P79_SCOPE'].includes(e?.code))connectionError=e;
    result.push(failureRow(sys,e));onProgress?.(sys,i,systems.length,'error',e);continue;
   }
  }
  let existingAttendance=false;
  if(fastFirst&&!automaticStartup&&!connectionError&&sys==='attendance'){
   const row=await getSystemSnapshot('attendance').catch(()=>null);
   if(!localContext.same())throw Object.assign(Error('登入或資料版本已變更，停止核對考勤'),{code:'P79_SCOPE'});
   existingAttendance=localFirstCandidate(row,sys,localContext);
  }
  if((automaticStartup||existingAttendance)&&!connectionError&&sys==='attendance'){
   onProgress?.(sys,i,systems.length,'loading',null,'核對本機考勤版本');
   try{
    const checked=await readAttendanceDatabase('attendance',(name,mi,mt,state,label)=>onProgress?.(sys,i,systems.length,'detail',null,label,{monthCompleted:mi,monthTotal:mt}),{...readOptions,allowRollingDownload:false,checkOnly:true,allowLegacyMonthScan:!automaticStartup&&!resumeExisting});
    if(checked?.ok===true&&checked.verificationPending===true){
     result.push({system:sys,ok:true,verificationPending:true});
     onProgress?.(sys,i,systems.length,'downloaded',null,'考勤所有月份已另存，最新版本待核對；原正式快取保留');
    }else if(checked?.ok===true&&checked.fullDatabase===true){
     attendanceSnapshot=checked;
     const reused=checked.reusedCache===true;
     result.push({system:sys,ok:true,reused});
     onProgress?.(sys,i,systems.length,reused?'reused':'done',null,
      reused?'雲端版本未變，沿用完整本機考勤':'考勤異動已逐筆同步並保存本機');
    }else{
     result.push({system:sys,ok:true,deferred:true});
     onProgress?.(sys,i,systems.length,'deferred',null,checked?.monthVersionsUnavailable?'本機歷史考勤保留；雲端月份版本介面尚未就緒，當月由考勤頁核對（不掃描全部月份）':'完整歷史尚需核對，保留本機；當月資料由考勤頁更新，不重抓全部月份');
    }
   }catch(e){result.push(failureRow(sys,e));onProgress?.(sys,i,systems.length,'error',e);}
   continue;
  }
  // Startup resumes exact-viewer, exact-scope stored snapshots within 24 h.
  // Manual refresh deliberately does NOT use this long reuse window.
  // In both modes a snapshot failing permission, endpoint or edit checks is
  // reloaded, never silently presented as a verified latest cloud response.
  const reusable=fastFirst&&!(diskFirst&&sys==='workhours')&&!(localFirst&&['leave','schedule','efficiency','hr','attendance'].includes(sys))&&await (resumeExisting?startupCachedSystem(sys,batchScope):reusableSystemDownload(sys,batchScope));
  if(reusable){
   if(batchViewer!==viewerKey()||batchToken!==token()||
      batchScope!==displayScope()||batchGas!==gasUrl()||batchStamp!==mutationStamp())
    throw Object.assign(new Error('登入或管理權限已變更，停止沿用快取'),{code:'P79_SCOPE'});
   if(sys==='attendance'&&reusable.data?.fullDatabase===true)attendanceSnapshot=reusable.data;
   consecutiveTransportFailures=0;
   result.push({system:sys,ok:true,reused:true});
   onProgress?.(sys,i,systems.length,'reused',null,resumeExisting?
    '沿用已保存本機資料（24 小時內）；未重抓，雲端最新狀態可手動重新核對':
    '沿用本機已完成的雲端快取（30 分鐘內）');
   continue;
  }
  // Treat remaining untouched modules as skipped after an identity/scope/transport failure.
  if(automaticStartup&&!connectionError&&['attendance','workhours'].includes(sys)){
   // A missing/invalid full-history snapshot must not launch a 22-month scan
   // on every homepage return. No stale snapshot is promoted to verified.
   // The attendance/workhours pages still perform their own live month reads.
   result.push({system:sys,ok:true,deferred:true});
   onProgress?.(sys,i,systems.length,'deferred',null,'完整歷史考勤按需下載；當月資料由各系統即時核對');
   continue;
  }
  if(connectionError){
   result.push(failureRow(sys,connectionError,{skipped:true,error:'前一項雲端讀取中斷，尚未下載；原因：'+String(connectionError.message||connectionError)}));
   onProgress?.(sys,i,systems.length,'skipped',connectionError);
   continue;
  }
  onProgress?.(sys,i,systems.length,'loading');
  try{
   if(sys==='attendance'){
    const downloaded=await downloadAttendanceDatabase('attendance',(s,mi,mt,state,label)=>onProgress?.(sys,i,systems.length,'detail',null,`${label||state}${mt>0?' '+mi+'/'+mt:''}`,{monthCompleted:mi,monthTotal:mt}),readOptions);
    if(downloaded?.deferred===true){
     result.push({system:sys,ok:true,deferred:true});
     onProgress?.(sys,i,systems.length,'deferred',null,'已保留本機考勤月份，待雲端月份版本介面回應後續傳');
     continue;
    }
    if(downloaded?.verificationPending===true){
     result.push({system:sys,ok:true,verificationPending:true});
     onProgress?.(sys,i,systems.length,'downloaded',null,'考勤所有月份已另存，最新版本待核對；原正式快取保留');
     continue;
    }
    attendanceSnapshot=downloaded;
   }
   else if(sys==='workhours'&&attendanceError)throw attendanceError;
   else if(sys==='workhours'&&attendanceSnapshot){await saveSystemSnapshot('workhours',attendanceSnapshot);if(currentSystem()==='workhours')await applyAttendanceSnapshotToPage(attendanceSnapshot,true)}
   else{
    const payload=await downloadSystem(sys,null,readOptions);
    if(typeof options.startupGuard==='function'&&!options.startupGuard())throw Object.assign(new Error('登入狀態已變更，停止保存'),{code:'P79_SCOPE'});
    if(fastFirst&&['leave','schedule','efficiency','hr','history'].includes(sys)&&payload?.ok===true){
     if(batchViewer!==viewerKey()||batchToken!==token()||batchScope!==displayScope()||
        batchGas!==gasUrl()||batchStamp!==mutationStamp())
      throw Object.assign(new Error('登入權限變更，拒絕保存舊帳號資料'),{code:'P79_SCOPE'});
     await saveSystemSnapshot(sys,payload);
     // Efficiency is month-scoped; do not reuse it after the month changes.
     if(sys==='efficiency'||sys==='schedule'){
      const row=await getSystemSnapshot(sys);
      if(row){row.month=ymNow();row.scope={...row.scope,month:row.month,...(sys==='efficiency'?{scope:'month'}:{})};await put(row);}
     }
    }
   }
   consecutiveTransportFailures=0;
   result.push({system:sys,ok:true});onProgress?.(sys,i,systems.length,'done');
  }catch(e){
   // Account/scope changes remain fatal. A single module's transport failure
   // must not discard already authenticated independent systems. If two
   // consecutive modules cannot reach GAS, stop to avoid 7 long timeouts.
   if(['P79_AUTH','P79_SCOPE'].includes(e?.code)||
      (e?.code==='P79_TRANSPORT'&&(!fastFirst||++consecutiveTransportFailures>=2)))connectionError=e;
   if(sys==='attendance')attendanceError=e;
   if(fastFirst&&['leave','schedule'].includes(sys)&&e?.retryable===true&&['P79_CLOUD','P79_TRANSPORT'].includes(e?.code))deferredReadRetries.set(sys,e);
   result.push(failureRow(sys,e));
   onProgress?.(sys,i,systems.length,'error',e);
  }
 }
 // Only retry transient, read-only leave/schedule failures once after other modules.
 // Do not re-download completed modules or retry permission/auth/storage failures.
 const sameBatch=()=>batchViewer===viewerKey()&&batchToken===token()&&batchScope===displayScope()&&batchGas===gasUrl()&&batchStamp===mutationStamp()&&(typeof options.startupGuard!=='function'||options.startupGuard());
 if(fastFirst&&result.some(row=>row.ok)&&!['P79_AUTH','P79_SCOPE'].includes(connectionError?.code)){
  for(const [sys] of deferredReadRetries){
   if(!sameBatch())break;
   const index=result.findIndex(row=>row.system===sys&&!row.ok&&!row.skipped);
   if(index<0)continue;
   onProgress?.(sys,systems.indexOf(sys),systems.length,'loading',null,'其他系統已處理，正在補抓此項雲端資料');
   try{
    const payload=await downloadSystem(sys,null,{...readOptions,interactive:false,startupGuard:sameBatch});
    if(!sameBatch())throw Object.assign(new Error('登入或管理權限已變更，停止補抓'),{code:'P79_SCOPE'});
    if(payload?.ok!==true)throw Error('雲端資料尚未完整確認');
    await saveSystemSnapshot(sys,payload);
    if(!sameBatch())throw Object.assign(new Error('登入或管理權限已變更，停止補抓'),{code:'P79_SCOPE'});
    result[index]={system:sys,ok:true};onProgress?.(sys,systems.indexOf(sys),systems.length,'done',null,'補抓完成，已保存本機');
   }catch(error){
    result[index]=failureRow(sys,error);onProgress?.(sys,systems.indexOf(sys),systems.length,'error',error);
    if(['P79_AUTH','P79_SCOPE'].includes(error?.code))break;
   }
  }
 }
 if(currentSystem()==='attendance'&&attendanceSnapshot)await applyAttendanceSnapshotToPage(attendanceSnapshot,true);
 lastAllDownload={key:batchKey,at:Date.now(),result};
 return result;
}

// Only retry transient read failures; never bypass identity, permissions or local storage errors.
function backgroundDownloadContextFailure(row){
 return ['P79_AUTH','P79_SCOPE','P79_MUTATION'].includes(row?.code)||
  /登入.*(?:失效|過期|逾時|變更|重新)|請.*(?:重新|由首頁).*登入|帳號.*變更|權限.*變更|憑證.*(?:失效|過期)|HTTP 401\b/i.test(String(row?.error||''));
}
function backgroundDownloadRetryable(row){
 if(!row||row.ok||backgroundDownloadContextFailure(row))return false;
 const message=String(row.error||'');
 if(/沒有.*權限|無權|禁止|拒絕|未授權|權限.*失效|permission denied|HTTP 403\b|本機保存|資料夾|磁碟|QuotaExceeded|GAS 網址不正確/i.test(message))return false;
 if(row.retryable===false||row.code==='P79_PERMISSION')return false;
 return row.retryable===true||['P79_TRANSPORT','P79_ATTENDANCE_REVISION'].includes(row.code)||
  /雲端.*(?:逾時|忙碌|正在|持續更新|同步期間再次變更|讀取未完成|暫時無法)|(?:資料|版本).*(?:更新中|處理中)|無法連接雲端|網路.*(?:中斷|失敗)|Failed to fetch|NetworkError|AbortError|HTTP (?:408|429|500|502|503|504)\b|加班月份資料尚未確認|原始考勤月份不完整|主考勤資料尚未讀齊|跨月歷史考勤尚未讀齊|跨月考勤尚未讀齊|完整班表或跨月考勤尚未讀齊/i.test(message);
}
async function downloadAllWithAutoResume(onProgress,options={}){
 const context=[viewerKey(),token(),displayScope(),gasUrl(),mutationStamp(),ymNow()].join('|');
 const same=()=>!!token()&&context===[viewerKey(),token(),displayScope(),gasUrl(),mutationStamp(),ymNow()].join('|')&&
  window.__port79CachedSessionRefreshPending!==true&&(typeof options.startupGuard!=='function'||options.startupGuard());
 const delays=[30000,60000,120000,300000];
 let rows=[],settled=null,round=0;
 while(same()){
  rows=await downloadAll(onProgress,{...options,autoResume:false,startupGuard:same},settled);
  if(!same()||rows.some(backgroundDownloadContextFailure))return rows;
  const pending=rows.filter(backgroundDownloadRetryable);
  if(!pending.length)return rows;
  // Carry forward completed and permanent-failure rows, even beyond the old three-minute reuse window.
  settled=rows.filter(row=>!backgroundDownloadRetryable(row));
  let remaining=delays[Math.min(round++,delays.length-1)];
  const sys=pending[0].system,idx=rows.findIndex(row=>row.system===sys);
  // Keep the existing progress indicator alive; reconnect automatically without opening another popup.
  while(same()&&(remaining>0||window.navigator?.onLine===false)){
   const offline=window.navigator?.onLine===false;
   onProgress?.(sys,idx,rows.length,'detail',null,offline?
    '網路離線，已保存完成項目，恢復連線後自動續傳':
    '已保留 '+rows.filter(row=>row.ok).length+'/'+rows.length+' 項；'+Math.ceil(remaining/1000)+' 秒後自動補抓 '+pending.map(row=>SYSTEM_LABELS[row.system]||row.system).join('、'));
   const wait=offline?10000:Math.min(10000,remaining);
   await new Promise(resolve=>setTimeout(resolve,wait));
   if(!offline)remaining-=wait;
   else if(window.navigator?.onLine!==false)remaining=0;
  }
 }
 return rows;
}

function ensureStyle(){if(document.getElementById('p79CacheStyle'))return;const s=document.createElement('style');s.id='p79CacheStyle';s.textContent=`
#p79CacheBackdrop{position:fixed;inset:0;z-index:16000;background:rgba(2,6,23,.5);display:none;align-items:center;justify-content:center;padding:18px;backdrop-filter:blur(5px)}
#p79CacheBackdrop.open{display:flex}#p79CacheModal{width:min(780px,100%);max-height:min(84vh,820px);overflow:auto;background:#fff;color:#0f172a;border-radius:22px;border:1px solid #e2e8f0;box-shadow:0 30px 80px rgba(2,6,23,.35);padding:18px}
.dark #p79CacheModal{background:#0f172a;color:#e2e8f0;border-color:#334155}.p79-cache-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.p79-cache-title{font-size:20px;font-weight:950}.p79-cache-sub{font-size:11px;color:#64748b;margin-top:3px}.dark .p79-cache-sub{color:#94a3b8}.p79-cache-close{border:1px solid #cbd5e1;background:#fff;border-radius:10px;width:36px;height:36px;font-weight:900}.dark .p79-cache-close{background:#111827;color:#e5e7eb;border-color:#475569}
.p79-cache-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.p79-cache-row{border:1px solid #e2e8f0;border-radius:14px;padding:11px 12px;background:#f8fafc}.dark .p79-cache-row{background:#111827;border-color:#334155}.p79-cache-row b{display:block;font-size:13px}.p79-cache-meta{font-size:11px;color:#64748b;margin-top:5px;line-height:1.45}.dark .p79-cache-meta{color:#94a3b8}.p79-cache-state{font-size:11px;font-weight:900;margin-top:5px;color:#047857}.p79-cache-state.error{color:#be123c}.p79-cache-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:15px;padding-top:14px;border-top:1px solid #e2e8f0}.dark .p79-cache-actions{border-color:#334155}.p79-cache-btn{border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:12px;padding:10px 13px;font-size:12px;font-weight:900;cursor:pointer}.p79-cache-btn.primary{background:#2563eb;border-color:#2563eb;color:#fff}.p79-cache-btn.all{background:#0f766e;border-color:#0f766e;color:#fff}.p79-cache-btn.danger{color:#be123c}.p79-cache-btn:disabled{opacity:.5;cursor:not-allowed}.dark .p79-cache-btn:not(.primary):not(.all){background:#111827;color:#e2e8f0;border-color:#475569}.p79-cache-note{margin-top:12px;padding:10px 12px;border-radius:12px;background:#eff6ff;color:#1e40af;font-size:11px;line-height:1.55}.dark .p79-cache-note{background:rgba(30,64,175,.18);color:#bfdbfe}
@media(max-width:680px){.p79-cache-grid{grid-template-columns:1fr}#p79CacheModal{padding:14px}}
`;document.head.appendChild(s)}

// The web browser must keep cloud downloads in a separate same-origin tab:
// fetches attached to the current management page stop on navigation.
// This tab inherits the opener's authorized sessionStorage (no token in URL).
function startBrowserBackgroundDownload(action,system){
 const key='p79BrowserCacheProgressV1';
 let prior=null;
 try{prior=JSON.parse(localStorage.getItem(key)||'null')}catch(_){}
 if(prior?.viewer===viewerKey()&&['downloading','starting'].includes(prior.phase)&&
   Date.now()-Number(prior.updatedAt||0)<90000){
  setProgress('背景下載仍在進行：'+String(prior.detail||'').slice(0,110)+'。請查看右下角進度並保留背景下載分頁。');
  if(action==='resume')window.alert?.('背景資料下載已在進行中，不會重複啟動。');
  return true;
 }
 const loader=document.querySelector('script[src*="port79-data-cache.js"]');
 if(!loader?.src)return false;
 const url=new URL('port79-browser-background.html',loader.src);
 url.searchParams.set('mode',action==='resume'?'all':action);
 if(action==='resume')url.searchParams.set('resume','1');
 if(action==='current')url.searchParams.set('system',system);
 // The direct user click must synchronously open the tab or popup blockers win.
 // Each run uses a new browsing context so it cannot reuse another login's
 // sessionStorage from an earlier finished download.
 const tab=window.open(url.href,'_blank');
 if(!tab){
  setProgress('瀏覽器封鎖了背景下載分頁。請允許此網站開啟彈出式視窗後再按一次下載。');
  if(action==='resume')window.alert?.('瀏覽器封鎖背景下載分頁，請允許彈出式視窗後再試。');
  return true;
 }
 try{tab.opener=null}catch(_){}
 try{const now=Date.now();localStorage.setItem(key,JSON.stringify({
  phase:'starting',viewer:viewerKey(),startedAt:now,updatedAt:now,
  completed:0,total:['all','resume'].includes(action)?6:action==='current'?1:0,
  detail:'已開啟獨立下載分頁，正在確認權限。'
 }))}catch(_){}
 setProgress('下載已交給背景分頁；可關閉此視窗、切換排班或考勤。請保持背景下載分頁開啟，右下角會顯示目前進度。');
 return true;
}
function startBackgroundDownload(){
 let session=null;try{session=JSON.parse(sessionStorage.getItem('port79_user_session')||'null')}catch(_){}
 const role=String(session?.adminRole||session?.role||'').toLowerCase();
 if(!session||session.punchOnly===true||!['admin','superadmin'].includes(role)||!token()||window.__port79CachedSessionRefreshPending===true){window.alert?.('請完成管理登入及權限核對後再下載。');return false;}
 if(window.navigator?.onLine===false){window.alert?.('目前離線，已下載的本機資料保持不變。');return false;}
 if(window.chrome?.webview?.postMessage){window.chrome.webview.postMessage(JSON.stringify({kind:'port79-cache-command-v1',action:'download-resume'}));return true;}
 return startBrowserBackgroundDownload('resume',currentSystem());
}
function ensureModal(){
 ensureStyle();let b=document.getElementById('p79CacheBackdrop');if(b)return b;
 b=document.createElement('div');b.id='p79CacheBackdrop';b.innerHTML=`<div id="p79CacheModal" role="dialog" aria-modal="true"><div class="p79-cache-head"><div><div class="p79-cache-title">☁️ 79號碼頭雲端資料庫</div><div class="p79-cache-sub">本機加速讀取，修改仍透過各系統同步雲端。</div></div><button class="p79-cache-close" type="button">✕</button></div><div id="p79DeviceStatus" class="p79-cache-note" role="status"></div><div class="p79-cache-actions"><button class="p79-cache-btn" data-cache-action="folder">選擇電腦資料夾</button><button class="p79-cache-btn" data-cache-action="reconnect">重新授權資料夾</button><button class="p79-cache-btn" data-cache-action="disconnect">停用資料夾</button><button class="p79-cache-btn" data-cache-action="persist">保留手機／瀏覽器資料</button></div><div class="p79-cache-note">電腦：請先建立並選擇「79號碼頭雲端資料庫」資料夾。手機：按「保留手機／瀏覽器資料」，也可將系統加入主畫面。清除網站資料後，電腦檔案仍保留，但需重新選擇資料夾。資料夾快取不會自行覆寫雲端；請以各系統的儲存／同步狀態確認上傳結果。</div><div id="p79CacheRows" class="p79-cache-grid"></div><div class="p79-cache-actions"><button class="p79-cache-btn primary" data-cache-action="quick">快速預載常用資料（人資／排班／請假）</button><button class="p79-cache-btn" data-cache-action="current">下載目前系統完整資料</button><button class="p79-cache-btn all" data-cache-action="all">下載六項基本資料（歷史按月）</button><button class="p79-cache-btn danger" data-cache-action="clear">清除本機快取</button></div><div class="p79-cache-note">注意：上述六項基本資料下載不包含「碼頭儲量」；歷史月份請到歷史資料中心按月讀取。Yard Excel 數據仍是各瀏覽器獨立的帳號本機資料，Windows 版本不能藉由此下載動作取得網頁版的儲量。系統不會以零或假數字代替缺失數據。</div><div id="p79CacheProgress" class="p79-cache-note">選取資料夾後會先找回目前帳號已有的快取，不必再次下載。同一帳號重新登入會重用既有檔案；首次使用的新帳號需下載其權限範圍內的資料。考勤／工時下載前會核對版本，資料未變時重用完整快取。</div></div>`;
 document.body.appendChild(b);b.querySelector('.p79-cache-close').onclick=()=>b.classList.remove('open');b.addEventListener('click',e=>{if(e.target===b)b.classList.remove('open')});
 b.addEventListener('click',async e=>{const btn=e.target.closest('[data-cache-action]');if(!btn)return;const act=btn.dataset.cacheAction;const buttons=[...b.querySelectorAll('[data-cache-action]')];buttons.forEach(x=>x.disabled=true);try{
   // Windows already has its own background WebView2 worker. Web opens a
   // separate same-origin tab so other system pages remain fully usable.
   if(['all','current','quick'].includes(act)&&!window.chrome?.webview?.postMessage&&
      startBrowserBackgroundDownload(act,currentSystem()))return;
   if(act==='folder'){setProgress(await connectFolder());await refreshModal()}
   if(act==='reconnect'){setProgress(await reconnectFolder());await refreshModal()}
   if(act==='disconnect'){setProgress(await disconnectFolder());await refreshModal()}
   if(act==='persist'){setProgress(await retainDeviceData());await refreshModal()}
   if(act==='clear'){if(confirm('確定清除此瀏覽器的七大系統本機快取？')){await clear();setProgress('已清除瀏覽器快取；硬碟資料夾檔案仍保留，啟用時可重新讀取。');await refreshModal()}}
   if(act==='quick'){
     setProgress('正在預載有權限的常用資料，不下載全部考勤歷史…');
     const result=await preloadCurrent({network:true,onProgress:(sys,phase,error)=>{
       setProgress((phase==='error'?'⚠️ ':phase==='reused'?'✓ ':'⬇️ ')+
         (SYSTEM_LABELS[sys]||sys)+'：'+
         ({loading:'預載中',reused:'沿用近30秒本機資料',done:'完成',error:'未完成'}[phase]||phase)+
         (error?'｜'+error:''));
     }});
     const ok=result.results.filter(x=>x.ok).length;
     const fail=result.results.filter(x=>!x.ok);
     setProgress(result.status==='changed'?'登入身分或權限已變更，已停止預載；原資料不變。':
       result.status==='denied'?'目前帳號沒有可預載的管理資料權限。':
       '常用資料預載完成：'+ok+'/'+result.results.length+' 項'+
       (fail.length?'；未完成：'+fail.map(x=>SYSTEM_LABELS[x.system]+(x.error?' '+x.error:'')).join('、'):'')+
       '。正式申報仍需重新向雲端核對。');
     await refreshModal();
   }
   if(act==='current'){const sys=currentSystem();if(sys==='history'){setProgress('歷史資料請在歷史資料中心選擇月份並按「讀取月份」，已有的歷史快取不會重新下載。');return;}setProgress(`正在下載 ${SYSTEM_LABELS[sys]}…`);const snap=await downloadSystem(sys,(s,i,total,state,label)=>setProgress(`⬇️ ${label||SYSTEM_LABELS[sys]} ${i}/${total}`));setProgress(sys==='attendance'||sys==='workhours'?`✅ ${SYSTEM_LABELS[sys]}完整資料已載入｜考勤 ${Number(snap?.recordCount||0)} 筆｜員工主檔 ${Number(snap?.employeeCount||0)} 人`:`✅ ${SYSTEM_LABELS[sys]} 快取完成。`);await refreshModal()}
   if(act==='all'){
   // Windows has a separate same-origin WebView2 worker that continues across
   // page navigation; keep the existing modal as the single download entry.
   if(window.chrome?.webview?.postMessage){
    window.chrome.webview.postMessage(JSON.stringify({
     kind:'port79-cache-command-v1',action:'download-all'
    }));
    setProgress('已交由 Windows 背景同步；可切換考勤、排班等頁面，原本進度會繼續顯示。');
    return;
   }
   const res=await downloadAll((sys,i,total,state,err,detail)=>{setProgress(detail?`⬇️ ${SYSTEM_LABELS[sys]}｜${detail}`:`${state==='error'?'⚠️':'⬇️'} ${i+1}/${total} ${SYSTEM_LABELS[sys]} ${state==='loading'?'下載中…':state==='done'?'完成':state==='reused'?'沿用成功快取':state==='detail'?'整理中…':'失敗'}`)},{quickFirst:true,historyOnDemand:true});const ok=res.filter(x=>x.ok).length;const bad=res.filter(x=>!x.ok);setProgress(`完成：${ok}/${res.length} 項基本資料；歷史月份按需讀取${bad.length?'；未完成：'+bad.map(x=>SYSTEM_LABELS[x.system]+'：'+x.error).join('；'):''}`);await refreshModal()}
  }catch(err){setProgress(err?.name==='AbortError'?'已取消選擇，原有快取保持不變。':'❌ '+String(err?.message||err))}finally{buttons.forEach(x=>x.disabled=false)}});
 return b;
}
function setProgress(t){const e=document.getElementById('p79CacheProgress');if(e)e.textContent=t}
function cacheCoverage(row){
 if(!row)return '--';
 if(row.data?.fullDatabase)return '完整考勤 '+Number(row.data.months?.length||0)+' 個月';
 const month=String(row.scope?.month||row.month||row.data?.month||'');if(/^\d{4}-\d{2}$/.test(month))return month+' 月份';
 const year=String(row.scope?.year||'');if(/^\d{4}$/.test(year))return year+' 年';
 if(row.system==='history')return '歷史月份目錄；內容依月份另存';
 return '此系統最近一次讀取範圍';
}
async function refreshModal(){
 const status=await deviceStatus(),el=document.getElementById('p79DeviceStatus');
 if(el)el.textContent=(status.folderSupported?status.folder:'此裝置使用手機／瀏覽器內部快取')+'｜本機保留：'+(status.retained?'已獲准':'尚未獲准');
 const folderButton=document.querySelector('[data-cache-action=folder]');if(folderButton)folderButton.hidden=!status.folderSupported;
 const reconnectButton=document.querySelector('[data-cache-action=reconnect]');if(reconnectButton)reconnectButton.hidden=!status.folderSupported;
 const rows=document.getElementById('p79CacheRows');if(!rows)return;const data=(await Promise.all(Object.keys(SYSTEM_LABELS).map(sys=>getSystemSnapshot(sys).catch(()=>null)))).filter(Boolean);const v=viewerKey();rows.innerHTML=Object.keys(SYSTEM_LABELS).map(sys=>{const r=data.filter(x=>x.key===v+'|system|'+sys).sort((a,b)=>b.savedAt-a.savedAt)[0];return `<div class="p79-cache-row" data-cache-system="${sys}"><b>${SYSTEM_LABELS[sys]}</b><div class="p79-cache-meta">最後快取：${fmtTime(r?.savedAt)}<br>大小：${r?fmtBytes(r.size):'--'}<br>保存範圍：${cacheCoverage(r)}</div><div class="p79-cache-state">${r?'✓ 已有本機快取':'○ 尚未下載'}</div></div>`}).join('')
}
async function openCenter(){const b=ensureModal();b.classList.add('open');await refreshModal()}


/**
 * Windows tray's "重新同步六項基本資料（歷史按月）" uses this event.
 * Previously no handler existed, so clicking it silently did nothing.
 * All data reads still go through the authenticated existing GAS routes.
 */
let nativeCloudSyncBusy=false;
async function nativeCloudSyncFromDesktop(){
 // Historical month contents are never required at startup. The history
 // center fetches selected months itself; failure of an unrelated catalog
 // must not block Windows program updates or basic attendance data.
 const historyOnDemand=true;
 const total=historyOnDemand?6:7;
 const done=new Set();
 let lastActivity=Date.now(),lastDetail='正在確認雲端連線',lastMonthCompleted=0,lastMonthTotal=0,pulse=null,fullyCompleted=false;
 function status(phase,detail,completed=done.size,month=null,heartbeat=false){
  if(!heartbeat){
   lastActivity=Date.now();
   lastDetail=String(detail||'');
   lastMonthCompleted=Number.isFinite(Number(month?.monthCompleted))?Math.max(0,Number(month.monthCompleted)):0;
   lastMonthTotal=Number.isFinite(Number(month?.monthTotal))?Math.max(0,Number(month.monthTotal)):0;
  }
  const value={
   kind:'port79-cache-status-v1',phase,
   title:phase==='stalled'?'雲端回應較慢':'雲端資料同步',
   detail:String(detail||'').slice(0,160),
   completed:Math.max(0,Math.min(total,completed)),total,
   monthCompleted:Math.max(0,Math.min(240,lastMonthCompleted)),
   monthTotal:Math.max(0,Math.min(240,lastMonthTotal))
  };
  try{window.chrome?.webview?.postMessage?.(JSON.stringify(value));}catch(e){}
  setProgress((phase==='failed'?'❌ ':phase==='partial'?'⚠️ ':phase==='complete'?'✅ ':'☁️ ')+value.detail);
 }
 if(nativeCloudSyncBusy){
  status('stalled','下載正在進行中，請查看目前系統與月份進度；不會重複啟動。',done.size,null,true);
  return;
 }
 nativeCloudSyncBusy=true;
 status('downloading','正在核對六項基本資料；歷史資料請到歷史中心選月份讀取…',0);
 // A large attendance database can require two cloud reads for each month.
 // Send a truthful waiting heartbeat; do not fabricate completion progress.
 if(typeof setInterval==='function')pulse=setInterval(()=>{
  const elapsed=Date.now()-lastActivity;
  if(elapsed>=12000){
   status('stalled',lastDetail+'｜等待雲端回應 '+Math.round(elapsed/1000)+' 秒；如逾時會顯示原因並繼續安全處理。',done.size,null,true);
  }
 },10000);
 try{
  let session=null;
  try{session=JSON.parse(sessionStorage.getItem('port79_user_session')||sessionStorage.getItem('admin_session')||'null')}catch(_){}
  const role=String(session?.adminRole||session?.role||'').toLowerCase();
  if(!session||session.punchOnly||!['admin','superadmin'].includes(role)||!token()){
   throw new Error('請先以管理員登入，再下載有權限的雲端資料');
  }
  if(window.__port79CachedSessionRefreshPending){
   throw new Error('登入權限正在向雲端確認，請完成後再重新下載');
  }
  const result=await downloadAll((sys,index,count,state,error,detail,month)=>{
   // Progress is a count of successful systems, NOT attempted/skipped ones.
   if(state==='done'||state==='reused'||state==='deferred'||state==='downloaded')done.add(sys);
   const label=SYSTEM_LABELS[sys]||sys;
   const message=detail?label+'｜'+detail:
    state==='loading'?'正在下載 '+label:
    state==='reused'?label+' 已沿用經驗證的快取':
    state==='done'?label+' 已完成':
    state==='error'||state==='skipped'?label+' 未完成：'+String(error?.message||error||'雲端讀取未完成'):
    '正在下載 '+label;
   status('downloading',message,done.size,month);
  },{quickFirst:true,resumeExisting:window.__port79WorkerResumeOnly===true,historyOnDemand,prepareWorkhours:true,autoResume:true,localFirst:window.__port79WorkerResumeOnly===true});
  const success=result.filter(x=>x.ok).length,failures=result.filter(x=>!x.ok);
  fullyCompleted=success===total&&!failures.length;
  status(failures.length?(success?'partial':'failed'):'complete',
   failures.length?'已成功 '+success+'/'+total+' 系統；未完成：'+failures.map(x=>(SYSTEM_LABELS[x.system]||x.system)+' '+x.error).join('；').slice(0,105):
    '六項基本資料已完成／沿用本機快取；歷史資料依月份在歷史中心讀取（未重抓）。',
   success);
 }catch(error){
  status('failed','雲端資料未下載：'+String(error?.message||error),done.size);
 }finally{
  if(pulse!==null&&typeof clearInterval==='function')clearInterval(pulse);
  nativeCloudSyncBusy=false;
  try{window.__port79CloudWorkerDone?.(fullyCompleted)}catch(_){}
 }
}
if(typeof window.addEventListener==='function'){
 window.addEventListener('port79-desktop-force-sync',nativeCloudSyncFromDesktop);
 window.__port79NativeCloudSyncReady=true;
}

window.Port79DataCache={startupContext:()=>({endpoint:gasUrl(),month:ymNow(),stamp:mutationStamp()}),preloadCurrent,readMonthDelta,readScheduleMonthDelta,startBackgroundDownload,getDisplaySnapshot,getAttendanceStartupPreview,restoreFolderSystems,getFolderSyncStatus,getExportSnapshot,storeExportSnapshot,getHistoryPreview,getSchedulePreview,storeSchedulePreview,connectFolder,reconnectFolder,disconnectFolder,retainDeviceData,deviceStatus,flushFolder,openCenter,downloadSystem,downloadAll,clear,all,get,put,currentSystem,viewerKey,getSystemSnapshot,restoreSystemSnapshot};
if(!window.__p79BrowserBackgroundWorker&&!window.chrome?.webview?.postMessage&&typeof document!=='undefined'&&document?.head?.appendChild&&document?.createElement){
 // Shared by every management page without changing its own navigation flow.
 const src=document.querySelector?.('script[src*="port79-data-cache.js"]')?.src;
 if(src){
  const tag=document.createElement('script');
  tag.src=new URL('port79-browser-download-status.js?v=20261127-compact-hover-v1&deferred=20261127-v1&toolbarBell=20261127-v1&localResume=20261208-v3&monthVersions=20261208-v1&diskFirst=20261227-v1',src).href;
  tag.defer=true;
  document.head.appendChild(tag);
 }
}
})();


