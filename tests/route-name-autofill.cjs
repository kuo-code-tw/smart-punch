'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('assets/port79-route-name-autofill.js','utf8');
const catalog=JSON.parse(fs.readFileSync('data-sources/route-service-names.json','utf8'));
assert(Object.keys(catalog.routes).length>=17);
assert.equal(catalog.routes.AP1.zh,'亞太一線（美西航線）');
assert.equal(catalog.routes.CI5.zh,'中國－印度五線');
const fetches=[],events=[],memory=new Map();
const window={localStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)},
 fetch:async(u)=>{fetches.push(u);return {ok:true,json:async()=>catalog}},
 Event:class{constructor(type){this.type=type}},dispatchEvent:e=>events.push(e.type)};
let clock=Date.now();
class Clock extends Date{static now(){return clock;}}
const ctx={window,Date:Clock,Promise,console,Error,Object,String};
vm.createContext(ctx);vm.runInContext(source,ctx);
(async()=>{
 assert.equal(window.P79RouteNameAuto.lookup('JSH'),'','not loaded before request');
 const [one,two]=await Promise.all([window.P79RouteNameAuto.ensure(),window.P79RouteNameAuto.ensure()]);
 assert.equal(fetches.length,1,'concurrent renders share one request');
 assert.equal(one,true);
 for(const c of ['AP1','CI5','JH2','JSH','JTH','JTS','KVS','NT2','TPS','TVS'])assert.equal(window.P79RouteNameAuto.lookup(c),catalog.routes[c].zh);
 assert.equal(window.P79RouteNameAuto.lookup('UNSEEN'),'');
 assert(events.includes('p79-route-name-updated'),'redraw after catalog update');
 await window.P79RouteNameAuto.ensure();
 assert.equal(fetches.length,1,'no repeated reads while data is fresh');
 const data={...catalog,routes:{...catalog.routes,ABC:{zh:'中國－東南亞新航線',source:'https://example.com'}}};
 window.P79RouteNameAuto._apply(data);
 assert.equal(window.P79RouteNameAuto.lookup('ABC'),'中國－東南亞新航線','future catalogue additions appear without UI edits');
 const englishOnly={schema_version:1,routes:{},unresolved:{NEW:{english:'TAIWAN NEW SHIPPING SERVICE'}}};
 assert.equal(window.P79RouteNameAuto._apply(englishOnly),true,'new English-only findings must trigger the UI refresh');
 assert.equal(window.P79RouteNameAuto.english('NEW'),'TAIWAN NEW SHIPPING SERVICE');
 window.P79RouteNameAuto._apply({schema_version:1,routes:{BAD:{zh:'<script>BAD</script>'}}});
 assert.equal(window.P79RouteNameAuto.lookup('BAD'),'','invalid source must not inject HTML');
 // Missing route codes are tracked locally; no code is placed in the request.
 await window.P79RouteNameAuto.ensure(false,['JH2','NEW2','bad code']);
 assert.deepEqual(Array.from(window.P79RouteNameAuto.missing()),['NEW2']);
 const oldCount=fetches.length;
 await window.P79RouteNameAuto.ensure(false,['NEW2']);
 assert.equal(fetches.length,oldCount,'no repeated network calls for a missing name');
 clock+=16*60*1000;
 let tries=0;window.fetch=async u=>{fetches.push(u);tries++;if(tries===1)throw Error('offline');return {ok:true,json:async()=>({...catalog,routes:{...catalog.routes,NEW2:{zh:'測試新航線'}}})}};
 assert.equal(await window.P79RouteNameAuto.ensure(false,['NEW2']),false);
 assert.equal(window.P79RouteNameAuto.lookup('JH2'),catalog.routes.JH2.zh);
 clock+=4*60*1000;await window.P79RouteNameAuto.ensure(false,['NEW2']);assert.equal(tries,1);
 clock+=2*60*1000;await window.P79RouteNameAuto.ensure(false,['NEW2']);assert.equal(tries,2);
 assert.equal(window.P79RouteNameAuto.lookup('NEW2'),'測試新航線');assert.equal(window.P79RouteNameAuto.missing().length,0);
 assert(fetches.every(url=>!url.includes('NEW2')));
 console.log('PASS verified routes, concurrency, daily cache, new-code auto-fill and unsafe name rejection');
})().catch(e=>{console.error(e);process.exitCode=1});
