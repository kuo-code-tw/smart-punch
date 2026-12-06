'use strict';
const assert=require('node:assert/strict');
// Run the actual HR candidate HTML, not the synthetic workspace. Only the
// network boundary is substituted; the candidate scripts and DOM are unchanged.
async function verifyHr(browser,server,snapshot){
 const employees=snapshot.employees.map(e=>({...e,adminRole:'employee',employmentStatus:'active',unit:e.group,section:e.group,startDate:'2026-01-01'}));
 const config={hrOrgOptionsV1:{departments:['測試單位一','測試單位二'],units:['QA-A1','QA-A2','QA-B1'],jobTitles:['ARMG','AQC','F/L']},hrOrgOptionsV2:{headquarters:['測試總公司'],divisions:[],offices:[],sections:['QA-A1','QA-A2','QA-B1'],hiddenJobTitles:['F/L']}};
 const expected=employees.length;
 async function run(role){
  const ctx=await browser.newContext({serviceWorkers:'block',acceptDownloads:false});
  try{
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort('blockedbyclient'));
   await ctx.routeWebSocket('**/*',ws=>ws.close());
   await ctx.addInitScript(({employees,config,role})=>{
    // A new ephemeral QA token only; never use browser/production credentials.
    const token='QA-ISOLATED-'+role;
    sessionStorage.setItem('port79_user_token',token);
    const native=window.fetch.bind(window),calls=[];
    Object.defineProperty(window,'__qaHrCalls',{value:calls});
    window.fetch=async(input,init)=>{
     const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,location.href);
     const method=String(init?.method||input?.method||'GET').toUpperCase();
     if(url.origin===location.origin)return native(input,init);
     if(url.origin!=='https://script.google.com'||!/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname))throw Error('Offline QA blocks external request');
     const action=url.searchParams.get('action')||'';
     calls.push({method,action});
     const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
     if(method!=='GET')return reply({ok:false,error:'QA read-only endpoint; write blocked'},403);
     const authorized=['token','userToken','gcToken','adminToken'].some(k=>url.searchParams.get(k)===token);
     if(!authorized)return reply({ok:false,error:'QA synthetic token required'},403);
     const permission=role==='manage'?'manage':role==='view'?'view':'none';
     if(action==='getSessionMeta')return reply({ok:true,empId:'QA-TEST-ACCOUNT',name:'測試帳號',adminRole:role==='manage'?'superadmin':'admin',systemPermissions:{hr:permission},finePermissions:{hr:{'people.view':role!=='none','people.create':role==='manage','people.edit':role==='manage'}}});
     if(role==='none')return reply({ok:false,error:'QA HR read forbidden'},403);
     if(action==='hrGetEmployees')return reply({ok:true,hrAccess:permission,employees,orgSettings:{...config.hrOrgOptionsV1,...config.hrOrgOptionsV2}});
     if(action==='hrGetOrgOptions')return reply({ok:true,config});
     return reply({ok:false,error:'QA endpoint not implemented'},403);
    };
   },{employees,config,role});
   const page=await ctx.newPage();page.on('dialog',d=>d.dismiss());
   await page.goto(server.origin+'/smart-punch/hr/');
   if(role==='none'){
    await page.waitForFunction(()=>location.pathname.endsWith('/smart-punch/')||document.getElementById('status')?.textContent.includes('沒有'),{},{timeout:15000});
    if(new URL(page.url()).pathname.includes('/hr/'))assert.equal(await page.locator('#body tr').count(),0);
    return;
   }
   await page.waitForFunction(n=>document.querySelectorAll('#body tr').length===n,expected,{timeout:25000});
   await page.waitForFunction(()=>[...document.querySelector('#fJob').options].some(o=>o.value==='ARMG')&&![...document.querySelector('#fJob').options].some(o=>o.value==='F/L'),{},{timeout:10000});
   assert.equal(await page.locator('#body').getByText('QA-003',{exact:true}).count(),1,'hidden title must preserve historical employee');
   await page.locator('#fJob').selectOption('ARMG');
   assert.equal(await page.locator('#body').getByText('QA-003',{exact:true}).count(),0,'visible title filter applies correctly');
   await page.locator('#fJob').selectOption('');
   assert.equal(await page.locator('#body tr').count(),expected);
   const edits=page.locator('#body button').filter({hasText:'編輯'});
   assert.equal(await edits.count(),role==='manage'?expected:0);
   const calls=await page.evaluate(()=>window.__qaHrCalls.slice());
   assert(calls.some(c=>c.action==='getSessionMeta'&&c.method==='GET'));
   assert(calls.some(c=>c.action==='hrGetEmployees'&&c.method==='GET'));
   assert(!calls.some(c=>c.method!=='GET'),'no write during HR load and filter');
  }finally{await ctx.close()}
 }
 for(const role of ['manage','view','none'])await run(role);
 console.log('PASS B-00 actual candidate HR UI: synthetic authenticated manage/view/denied paths, hidden title filter preserves employees, readonly network boundary; no production endpoint calls.');
}
module.exports={verifyHr};
