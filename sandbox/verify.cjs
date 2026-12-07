'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {start,requireOfflineNamespace,PAGES}=require('./server.cjs');
const {chromium}=require('playwright');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function main(){
 requireOfflineNamespace();
 require('../tests/cross-system-accounting-month.cjs');
 await require('../tests/b00-schedule-sync.cjs').verifyScheduleSync();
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
  // Exercise the synthetic workspace via real browser controls, and compare
  // real attendance engine results across attendance, roster and work-hours.
  const w=await dctx.newPage();await w.goto(dev.origin+'/__sandbox/workspace');
  await w.waitForFunction(()=>document.querySelector('#revision').textContent!=='');
  const tab=async name=>{await w.locator('button[data-tab="'+name+'"]').click()};
  const submit=async action=>{await w.locator('form[data-action="'+action+'"] button').click();await w.waitForFunction(()=>document.querySelector('#notice').textContent==='合成資料已更新')};
  await submit('fixtureAddEmployee');
  assert((await read(dev)).employees.some(x=>x.empId==='QA-004'));
  assert(!(await read(uat)).employees.some(x=>x.empId==='QA-004'));
  await w.locator('#company').selectOption('QA-B');assert.equal(await w.locator('#data').getByText('QA-004',{exact:true}).count(),0);
  await w.locator('#company').selectOption('');
  await tab('attendance');
  const punch=w.locator('form[data-action="fixtureAddPunch"]');
  await punch.locator('[name="empId"]').selectOption('QA-004');
  await punch.locator('[name="id"]').fill('QA-MID-IN');
  await punch.locator('[name="timeStr"]').fill('2026/10/26 00:00:17');
  await submit('fixtureAddPunch');
  let snapshot=await read(dev);
  assert(snapshot.sessions.some(x=>x.empId==='QA-004'&&x.workDate==='2026-10-26'&&!x.paired));
  await punch.locator('[name="empId"]').selectOption('QA-004');
  await punch.locator('[name="id"]').fill('QA-MID-OUT');
  await punch.locator('[name="timeStr"]').fill('2026/10/26 07:51:23');
  await punch.locator('[name="status"]').selectOption('下班簽退');
  await submit('fixtureAddPunch');
  snapshot=await read(dev);
  const night=snapshot.sessions.find(x=>x.empId==='QA-004'&&x.paired);
  assert.equal(night.workDate,'2026-10-25');assert.equal(night.actualDate,'2026-10-26');
  assert.equal(night.inTime,'2026/10/26 00:00:17');assert.equal(night.outTime,'2026/10/26 07:51:23');
  await tab('schedule');
  assert(await w.locator('#data').getByText('休假日有出勤',{exact:true}).count()>=1);
  assert(snapshot.calendar.some(x=>x.empId==='QA-004'&&x.date==='2026-10-25'&&x.originalShift==='休'&&x.display==='休假日有出勤'));
  await tab('workhours');
  assert.equal(snapshot.workhours.find(x=>x.empId==='QA-004').workedMinutes,471.1);
  await tab('leave');
  const leave=w.locator('form[data-action="fixtureAddLeave"]');await leave.locator('[name="empId"]').selectOption('QA-004');
  await submit('fixtureAddLeave');
  const overtime=w.locator('form[data-action="fixtureAddOvertime"]');
  await overtime.locator('[name="empId"]').selectOption('QA-004');
  await overtime.locator('button').click();
  await w.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Approved leave conflict'));
  assert.equal((await read(dev)).overtime.length,0);
  await overtime.locator('[name="date"]').fill('2026-10-27');await submit('fixtureAddOvertime');
  snapshot=await read(dev);assert.equal(snapshot.overtime[0].status,'planned');
  assert.equal(snapshot.workhours.find(x=>x.empId==='QA-004').workedMinutes,471.1,'planned overtime cannot inflate actual worked hours');
  const stale=await w.evaluate(async revision=>(await fetch('/__sandbox/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'fixtureSetRoster',expectedRevision:revision-1,record:{empId:'QA-004',date:'2026-10-25',shift:'早'}})})).status,snapshot.revision);
  assert.equal(stale,409);assert.equal((await read(dev)).schedules['QA-004']['2026-10-25'],'休');
  await tab('efficiency');assert.equal(await w.locator('#data').getByText('模擬船舶一',{exact:true}).count(),1);
  await tab('history');assert.equal(await w.locator('#data').getByText('2026/10/26 00:00:17',{exact:true}).count(),1);
  assert.equal((await read(uat)).records.length,2);assert.equal((await read(uat)).leave.length,0);assert.equal((await read(uat)).overtime.length,0);
  console.log('PASS B-00 workspace: seven synthetic views, company scope, employee add, real V6 midnight attribution/seconds, protected roster, workhours, leave conflict, planned overtime, stale revision and independent UAT.');
  await w.close();
  await require('./verify-hr.cjs').verifyHr(browser,dev,await read(dev));
  await require('./verify-schedule.cjs').verifyScheduleUi(browser,dev);
  await require('./verify-schedule.cjs').verifyScheduleUi(browser,dev,true);
  await require('./verify-schedule.cjs').verifyScheduleUi(browser,dev,'retry');
  const checks=await d.evaluate(async({uatOrigin})=>{
   const blocked=async url=>{try{await fetch(url);return false}catch(_){return true}};
   const xhr=await new Promise(resolve=>{const x=new XMLHttpRequest();x.open('POST','https://script.google.com/macros/s/production-probe/exec');x.onerror=()=>resolve(true);x.onload=()=>resolve(false);x.send('{}');});
   return {externalGET:await blocked('https://script.google.com/macros/s/production-probe/exec'),crossEnvironment:await blocked(uatOrigin+'/__sandbox/api?action=fixtureRead'),xhr};
  },{uatOrigin:uat.origin});
  assert.deepEqual(checks,{externalGET:true,crossEnvironment:true,xhr:true});
  const deny=await d.evaluate(async()=>{const r=await fetch('/__sandbox/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'deleteRecord',id:'QA-IN-1'})});return r.status});
  assert.equal(deny,403);
  await assert.rejects(d.goto('https://script.google.com/macros/s/production-probe/exec'));
  assert.equal((await read(dev)).records.length,5);assert.equal((await read(uat)).records.length,2);
  await dctx.close();await uctx.close();
  console.log('PASS B-00: network namespace loopback only; exact source preview, isolated browser storage, independent synthetic records, external GET/POST/navigation and unknown writes rejected.');
 }finally{if(browser)await browser.close();if(dev)await dev.close();if(uat)await uat.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});
