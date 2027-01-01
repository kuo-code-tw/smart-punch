'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const js=fs.readFileSync('assets/port79-home-drop-import.js','utf8');
const page=fs.readFileSync('aqc-efficiency/index.html','utf8');
const picker=fs.readFileSync('assets/port79-year-month-picker.js','utf8');
const start=js.indexOf('function loadVesselOriginal(){'),end=js.indexOf('async function runKind(',start);
assert(start>=0&&end>start);
const origin='https://example.test';
function fixture(){
 let clock=0,id=0,authorized=true;const timers=new Map(),frame={contentWindow:{location:{href:origin+'/old.html'}}};
 const context={URL,Date:{now:()=>10000+clock},w:{location:{origin,href:origin+'/smart-punch/'}},
  frame,targets:{vessel:'./aqc-efficiency/index.html?homeImport=1'},taskId:1,canUse:()=>authorized,
  display(){},setTimeout(fn,ms){const n=++id;timers.set(n,{fn,at:clock+ms});return n;},
  clearTimeout(n){timers.delete(n);}};
 vm.createContext(context);vm.runInContext(js.slice(start,end),context);
 function tick(ms){const finish=clock+ms;while(true){const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>finish)break;clock=next[1].at;timers.delete(next[0]);next[1].fn();}clock=finish;}
 let writes=0;const begin=()=>context.loadOriginal('vessel').then(()=>{writes++;});
 function attach(state,href=frame.src){frame.contentWindow={location:{href},P79VesselHomeImport:{importFiles(){throw Error('test only')},startupStatus:()=>state}};}
 return{begin,frame,attach,tick,timers,writes:()=>writes,logout:()=>{authorized=false}};
}
(async()=>{
 // The real importer can authenticate and initialize after the old 45s
 // window-load deadline; forwarding must not depend on the load event.
 let f=fixture(),p=f.begin(),state={ready:false,stage:'SSO'};
 f.attach(state);f.tick(50000);await Promise.resolve();assert.equal(f.writes(),0);
 state.ready=true;f.tick(250);await p;assert.equal(f.writes(),1);assert.equal(f.timers.size,0);
 // Late load event or multiple polling ticks must not give duplicate writes.
 f.frame.onload?.();f.tick(5000);assert.equal(f.writes(),1);
 // Previous frame navigation may be at the same path and ready; do not use it.
 f=fixture();p=f.begin();f.attach({ready:true},f.frame.src.replace(/homeDropRequest=[^&]+/,'homeDropRequest=old'));f.tick(1000);await Promise.resolve();assert.equal(f.writes(),0);
 f.attach({ready:true});f.tick(250);await p;assert.equal(f.writes(),1);
 // Actual denial is explicit; delayed error cannot dispatch the Excel.
 f=fixture();p=f.begin();f.attach({denied:true,stage:'權限核對未通過'});f.tick(250);await assert.rejects(p,/權限核對未通過/);assert.equal(f.writes(),0);
 f=fixture();p=f.begin();f.attach({ready:false,stage:'本機資料'});f.tick(110000);await assert.rejects(p,/本機資料.*尚未交付 Excel/);assert.equal(f.writes(),0);assert.equal(f.timers.size,0);
 f=fixture();p=f.begin();f.logout();f.tick(250);await assert.rejects(p,/登入狀態已變更/);assert.equal(f.writes(),0);
 // Hidden import never mounts UI or starts a year/month observer.
 vm.runInNewContext(picker,{window:{document:{},location:{search:'?homeImport=1'}},URLSearchParams});
 assert.match(page,/startupStatus:function\(\)/);
 assert.match(page,/if\(!p79EfficiencyAuthReady\)return \{ready:false/);
 assert.match(page,/if\(!p79VesselHomeImportInitialized\)return \{ready:false/);
 assert.match(page,/if\(!p79VesselHomeImportInitialized\|\|!p79EfficiencyAuthReady\|\|!canManageEfficiency\(\)\|\|!requireSuperAdminAccess\(\)\)/);
 assert.match(page,/await importExcelFiles\(requested\)/);
 assert.match(page,/if\(readQueue\(\)\.length\)throw Error/);
 console.log('PASS: hidden vessel frame waits on authenticated original readiness, handles >45s without load, stale navigation, denial, timeout, logout; no duplicate or premature import; year filter skipped in hidden imports');
})().catch(e=>{console.error(e);process.exitCode=1});
