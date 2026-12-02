'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('aqc-efficiency/index.html','utf8');
function fn(name){let i=html.indexOf('function '+name+'(');assert.ok(i>=0);if(html.slice(i-6,i)==='async ')i-=6;return html.slice(i,html.indexOf('\n}',i)+2);}
const empty=()=>({records:[],shipMasters:[],groups:[],assignments:[]});
const row=(id,n=1)=>({id,workingNo:'W',disc:n});
const expected={...empty(),records:[row('old'),row('new')]};
const item={action:'gcSyncAll',safeMerge:true,payload:expected,lastSentPayload:expected,uncertainWrite:true};
const verify=Function('shipMasterKey','apiGetQuick','GC_FULL_READ_TIMEOUT_MS','console',fn('p79VerifyTimedOutEfficiencyWrite')+';return p79VerifyTimedOutEfficiencyWrite')(r=>r.workingNo,async()=>{throw Error('unexpected extra read')},90000,console);
async function main(){
 let remote={ok:true,...empty(),records:[row('old'),row('extra')]},mergeCalls=0;
 let merged={...empty(),records:[row('old'),row('extra'),row('new')]};
 const plan=Function('p79ReadFullVesselData','p79VerifyTimedOutEfficiencyWrite','buildSafeGcSyncPayload',fn('p79PlanHomePendingRecovery')+';return p79PlanHomePendingRecovery')(async()=>remote,verify,async(payload,snapshot)=>{assert.equal(snapshot,remote);mergeCalls++;return merged;});
 let result=await plan(item);assert.equal(result.confirmed,false);assert.equal(result.payload.records.length,3);
 remote={ok:true,...merged};result=await plan(item);assert.equal(result.confirmed,true);
 remote={ok:true,...expected};const count=mergeCalls;assert.equal((await plan(item)).confirmed,true);assert.equal(mergeCalls,count);
 remote={ok:true,...empty(),records:[row('old',99)]};await assert.rejects(plan(item),/差異/);
 remote={ok:true,...empty(),records:[row('old'),row('extra')]};merged={...expected};await assert.rejects(plan(item),/差異/);
 await assert.rejects(plan({...item,safeMerge:false}),/不是可安全/);
 await assert.rejects(plan({...item,payload:{...expected,__destructiveSync:true}}),/不是可安全/);
 remote={ok:true,records:[]};await assert.rejects(plan(item),/完整雲端/);
 let q=[item],calls=[];
 const drain=Function('readQueue','cloudStatus','updateExcelImportLiveStatus','flushQueue','setTimeout','console',fn('p79HomeDrainVesselQueue')+';return p79HomeDrainVesselQueue')(()=>q,()=>{},()=>{},async opts=>{calls.push(opts.resumeHomePending);return {ok:false,error:'保留未確認資料'}},f=>f(),console);
 assert.equal((await drain(true)).ok,false);assert.equal(calls.length,1);assert.equal(calls[0],true);
 assert.equal((await drain()).ok,false);assert.equal(calls[1],false);
 assert.equal(q.length,1);
 // Exercise the actual queue writer, not just the recovery planner.
 let queue=[item],posts=0,plans=0,mode='ready';
 const ctx={ensureGcQueueReady:async()=>{},gcQueueFlushPromise:null,readQueue:()=>JSON.parse(JSON.stringify(queue)),saveQueue:async q=>{queue=q},cloudBusy:false,requireSuperAdminAccess:()=>true,p79EfficiencyManualSyncActive:false,
  p79PlanHomePendingRecovery:async()=>{plans++;if(mode==='blocked')throw Error('conflict');return mode==='confirmed'?{confirmed:true}:{confirmed:false,payload:expected}},
  p79VerifyTimedOutEfficiencyWrite:async()=>false,buildSafeGcSyncPayload:async()=>{throw Error('unexpected remerge')},apiPost:async()=>{posts++;return {ok:true}},cloudStatus(){},p79SetEfficiencySyncLight(){},document:{getElementById:()=>null},console,p79EfficiencyReadbackRequired:false};
 const flush=Function('ctx','with(ctx){'+fn('flushQueue')+';return flushQueue}')(ctx);
 assert.equal((await flush()).ok,false);assert.equal(posts,0);assert.equal(plans,0);
 mode='blocked';assert.equal((await flush({resumeHomePending:true})).ok,false);assert.equal(posts,0);assert.equal(queue.length,1);
 mode='ready';assert.equal((await flush({resumeHomePending:true})).ok,true);assert.equal(posts,1);assert.equal(queue.length,0);
 queue=[item];mode='confirmed';assert.equal((await flush({resumeHomePending:true})).ok,true);assert.equal(posts,1);assert.equal(queue.length,0);
 console.log('PASS explicit prior-import recovery, exact verification, non-conflicting additions, preserve newer records, block destructive/partial reads and repeated uncertain writes.');
}
module.exports=main().catch(e=>{console.error(e);if(typeof process!=='undefined')process.exitCode=1;throw e;});
