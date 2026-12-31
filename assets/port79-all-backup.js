/* All-system backup UI. Only verified server receipts can mark a row complete.
 * Local yard imports are account-scoped and sent only during an explicit backup.
 */
(function(g){
'use strict';
const TYPES=[['personnel','人資'],['attendance','出勤'],['schedule','排班'],['leave','請假'],['overtime','加班'],['workhours','工時'],['efficiency','作業效率'],['vessel','船舶'],['sailing','船期'],['audit','系統稽核'],['gate','碼頭進出站'],['routes','碼頭航線'],['yard','碼頭儲量']];
// These categories remain in the backup batch, but have no homepage status card.
const HOME_TYPES=TYPES.filter(([type])=>!['sailing','audit'].includes(type));
function showCard(item){return !['sailing','audit','yardFile'].includes(item.type);}
let busy=false,batch=null,controller=null;
const d=g.document,$=id=>d.getElementById(id);
function session(){try{return JSON.parse(g.sessionStorage.getItem('port79_user_session')||'null');}catch(_){return null;}}
function token(){return String(g.sessionStorage.getItem('port79_user_token')||g.sessionStorage.getItem('port79_admin_token')||'');}
function endpoint(){const raw=String(g.sessionStorage.getItem('port79_gas_url')||'');const url=new URL(raw);if(url.protocol!=='https:'||url.hostname!=='script.google.com'||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname))throw Error('備份連線網址不正確，請重新登入');return url.href;}
// Highest administrators have history management access on the home page; old login
// sessions omitted history from systemPermissions. Server authorization remains authoritative.
function allowed(s){return !!s&&!s.punchOnly&&String(s.adminRole||s.role||'').toLowerCase()==='superadmin'&&!!token();}
function same(c){try{const s=session();return allowed(s)&&s.empId===c.actor&&token()===c.token&&endpoint()===c.endpoint;}catch(_){return false;}}
function checkpointKey(c){return 'p79_backup_progress_v2_'+encodeURIComponent(c.actor)+'_'+encodeURIComponent(c.endpoint);}
// The journal contains request identities only, not data, tokens, or XLSX bytes.
const PROGRESS_DB='P79BackupProgress',PROGRESS_STORE='batches';
function progressDB(){
 return new Promise((resolve,reject)=>{
  const req=g.indexedDB.open(PROGRESS_DB,1);
  let abandoned=false;
  const timer=g.setTimeout(()=>{abandoned=true;reject(Error('備份進度資料庫開啟逾時'));},5000);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(PROGRESS_STORE))req.result.createObjectStore(PROGRESS_STORE);};
  req.onerror=req.onblocked=()=>{abandoned=true;g.clearTimeout(timer);reject(req.error||Error('備份進度資料庫無法開啟'));};
  req.onsuccess=()=>{g.clearTimeout(timer);if(abandoned)req.result.close();else resolve(req.result);};
 });
}
async function progressIO(key,record){
 const conn=await progressDB();
 try{return await new Promise((resolve,reject)=>{
  const tx=conn.transaction(PROGRESS_STORE,record?'readwrite':'readonly'),store=tx.objectStore(PROGRESS_STORE);
  const req=record?store.put(record,key):store.get(key);
  let result;
  const timer=g.setTimeout(()=>{try{tx.abort();}catch(_){}reject(Error('備份進度資料庫逾時'));},5000);
  req.onsuccess=()=>{result=req.result;};
  tx.oncomplete=()=>{g.clearTimeout(timer);resolve(result);};
  tx.onerror=tx.onabort=()=>{g.clearTimeout(timer);reject(tx.error||Error('備份進度資料庫交易中斷'));};
 });}finally{conn.close();}
}
function readProgressStorage(name,key){
 try{const raw=g[name].getItem(key);return {record:raw?JSON.parse(raw):null};}catch(_){return {failed:true};}
}
function retireProgressStorage(name,key){try{g[name].removeItem(key);}catch(_){}}
let progressTime=0;
async function persistProgress(c,record){
 if(!same(c))throw Error('登入身分已變更，已停止備份');
 const key=checkpointKey(c);
 record.updatedAt=new Date(progressTime=Math.max(Date.now(),progressTime+1)).toISOString();
 // Never clear unrelated localStorage or any source data. The old key is
 // retired only after the new journal has committed.
 if(g.indexedDB){try{await progressIO(key,record);retireProgressStorage('localStorage',key);retireProgressStorage('sessionStorage',key);return;}catch(_){}}
 if(!same(c))throw Error('登入身分已變更，已停止備份');
 for(const name of ['localStorage','sessionStorage']){
  try{g[name].setItem(key,JSON.stringify(record));if(name==='localStorage')retireProgressStorage('sessionStorage',key);return;}catch(_){}
 }
 throw Object.assign(Error('本機備份進度儲存空間不足或無法使用；已保留原始資料及既有進度，未送出下一筆雲端備份。請保留此頁後重試'),{checkpointFailure:true});
}
async function checkpoint(c){
 if(!batch||!same(c))return;
 const record={version:2,actor:batch.actor,endpoint:batch.endpoint,fingerprint:batch.fingerprint,items:batch.items.map(i=>({type:i.type,label:i.label,id:i.id,originalId:i.original?.id||i.originalId,attempted:!!i.attempted,confirmed:!!(i.result||i.confirmed)})),yardHistory:batch.yardHistory||[]};
 await persistProgress(c,record);
}
async function restore(c){
 if(batch?.actor===c.actor&&batch.endpoint===c.endpoint)return;
 batch=null;
 const key=checkpointKey(c),candidates=[];
 let failed=false;
 if(g.indexedDB){try{const record=await progressIO(key);if(record)candidates.push(record);}catch(_){failed=true;}}
 for(const name of ['localStorage','sessionStorage']){
  const found=readProgressStorage(name,key);if(found.record)candidates.push(found.record);if(found.failed)failed=true;
 }
 if(!same(c))throw Error('登入身分已變更，已停止備份');
 if(!candidates.length){if(failed)throw Error('無法核對既有備份進度，未重新開始備份');return;}
 candidates.sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
 const saved=candidates[0];
 if(saved.version!==2||saved.actor!==c.actor||saved.endpoint!==c.endpoint)throw Error('備份進度無法核對，未重新開始備份');
 progressTime=Math.max(progressTime,Date.parse(saved.updatedAt)||0);
 if(saved.complete===true)return;
 if(!Array.isArray(saved.items)||TYPES.some(([type])=>saved.items.filter(i=>i.type===type).length!==1)||saved.items.some(i=>!i.id||!['yardFile',...TYPES.map(x=>x[0])].includes(i.type)||(i.type==='yardFile'&&!i.originalId))||new Set(saved.items.map(i=>i.id)).size!==saved.items.length)throw Error('備份進度無法核對，未重新開始備份');
 const yardHistory=saved.yardHistory||[];
 if(!Array.isArray(yardHistory)||yardHistory.some(i=>!i||typeof i.id!=='string'||!i.id||!['unsettled','complete','pending','failed'].includes(i.state))||new Set([...yardHistory.map(i=>i.id),...saved.items.map(i=>i.id)]).size!==yardHistory.length+saved.items.length)throw Error('儲量接續紀錄無法核對，未重新開始備份');
 batch={actor:c.actor,endpoint:c.endpoint,fingerprint:saved.fingerprint,yardHistory,items:saved.items.map(i=>({...i,result:null,resume:!!(i.attempted||i.confirmed)})),restored:true};
}
async function clearCheckpoint(c){
 // A durable completion tombstone shadows any older fallback journal.
 await persistProgress(c,{version:2,actor:c.actor,endpoint:c.endpoint,complete:true,yardHistory:batch?.yardHistory||[]});
}
function message(text){for(const id of ['p79AllBackupStatus','p79BackupDialogStatus']){const node=$(id);if(node)node.textContent=text;}}
function link(value){const u=new URL(value);if(u.protocol!=='https:'||!['docs.google.com','drive.google.com'].includes(u.hostname)||!/^\/(spreadsheets\/d|file\/d)\/[A-Za-z0-9_-]+(?:\/|$)/.test(u.pathname))throw Error('備份回傳的檔案連結無法核對');return u.href;}
async function request(c,payload,get){
 if(!same(c))throw Error('登入身分已變更，已停止備份');controller=new AbortController();const abort=controller;let timer;
 // Abort is cooperative: a frozen fetch/body reader or native bridge may
 // never reject. Race a real deadline so the category can leave running.
 const deadline=new Promise((_,reject)=>{timer=g.setTimeout(()=>{reject(Object.assign(Error('連線逾時，正在核對備份回條'),{receiptCheck:true}));abort.abort();},get?30000:180000);});
 try{return await Promise.race([(async()=>{let url=c.endpoint,options={cache:'no-store',redirect:'follow',signal:abort.signal};if(get){const u=new URL(url);u.searchParams.set('action',payload?.action||'historyBackupCapabilities');for(const key of ['type','requestId'])if(payload?.[key])u.searchParams.set(key,payload[key]);u.searchParams.set('gcToken',c.token);u.searchParams.set('_',Date.now());url=u.href;}else options={...options,method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({...payload,action:'historyBackupMonth',backupMode:'all-systems-v1',gcToken:c.token,token:c.token})};
 const res=await g.fetch(url,options);let data;try{data=await res.json();}catch(_){throw Error('雲端回應中斷，正在核對備份回條');}if(!same(c))throw Error('登入身分已變更，未套用備份結果');if(!res.ok||data?.ok!==true)throw Object.assign(Error(String(data?.error||'雲端備份未完成')),{serverError:data?.ok===false});return data;
 })(),deadline]);
 }catch(e){if(e.name==='AbortError')throw Object.assign(Error('連線逾時，正在核對備份回條'),{receiptCheck:true});if(!e.serverError)e.receiptCheck=true;throw e;}finally{g.clearTimeout(timer);if(controller===abort)controller=null;}
}
async function recoverReceipt(c,item){
 const deadline=Date.now()+7*60*1000;
 while(same(c)&&Date.now()<deadline){
  let status;
  try{status=await request(c,{action:'historyBackupReceipt',type:item.type,requestId:item.id},true);}catch(e){if(e.serverError||!same(c))throw e;}
  if(status?.state==='complete')return status.receipt;
  if(status?.state==='failed')throw Error(status.error||'雲端備份未完成');
  message(item.label+'：正在讀回雲端完成確認…');
  await new Promise(resolve=>g.setTimeout(resolve,3000));
 }
 if(!same(c))throw Error('登入身分已變更，已停止核對');
 throw Error('暫時無法取得雲端確認，請重試此分類；已完成的備份會自動沿用');
}
// A Google Apps Script server error does not prove the backup failed: the
// snapshot may already have been written before the response was lost.
// Read the authenticated exact-request receipt before allowing a retry.
async function recoverAmbiguousServerError(c,item,originalError){
 if(!c.receiptLookup||!same(c))throw originalError;
 let status;
 try{status=await request(c,{action:'historyBackupReceipt',type:item.type,requestId:item.id},true);}
 catch(e){if(!same(c))throw e;throw originalError;}
 if(status?.state==='complete')return status.receipt;
 if(status?.state==='running')return await recoverReceipt(c,item);
 // A pending/failed status is not a completed, verified snapshot.
 throw originalError;
}
async function backupWithRetry(c,item,payload){
 // Only an explicit pre-write lock refusal is safe to re-submit automatically.
 // A lost response is looked up instead, since the server may still be writing.
 for(let attempt=0;attempt<8;attempt++){
  if(!same(c))throw Error('登入身分已變更，已停止備份');
  try{return await request(c,payload,false);}catch(e){
   if(e.serverError&&e.message==='其他資料正在儲存，請重試此分類'&&attempt<7){
    item.waiting=true;render();
    message(item.label+'：等待其他資料儲存完成，將自動繼續（'+(attempt+1)+'/7）');
    await new Promise(resolve=>g.setTimeout(resolve,Math.min(15000,3000*(attempt+1))));
    item.waiting=false;
    continue;
   }
   if(e.serverError&&e.message==='備份檔已寫入但完成紀錄尚未取得，請稍後重試')e.receiptCheck=true;
   if(!c.receiptLookup||!same(c))throw e;
   if(e.receiptCheck)return await recoverReceipt(c,item);
   if(e.serverError)return await recoverAmbiguousServerError(c,item,e);
   throw e;
  }
 }
}
async function digest(bytes){const hash=await g.crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');}
async function boundedRead(read,label){let timer;try{return await Promise.race([Promise.resolve().then(read),new Promise((_,reject)=>{timer=g.setTimeout(()=>reject(Error(label+'讀取逾時，原資料保留，請稍後接續備份')),10000);})]);}finally{g.clearTimeout(timer);}}
async function yardSnapshot(actor){
 const suffix=encodeURIComponent(String(actor).slice(0,120));let data=null,capacity={},allowance={};
 try{data=g.Port79YardAccountSync?.read?await boundedRead(()=>g.Port79YardAccountSync.read(suffix),'本機儲量'):JSON.parse(g.localStorage.getItem('p79_yard_private_v1_'+suffix)||'null');capacity=JSON.parse(g.localStorage.getItem('p79_yard_capacity_overrides_v1_'+suffix)||'{}');allowance=JSON.parse(g.localStorage.getItem('p79_yard_allowed_container_counts_v1_'+suffix)||'{}');}catch(e){throw Error('本機儲量資料無法讀取，原資料保留，請稍後接續備份：'+String(e.message||e));}
 if(!data)return null;if(!Array.isArray(data.rows)||data.rows.length>3000)throw Error('本機儲量格式不正確，尚未備份');return {rows:data.rows,fileName:String(data.fileName||''),updatedAt:String(data.updatedAt||''),capacity,allowance};
}
function db(){return new Promise((resolve,reject)=>{if(!g.indexedDB)return reject(Error('此瀏覽器不支援原始Excel保存'));const r=g.indexedDB.open('P79YardOriginals',1);let abandoned=false;const timer=g.setTimeout(()=>{abandoned=true;reject(Error('原始Excel資料庫開啟逾時'));},5000);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('imports'))r.result.createObjectStore('imports',{keyPath:'id'});};r.onerror=r.onblocked=()=>{abandoned=true;g.clearTimeout(timer);reject(r.error||Error('原始Excel資料庫無法開啟'));};r.onsuccess=()=>{g.clearTimeout(timer);if(abandoned)r.result.close();else resolve(r.result);};});}
async function records(){if(!g.indexedDB)return [];const conn=await db();try{return await boundedRead(()=>new Promise((resolve,reject)=>{const r=conn.transaction('imports','readonly').objectStore('imports').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}), '原始Excel');}finally{conn.close();}}
async function put(record){const conn=await db();try{await new Promise((resolve,reject)=>{const t=conn.transaction('imports','readwrite');t.objectStore('imports').put(record);t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('Excel保存中斷'));});}finally{conn.close();}}
async function rememberYardImport(file){const s=session();if(!s?.empId||s.punchOnly)throw Error('登入身分未驗證，未保存Excel原檔');const actor=s.empId,bytes=await file.arrayBuffer(),hash=await digest(bytes);if(session()?.empId!==actor)throw Error('登入身分已變更，未保存Excel原檔');const existing=(await records()).find(r=>r.id===actor+'|'+hash);if(existing)return;await put({id:actor+'|'+hash,actor,name:file.name,bytes,hash,importedAt:new Date().toISOString(),receipt:null});}
function base64(bytes){const u=new Uint8Array(bytes);let s='';for(let i=0;i<u.length;i+=16384)s+=String.fromCharCode(...u.subarray(i,i+16384));return g.btoa(s);}
function render(){
 if(!batch)return;
 const list=$('p79AllBackupResults');
 if(!list)return;
 list.replaceChildren();
 const visibleItems=batch.items.filter(showCard);
 const otherItems=batch.items.filter(item=>!showCard(item));
 for(const item of visibleItems){
  const kind=item.result?'done':item.error?'error':item.running?'running':'pending';
  const title=item.type==='yardFile'?'儲量原檔':item.label;
  const summary=item.result?(item.result.unchanged?'無異動，已核對既有備份':'已備份 '+Number(item.result.rows||0).toLocaleString('zh-TW')+' 筆'):item.error?'未完成：'+item.error:item.waiting?'等待資料儲存，自動繼續中…':item.running?'備份及讀回核對中…':'等待備份';
  const detail=(item.type==='yardFile'?(item.original?.name||'Excel原檔')+' · ':'')+summary;
  const li=d.createElement('li');
  li.className='p79-backup-light p79-backup-'+kind;
  const tip=title+'：'+detail+(item.result?'；點擊開啟歷史資料':item.error?'；點擊單獨重試':'');
  li.title=tip;
  const control=d.createElement(item.result?'a':item.error?'button':'span');
  control.className='p79-backup-light-control';
  control.title=tip;
  control.setAttribute('aria-label',tip);
  const lamp=d.createElement('span');
  lamp.className='p79-backup-lamp';
  lamp.setAttribute('aria-hidden','true');
  const label=d.createElement('span');
  label.className='p79-backup-light-label';
  label.textContent=title;
  control.append(lamp,label);
  if(item.result){
   control.href=item.result.backupUrl;
   control.target='_blank';
   control.rel='noopener';
  }else if(item.error){
   control.type='button';
   control.disabled=busy;
   control.addEventListener('click',()=>start(item.id));
  }
  li.append(control);
  list.append(li);
 }
 const visibleDone=visibleItems.filter(i=>i.result).length;
 const otherDone=otherItems.filter(i=>i.result).length;
 const allDone=batch.items.every(i=>i.result);
 const failedItems=batch.items.filter(i=>i.error);
 const failed=failedItems.length>0;
 // Keep a compact, readable failure reason in the UI; a red light alone is not diagnostic.
 const feedback=$('p79AllBackupFeedback');
 let errors=$('p79AllBackupErrors');
 if(!errors&&feedback){
  errors=d.createElement('details');errors.id='p79AllBackupErrors';
  errors.append(d.createElement('summary'),d.createElement('ul'));
  feedback.append(errors);
 }
 if(errors){
  errors.hidden=!failed;
  if(failed){
   const causes=new Map();
   for(const item of failedItems)causes.set(item.error,(causes.get(item.error)||0)+1);
   const [reason,count]=[...causes.entries()].sort((a,b)=>b[1]-a[1])[0];
   errors.querySelector('summary').textContent='備份失敗 '+failedItems.length+' 項：'+String(reason||'原因未明').slice(0,130)+(count===failedItems.length?'':'（'+count+' 項相同；點此查看全部）');
   const list=errors.querySelector('ul');list.replaceChildren();
   for(const item of failedItems){const li=d.createElement('li');li.textContent=item.label+'：'+item.error;list.append(li);}
  }
 }
 const done=batch.items.filter(item=>item.result).length;
 const percent=Math.floor(100*done/batch.items.length);
 const dialogProgress=$('p79BackupDialogProgress'),dialogPercent=$('p79BackupDialogPercent');
 if(dialogProgress)dialogProgress.value=percent;
 if(dialogPercent)dialogPercent.textContent=percent+'%';
 const categoryList=$('p79BackupDialogCategories');
 if(categoryList){
  categoryList.replaceChildren(...batch.items.map(item=>{
   const row=d.createElement('li');
   const kind=item.result?'done':item.error?'error':item.running?'running':'pending';
   row.setAttribute('data-backup-state',kind);
   const heading=d.createElement('div'),name=d.createElement('strong'),value=d.createElement('span');
   name.textContent=item.type==='yardFile'?'櫃場儲量':item.label;
   value.textContent=item.result?'100%':item.running?'…':'0%';
   heading.append(name,value);
   const state=d.createElement('small');
   state.textContent=item.result?(item.result.unchanged?'無異動，已核對既有備份':'備份完成，已核對'):item.error?'未完成：'+item.error:item.waiting?'等待資料儲存':item.running?'備份及讀回核對中':'待處理';
   row.append(heading,state);
   if(item.error){row.title=item.error;row.setAttribute('aria-label',name.textContent+' '+state.textContent+'：'+item.error);}
   return row;
  }));
 }
 const progress=$('p79AllBackupProgress');
 if(progress){progress.max=visibleItems.length;progress.value=visibleDone;progress.hidden=false;}
 const otherLabel=otherItems.length
  ?' · 其他備份 '+otherDone+'/'+otherItems.length+'（船期、系統稽核'+
   (otherItems.some(i=>i.type==='yardFile')?'、儲量 Excel 原檔':'')+'）':'';
 message((allDone?(g.Port79BackupExcel&&!batch.excelComplete?'雲端分類已核對，Excel備份尚未完成':'全部備份完成'):busy?'備份進行中':failed?'有備份未完成':'待核對')+
  ' · '+visibleDone+'/'+visibleItems.length+otherLabel+
  (failed?' · 可重試':''));

 const btn=$('p79AllBackupRunButton');
 if(btn){btn.disabled=busy;btn.textContent=busy?'正在備份…':batch.items.every(i=>i.result)&&g.Port79BackupExcel&&!batch.excelComplete?'繼續完成Excel備份':batch.restored?'接續備份':failed?'重試未完成項目':'備份資料庫';}
}
// Sidebar navigation is a view action, not a request to create backup files.
// Display homepage cards immediately as pending; real red/green receipts are only
// provided by the authenticated backup operation.
function show(){
 const panel=$('p79AllBackupPanel'),feedback=$('p79AllBackupFeedback');
 refresh();
 if(!panel||panel.hidden||!feedback)return false;
 feedback.hidden=false;
 const list=$('p79AllBackupResults');
 // The async journal is restored and authenticated by start(), never by view navigation.
 if(batch){render();if(batch.restored)message('');}
 else if(list&&!list.children.length){
  const fresh=d.createDocumentFragment();
  for(const [type,label] of HOME_TYPES){
   const item=d.createElement('li');
   item.className='p79-backup-light p79-backup-pending';
   item.title=label+'：尚未執行備份';
   const control=d.createElement('span');
   control.className='p79-backup-light-control';
   control.setAttribute('aria-label',label+'：尚未執行備份');
   const lamp=d.createElement('span');
   lamp.className='p79-backup-lamp';
   lamp.setAttribute('aria-hidden','true');
   const name=d.createElement('span');
   name.className='p79-backup-light-label';name.textContent=label;
   control.append(lamp,name);item.append(control);fresh.append(item);
  }
  list.replaceChildren(fresh);
  const progress=$('p79AllBackupProgress');
  if(progress){progress.value=0;progress.max=HOME_TYPES.length;progress.hidden=false;}
  message('正在核對上次雲端備份紀錄…');
 }
 return true;
}
// A yard change is a new version of ONE source, not a new backup batch.
// Preserve every other request identity; never submit changed contents under an old request ID.
function reconcileSources(c,fingerprint,originals,onlyId){
 const changed=batch.fingerprint!==fingerprint;
 let added=false;
 if(changed){
  const old=batch.items.find(i=>i.type==='yard');
  if(old.attempted||old.confirmed||old.resume||old.result){
   const history={id:old.id,fingerprint:batch.fingerprint,state:old.result?'complete':'unsettled'};
   if(old.result)history.backupId=old.result.backupId;
   (batch.yardHistory||(batch.yardHistory=[])).push(history);
   const next={type:'yard',label:old.label,id:g.crypto.randomUUID()};
   batch.items[batch.items.indexOf(old)]=next;
   if(onlyId===old.id)onlyId=next.id;
  }
  batch.fingerprint=fingerprint;
 }
 const known=new Set(batch.items.filter(i=>i.type==='yardFile').map(i=>i.original?.id||i.originalId));
 for(const original of originals){if(known.has(original.id))continue;known.add(original.id);batch.items.unshift({type:'yardFile',label:'儲量Excel原檔：'+original.name,id:g.crypto.randomUUID(),original});added=true;}
 if(changed||added){
  batch.excelComplete=false;
  if(g.Port79BackupExcel?.invalidateSources)g.Port79BackupExcel.invalidateSources(batch,{yard:changed,local:true});
  else delete batch.excelState;
  g.Port79BackupExcel?.clearDownload?.();
 }
 return onlyId;
}
async function settlePreviousYard(c){
 for(const prior of batch.yardHistory||[]){
  if(prior.state!=='unsettled')continue;
  if(!c.receiptLookup)throw Error('正式雲端尚未支援原儲量備份回條核對，已保留原紀錄');
  const status=await request(c,{action:'historyBackupReceipt',type:'yard',requestId:prior.id},true);
  // A running old version must finish before a new version is sent. Other categories
  // have already continued independently; never replay that old request with new rows.
  if(status.state==='running')throw Error('上一版本儲量仍在雲端備份，其他分類已保留；稍後按接續備份核對');
  if(status.state==='complete'){
   const r=status.receipt;
   if(r?.verified!==true||r.sourceUnchanged!==true||r.type!=='yard'||r.requestId!==prior.id||!r.backupId)throw Error('原儲量備份回條不完整，未送出新版本');
   link(r.backupUrl);prior.backupId=r.backupId;
  }else if(!['pending','failed'].includes(status.state))throw Error('原儲量備份狀態無法核對，未送出新版本');
  // Pending/failed old versions have no verified receipt; keep the ID and status,
  // never claim completion, and let the server's existing source hash/lock protect the new version.
  prior.state=status.state;
  try{await checkpoint(c);}catch(e){prior.state='unsettled';throw e;}
 }
}
async function start(onlyId=null){
 if(busy||!allowed(session()))return;if(!batch?.excelComplete)g.Port79BackupExcel?.clearDownload?.();const feedback=$('p79AllBackupFeedback');if(feedback)feedback.hidden=false;let c;try{c={actor:session().empId,token:token(),endpoint:endpoint()};}catch(e){message(e.message);return;}busy=true;const entry=$('p79AllBackupButton');if(entry)entry.textContent='背景備份中（查看進度）';g.Port79BackupExcel?.refreshDownload?.();const btn=$('p79AllBackupRunButton');if(btn)btn.disabled=true;message('正在核對備份服務與各分類資料來源…');
 let failure='';
 let phase='準備 Excel 備份元件';
 try{
  phase='讀取本機備份進度';await restore(c);
  phase='準備 Excel 備份元件';
  const destination=(!onlyId&&!batch?.excelDestination&&g.Port79BackupExcel)?await g.Port79BackupExcel.prepare():batch?.excelDestination;
  phase='驗證雲端備份服務';message('正在'+phase+'…');
  const caps=await request(c,null,true);if(caps.allSystemsBackupVersion!==1||!Array.isArray(caps.groups)||TYPES.some(([t])=>!caps.groups.some(x=>x.type===t)))throw Error('正式雲端尚未啟用全部系統備份，沒有執行任何備份');c.receiptLookup=caps.backupReceiptLookupVersion===1;if(g.Port79BackupExcel&&caps.excelBackupVersion!==1)throw Error('正式雲端尚未啟用Excel雙端備份，未開始備份');
  phase='讀取本機儲量及接續紀錄';message('正在'+phase+'…');
  const yard=await yardSnapshot(c.actor),fingerprint=await digest(new TextEncoder().encode(JSON.stringify(yard))),allOriginals=(await records()).filter(r=>r.actor===c.actor),originals=allOriginals.filter(r=>!r.receipt);
  if(!same(c))throw Error('登入身分已變更，已停止備份');
  if(!batch||batch.actor!==c.actor||batch.endpoint!==c.endpoint){
   if(onlyId)throw Error('備份資料來源已變更，請使用「備份資料庫」重新核對清單');
   batch={actor:c.actor,endpoint:c.endpoint,fingerprint,yardHistory:[],excelDestination:destination,items:[...originals.map(r=>({type:'yardFile',label:'儲量Excel原檔：'+r.name,id:g.crypto.randomUUID(),original:r})),...TYPES.map(([type,label])=>({type,label,id:g.crypto.randomUUID()}))]};
  }else{onlyId=reconcileSources(c,fingerprint,originals,onlyId);}
  batch.excelDestination=destination;
  if(batch.restored){for(const item of batch.items)if(item.originalId){item.original=allOriginals.find(r=>r.id===item.originalId);if(!item.original)throw Error('原始Excel已不存在，已保留備份進度，未略過此檔案');}if(batch.items.some(i=>i.resume)&&!c.receiptLookup)throw Error('正式雲端尚未支援備份回條核對，已保留進度，未重複送出備份');batch.restored=false;}
  await checkpoint(c);
  if(onlyId&&!batch.items.some(item=>item.id===onlyId&&!item.result))throw Error('此分類不在待重試清單，請重新執行備份');
  phase='執行分類備份';
  if(batch.items.some(i=>!i.result))g.Port79BackupExcel?.reportBlocked?.('分類備份及回條核對進行中；全部確認後接續 Excel 備份。');
  for(const item of batch.items){if(item.result||(onlyId&&item.id!==onlyId))continue;if(!same(c))throw Error('登入身分已變更，已停止後續備份');item.error='';item.running=true;render();
   try{const payload={type:item.type,requestId:item.id};if(item.type==='yard'){await settlePreviousYard(c);payload.yard=yard;}if(item.original)payload.original={name:item.original.name,hash:item.original.hash,base64:base64(item.original.bytes)};
    let result;
    if((item.resume||item.attempted)&&c.receiptLookup){const prior=await request(c,{action:'historyBackupReceipt',type:item.type,requestId:item.id},true);if(prior.state==='complete')result=prior.receipt;else if(prior.state==='running')result=await recoverReceipt(c,item);}
    if(!result){item.attempted=true;await checkpoint(c);result=await backupWithRetry(c,item,payload);}if(result?.verified!==true||result.sourceUnchanged!==true||result.type!==item.type||result.requestId!==item.id||!result.backupId)throw Error('未取得此分類的完整備份確認');result.backupUrl=link(result.backupUrl);
    if(item.original){item.original.receipt={backupId:result.backupId,backupUrl:result.backupUrl};await put(item.original);}
    item.result=result;
    if(item.type==='yard'&&yard&&same(c)){try{g.localStorage.setItem('p79_yard_backup_receipt_v1_'+encodeURIComponent(c.actor),JSON.stringify({fingerprint,backupUrl:result.backupUrl,backupAt:result.backupAt,updatedAt:yard.updatedAt}));}catch(_){}}
   }catch(e){if(!same(c)||e.checkpointFailure)throw e;item.error=String(e.message||e).slice(0,240);}finally{item.running=false;}render();
  }
  if(batch.items.every(i=>i.result)&&g.Port79BackupExcel&&!batch.excelComplete){phase='產生並核對 Excel 備份';message('正在'+phase+'…');await g.Port79BackupExcel.run(batch,{...c,same:()=>same(c)});}
 }catch(e){if(same(c))failure=phase+'未完成：'+String(e.message||e).slice(0,240);}
 finally{
  if(c&&same(c)&&(failure&&phase!=='產生並核對 Excel 備份'||batch&&batch.items.some(i=>!i.result))){const detail='雲端分類備份尚未全部核對完成；電腦端Excel尚未產生。'+(failure||'已完成項目保留，可重試未完成項目。');if(g.Port79BackupExcel?.reportBlocked)g.Port79BackupExcel.reportBlocked(detail);else for(const id of ['p79BackupExcelStatus','p79BackupDialogExcelStatus']){const excel=$(id);if(excel){excel.hidden=false;excel.textContent=detail;}}}
  if(!failure&&c&&same(c)&&batch?.items.every(i=>i.result)&&(!g.Port79BackupExcel||batch.excelComplete)){
   try{await clearCheckpoint(c);}catch(e){failure='備份已核對完成；進度結束紀錄尚未保存，請保留此頁後重試。';}
  }
  busy=false;if(entry)entry.textContent='備份資料庫';g.Port79BackupExcel?.refreshDownload?.();if(c&&same(c)){render();if(failure)message(failure);if(btn){btn.disabled=false;if(!batch)btn.textContent='備份資料庫';}if(!failure&&batch?.items.every(i=>i.result)&&(!g.Port79BackupExcel||batch.excelComplete))batch=null;}else refresh();}
}
function refresh(){
 g.Port79BackupExcel?.refreshDownload?.();
 const s=session(),role=String(s?.adminRole||s?.role||'').toLowerCase();
 const isManager=allowed(s);
 const canRun=allowed(s),panel=$('p79AllBackupPanel'),button=$('p79AllBackupRunButton');
 if(panel)panel.hidden=!isManager;
 const entry=$('p79AllBackupButton');
 if(entry)entry.disabled=!isManager;
 if(!isManager&&$('p79HistoryArchiveDialog')?.open)$('p79HistoryArchiveDialog').close();
 if(button){button.disabled=!canRun||busy;button.title=canRun?'執行前會先核對雲端是否支援全部分類':'僅最高管理員可以執行全系統備份';}
 if(isManager&&!canRun)message('這裡是全系統歷史備份入口；僅最高管理員可以操作。請以最高管理員身分登入後執行。');
 if(!canRun){const p=$('p79BackupDialogProgress'),n=$('p79BackupDialogPercent'),l=$('p79BackupDialogCategories');if(p)p.value=0;if(n)n.textContent='0%';if(l)l.replaceChildren();if(controller)controller.abort();batch=null;const list=$('p79AllBackupResults');if(list)list.replaceChildren();message('');const excel=$('p79BackupExcelStatus');if(excel)excel.textContent='';const feedback=$('p79AllBackupFeedback');if(feedback)feedback.hidden=true;}
}
function init(){
 const dialog=$('p79HistoryArchiveDialog');
 $('p79AllBackupButton')?.addEventListener('click',()=>{if(allowed(session())&&dialog&&!dialog.open){dialog.showModal();g.Port79SharedBackupStatus?.refresh?.();}});
 $('p79AllBackupRunButton')?.addEventListener('click',()=>{
  if(busy)return;
  void start();
  // Closing the view does not stop its owner page or the authenticated batch.
  if(busy&&dialog?.open)dialog.close();
 });
 show();
}
g.Port79AllBackup={start,refresh,show,isBusy:()=>busy,hasPendingBatch:()=>!!batch,rememberYardImport,types:TYPES.map(([type,label])=>({type,label})),yardSnapshot,getLocalOriginals:async()=>allowed(session())?(await records()).filter(r=>r.actor===session()?.empId):[]};
if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(window);
