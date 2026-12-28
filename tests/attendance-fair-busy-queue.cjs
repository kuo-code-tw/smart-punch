'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('assets/port79-attendance-core.js','utf8');
function fn(n){const a=src.indexOf('function '+n+'('),b=src.indexOf('\n}',a);assert(a>=0&&b>a);return src.slice(src.slice(a-6,a)==='async '?a-6:a,b+2)}
const msg='雲端目前正在處理其他資料，請稍後自動重試';
function busy(hint=1500){return Object.assign(Error(msg),{retryable:true,serverData:{ok:false,retryable:true,rejectedBeforeWrite:true,retryAfterMs:hint,error:msg}})}
function fixture(){
 let now=1000000,q=[],calls=[],inFlight=0,peak=0,mode=id=>id==='1'?busy():null;
 const c={Date:{now:()=>now},Math,Number,String,Set,Map,Error,AbortController,setTimeout,clearTimeout,token:()=> 'QA',gasUrl:()=> 'mock',navigator:{onLine:true},writing:false,syncBatchTotal:0,syncBatchDone:0,syncBatchStartedAt:0,lastDoneAt:0,currentOpText:'',activeSyncRecordId:'',readQueue:()=>q,saveQueue:v=>q=v,updateUi(){},scheduleDelta(){},desc:()=>'',payloadRecordId:p=>p.record.id,samePayload:(a,b)=>JSON.stringify(a)===JSON.stringify(b),remove:(key,payload)=>{const old=q.find(i=>i.key===key);if(!old||JSON.stringify(old.payload)!==JSON.stringify(payload))return false;q=q.filter(i=>i.key!==key);return true},send:async p=>{inFlight++;peak=Math.max(peak,inFlight);calls.push(p.record.id);try{const e=mode(p.record.id);if(e)throw e;return {ok:true}}finally{inFlight--}}};
 vm.createContext(c);
 for(const n of ['p79ExplicitPrewriteBusy','p79AttendanceRetryDelay','p79TransientAttendanceError','p79TrackAttendanceCloudFailure','p79PauseAttendanceWrite','p79PunchUploadPriority','p79OrderedReadyQueue','p79SendAttendanceInBrowserLane','drain'])vm.runInContext(fn(n),c);
 const entry=(id,fields={})=>({key:'test-'+id,payload:{action:'updateRecord',record:{id:String(id)}},attempts:0,nextRetryAt:0,...fields});
 return {c,entry,set(q0){q=q0},get q(){return q},calls,advance(ms){now+=ms},get now(){return now},mode(f){mode=f},get peak(){return peak}};
}
(async()=>{
 // Exact reported state, including an already-persisted, old shared 60s backoff.
 const x=fixture();x.set(Array.from({length:12},(_,i)=>x.entry(i+1,i===0?{attempts:7,prewriteBusyUntil:x.now+60000,nextRetryAt:x.now+60000,lastError:msg}:{})));
 const before=JSON.stringify(x.q);await x.c.drain(true);assert.equal(JSON.stringify(x.q),before);assert.equal(x.calls.length,0);
 x.advance(60000);await x.c.drain(false);assert.deepEqual(x.calls,['2','3','4','5','6','7','8','9','10','11','12','1']);assert.equal(x.q.length,1);assert.equal(x.q[0].attempts,8);assert.equal(x.q[0].nextRetryAt,x.now+60000);assert.equal(x.q[0].prewriteBusyUntil,x.now+5000);
 x.advance(5000);await x.c.drain(true);assert.equal(x.calls.length,12,'forced sync must respect per-record lock backoff');
 x.mode(()=>null);x.advance(55000);await x.c.drain(false);assert.equal(x.q.length,0);assert.equal(x.peak,1);

 // All records busy: each gets a chance, no tight loop and no parallel writes.
 const y=fixture();y.set(Array.from({length:12},(_,i)=>y.entry(i+1)));y.mode(()=>busy());
 for(let i=0;i<12;i++){await y.c.drain(false);assert.equal(y.calls.length,i+1);await y.c.drain(true);assert.equal(y.calls.length,i+1);y.advance(5000);}
 assert.deepEqual(y.calls,Array.from({length:12},(_,i)=>String(i+1)));assert.deepEqual(y.q.map(i=>i.attempts),Array(12).fill(1));assert.equal(y.q.length,12);assert.equal(y.peak,1);
 // A new punch retains priority, server retry hints and original edit payloads survive.
 const z=fixture();z.set([z.entry(1),z.entry(2)]);z.mode(()=>busy(90000));await z.c.drain(false);assert.equal(z.q[0].prewriteBusyUntil,z.now+90000);z.set([...z.q,z.entry('punch',{payload:{action:'addRecord',record:{id:'punch'}}})]);await z.c.drain(true);assert.deepEqual(z.calls,['1']);z.advance(90000);z.mode(()=>null);await z.c.drain(false);assert.deepEqual(z.calls,['1','punch','2','1']);
 // Same record and priority preserve prior relative order; paused conflicts remain paused.
 const a=fixture();const one=a.entry('same',{attempts:7}),two=a.entry('same',{key:'same-later'}),other=a.entry('other'),paused=a.entry('paused',{paused:true});a.set([one,two,other,paused]);assert.deepEqual(Array.from(a.c.p79OrderedReadyQueue(a.q,false,a.now),i=>i.key),['test-other','test-same','same-later']);
 // Read-only busy shares the short cooldown but retains existing ambiguous-write history.
 const b=fixture();b.set([b.entry(1,{cloudFailureStreak:5}),b.entry(2)]);b.mode(id=>id==='1'?Object.assign(Error('上傳前核對：'+msg),{retryable:true,attendancePreflightBusy:true}):null);await b.c.drain(false);assert.equal(b.q[0].cloudFailureStreak,5);assert.equal(b.q[0].nextRetryAt,b.now+15000);b.advance(5000);await b.c.drain(false);assert.deepEqual(b.calls,['1','2']);assert.equal(b.q.length,1);
 // Release stamping ensures both production hosts fetch the exact new core.
 const os=require('node:os'),path=require('node:path'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'p79-fair-release-'));
 try{
  for(const host of ['attendance','work-hours']){fs.mkdirSync(path.join(dir,host));fs.writeFileSync(path.join(dir,host,'index.html'),'<script src="../assets/port79-attendance-core.js?v=legacy&releaseCommit='+'a'.repeat(40)+'"></script>');}
  const release=require('../scripts/write-port79-version.cjs').create(dir);
  for(const host of ['attendance','work-hours'])assert.equal(fs.readFileSync(path.join(dir,host,'index.html'),'utf8'),'<script src="../assets/port79-attendance-core.js?v=legacy&releaseCommit='+release.commit+'"></script>');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 console.log('PASS 12-record starvation recovery, all-busy fair rotation, bounded shared/individual cooldowns, forced sync, punch priority, server hint, same-record order, read-only busy, single write lane');
})().catch(e=>{console.error(e);process.exitCode=1});
