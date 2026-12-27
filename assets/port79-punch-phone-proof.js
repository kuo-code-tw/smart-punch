// Durable, employee-scoped first-phone proof for HR-exempt punch users.
// No server binding writes, no tokens, no raw phone values in this new store.
(function(g){
'use strict';
const PREFIX='port79_exempt_phone_proof_v3:',DB='PORT79_EXEMPT_PHONE_PROOF_V3',STORE='proofs';
const clean=v=>String(v??'').trim();
const employeeId=v=>clean(v).toUpperCase();
function create(io){
 let active=null;
 const profile=p=>({empId:employeeId(p?.empId),endpoint:clean(p?.endpoint),phone:clean(p?.phone),binding:clean(p?.deviceId).toUpperCase(),exempt:p?.exempt===true});
 const key=p=>PREFIX+encodeURIComponent(p.endpoint)+':'+encodeURIComponent(p.empId);
 const signature=p=>JSON.stringify([p.endpoint,p.empId,p.phone,p.binding,p.exempt]);
 const eligible=p=>!!(p.empId&&p.endpoint&&p.phone&&p.exempt);
 const equal=(a,b)=>a?.v===b?.v&&a?.generation===b?.generation&&a?.revoked===b?.revoked&&a?.salt===b?.salt&&a?.digest===b?.digest;
 const generation=r=>Number.isSafeInteger(r?.generation)&&r.generation>=0?r.generation:0;
 const nextGeneration=records=>Math.max(0,...records.map(generation))+1;
 const hash=(p,salt)=>io.digest(JSON.stringify([salt,signature(p)]));
 async function read(p){
  const k=key(p);
  const reads=await Promise.allSettled([Promise.resolve().then(()=>io.readLocal(k)),Promise.resolve().then(()=>io.readBackup(k))]);
  return {records:reads.filter(r=>r.status==='fulfilled'&&r.value!=null).map(r=>r.value),available:reads.some(r=>r.status==='fulfilled')};
 }
 async function write(p,record){
  const k=key(p);
  const results=await Promise.allSettled([Promise.resolve().then(()=>io.writeLocal(k,record)),Promise.resolve().then(()=>io.writeBackup(k,record))]);
  return results.some(r=>r.status==='fulfilled'&&r.value===true);
 }
 async function remember(input){
  const p=profile(input);
  if(!eligible(p))return false;
  const {records}=await read(p);
  const salt=io.salt(),record={v:3,generation:nextGeneration(records),salt,digest:await hash(p,salt)};
  const retained=await write(p,record);
  active={signature:signature(p),record};
  return retained;
 }
 async function invalidate(p,legacyInvalidate,records){
  active=null;
  legacyInvalidate?.();
  await write(p,{v:3,generation:nextGeneration(records),revoked:true});
 }
 async function restore(input,{legacyValid=false,legacyInvalidated=false,legacyPresent=false,legacyInvalidate}={}){
  const p=profile(input);
  if(!p.empId||!p.endpoint){active=null;return false;}
  const {records}=await read(p);
  // Any contradictory durable record is fail-closed. A changed HR phone,
  // binding or exemption is not a storage failure and must be re-verified.
  if(!eligible(p)){
   if(records.some(r=>!r?.revoked)||legacyValid||legacyPresent&&!legacyInvalidated||active?.signature===signature(p))await invalidate(p,legacyInvalidate,records);
   else active=null;
   return false;
  }
  if(active?.signature===signature(p)&&generation(active.record)>Math.max(0,...records.map(generation))){
   // This tab just completed a fresh verification but one or both durable
   // writes failed. An older persisted proof must not force another prompt
   // in this same tab; an equally new or newer revocation still wins.
   await write(p,active.record);
   return true;
  }
  if(records.length){
   // Explicit re-verification supersedes a stale copy which might not have
   // been writable earlier. Equal-generation conflicts never grant access.
   const newest=Math.max(...records.map(generation));
   const current=records.filter(r=>generation(r)===newest),candidate=current[0];
   const valid=current.every(r=>equal(r,candidate))&&candidate?.v===3&&!candidate.revoked&&
    typeof candidate.salt==='string'&&typeof candidate.digest==='string'&&await hash(p,candidate.salt)===candidate.digest;
   if(!valid){await invalidate(p,legacyInvalidate,records);return false;}
   active={signature:signature(p),record:candidate};
   // Repair the missing or temporarily unavailable copy only after an exact
   // match to the current authoritative employee master.
   if(records.length<2||records.some(r=>!equal(r,candidate)))await write(p,candidate);
   return true;
  }
  if(active?.signature===signature(p)){
   await write(p,active.record);
   return true;
  }
  active=null;
  // Migrate an already successful legacy proof only after a fresh master read.
  if(legacyInvalidated)return false;
  if(legacyValid){await remember(input);return true;}
  // When browser storage is completely disabled, first verify explicitly.
  // remember() keeps only in-tab proof and the UI warns that restart may require verification.
  return false;
 }
 return {remember,restore,has:input=>eligible(profile(input))&&active?.signature===signature(profile(input)),clearMemory:()=>{active=null;}};
}
function browserIO(){
 function dbOp(key,value){
  const write=value!==undefined;
  return new Promise((resolve,reject)=>{
   let db,tx,done=false;
   const finish=(err,result)=>{if(done)return;done=true;clearTimeout(timer);try{db?.close()}catch(_){};err?reject(err):resolve(result);};
   const timer=setTimeout(()=>{try{tx?.abort()}catch(_){};finish(Error('phone proof storage timeout'));},1500);
   try{
    if(!g.indexedDB)throw Error('IndexedDB unavailable');
    const req=g.indexedDB.open(DB,1);
    req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE);};
    req.onerror=()=>finish(req.error||Error('phone proof storage unavailable'));
    req.onblocked=()=>finish(Error('phone proof storage blocked'));
    req.onsuccess=()=>{
     db=req.result;if(done){db.close();return;}
     try{
      tx=db.transaction(STORE,write?'readwrite':'readonly');
      const store=tx.objectStore(STORE),op=write?store.put(value,key):store.get(key);
      tx.oncomplete=()=>finish(null,write?true:op.result??null);
      tx.onerror=tx.onabort=()=>finish(tx.error||Error('phone proof transaction failed'));
      op.onerror=()=>finish(op.error||Error('phone proof operation failed'));
     }catch(e){finish(e);}
    };
   }catch(e){finish(e);}
  });
 }
 return {
  readLocal:key=>{const raw=g.localStorage.getItem(key);return raw===null?null:JSON.parse(raw);},
  writeLocal:(key,value)=>{const raw=JSON.stringify(value);g.localStorage.setItem(key,raw);return g.localStorage.getItem(key)===raw;},
  readBackup:key=>dbOp(key),writeBackup:(key,value)=>dbOp(key,value),
  salt:()=>Array.from(g.crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join(''),
  digest:async value=>Array.from(new Uint8Array(await g.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('')
 };
}
g.P79CreatePunchPhoneProof=create;
g.P79PunchPhoneProof=create(browserIO());
})(window);
