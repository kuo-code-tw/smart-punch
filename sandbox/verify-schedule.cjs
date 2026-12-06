'use strict';
const assert=require('node:assert/strict');
// Actual candidate HTML, scripts, login, renderer and cross-tab refresh handler.
// Only synthetic read endpoints and a synthetic successful-write notification.
// Never send real requests to GAS and never authorize a write.
async function verifyScheduleUi(browser,server){
 const ctx=await browser.newContext({serviceWorkers:'block',acceptDownloads:false,timezoneId:'Asia/Taipei'});
 try{
  await ctx.route('**/*',r=>{
   const q=r.request();
   return new URL(q.url()).origin===server.origin&&['GET','HEAD'].includes(q.method())?r.continue():r.abort('blockedbyclient');
  });
  await ctx.routeWebSocket('**/*',ws=>ws.close());
  await ctx.addInitScript(()=>{
   const token='QA-ISOLATED-SCHEDULE-VIEW';
   sessionStorage.setItem('port79_admin_token',token);
   const native=window.fetch.bind(window),calls=[];
   Object.defineProperty(window,'__qaScheduleCalls',{value:calls});
   const people=[
    {empId:'QA-A',attNo:'9001',name:'測試甲',company:'AP',dept:'測試單位一',section:'QA-A1',unit:'QA-A1',group:'A組',jobTitle:'ARMG',employmentStatus:'active',adminRole:'employee',startDate:'2026-01-01'},
    {empId:'QA-B',attNo:'9002',name:'測試乙',company:'AN',dept:'測試單位二',section:'QA-B1',unit:'QA-B1',group:'B組',jobTitle:'AQC',employmentStatus:'active',adminRole:'employee',startDate:'2026-01-01'}
   ];
   const punch=(id,p,status,timeStr)=>({id,empId:p.empId,attNo:p.attNo,name:p.name,status,timeStr});
   const pair=(id,p,a,b)=>{const i=punch(id+'-I',p,'上班簽到',a),o=punch(id+'-O',p,'下班簽退',b);i.v5PairTargetId=o.id;o.v5PairTargetId=i.id;return[i,o]};
   const config={hrOrgOptionsV1:{departments:['測試單位一','測試單位二'],units:['QA-A1','QA-B1'],jobTitles:['ARMG','AQC']},hrOrgOptionsV2:{headquarters:[],divisions:[],offices:[],sections:['QA-A1','QA-B1'],hiddenJobTitles:[]}};
   window.fetch=async(input,init)=>{
    const u=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,location.href);
    const method=String(init?.method||input?.method||'GET').toUpperCase();
    if(u.origin===location.origin)return native(input,init);
    if(u.origin!=='https://script.google.com'||!/^\/macros\/s\/[^/]+\/exec$/.test(u.pathname))throw Error('QA external request blocked');
    const action=u.searchParams.get('action')||'',month=u.searchParams.get('month')||'';
    calls.push({action,method,month});
    const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
    if(method!=='GET'||!['token','gcToken','adminToken','userToken'].some(k=>u.searchParams.get(k)===token))return reply({ok:false,error:'QA read-only / synthetic token required'},403);
    if(action==='gcGetSyncMeta'||action==='getSessionMeta')return reply({ok:true,empId:'QA-VIEWER',name:'測試查看者',adminRole:'admin',systemPermissions:{schedule:'view',attendance:'view',hr:'view'}});
    if(action==='hrGetOrgOptions'||action==='getData')return reply({ok:true,config,employees:people});
    if(action==='scheduleGetEditLock')return reply({ok:true,locked:false,mine:false});
    if(action==='getScheduleDataSecure')return reply({ok:true,month,employees:people,scheduleGroups:['A組','B組'],leaveRecords:[],leaveCoverAssignments:[],schedules:people.map(p=>({empId:p.empId,month,role:p.jobTitle,group:p.group,schedule:{[month+'-01']:'休',__personnel:{role:p.jobTitle,group:p.group,groupExplicit:true,lockType:'FIXED_LOCKED'}}}))});
    if(action==='getScheduleAttendanceState')return reply({ok:true,today:'2026-10-04',activeEmpIds:[]});
    if(action==='getAttendanceMainDirect'||action==='getAttendanceMonthRaw'){
     const corrected=localStorage.getItem('qa-schedule-fixture-corrected')==='1';
     const records=month==='2026-10'?[...(corrected?pair('R',people[0],'2026/10/02 00:00:17','2026/10/02 07:51:23'):[...pair('X',people[0],'2026/10/01 23:40:00','2026/10/02 01:00:00'),...pair('Y',people[0],'2026/10/01 23:36:00','2026/10/02 02:00:00')]),...pair('Z',people[1],'2026/10/01 08:00:17','2026/10/01 15:51:23')]:[];
     return reply({ok:true,month,records});
    }
    return reply({ok:false,error:'QA endpoint not implemented'},403);
   };
  });
  const page=await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-10-04T12:00:00+08:00'));
  page.on('dialog',d=>d.dismiss());
  await page.goto(server.origin+'/smart-punch/schedule/?view=month');
  await page.waitForFunction(()=>typeof p79ScheduleHasOfficialData==='function'&&p79ScheduleHasOfficialData(),null,{timeout:30000});
  await page.locator('#main-role-tabs-container button').filter({hasText:'全部人員'}).click();
  const cell=(emp)=>page.locator('tr[data-p79-drag-emp="'+emp+'"] td[data-rest-date="2026-10-01"]');
  await page.waitForFunction(()=>document.querySelector('tr[data-p79-drag-emp="QA-A"] td[data-rest-date="2026-10-01"]')?.dataset.displayShift==='打卡待核'&&document.querySelector('tr[data-p79-drag-emp="QA-B"] td[data-rest-date="2026-10-01"]')?.dataset.displayShift==='早',null,{timeout:30000});
  assert.match(await cell('QA-A').getAttribute('title'),/打卡待核/);
  assert.match(await cell('QA-B').getAttribute('title'),/休假日有出勤/);
  assert.equal(await cell('QA-A').locator('select').isDisabled(),true,'view account cannot edit');
  await page.locator('#main-role-tabs-container [data-role-tab="ARMG"]').click();
  assert.equal(await cell('QA-A').count(),1);assert.equal(await cell('QA-B').count(),0);
  await page.locator('#main-role-tabs-container button').filter({hasText:'全部人員'}).click();
  assert.equal(await cell('QA-B').count(),1);
  // Separate same-origin tab stands in for a confirmed attendance write.
  // This tests the actual storage event listener, not the attendance write UI.
  const sender=await ctx.newPage();await sender.goto(server.origin+'/__sandbox/');
  await sender.evaluate(()=>{localStorage.setItem('qa-schedule-fixture-corrected','1');localStorage.setItem('port79_attendance_sync_notice_v1',JSON.stringify({at:Date.now(),month:'2026-10'}));});
  await page.waitForFunction(()=>document.querySelector('tr[data-p79-drag-emp="QA-A"] td[data-rest-date="2026-10-01"]')?.dataset.displayShift==='晚',null,{timeout:30000});
  assert.match(await cell('QA-A').getAttribute('title'),/休假日有出勤/);
  assert.equal(await cell('QA-A').locator('select').getAttribute('data-p79-roster-value'),'休');
  assert.equal(await cell('QA-B').getAttribute('data-display-shift'),'早');
  const proof=await page.evaluate(()=>({calls:window.__qaScheduleCalls.slice(),summary:p79ScheduleRestClient().status('2026-10').evidence.auditSummary,roster:monthlyScheduleData['QA-A']['2026-10-01']}));
  assert.equal(proof.summary.restDayWorked,2);assert.equal(proof.summary.missingDays,0);assert.equal(proof.roster,'休');
  assert(proof.calls.some(c=>c.action==='gcGetSyncMeta'));
  assert(proof.calls.some(c=>c.action==='getScheduleDataSecure'));
  assert(proof.calls.filter(c=>c.action==='getAttendanceMainDirect'&&c.month==='2026-10').length>=2);
  assert(!proof.calls.some(c=>c.method!=='GET'),'no GAS writes during UI refresh');
  await sender.close();
  console.log('PASS B-00-05 actual candidate schedule UI: view login, role filter, pending/actual shift cells, cross-tab synthetic attendance notice refresh, counts and original roster preserved; no write.');
 }finally{await ctx.close()}
}
module.exports={verifyScheduleUi};
