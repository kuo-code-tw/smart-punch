const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const src=fs.readFileSync('assets/port79-attendance-core.js','utf8');
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}};
const local=store(),out='port79_attendance_v5_outbox',archive='port79_attendance_withdrawn_drafts_v1';
const snapshot=(x)=>JSON.parse(JSON.stringify(x));
const item={key:'updateRecord:QA-1',createdAt:10,paused:true,payload:{action:'updateRecord',originalTimeStr:'2026/12/01 19:19',record:{id:'QA-1',attNo:'QA',timeStr:'2026/12/01 19:38'}}};
const punch={key:'addRecord:QA-2',createdAt:11,payload:{action:'addRecord',record:{id:'QA-2'}}};
const distinct={...item,payload:{...item.payload,record:{...item.payload.record,timeStr:'2026/12/01 19:39'}}};
function fn(name){let i=src.indexOf('function '+name+'(');assert(i>=0);if(src.slice(i-6,i)==='async ')i-=6;return src.slice(i,src.indexOf('\n}',i)+2)}
function tab(){
 const c={localStorage:local,sessionStorage:store(),OUTBOX_KEY:out,EMERGENCY_OUTBOX_KEY:out+'_emergency',WITHDRAWN_DRAFTS_KEY:archive,withdrawalArchiveRaw:null,withdrawalArchiveByKey:new Map(),queueOverlay:null,queueStorage:'local',writing:false,currentOpText:'',updateUi(){},window:{},requireAdminAction:()=>true,console};
 vm.createContext(c);for(const n of ['samePayload','p79ExcludeWithdrawnQueueItems','readQueue','saveQueue','p79PausedReviewItem','p79ReadWithdrawnAttendanceDrafts','p79WithdrawPausedAttendanceWrites','p79RestoreWithdrawnAttendanceDraft'])vm.runInContext(fn(n),c);
 return c;
}
(async()=>{
 const readonly={window:{P79HomeOvertimeCountOnly:true},localStorage:{getItem(){throw Error('read-only accessed queue')},setItem(){throw Error('read-only changed queue')}},setInterval(){throw Error('read-only installed queue worker')}};
 vm.createContext(readonly);vm.runInContext(src,readonly);
 assert.equal(readonly.window.p79V5Drain,undefined);
 const a=tab(),b=tab();a.saveQueue([item,punch]);
 const stale=snapshot(b.readQueue());
 b.sessionStorage.setItem(out+'_emergency',JSON.stringify(stale));
 assert.equal(a.p79WithdrawPausedAttendanceWrites([item]).count,1);
 assert.equal(a.readQueue().length,1);
 assert.equal(b.readQueue().length,1,'stale session fallback cannot revive withdrawn intent');
 b.queueOverlay=stale;assert.equal(b.readQueue().length,1,'in-memory fallback cannot revive withdrawn intent');
 b.saveQueue(stale);assert.deepEqual(snapshot(b.readQueue()),[punch]);
 assert.equal(JSON.parse(local.getItem(archive)).length,1,'original draft remains recoverable');
 b.saveQueue([item,distinct,punch]);assert.deepEqual(snapshot(b.readQueue()),[distinct,punch],'different payload preserved');
 b.saveQueue([punch]);const backup=JSON.parse(local.getItem(archive))[0];
 a.p79RestoreWithdrawnAttendanceDraft(backup.backupId);
 const restored=snapshot(a.readQueue().find(x=>x.key===item.key));
 assert(restored.createdAt>backup.withdrawnAt);assert.equal(restored.paused,true);
 assert.deepEqual(restored.payload,item.payload);
 b.saveQueue([item,restored,punch]);assert.deepEqual(snapshot(a.readQueue()),[restored,punch],'older archived generation is still blocked after explicit restore');
 // A second withdrawal racing the network preflight must prevent the POST.
 let allowRead,posts=0;
 Object.assign(a,{navigator:{},token:()=> 'qa',gasUrl:()=> 'https://example.invalid',AbortController,setTimeout,clearTimeout,
  p79ReadAttendanceEditCloud:()=>new Promise(r=>allowRead=r),p79AttendanceEditAlreadySaved:()=>false,normalizeCompareValue:x=>x,
  fetch:async()=>{posts++;throw Error('must not send')}});
 for(const n of ['payloadRecordId','send','p79SendAttendanceInBrowserLane'])vm.runInContext(fn(n),a);
 a.saveQueue([{...restored,paused:false}]);
 const inflight=a.p79SendAttendanceInBrowserLane(restored.payload,1000,restored.key);
 a.saveQueue([{...restored,paused:true}]);a.p79WithdrawPausedAttendanceWrites([restored]);
 allowRead({timeStr:item.payload.originalTimeStr,status:'上班'});
 await assert.rejects(inflight,/待同步修改已變更/);
 assert.equal(posts,0);assert.equal(a.readQueue().length,0);
 // A legacy explicitly restored draft lacks a new creation generation.
 local.setItem(archive,JSON.stringify([{...backup,state:'restored',restoredAt:backup.withdrawnAt+1}]));
 a.saveQueue([item]);assert.deepEqual(snapshot(a.readQueue()),[item],'legacy intentional restore preserved');
 console.log('PASS readonly iframe inert; durable withdrawal across stale session, memory and writes; unrelated edits preserved; explicit restore; preflight cancellation; no production calls');
})().catch(e=>{console.error(e);process.exitCode=1});
