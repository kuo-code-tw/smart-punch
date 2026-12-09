(function(g){
'use strict';
function credentials(){
 const store=g.sessionStorage;
 const base=store.getItem('port79_gas_url')||'';
 const token=store.getItem('port79_user_token')||store.getItem('port79_admin_token')||store.getItem('port79_gc_superadmin_token')||'';
 if(!token||!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(base))throw Error('找不到正式儲量服務或登入已失效');
 return {base,token};
}
async function sync(account,rows){
 const {base,token}=credentials();
 const options={
  method:'POST',
  headers:{'Content-Type':'text/plain;charset=UTF-8'},
  body:JSON.stringify({action:rows?'yardAccountWrite':'yardAccountRead',token,account,rows})
 };
 // Older Safari supports AbortController but not AbortSignal.timeout.
 const controller=typeof g.AbortController==='function'?new g.AbortController():null;
 if(controller)options.signal=controller.signal;
 let timer;
 let data;
 try{
  data=await Promise.race([
   (async()=>{const result=await g.fetch(base,options);
    if(!result.ok)throw Error('儲量服務回傳 HTTP '+result.status);
    return result.json();})(),
   new Promise((_,reject)=>{timer=g.setTimeout(()=>{controller?.abort();reject(Error('雲端儲量讀取逾時'));},30000);})
  ]);
 }finally{g.clearTimeout(timer);}
 if(credentials().token!==token)throw Error('登入已變更，已停止顯示儲量');
 if(data?.ok!==true||data?.version!==1||!Array.isArray(data.rows))throw Error(data?.error||'正式儲量同步尚未啟用');
 return data.rows;
}
// Daily histories belong in IndexedDB, not the origin's small Web Storage quota.
const prefix='p79_yard_private_v1_';
function legacy(account){
 let raw=null;
 try{raw=g.localStorage.getItem(prefix+account);}catch(_){}
 return {raw,data:raw===null?null:JSON.parse(raw)};
}
function db(){
 return new Promise((resolve,reject)=>{
  if(!g.indexedDB)return reject(Error('此瀏覽器不支援 IndexedDB 儲量儲存'));
  const req=g.indexedDB.open('P79YardDaily',1);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('accounts'))req.result.createObjectStore('accounts');};
  req.onerror=()=>reject(req.error||Error('儲量資料庫無法開啟'));
  req.onblocked=()=>reject(Error('儲量資料庫更新被其他分頁阻擋'));
  req.onsuccess=()=>resolve(req.result);
 });
}
function checked(data){
 if(data===null||data===undefined)return null;
 if(!Array.isArray(data.rows)||data.rows.length>3000||data.rows.some(r=>!r||!/^20\d\d-\d\d-\d\d$/.test(r.date)))throw Error('本機儲量資料格式無法核對');
 return data;
}
async function read(account){
 if(!account)throw Error('帳號未驗證');
 const conn=await db();
 try{
  const data=await new Promise((resolve,reject)=>{
   const req=conn.transaction('accounts','readonly').objectStore('accounts').get(account);
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>reject(req.error||Error('儲量資料讀取失敗'));
  });
  return checked(data===undefined?legacy(account).data:data);
 }finally{conn.close();}
}
async function save(account,incoming){
 if(!account)throw Error('帳號未驗證');
 checked(incoming);
 const previous=legacy(account);
 const conn=await db();
 let result;
 try{
  await new Promise((resolve,reject)=>{
   const tx=conn.transaction('accounts','readwrite'),store=tx.objectStore('accounts');
   let failure;
   tx.oncomplete=resolve;
   tx.onerror=()=>reject(failure||tx.error||Error('儲量資料儲存失敗'));
   tx.onabort=()=>reject(failure||tx.error||Error('儲量資料儲存中斷'));
   const req=store.get(account);
   req.onsuccess=()=>{
    try{
     const prior=checked(req.result===undefined?previous.data:req.result);
     const rows=new Map((prior?.rows||[]).map(row=>[row.date,row]));
     incoming.rows.forEach(row=>rows.set(row.date,row));
     result={rows:[...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)),
      fileName:incoming.fileName||prior?.fileName||'雲端同步',
      updatedAt:incoming.updatedAt||new Date().toISOString()};
     checked(result);store.put(result,account);
    }catch(error){failure=error;tx.abort();}
   };
  });
 }finally{conn.close();}
 // Never delete the old account record before the new transaction has committed.
 // Avoid deleting a record changed by an older open tab while this write ran.
 try{if(previous.raw!==null&&g.localStorage.getItem(prefix+account)===previous.raw)g.localStorage.removeItem(prefix+account);}catch(_){}
 return result;
}
async function merge(account,cloud){return save(account,{rows:cloud});}
g.Port79YardAccountSync={sync,merge,read,save};
})(window);
