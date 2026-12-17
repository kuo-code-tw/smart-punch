'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stampStaticAssets}=require('../scripts/write-port79-version.cjs');
const files=new Set(['assets/app.js','assets/app.css']);
const sha='a'.repeat(40),next='b'.repeat(40);
const html='<script src="../assets/app.js?v=1#main"></script><link href="../assets/app.css?v=2">'+
 '<script src="https://cdn.example/app.js"></script><a href="../assets/app.js">file</a>'+ 
 '<script src="https://script.google.com/macros/s/API/exec?action=getData"></script>'+
 '<script src="../unknown.js"></script>';
const stamped=stampStaticAssets(html,'attendance/index.html',files,sha);
assert(stamped.includes('app.js?v=1&releaseCommit='+sha+'#main'));
assert(stamped.includes('app.css?v=2&releaseCommit='+sha));
assert(stamped.includes('https://cdn.example/app.js'));
assert(stamped.includes('<a href="../assets/app.js">'));
assert(stamped.includes('/exec?action=getData'));
assert(stamped.includes('../unknown.js'));
assert.equal(stampStaticAssets(stamped,'attendance/index.html',files,sha),stamped);
assert(!stampStaticAssets(stamped,'attendance/index.html',files,next).includes(sha));
const source=fs.readFileSync('assets/port79-data-cache.js','utf8');
const endpoint='https://script.google.com/macros/s/TEST/exec';
function setup({scopeChange=false,storedScope,storedEndpoint,age=0,handler}={}){
 const session={empId:'QA',adminRole:'admin',dataScope:{companies:['A']}};
 const values=new Map([['port79_user_token','T'],['port79_user_session',JSON.stringify(session)]]);
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,String(v))};
 const calls=[];
 const scope=JSON.stringify([{},session.dataScope,{}]);
 const row={key:'QA@admin|api|'+endpoint+'?action=getData',kind:'api',savedAt:Date.now()-age,
  displayScope:storedScope??scope,cacheEndpoint:storedEndpoint??endpoint,data:{ok:true,source:'local'}};
 const window={GAS_URL:endpoint,fetch:async(input,init)=>{calls.push({input,init});return handler?handler(values):new Response(JSON.stringify({ok:true,source:'cloud'}))}};
 const ctx={window,sessionStorage:storage,localStorage:storage,URL,URLSearchParams,Request,Response,Blob,AbortController,
  Date,JSON,Map,Set,Promise,console,setTimeout,clearTimeout,document:{getElementById:()=>null},
  location:{pathname:'/smart-punch/attendance/',href:'https://example.test/smart-punch/attendance/'},
  __row:row,__scopeChange:scopeChange};
 vm.createContext(ctx);
 vm.runInContext(source.replace('window.Port79DataCache={',
  "get=async()=>{if(__scopeChange)sessionStorage.setItem('port79_user_token','CHANGED');return __row};storeApi=async()=>{};window.Port79DataCache={"),ctx);
 return {window,calls,values,row,ctx};
}
(async()=>{
 let x=setup();let response=await x.window.fetch(endpoint+'?action=getData&token=T');
 assert.equal((await response.json()).source,'local');assert.equal(x.calls.length,0);
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 for(const options of [{storedScope:'another company'},{storedEndpoint:endpoint+'OTHER'},{scopeChange:true},{age:-120000}]){
  x=setup(options);response=await x.window.fetch(endpoint+'?action=getData&token=T');
  assert.equal((await response.json()).source,'cloud');assert.equal(x.calls[0].init.cache,'no-store');
 }
 x=setup();response=await x.window.fetch(endpoint+'?action=getData&token=OTHER');
 assert.equal((await response.json()).source,'cloud');
 x=setup();x.values.delete('port79_user_token');
 response=await x.window.fetch(endpoint+'?action=getData');assert.equal((await response.json()).source,'cloud');
 x=setup();delete x.row.displayScope;
 response=await x.window.fetch(endpoint+'?action=getData&token=T');assert.equal((await response.json()).source,'cloud');
 x=setup();x.values.set('port79_cache_mutated_at',String(Date.now()+1));
 response=await x.window.fetch(endpoint+'?action=getData&token=T');assert.equal((await response.json()).source,'cloud');
 x=setup();await x.window.fetch(new Request(endpoint+'?action=getData',{method:'POST',body:'{"action":"saveAttendance"}'}));
 assert.equal(x.calls.length,1);assert.equal(x.calls[0].input.method,'POST');
 assert.equal(x.calls[0].init.cache,'no-store');
 x=setup();await x.window.fetch('https://cdn.example/app.js');assert.equal(x.calls[0].init,undefined);
 // Permission change while a failed network read is pending must never serve old fallback data.
 x=setup({age:5000,handler:values=>{values.set('port79_user_session',JSON.stringify({empId:'QA',adminRole:'admin',dataScope:{companies:['B']}}));throw Error('offline')}});
 await assert.rejects(x.window.fetch(endpoint+'?action=getData&token=T'),/offline/);
 // Exact same context shares network work; a new scope or login gets its own read.
 let pending=[];
 x=setup({handler:()=>new Promise(resolve=>pending.push(resolve))});x.ctx.__row=null;
 const url=endpoint+'?action=getData&token=T';
 const first=x.window.fetch(url),second=x.window.fetch(url);
 await new Promise(resolve=>setTimeout(resolve,5));assert.equal(x.calls.length,1);
 x.values.set('port79_user_session',JSON.stringify({empId:'QA',adminRole:'admin',dataScope:{companies:['B']}}));
 const third=x.window.fetch(url);await new Promise(resolve=>setTimeout(resolve,5));assert.equal(x.calls.length,2);
 x.values.set('port79_user_token','NEW');
 const fourth=x.window.fetch(endpoint+'?action=getData&token=NEW');
 await new Promise(resolve=>setTimeout(resolve,5));assert.equal(x.calls.length,3);
 pending.forEach((resolve,i)=>resolve(new Response(JSON.stringify({ok:true,source:'read'+i}))));
 const bodies=await Promise.all([first,second,third,fourth].map(async promise=>(await (await promise).json()).source));
 assert.deepEqual(bodies,['read0','read0','read1','read2']);
 // An in-progress write must invalidate a read saved in the same millisecond.
 const writeResolvers=[];
 x=setup({handler:()=>new Promise(resolve=>writeResolvers.push(resolve))});
 const frozen=x.row.savedAt;x.ctx.Date=class extends Date{static now(){return frozen}};
 const writing=x.window.fetch(endpoint,{method:'POST',body:JSON.stringify({action:'saveAttendance'})});
 const duringWrite=x.window.fetch(url);
 await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(x.calls.length,2,'in-progress same-millisecond mutation must force a cloud read');
 // Resolve the test requests independently without submitting real attendance.
 writeResolvers.forEach(resolve=>resolve(new Response(JSON.stringify({ok:true,source:'cloud'}))));
 await Promise.all([writing,duringWrite]);
 // A successful write invalidates a previously fresh local response.
 x=setup();
 // Freeze the clock: the cached read and write can occur within one millisecond.
 const sameMillisecond=x.row.savedAt;x.ctx.Date=class extends Date{static now(){return sameMillisecond}};
 await x.window.fetch(endpoint,{method:'POST',body:JSON.stringify({action:'saveAttendance'})});
 response=await x.window.fetch(url);assert.equal((await response.json()).source,'cloud');
 console.log('PASS release asset identity, API HTTP-cache exclusion, request methods, login/scope/endpoint isolation and stale fallback guard');
})().catch(error=>{console.error(error);process.exitCode=1});
