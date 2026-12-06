'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {start,requireOfflineNamespace,PAGES}=require('./server.cjs');
const {chromium}=require('playwright');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function main(){
 requireOfflineNamespace();
 let dev,uat,browser;
 try{
  dev=await start('dev');uat=await start('uat');
  assert.notEqual(dev.origin,uat.origin);
  const read=async s=>(await fetch(s.origin+'/__sandbox/api?action=fixtureRead')).json();
  assert.equal((await read(dev)).records.length,2);assert.equal((await read(uat)).records.length,2);
  for(const s of [dev,uat]){
   for(const file of PAGES){
    const r=await fetch(s.origin+'/'+file);
    assert.equal(r.status,200,file);assert.equal(r.headers.get('x-p79-environment'),s.mode);
    assert.match(r.headers.get('content-security-policy'),/connect-src 'self'/);
    assert.equal(sha(Buffer.from(await r.arrayBuffer())),sha(fs.readFileSync(file)),'preview serves exact candidate source '+file);
   }
   assert.equal((await fetch(s.origin+'/backend/anything.gs')).status,404);
   assert.equal((await fetch(s.origin+'/integration-test/attendance/index.html')).status,404);
   assert.equal((await fetch(s.origin+'/__sandbox/api?action=deleteRecord')).status,403);
   assert.equal((await fetch(s.origin+'/__sandbox/api',{method:'POST',headers:{Origin:'https://outside.invalid','Content-Type':'application/json'},body:'{"action":"fixtureReset"}'})).status,403);
   assert.equal((await fetch(s.origin+'/attendance/index.html',{method:'POST'})).status,405);
  }
  browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-quic','--force-webrtc-ip-handling-policy=disable_non_proxied_udp']});
  const contextFor=async s=>{
   const ctx=await browser.newContext({serviceWorkers:'block',acceptDownloads:false});
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===s.origin?r.continue():r.abort('blockedbyclient'));
   await ctx.routeWebSocket('**/*',ws=>ws.close());
   return ctx;
  };
  const dctx=await contextFor(dev),uctx=await contextFor(uat);
  const d=await dctx.newPage(),u=await uctx.newPage();
  await d.goto(dev.origin+'/__sandbox/');await u.goto(uat.origin+'/__sandbox/');
  await d.locator('#load').click();await d.waitForFunction(()=>document.querySelector('#result').textContent.includes('QA-IN-1'));
  await d.evaluate(()=>{localStorage.setItem('p79-qa-storage','DEV');sessionStorage.setItem('p79-qa-session','DEV');document.cookie='p79qa=DEV; path=/';});
  await d.evaluate(()=>new Promise((resolve,reject)=>{const q=indexedDB.open('p79-qa-db',1);q.onupgradeneeded=()=>q.result.createObjectStore('test');q.onsuccess=()=>{q.result.close();resolve()};q.onerror=reject}));
  const isolation=await u.evaluate(async()=>({local:localStorage.getItem('p79-qa-storage'),session:sessionStorage.getItem('p79-qa-session'),cookie:document.cookie,db:(await indexedDB.databases()).map(x=>x.name)}));
  assert.deepEqual(isolation,{local:null,session:null,cookie:'',db:[]});
  await d.locator('#add').click();await d.waitForFunction(()=>document.querySelector('#result').textContent.includes('QA-UI-ADD'));
  assert.equal((await read(dev)).records.length,3);assert.equal((await read(uat)).records.length,2,'DEV mutation cannot change UAT');
  const checks=await d.evaluate(async({uatOrigin})=>{
   const blocked=async url=>{try{await fetch(url);return false}catch(_){return true}};
   const xhr=await new Promise(resolve=>{const x=new XMLHttpRequest();x.open('POST','https://script.google.com/macros/s/production-probe/exec');x.onerror=()=>resolve(true);x.onload=()=>resolve(false);x.send('{}');});
   return {externalGET:await blocked('https://script.google.com/macros/s/production-probe/exec'),crossEnvironment:await blocked(uatOrigin+'/__sandbox/api?action=fixtureRead'),xhr};
  },{uatOrigin:uat.origin});
  assert.deepEqual(checks,{externalGET:true,crossEnvironment:true,xhr:true});
  const deny=await d.evaluate(async()=>{const r=await fetch('/__sandbox/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'deleteRecord',id:'QA-IN-1'})});return r.status});
  assert.equal(deny,403);
  await assert.rejects(d.goto('https://script.google.com/macros/s/production-probe/exec'));
  assert.equal((await read(dev)).records.length,3);assert.equal((await read(uat)).records.length,2);
  await dctx.close();await uctx.close();
  console.log('PASS B-00: network namespace loopback only; exact source preview, isolated browser storage, independent synthetic records, external GET/POST/navigation and unknown writes rejected.');
 }finally{if(browser)await browser.close();if(dev)await dev.close();if(uat)await uat.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});
