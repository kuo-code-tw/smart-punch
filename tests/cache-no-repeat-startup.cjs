'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
async function run(cache,auto,native,assert){
 const ss=new Map([['port79_user_session',JSON.stringify({empId:'QA',adminRole:'superadmin'})],['port79_user_token','FIXTURE']]),ls=new Map();
 let now=100000,stamp=0,month='2026-12',calls=0,fail=false,hang=false,finish=null;
 const storage=map=>({getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)});
 const launch=()=>{const window={navigator:{onLine:true},addEventListener(){},setInterval:()=>1,clearInterval(){},Port79DataCache:{viewerKey:()=> 'QA@superadmin',startupContext:()=>({endpoint:'fixture',month,stamp}),downloadAll:async(cb,o)=>{calls++;for(const [i,sys] of o.systems.entries())cb(sys,i,o.systems.length,'reused');if(hang)await new Promise(r=>finish=r);return o.systems.map(system=>({system,ok:!fail}));},flushFolder:async()=>{},getFolderSyncStatus:async()=>({state:'idle'})}};
  new Function('window','sessionStorage','localStorage','Date',auto)(window,storage(ss),storage(ls),{now:()=>now});return window.P79BrowserStartup.start('FIXTURE');};
 await launch();assert.equal(calls,1);now+=3*86400000;await launch();assert.equal(calls,1,'navigation after days never triggers batch');
 stamp=1;await launch();assert.equal(calls,2);month='2027-01';fail=true;await launch();assert.equal(calls,3);now+=3600000;await launch();assert.equal(calls,3,'failed pass does not restart on navigation');
 ss.set('port79_user_session',JSON.stringify({empId:'QA',adminRole:'admin',systemPermissions:{hr:'view'}}));await launch();assert.equal(calls,4,'scope change triggers new verification');
 // Leaving during a pending batch must not open another on the next page.
 stamp=2;hang=true;const inflight=launch();await Promise.resolve();assert.equal(calls,5);await launch();assert.equal(calls,5);hang=false;finish();await inflight;
 const p=cache.indexOf('function localFirstCandidate('),q=cache.indexOf('let lastAllDownload=null;',p);
 let saved={kind:'system',system:'hr',data:{ok:true,employees:[]},displayScope:'scope',cacheEndpoint:'fixture',savedAt:1},writes=0;
 const ctx={Date, getSystemSnapshot:async()=>saved,fetchJson:async()=>{throw Error('unexpected fetch')},readMonthDelta:async()=>null,storeSchedulePreview:async()=>{writes++},saveSystemSnapshot:async()=>{writes++}};
 const local=new Function('ctx','with(ctx){'+cache.slice(p,q)+';return reuseLocalFirstSystem}')(ctx);
 const scope={scope:'scope',endpoint:'fixture',stamp:2,month:'2026-12',same:()=>true};
 const deferred=await local('hr',{resumeExisting:true},scope);assert.equal(deferred.deferred,true);assert.equal(writes,0);
 assert.equal(await local('hr',{},scope),null,'manual path still revalidates');
 saved={...saved,displayScope:'other'};assert.equal(await local('hr',{resumeExisting:true},scope),null,'wrong scope not reused');
 const x=cache.indexOf('function backgroundDownloadContextFailure('),y=cache.indexOf('function ensureStyle()',x);
 let rounds=0,carry=[];
 const env={viewerKey:()=> 'QA',token:()=> 'FIXTURE',displayScope:()=> 'scope',gasUrl:()=> 'fixture',mutationStamp:()=>0,ymNow:()=> '2026-12',window:{navigator:{onLine:true}},SYSTEM_LABELS:{schedule:'排班'},setTimeout:fn=>fn(),downloadAll:async(cb,o,settled)=>{rounds++;carry.push(settled);return [{system:'hr',ok:true},{system:'schedule',ok:false,code:'P79_TRANSPORT',retryable:true}]}};
 const retry=new Function('ctx','with(ctx){'+cache.slice(x,y)+';return downloadAllWithAutoResume}')(env);
 const result=await retry(null);assert.equal(rounds,3);assert.equal(result[1].ok,false);assert.equal(carry[1][0].system,'hr');assert.equal(carry[2][0].system,'hr');
 env.window.navigator.onLine=false;rounds=0;carry=[];await retry(null);assert.equal(rounds,1,'offline wait is bounded without another cloud pass');
 assert(cache.includes('automaticStartup:window.__port79WorkerResumeOnly===true'));
 assert(native.includes('if(!force&&autoSeen(contextKey))return;'));assert(native.includes('automaticStartup:true,localFirst:true,autoResume:true'));
 return 13;
}
if(require.main===module)run(fs.readFileSync('assets/port79-data-cache.js','utf8'),fs.readFileSync('assets/port79-browser-auto-start.js','utf8'),fs.readFileSync('desktop-lite/app/login-progress.js','utf8'),assert).then(n=>console.log('PASS '+n+' local-first scenarios')).catch(e=>{console.error(e);process.exitCode=1});
module.exports=run;
