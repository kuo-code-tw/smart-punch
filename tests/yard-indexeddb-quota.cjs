const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/port79-yard-account-sync.js','utf8');
const legacy=new Map(),records=new Map();
let fail=false,writes=0;
const storage={getItem:k=>legacy.get(k)??null,setItem(){writes++;throw Error('QuotaExceededError');},removeItem:k=>legacy.delete(k)};
const conn={objectStoreNames:{contains:()=>true},close(){},transaction(name,mode){
 const tx={error:null,abort(){queueMicrotask(()=>tx.onabort());},objectStore(){return {
  get(k){const req={};queueMicrotask(()=>{req.result=records.get(k);req.onsuccess();if(mode==='readonly')tx.oncomplete?.();});return req;},
  put(v,k){queueMicrotask(()=>{if(fail){tx.error=Error('disk full');tx.onabort();}else{records.set(k,JSON.parse(JSON.stringify(v)));tx.oncomplete();}});}
 };}};return tx;
}};
const window={localStorage:storage,indexedDB:{open(){const req={result:conn};queueMicrotask(()=>req.onsuccess());return req;}}};
vm.runInNewContext(source,{window});
const api=window.Port79YardAccountSync;
const key='p79_yard_private_v1_A',other='p79_yard_private_v1_B';
const row=(date,v)=>({date,v});
(async()=>{
 legacy.set(key,JSON.stringify({rows:[row('2026-12-01',1)],fileName:'old.xlsx'}));
 legacy.set(other,JSON.stringify({rows:[row('2026-12-02',9)]}));
 assert.equal((await api.read('A')).rows[0].v,1);
 fail=true;await assert.rejects(api.save('A',{rows:[row('2026-12-03',3)]}),/disk full/);
 assert(legacy.has(key));assert(!records.has('A'));
 fail=false;await api.save('A',{rows:[row('2026-12-03',3)],fileName:'new.xlsx'});
 assert(!legacy.has(key));assert(legacy.has(other));
 await api.merge('A',[row('2026-12-01',4)]);
 const saved=await api.read('A');
 assert.equal(saved.rows.length,2);assert.equal(saved.rows[0].v,4);assert.equal(saved.fileName,'new.xlsx');
 assert.equal((await api.read('B')).rows[0].v,9);assert.equal(writes,0);
 assert.equal(await api.read('C'),null);
 const big=Array.from({length:2500},(_,i)=>({date:new Date(Date.UTC(2020,0,i+1)).toISOString().slice(0,10),payload:'x'.repeat(2400)}));
 assert(JSON.stringify(big).length>5*1024*1024);
 await api.save('C',{rows:big,fileName:'large.xlsx'});
 assert.equal((await api.read('C')).rows.length,2500);assert.equal(writes,0);
 console.log('PASS Yard IndexedDB quota, transaction failure, migration, account isolation, large history and replacement');
})().catch(e=>{console.error(e);process.exitCode=1;});
