(function(g){
'use strict';
const KEY='aqc_device_fingerprint',DB='PORT79_PUNCH_DEVICE_ID_V1',STORE='identity';
const PENDING_KEY=KEY+'_pending_binding';
const valid=v=>/^DEV_[A-Z0-9]+_[A-Z0-9]+$/.test(String(v||'').trim().toUpperCase())?String(v).trim().toUpperCase():'';
function create(io){
 let current='',pending=null,loaded=false,known=new Set();
 function readSync(){
  for(const read of [io.readLocal,io.readCookie])try{const id=valid(read());if(id){known.add(id);if(!current)current=id;}}catch(_){}
 }
 function saveSync(){if(!current)return;for(const write of [io.writeLocal,io.writeCookie])try{write(current)}catch(_){}}
 function get(){if(!current){readSync();if(!current)current=valid(io.generate());}return current;}
 function ready(){
  if(pending)return pending;
  if(loaded)return Promise.resolve(get());
  readSync();
  const existing=[...known][0]||'';
  pending=(async()=>{
   let stored='';
   try{stored=valid(await io.readBackup());}catch(_){}
   if(stored)known.add(stored);
   current=existing||stored||current||valid(io.generate());
   known.add(current);loaded=true;
   // Boot is not a confirmed binding. Do not replace a retained cookie or
   // local ID with another candidate until the authenticated master matches.
   // Persisting a provisional ID here can destroy the only recoverable ID.
   return current;
  })().finally(()=>{pending=null;});
  return pending;
 }
 // An earlier boot may have timed out or another tab may have confirmed a
 // device since boot. Re-read retained credentials before asking for rebind.
 // Do not overwrite storage or adopt an arbitrary server-provided identifier.
 async function recover(serverId,employeeId=''){
  const id=valid(serverId);
  if(!id)return false;
  await ready();
  if(matchCloud(id))return true;
  readSync();
  if(matchCloud(id))return true;
  // Older attendance versions kept a full device credential in the per-employee
  // successful first-punch key. Restore it only if this exact independently
  // retained credential matches the current authenticated cloud master.
  const emp=String(employeeId||'').trim().toUpperCase();
  if(emp&&io.readVerified?.(emp,id)===true){known.add(id);return matchCloud(id);}
  if(await io.readPending?.(id)===id){known.add(id);return matchCloud(id);}
  for(let attempt=0;attempt<2;attempt++){
   try{
    const stored=valid(await io.readBackup());
    if(stored)known.add(stored);
    return matchCloud(id);
   }catch(error){
    if(attempt===1)throw Error('手機裝置備份尚未讀取完成，請重試打卡；未要求重新綁定');
   }
  }
  return false;
 }
 async function prepareBinding(){
  // A committed POST can outlive this page. Keep its ID separately until GAS confirms it.
  const id=await ready();
  if(!id||!await io.writePending(id))return '';
  return id;
 }
 // Match only full random IDs independently held in this browser, not arbitrary cloud IDs.
 function matchCloud(serverId){
  const id=valid(serverId);
  if(!loaded||!id||!known.has(id))return false;
  current=id;saveSync();return true;
 }
 async function confirm(serverId){
  if(!matchCloud(serverId))return false;
  const id=current;
  let backedUp=false;
  for(let attempt=0;attempt<2;attempt++){
   try{await io.writeBackup(id);backedUp=true;break;}catch(_){}
  }
  let retained=backedUp;
  for(const read of [io.readLocal,io.readCookie])try{if(valid(read())===id)retained=true;}catch(_){}
  return retained;
 }
 return {get,ready,matchCloud,recover,confirm,prepareBinding};
}
function browserIO(){
 const dbOp=(write,value,key=KEY)=>new Promise((resolve,reject)=>{
  let done=false,db,tx;
  const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);try{db?.close()}catch(_){};error?reject(error):resolve(result);};
  const timer=setTimeout(()=>{try{tx?.abort()}catch(_){};finish(Error('device storage timeout'));},1500);
  try{
   if(!g.indexedDB)throw Error('IndexedDB unavailable');
   const req=g.indexedDB.open(DB,1);
   req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE);};
   req.onerror=()=>finish(req.error||Error('device storage unavailable'));
   req.onblocked=()=>finish(Error('device storage blocked'));
   req.onsuccess=()=>{
    db=req.result;if(done){db.close();return;}
    try{
     tx=db.transaction(STORE,write?'readwrite':'readonly');
     const store=tx.objectStore(STORE),op=write?store.put(value,key):store.get(key);
     tx.oncomplete=()=>finish(null,write?true:op.result);
     tx.onerror=tx.onabort=()=>finish(tx.error||Error('device storage transaction failed'));
     op.onerror=()=>finish(op.error||Error('device storage request failed'));
    }catch(e){finish(e);}
   };
  }catch(e){finish(e);}
 });
 return {
  readLocal:()=>g.localStorage.getItem(KEY),
  writeLocal:v=>g.localStorage.setItem(KEY,v),
  readCookie:()=>{const prefix=KEY+'=';const item=String(g.document.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(prefix));return item?decodeURIComponent(item.slice(prefix.length)):'';},
  writeCookie:v=>{g.document.cookie=KEY+'='+encodeURIComponent(v)+'; Max-Age=315360000; Path=/; SameSite=Lax'+(g.location.protocol==='https:'?'; Secure':'');},
  generate:()=>{
   const raw=g.navigator.userAgent+g.screen.width+'x'+g.screen.height+'x'+g.screen.colorDepth+(g.navigator.hardwareConcurrency||4);
   let hash=0;for(let i=0;i<raw.length;i++)hash=((hash<<5)-hash+raw.charCodeAt(i))|0;
   const random=g.crypto?.randomUUID?g.crypto.randomUUID().replace(/-/g,'').slice(0,24):Array.from(g.crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('');
   return 'DEV_'+Math.abs(hash).toString(36).toUpperCase()+'_'+random.toUpperCase();
  },
  readBackup:()=>dbOp(false),writeBackup:v=>dbOp(true,v),
  readVerified:(emp,id)=>{try{return g.localStorage.getItem('sp_first_punch_verified_v1_'+emp+'_'+id)==='1';}catch(_){return false;}},
  readPending:async id=>{
   let local='';try{local=valid(g.localStorage.getItem(PENDING_KEY));}catch(_){}
   if(local===id)return local;
   try{return valid(await dbOp(false,undefined,PENDING_KEY));}catch(_){return '';}
  },
  writePending:async id=>{
   let retained=false;
   try{
    g.localStorage.setItem(PENDING_KEY,id);
    retained=g.localStorage.getItem(PENDING_KEY)===id;
   }catch(_){}
   try{return await dbOp(true,id,PENDING_KEY);}catch(_){return retained;}
  }
 };
}
g.P79PunchDeviceIdentity=create(browserIO());
g.P79CreatePunchDeviceIdentity=create;
})(window);
