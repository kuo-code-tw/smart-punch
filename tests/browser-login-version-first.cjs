const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/port79-data-cache.js','utf8');
const block=source.slice(source.indexOf('function localFirstCandidate('),source.indexOf('let lastAllDownload=null;'));
const month='2026-12',scope='scope',endpoint='gas';
const initial={ok:true,month,revision:'10:20:30:'+month,employees:[],schedules:[],leaveRecords:[],leaveCoverAssignments:[]};
async function run({meta={ok:true,action:'getScheduleSyncMeta',month,scheduleRevision:'10',leaveRevision:'20',employeeRevision:'30',specialDaysRevision:'99'},row={},delta=null,stamp=0,invalid=false}={}){
 let calls=[],live=true;
 const snapshot={kind:'system',system:'schedule',savedAt:Date.now(),displayScope:scope,cacheEndpoint:endpoint,data:initial,...row};
 const ctx={month,scope,endpoint,stamp,viewer:'W',token:'T',same:()=>live};
 const c=vm.createContext({Date,getSystemSnapshot:async()=>snapshot,fetchJson:async(action,params)=>{calls.push(action);assert.equal(params.month,month);assert.equal(params.token,'T');if(invalid)live=false;if(meta instanceof Error)throw meta;return meta;},readMonthDelta:async()=>{calls.push('delta');return delta;},storeSchedulePreview:async()=>calls.push('preview'),saveSystemSnapshot:async()=>calls.push('save')});
 vm.runInContext(block,c);
 let result=await c.reuseLocalFirstSystem('schedule',{},ctx,()=>{});
 return {result,calls};
}
(async()=>{
 let r=await run();assert.equal(r.result.reused,true);assert.deepEqual(r.calls,['getScheduleSyncMeta']);
 let changed={ok:true,action:'getScheduleSyncMeta',month,scheduleRevision:'11',leaveRevision:'20',employeeRevision:'30'};
 r=await run({meta:changed,delta:{...initial,revision:'11:20:30:'+month}});assert.equal(r.result.reused,false);assert.deepEqual(r.calls,['getScheduleSyncMeta','delta','preview','save']);
 r=await run({meta:changed});assert.equal(r.result,null);assert.deepEqual(r.calls,['getScheduleSyncMeta','delta']);
 r=await run({meta:{ok:true,month,revision:'10:20:30:'+month}});assert.deepEqual(r.calls,['getScheduleSyncMeta','delta']);
 r=await run({row:{displayScope:'other'}});assert.equal(r.result,null);assert.deepEqual(r.calls,[]);
 r=await run({row:{cacheEndpoint:'other'}});assert.equal(r.result,null);assert.deepEqual(r.calls,[]);
 await assert.rejects(run({invalid:true}),/停止本機續用/);
 await assert.rejects(run({meta:Object.assign(Error('沒有權限'),{code:'P79_PERMISSION'})}),/沒有權限/);
 r=await run({stamp:Date.now()+1000});assert.notEqual(r.result?.reused,true);assert.deepEqual(r.calls,['getScheduleSyncMeta','delta']);
 r=await run({meta:Error('未知操作')});assert.deepEqual(r.calls,['getScheduleSyncMeta','delta']);
 console.log('PASS login version-first: no row hashing/download when unchanged, delta when changed, no false reuse on changed/failed/scoped data');
})().catch(e=>{console.error(e);process.exitCode=1});
