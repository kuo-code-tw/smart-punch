const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(process.argv[2]||path.join(__dirname,'../assets/port79-overtime-upload-queue.js'),'utf8');
function fixture(){
 const rows=new Map(),recovery=new Map(),locks=new Set(),stats={posts:0,checks:0,events:0,full:false,fail:false,busy:false,preflight:false},stages=[];
 const storage={get length(){return rows.size},key:i=>Array.from(rows.keys())[i],getItem:k=>rows.get(k)||null,setItem(k,v){if(stats.full){const e=Error('exceeded the quota: '+k);e.name='QuotaExceededError';throw e;}rows.set(k,v);},removeItem:k=>rows.delete(k)};
 const db={objectStoreNames:{contains:()=>true},createObjectStore(){},close(){},transaction(){const tx={objectStore:()=>({get(k){const req={result:recovery.get(k)};queueMicrotask(()=>tx.oncomplete());return req;},put(row){const req={};queueMicrotask(()=>{recovery.set(row.key,structuredClone(row));tx.oncomplete();});return req;},delete(k){const req={};queueMicrotask(()=>{recovery.delete(k);tx.oncomplete();});return req;}})};return tx;}};
 const idb={open(){const r={result:db};queueMicrotask(()=>r.onsuccess());return r;}};
 const ctx={owner:'ADMIN',scope:'scope',url:'https://example.org',token:'token'};
 const result=d=>({ok:true,directOvertimeSaved:true,id:d.id,report:{planned:false}});
 const g={document:{readyState:'loading',addEventListener(){},body:null},localStorage:storage,indexedDB:idb,navigator:{locks:{async request(name,opts,cb){if(typeof opts==='function'){cb=opts;opts={};}if((stats.busy&&name.endsWith('worker'))||locks.has(name))return cb(null);locks.add(name);try{return await cb({});}finally{locks.delete(name);}}}},p79OvertimeContext:{uploadIdentity:()=>ctx,token:()=>ctx.token,gasUrl:()=>ctx.url,canReport:()=>true},P79Overtime:{async runQueuedReview(d,stage){stage('checking','checking');if(stats.preflight)throw Error('preflight rejected');stage('writing','writing');stats.posts++;if(stats.fail)throw Error('timeout');stage('confirming','confirmed');return result(d);},async checkQueuedReview(d){stats.checks++;return result(d);}},dispatchEvent(){stats.events++;},setTimeout(){},addEventListener(){},setInterval(){},confirm:()=>true};
 vm.runInNewContext(source,{window:g,CustomEvent:class{},Date,JSON,Set,Map,Error,encodeURIComponent,structuredClone});
 const d={id:'ORIG',empId:'E',date:'2026-12-23',overtimeDate:'2026-12-23',coverDate:'2026-12-23',plannedReview:true,preventReplace:true,gasUrl:ctx.url,rule:{category:'休'}};
 const prefix='p79_overtime_review_outbox_v1:'+encodeURIComponent(JSON.stringify([ctx.owner,ctx.scope,ctx.url]))+':';
 return {rows,recovery,stats,stages,d,prefix,g,enqueue:()=>g.P79OvertimeUploadQueue.enqueue(d,(phase,detail)=>stages.push(phase))};
}
(async()=>{
 let f=fixture();await f.enqueue();assert.equal(f.rows.size,1);assert.equal(f.stats.posts,0);assert.equal(f.recovery.size,0);
 f=fixture();f.stats.full=true;f.rows.set(f.prefix+'pending',JSON.stringify({key:f.prefix+'pending',state:'review'}));f.rows.set(f.prefix+'done',JSON.stringify({key:f.prefix+'done',state:'done'}));f.rows.set('sp_records_v5','attendance');await f.enqueue();assert.equal(f.stats.posts,1);assert.equal(f.stats.events,1);assert.equal(f.recovery.size,0);assert.ok(f.rows.has(f.prefix+'pending'));assert.equal(f.rows.get('sp_records_v5'),'attendance');assert.ok(!f.rows.has(f.prefix+'done'));assert.ok(f.stages.includes('writing'));
 f=fixture();f.stats.full=true;f.stats.fail=true;await assert.rejects(f.enqueue(),/待核對/);assert.equal(f.stats.posts,1);assert.equal(f.recovery.size,1);f.stats.full=false;f.stats.fail=false;await f.enqueue();assert.equal(f.stats.posts,1);assert.equal(f.stats.checks,1);assert.equal(f.recovery.size,0);
 f=fixture();f.stats.full=true;f.stats.preflight=true;await assert.rejects(f.enqueue(),/preflight/);assert.equal(f.stats.posts,0);assert.equal(f.recovery.size,0);
 f=fixture();f.stats.full=true;f.stats.busy=true;await assert.rejects(f.enqueue(),/其他加班/);assert.equal(f.stats.posts,0);assert.equal(f.recovery.size,0);
 f=fixture();f.stats.full=true;f.g.indexedDB=null;await assert.rejects(f.enqueue(),/備援空間/);assert.equal(f.stats.posts,0);
 f=fixture();f.rows.set(f.prefix+'ORIG',JSON.stringify({key:f.prefix+'ORIG',state:'review'}));f.stats.full=true;await assert.rejects(f.enqueue(),/避免重複/);assert.equal(f.stats.posts,0);
 console.log('PASS: normal queue, quota fallback, protected pending data, no replay after uncertain POST, preflight failure, worker lock, no backup, duplicate protection');
})().catch(e=>{console.error(e);process.exitCode=1;});
