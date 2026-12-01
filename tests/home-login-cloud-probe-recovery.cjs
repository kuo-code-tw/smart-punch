'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const home=fs.readFileSync('index.html','utf8');
const start=home.indexOf('// Login health probe: one request chain');
const end=home.indexOf('// v10.19：頁面開啟後先用不碰 Sheet',start);
assert(start>=0&&end>start);
function harness(){
 const probe={textContent:'',style:{}},state={now:100000,login:false,session:null,hidden:false,online:true,deploy:false,warm:null,account:'REMEMBERED',calls:[],timers:new Map(),id:0,events:{},requests:[]};
 const ctx={state,$:id=>id==='cloudProbe'?probe:id==='account'?{value:state.account}:null,
  get currentSession(){return state.session},get loginBusy(){return state.login},get port79DeploymentUpdating(){return state.deploy},get identityWarmPromise(){return state.warm},
  document:{get hidden(){return state.hidden},addEventListener:(name,fn)=>{state.events[name]=fn}},
  window:{addEventListener:(name,fn)=>{state.events[name]=fn}},navigator:{get onLine(){return state.online}},
  Date:{now:()=>state.now},AbortController:class{constructor(){this.signal={aborted:false}}abort(){this.signal.aborted=true}},
  GAS_URL:'https://example.invalid/gas',console:{warn(){}},
  setTimeout:(fn,ms)=>{const id=++state.id;if(ms===250){Promise.resolve().then(fn);return id}state.timers.set(id,{fn,ms});return id},
  clearTimeout:id=>state.timers.delete(id),
  fetchTimeout:async(url,options)=>{state.calls.push(options);const item=state.requests.shift();if(typeof item==='function')return item(options);if(item instanceof Error)throw item;return item||{ok:true}},
  readJson:async x=>x,p79MarkCloudOnline:msg=>{probe.textContent=msg}
 };
 const api=new Function('ctx','with(ctx){'+home.slice(start,end)+';return {probeGasConnection,p79NoteLoginActivity,p79StartCloudProbeWatch};}')(ctx);
 return {state,probe,api,next:()=>Array.from(state.timers.values()).map(t=>t.ms)};
}
async function run(){
 let x=harness();await x.api.probeGasConnection();assert.equal(x.state.calls.length,1,'remembered ID is not a login lock');assert.equal(x.probe.textContent,'雲端連線正常');assert.deepEqual(x.next(),[120000]);
 x=harness();x.state.login=true;await x.api.probeGasConnection();assert.equal(x.state.calls.length,0);assert.deepEqual(x.next(),[4000]);x.state.login=false;await x.api.probeGasConnection();assert.equal(x.state.calls.length,1);
 x=harness();x.api.p79NoteLoginActivity();await x.api.probeGasConnection();assert.equal(x.state.calls.length,0);x.state.now+=4000;await x.api.probeGasConnection();assert.equal(x.state.calls.length,1);
 x=harness();x.state.requests.push(new Error('GET failed'),{ok:true});await x.api.probeGasConnection();assert.deepEqual(x.state.calls.map(c=>c.method),['GET','POST']);assert.equal(x.probe.textContent,'雲端連線正常');
 x=harness();x.state.requests.push(new Error('GET failed'),new Error('POST failed'));await x.api.probeGasConnection();assert.deepEqual(x.next(),[30000]);assert.match(x.probe.textContent,/自動重試/);await x.api.probeGasConnection();assert.equal(x.probe.textContent,'雲端連線正常');
 x=harness();let finish;x.state.requests.push(()=>new Promise(r=>{finish=r}));const first=x.api.probeGasConnection();await x.api.probeGasConnection();assert.equal(x.state.calls.length,1,'no duplicate ping');x.api.p79NoteLoginActivity();assert.equal(x.state.calls[0].signal.aborted,true,'typing cancels active ping');finish({ok:true});await first;assert.match(x.probe.textContent,/登入優先/);assert.deepEqual(x.next(),[4000]);
 x=harness();x.state.online=false;x.api.p79StartCloudProbeWatch();await x.api.probeGasConnection();assert.equal(x.state.calls.length,0);assert.match(x.probe.textContent,/離線/);x.state.online=true;x.state.events.online();assert.deepEqual(x.next(),[1000]);await x.api.probeGasConnection();assert.equal(x.probe.textContent,'雲端連線正常');
 x=harness();x.state.session={empId:'test'};await x.api.probeGasConnection();assert.equal(x.state.calls.length,0,'signed-in dashboard uses its own cloud checks');x.state.session=null;x.state.hidden=true;await x.api.probeGasConnection();assert.equal(x.state.calls.length,0,'hidden tabs do not ping');
 assert.match(home,/loginBusy=true;p79NoteLoginActivity\(\)/);
 assert.match(home,/p79ScheduleCloudProbe\(1000\)/);
 assert.match(home,/upstream\?\.addEventListener\?\.\('abort',cancel/);
 console.log('PASS homepage health probe: remembered ID, login priority, cancellation, recovery, offline, deduplication and retry');
}
run().catch(e=>{console.error(e);process.exitCode=1});
