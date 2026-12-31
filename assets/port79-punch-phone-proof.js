// Durable, employee-scoped first-phone proof for HR-exempt punch users.
// No server binding writes, no tokens, no raw phone values in these local stores.
// V4 uses a separate key so an older open tab cannot overwrite a V4 proof.
(function(g){
'use strict';
const PREFIX='port79_exempt_phone_proof_v4:',LEGACY_PREFIX='port79_exempt_phone_proof_v3:',DB='PORT79_EXEMPT_PHONE_PROOF_V3',STORE='proofs';
const clean=v=>String(v??'').trim();
const employeeId=v=>clean(v).toUpperCase();
function create(io){
 let active=null;
 const profile=p=>({empId:employeeId(p?.empId),endpoint:clean(p?.endpoint),phone:clean(p?.phone),binding:clean(p?.deviceId).toUpperCase(),exempt:p?.exempt===true});
 const key=(p,prefix=PREFIX)=>prefix+encodeURIComponent(p.endpoint)+':'+encodeURIComponent(p.empId);
 const legacySignature=p=>JSON.stringify([p.endpoint,p.empId,p.phone,p.binding,p.exempt]);
 const signature=p=>JSON.stringify([p.endpoint,p.empId,p.phone,p.exempt]);
 const matchesActive=p=>active?.signature===signature(p)&&(!active.record.bound||!!p.binding);
 const eligible=p=>!!(p.empId&&p.endpoint&&p.phone&&p.exempt);
 const equal=(a,b)=>a?.v===b?.v&&a?.generation===b?.generation&&a?.revoked===b?.revoked&&a?.salt===b?.salt&&a?.digest===b?.digest&&a?.bound===b?.bound;
 const generation=r=>Number.isSafeInteger(r?.generation)&&r.generation>=0?r.generation:0;
 const nextGeneration=records=>Math.max(0,...records.map(generation))+1;
 const hash=(p,salt,bound)=>io.digest(JSON.stringify([salt,signature(p),bound]));
 const legacyHash=(p,salt)=>io.digest(JSON.stringify([salt,legacySignature(p)]));
 const stores=[[io.readLocal,io.writeLocal],[io.readBackup,io.writeBackup]];
 if(io.readExtra&&io.writeExtra)stores.push([io.readExtra,io.writeExtra]);
 async function read(p,prefix=PREFIX){
  const k=key(p,prefix);
  const reads=await Promise.allSettled(stores.map(([get])=>Promise.resolve().then(()=>get(k))));
  return {records:reads.filter(r=>r.status==='fulfilled'&&r.value!=null).map(r=>r.value),
   unavailable:reads.some(r=>r.status==='rejected'),reads};
 }
 async function write(p,record,reads=null,prefix=PREFIX){
  const k=key(p,prefix);
  // A read failure is not an empty copy. Never repair over an unreadable copy:
  // it might contain a newer revocation from another tab.
  const results=await Promise.allSettled(stores.map(([,put],i)=>reads&&reads[i].status==='rejected'?false:Promise.resolve().then(()=>put(k,record))));
  return results.some(r=>r.status==='fulfilled'&&r.value===true);
 }
 async function newProof(p,records){
  const salt=io.salt(),bound=!!p.binding;
  return {v:4,generation:nextGeneration(records),salt,bound,digest:await hash(p,salt,bound)};
 }
 async function remember(input){
  const p=profile(input);
  if(!eligible(p))return false;
  const {records}=await read(p);
  const record=await newProof(p,records);
  const retained=await write(p,record);
  active={signature:signature(p),record};
  return retained;
 }
 async function invalidate(p,legacyInvalidate,records){
  active=null;
  legacyInvalidate?.();
  const generation=nextGeneration(records);
  await Promise.all([write(p,{v:4,generation,revoked:true}),write(p,{v:3,generation,revoked:true},null,LEGACY_PREFIX)]);
 }
 async function restore(input,{legacyValid=false,legacyInvalidated=false,legacyPresent=false,legacyInvalidate}={}){
  const p=profile(input);
  if(!p.empId||!p.endpoint){active=null;return false;}
  let state=await read(p);
  // Before asking for a phone, retry a temporarily unreadable store once.
  // Empty and unavailable are different; an existing proof may still be there.
  if(state.unavailable&&!state.records.length&&!matchesActive(p))state=await read(p);
  // Only consult V3 when V4 absence is confirmed. Never fall back
  // from an unavailable or revoked V4 record to an older credential.
  let migrating=false;
  if(!state.records.length&&!state.unavailable&&!matchesActive(p)){
   let old=await read(p,LEGACY_PREFIX);
   if(old.unavailable&&!old.records.length)old=await read(p,LEGACY_PREFIX);
   if(old.records.length||old.unavailable){state=old;migrating=true;}
  }
  const {records,unavailable,reads}=state;
  if(!eligible(p)){
   if(unavailable||records.some(r=>!r?.revoked)||legacyValid||legacyPresent&&!legacyInvalidated||matchesActive(p))await invalidate(p,legacyInvalidate,records);
   else active=null;
   return false;
  }
  if(matchesActive(p)&&generation(active.record)>Math.max(0,...records.map(generation))){
   await write(p,active.record,reads);
   return true;
  }
  if(records.length){
   const newest=Math.max(...records.map(generation));
   const current=records.filter(r=>generation(r)===newest),candidate=current[0];
   const consistent=current.every(r=>equal(r,candidate))&&!candidate.revoked&&
    typeof candidate.salt==='string'&&typeof candidate.digest==='string';
   const valid=consistent&&(candidate.v===4&&typeof candidate.bound==='boolean'&&
    (!candidate.bound||!!p.binding)&&await hash(p,candidate.salt,candidate.bound)===candidate.digest||
    candidate.v===3&&await legacyHash(p,candidate.salt)===candidate.digest);
   if(!valid){
    // Do not replace a potentially newer, currently unreadable proof with
    // a tombstone just because an older copy did not match.
    if(unavailable)throw Error('電話驗證備份暫時無法完整讀取，尚未要求重新驗證');
    await invalidate(p,legacyInvalidate,records);return false;
   }
   // V3 migration requires the exact original profile. V4 no longer ties
   // exempt phone verification to a particular nonempty cloud device ID.
   // An observed explicit unbind (nonempty -> empty) still revokes it.
   const upgraded=candidate.v===3||!candidate.bound&&!!p.binding;
   const record=upgraded?await newProof(p,records):candidate;
   active={signature:signature(p),record};
   if(upgraded||reads.some(r=>r.status==='fulfilled'&&!equal(r.value,candidate))){
    // Only repair known missing/stale copies; do not rewrite healthy
    // replicas every punch when a browser's optional storage is blocked.
    const targets=upgraded?reads:reads.map(r=>r.status==='fulfilled'&&equal(r.value,candidate)?{status:'rejected'}:r);
    await write(p,record,migrating?null:targets);
   }
   return true;
  }
  if(matchesActive(p)){
   await write(p,active.record,reads);
   return true;
  }
  active=null;
  // If all existing copies are missing only after successful reads, this is
  // genuinely a new browser. A timeout must not silently become first punch.
  if(unavailable)throw Error('電話驗證紀錄暫時無法讀取，請稍後重試，不必重新輸入電話');
  if(legacyInvalidated)return false;
  if(legacyValid){await remember(input);return true;}
  return false;
 }
 return {remember,restore,has:input=>eligible(profile(input))&&!!matchesActive(profile(input)),clearMemory:()=>{active=null;}};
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
 // Cache Storage is an independent browser-local fallback. The synthetic
 // request is never fetched or sent over the network and stores no phone/token.
 const cacheName='PORT79_EXEMPT_PHONE_PROOF_LOCAL_V4';
 async function cacheOp(key,value){
  if(!g.caches||!g.location?.origin||!g.Response)return value===undefined?null:false;
  let timer,timedOut=false;
  try{return await Promise.race([(async()=>{
   const cache=await g.caches.open(cacheName),url=g.location.origin+'/__port79_local_phone_proof__/'+encodeURIComponent(key);
   if(value===undefined){const result=await cache.match(url);return result?await result.json():null;}
   const existing=await cache.match(url);
   const previous=existing?await existing.json():null;
   if(timedOut||Number(previous?.generation||0)>value.generation)return false;
   await cache.put(url,new g.Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}}));
   return true;
  })(),new Promise((_,reject)=>{timer=setTimeout(()=>{timedOut=true;reject(Error('phone proof cache timeout'));},1500);})]);}
  finally{clearTimeout(timer);}
 }
 return {
  readLocal:key=>{const raw=g.localStorage.getItem(key);return raw===null?null:JSON.parse(raw);},
  writeLocal:(key,value)=>{const raw=JSON.stringify(value);g.localStorage.setItem(key,raw);return g.localStorage.getItem(key)===raw;},
  readBackup:key=>g.indexedDB?dbOp(key):null,writeBackup:(key,value)=>dbOp(key,value),
  ...(g.caches&&g.location?.origin&&g.Response?{readExtra:key=>cacheOp(key),writeExtra:(key,value)=>cacheOp(key,value)}:{}),
  salt:()=>Array.from(g.crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join(''),
  digest:async value=>Array.from(new Uint8Array(await g.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('')
 };
}
g.P79CreatePunchPhoneProof=create;
g.P79PunchPhoneProof=create(browserIO());
})(window);
