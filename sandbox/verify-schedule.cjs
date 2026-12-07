'use strict';
const assert=require('node:assert/strict');
// Actual candidate HTML, scripts, login, renderer and cross-tab refresh handler.
// Synthetic read endpoints and one strictly scoped supplemental fixture write.
// Never send real requests to GAS or authorize a real write.
async function verifyScheduleUi(browser,server,manual=false){
 const ctx=await browser.newContext({serviceWorkers:'block',acceptDownloads:false,timezoneId:'Asia/Taipei'});
 let deviceCtx=null;
 try{
  await ctx.route('**/*',r=>{
   const q=r.request();
   return new URL(q.url()).origin===server.origin&&['GET','HEAD'].includes(q.method())?r.continue():r.abort('blockedbyclient');
  });
  await ctx.routeWebSocket('**/*',ws=>ws.close());
  const fixtureInit=({manual})=>{
   const attendancePage=manual&&location.pathname.includes('/attendance/');
   // The network-none namespace can report offline even though the local
   // synthetic fetch transport is available. Model reachability only for
   // this fixture tab; browser routing and Docker isolation remain unchanged.
   const nativeOnline=navigator.onLine;
   if(attendancePage)Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});
   Object.defineProperty(window,'__qaNativeOnline',{value:nativeOnline});
   const token=attendancePage?'QA-ISOLATED-ATTENDANCE-WRITE':manual==='device'?'QA-ISOLATED-DEVICE-VIEW':'QA-ISOLATED-SCHEDULE-VIEW';
   sessionStorage.setItem('port79_admin_token',token);
   if(attendancePage){
    sessionStorage.setItem('port79_entry_mode','manage');
    sessionStorage.setItem('admin_session',JSON.stringify({empId:'QA-ADMIN',name:'測試管理員',adminRole:'superadmin',systemPermissions:{attendance:'manage'},sso:true}));
    sessionStorage.setItem('aqc_admin_logged_in','1');sessionStorage.setItem('aqc_admin_id','QA-ADMIN');sessionStorage.setItem('aqc_admin_role','superadmin');sessionStorage.setItem('port79_gc_superadmin_token',token);sessionStorage.setItem('port79_sso_verified','1');
   }
   const native=window.fetch.bind(window),calls=[];
   Object.defineProperty(window,'__qaScheduleCalls',{value:calls});
   const notices=[];Object.defineProperty(window,'__qaScheduleNotices',{value:notices});
   window.addEventListener('storage',e=>{if(e.key==='port79_attendance_sync_notice_v1'&&e.newValue){try{notices.push(JSON.parse(e.newValue))}catch(_){}}});
   const people=[
    {empId:'QA-A',attNo:'9001',name:'測試甲',company:'AP',headquarters:'QA甲總公司',dept:'測試單位一',section:'QA-A1',unit:'QA-A1',group:'A組',jobTitle:'ARMG',employmentStatus:'active',adminRole:'employee',startDate:'2026-01-01'},
    {empId:'QA-B',attNo:'9002',name:'測試乙',company:'AN',headquarters:'QA乙總公司',dept:'測試單位二',section:'QA-B1',unit:'QA-B1',group:'B組',jobTitle:'AQC',employmentStatus:'active',adminRole:'employee',startDate:'2026-01-01'}
   ];
   const punch=(id,p,status,timeStr)=>({id,empId:p.empId,attNo:p.attNo,name:p.name,status,timeStr});
   const pair=(id,p,a,b)=>{const i=punch(id+'-I',p,'上班簽到',a),o=punch(id+'-O',p,'下班簽退',b);i.v5PairTargetId=o.id;o.v5PairTargetId=i.id;return[i,o]};
   const config={hrOrgOptionsV1:{departments:['測試單位一','測試單位二'],units:['QA-A1','QA-B1'],jobTitles:['ARMG','AQC']},hrOrgOptionsV2:{headquarters:['QA甲總公司','QA乙總公司'],divisions:[],offices:[],sections:['QA-A1','QA-B1'],hiddenJobTitles:[]}};
   const manualRecords=()=>[punch('QA-ORIGINAL-IN',people[0],'上班簽到','2026/10/01 08:00:17'),...pair('Z',people[1],'2026/10/01 08:00:17','2026/10/01 15:51:23'),...JSON.parse(localStorage.getItem('qa-schedule-manual-added')||'[]')];
   if(attendancePage){
    localStorage.setItem('sp_employees_v5',JSON.stringify(people));
    localStorage.setItem('sp_records_v5',JSON.stringify(manualRecords()));
   }
   const scheduleData=month=>({ok:true,month,employees:people,scheduleGroups:['A組','B組'],leaveRecords:[],leaveCoverAssignments:[],schedules:people.map(p=>({empId:p.empId,month,role:p.jobTitle,group:p.group,schedule:{[month+'-01']:'休',__personnel:{role:p.jobTitle,group:p.group,groupExplicit:true,lockType:'FIXED_LOCKED'}}}))});
   window.fetch=async(input,init)=>{
    const u=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,location.href);
    const method=String(init?.method||input?.method||'GET').toUpperCase();
    if(u.origin===location.origin)return native(input,init);
    if(u.origin!=='https://script.google.com'||!/^\/macros\/s\/[^/]+\/exec$/.test(u.pathname))throw Error('QA external request blocked');
    const action=u.searchParams.get('action')||'',month=u.searchParams.get('month')||'';
    if(method==='GET')calls.push({action,method,month});
    const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
    if(method!=='GET'){
     // Accept ONLY the exact synthetic manual punch, never a roster or bulk write.
     let body;try{body=JSON.parse(String(init?.body||''))}catch(e){calls.push({action:'invalid-body',method,result:'rejected'});return reply({ok:false,error:'QA unsupported body',retryable:false},403)}
     // The schedule cache uses a POST for a read-only month manifest. Accept
     // that exact authenticated read contract, never a roster mutation.
     if(body?.action==='getMonthRowDelta'){
      const trace={action:body.action,method,read:body.read,month:body.month,result:'rejected'};
      calls.push(trace);
      const fields=['employees','schedules','scheduleGroups','leaveRecords','leaveCoverAssignments','leaveCoverCancellations'];
      if(attendancePage||method!=='POST'||body.token!==token||body.read!=='getScheduleDataSecure'||
         !/^\d{4}-\d{2}$/.test(String(body.month||''))||!body.manifest||typeof body.manifest!=='object'||Array.isArray(body.manifest)||
         !Object.keys(body.manifest).length||!Object.entries(body.manifest).every(([key,hashes])=>fields.includes(key)&&Array.isArray(hashes)&&hashes.length<=25000&&hashes.every(h=>typeof h==='string'&&/^[A-Za-z0-9_-]{43}$/.test(h))))
        return reply({ok:false,error:'QA unauthorized read manifest',retryable:false},403);
      const data=scheduleData(body.month),changes={};
      // Return full replacement rows for declared fields; the candidate
      // client decodes them through its genuine readMonthDelta implementation.
      for(const key of Object.keys(body.manifest))changes[key]=data[key]||[];
      trace.result='read-only';
      return reply({...data,rowDelta:{version:1,changes}});
     }
     const record=body?.record;
     const attempt={action:body?.action,method,empId:record?.empId,attNo:record?.attNo,status:record?.status,timeStr:record?.timeStr,source:record?.source,id:record?.id,syntheticTokenMatch:body?.token===token,replaceCount:(body?.replaceIds||[]).length};
     calls.push(attempt);
     if(!attendancePage||method!=='POST'||body?.token!==token||body.action!=='addRecord'||
        record?.empId!=='QA-A'||String(record.attNo)!=='9001'||record.status!=='下班簽退'||
        !/^2026[/-]10[/-]01 16:00(?::00)?$/.test(String(record.timeStr))||record.source!=='manual-admin'||
        (body.replaceIds||[]).length||record.id==null)
      {attempt.result='rejected';return reply({ok:false,error:'QA write outside explicit fixture contract',retryable:false},403);}
     const previous=JSON.parse(localStorage.getItem('qa-schedule-manual-added')||'[]');
     if(previous.some(r=>String(r.id)!==String(record.id)))return reply({ok:false,error:'QA only one supplemental record allowed',retryable:false},403);
     if(manual==='retry'&&localStorage.getItem('qa-schedule-retry-enabled')!=='1'){
      attempt.result='retryable-failure';
      return reply({ok:false,error:'QA synthetic temporary write failure',retryable:true},503);
     }
     if(manual==='retry')await window.__qaCommitFixturePunch(record);
     localStorage.setItem('qa-schedule-manual-added',JSON.stringify([{...record}]));
     attempt.result='confirmed';
     return reply({ok:true,id:record.id,deltaSeq:1});
    }
    const authenticated=['token','gcToken','adminToken','userToken'].some(k=>u.searchParams.get(k)===token);
    // The candidate attendance core read has no token in its legacy URL.
    // Permit that specific read only inside this synthetic attendance tab.
    if(!authenticated&&!(attendancePage&&['getAttendanceCoreData','getData'].includes(action)))return reply({ok:false,error:'QA synthetic token required'},403);
    if(action==='gcGetSyncMeta'||action==='getSessionMeta')return reply(attendancePage?{ok:true,empId:'QA-ADMIN',name:'測試管理員',adminRole:'superadmin',systemPermissions:{attendance:'manage'}}:{ok:true,empId:manual==='device'?'QA-DEVICE-VIEWER':'QA-VIEWER',name:'測試查看者',adminRole:'admin',systemPermissions:{schedule:'view',attendance:'view',hr:'view'}});
    if(attendancePage&&action==='getAttendanceEmployeeMaster')return reply({ok:true,employees:people,config});
    if(attendancePage&&['getAttendanceCoreData','getData'].includes(action))return reply({ok:true,month:month||'2026-10',employees:people,config,records:manualRecords(),leaveRecords:[],availableMonths:['2026-10']});
    if(action==='hrGetOrgOptions'||action==='getData')return reply({ok:true,config,employees:people});
    if(action==='scheduleGetEditLock')return reply({ok:true,locked:false,mine:false});
    if(action==='getScheduleDataSecure')return reply(scheduleData(month));
    if(action==='getScheduleAttendanceState')return reply({ok:true,today:'2026-10-04',activeEmpIds:[]});
    if(['getAttendanceMainDirect','getAttendanceMonthRaw','getAttendanceMonthData'].includes(action)){
     if(manual)return reply({ok:true,month,records:month==='2026-10'?[...manualRecords(),...(manual==='device'?await window.__qaReadFixturePunch():[])]:[],availableMonths:['2026-10']});
     const corrected=localStorage.getItem('qa-schedule-fixture-corrected')==='1';
     const records=month==='2026-10'?[...(corrected?pair('R',people[0],'2026/10/02 00:00:17','2026/10/02 07:51:23'):[...pair('X',people[0],'2026/10/01 23:40:00','2026/10/02 01:00:00'),...pair('Y',people[0],'2026/10/01 23:36:00','2026/10/02 02:00:00')]),...pair('Z',people[1],'2026/10/01 08:00:17','2026/10/01 15:51:23')]:[];
     return reply({ok:true,month,records});
    }
    return reply({ok:false,error:'QA endpoint not implemented'},403);
   };
  };
  await ctx.addInitScript(fixtureInit,{manual});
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
  // Verify organization filters through their actual controls, not by editing scope state.
  const company=page.locator('#p79OrganizationScope [data-org-level="headquarters"]');
  await company.selectOption('QA甲總公司');
  assert.equal(await cell('QA-A').count(),1);assert.equal(await cell('QA-B').count(),0);
  await page.locator('#p79OrganizationScope [data-org-level="sections"]').selectOption('QA-A1');
  await page.locator('#p79OrganizationScope [data-org-level="groups"]').selectOption('A組');
  assert.equal(await cell('QA-A').count(),1);assert.equal(await cell('QA-B').count(),0);
  await page.locator('#p79OrganizationScope [data-org-clear]').click();
  assert.equal(await cell('QA-A').count(),1);assert.equal(await cell('QA-B').count(),1);
  await page.locator('#p79OrganizationScope [data-org-level="groups"]').selectOption('B組');
  assert.equal(await cell('QA-A').count(),0);assert.equal(await cell('QA-B').count(),1);
  await page.locator('#p79OrganizationScope [data-org-clear]').click();
  assert.equal(await cell('QA-A').count(),1);
  // A separately authenticated browser context has its own storage and no
  // same-origin storage event from the first context. Only the synthetic
  // server-side fixture receipt is shared, through a narrowly scoped binding.
  let devicePage=null,confirmed=[];
  if(manual==='retry'){
   await ctx.exposeBinding('__qaCommitFixturePunch',({page:p},record)=>{
    const u=new URL(p.url());
    if(u.origin!==server.origin||!u.pathname.includes('/attendance/')||record?.empId!=='QA-A'||String(record.attNo)!=='9001'||record.status!=='下班簽退'||!/^2026[/-]10[/-]01 16:00(?::00)?$/.test(String(record.timeStr))||record.source!=='manual-admin'||record.id==null)throw Error('QA fixture write outside scoped binding');
    if(confirmed.length&&String(confirmed[0].id)!==String(record.id))throw Error('QA duplicate fixture ID');
    confirmed=[JSON.parse(JSON.stringify(record))];
   });
   deviceCtx=await browser.newContext({serviceWorkers:'block',acceptDownloads:false,timezoneId:'Asia/Taipei'});
   await deviceCtx.route('**/*',r=>{const q=r.request();return new URL(q.url()).origin===server.origin&&['GET','HEAD'].includes(q.method())?r.continue():r.abort('blockedbyclient')});
   await deviceCtx.routeWebSocket('**/*',ws=>ws.close());
   await deviceCtx.exposeBinding('__qaReadFixturePunch',({page:p})=>{
    const u=new URL(p.url());if(u.origin!==server.origin||!u.pathname.includes('/schedule/'))throw Error('QA fixture read outside schedule');
    return JSON.parse(JSON.stringify(confirmed));
   });
   await deviceCtx.addInitScript(fixtureInit,{manual:'device'});
   devicePage=await deviceCtx.newPage();
   await devicePage.clock.install({time:new Date('2026-10-04T12:00:00+08:00')});
   devicePage.on('dialog',d=>d.dismiss());
   await devicePage.goto(server.origin+'/smart-punch/schedule/?view=month');
   await devicePage.waitForFunction(()=>typeof p79ScheduleHasOfficialData==='function'&&p79ScheduleHasOfficialData(),null,{timeout:30000});
   await devicePage.locator('#main-role-tabs-container button').filter({hasText:'全部人員'}).click();
   await devicePage.waitForFunction(()=>document.querySelector('tr[data-p79-drag-emp="QA-A"] td[data-rest-date="2026-10-01"]')?.dataset.displayShift==='打卡待核',null,{timeout:30000});
  }
  const sender=await ctx.newPage();
  if(manual){
   await sender.clock.setFixedTime(new Date('2026-10-04T12:00:00+08:00'));
   sender.on('dialog',d=>d.dismiss());
   const errors=[];sender.on('pageerror',e=>errors.push(String(e.message)));
   await sender.goto(server.origin+'/smart-punch/attendance/?entry=manage');
   try{
    await sender.waitForFunction(()=>typeof p79GetAttendanceEntryMode==='function'&&p79GetAttendanceEntryMode()==='manage'&&typeof isAdminLoggedIn!=='undefined'&&isAdminLoggedIn===true&&getAuthoritativeAdminSessionRole()==='superadmin',null,{timeout:30000});
    await sender.locator('#btnAttendanceAdd').waitFor({state:'visible',timeout:30000});
   }catch(error){
    const state=await sender.evaluate(()=>({mode:typeof p79GetAttendanceEntryMode==='function'?p79GetAttendanceEntryMode():'unavailable',role:typeof getAuthoritativeAdminSessionRole==='function'?getAuthoritativeAdminSessionRole():'unavailable',loggedIn:typeof isAdminLoggedIn!=='undefined'&&isAdminLoggedIn,bodyClass:document.body.className,adminClass:document.getElementById('viewAdmin')?.className,recordsClass:document.getElementById('adminContentRecords')?.className,addButtonClass:document.getElementById('btnAttendanceAdd')?.className,actions:(window.__qaScheduleCalls||[]).map(c=>({action:c.action,method:c.method}))}));
    console.error('QA attendance entry diagnostic',JSON.stringify({state,errors:errors.slice(0,10)}));throw error;
   }
   await sender.locator('#btnAttendanceAdd').click();
   await sender.locator('#addModalJobSelect').selectOption('ARMG');
   await sender.locator('#addModalEmpSelect').selectOption('QA-A');
   await sender.locator('#addModalDateInput').fill('2026-10-01');
   await sender.locator('#addModalTimeHour').selectOption('16');
   await sender.locator('#addModalTimeMinute').selectOption('00');
   await sender.locator('[id="btnAddStatus-下班簽退"]').click();
   assert.equal(await sender.evaluate(()=>localStorage.getItem('port79_attendance_sync_notice_v1')),null,'no fake success notice before clicking save');
   await sender.waitForFunction(()=>typeof window.p79V5SubmitAttendanceWrite==='function'&&typeof window.p79V5ReadPendingQueue==='function');
   const diagnose=async(error)=>{
    const state=await sender.evaluate(()=>({calls:window.__qaScheduleCalls.filter(c=>c.method==='POST'||c.action==='getAttendanceMainDirect').slice(-25),queue:(window.p79V5ReadPendingQueue?.()||[]).map(q=>({action:q.payload?.action,id:q.payload?.record?.id,state:q.state,attempts:q.attempts,lastError:q.lastError,paused:q.paused})),notice:localStorage.getItem('port79_attendance_sync_notice_v1'),stored:JSON.parse(localStorage.getItem('qa-schedule-manual-added')||'[]').length,nativeOnline:window.__qaNativeOnline,online:navigator.onLine,modalHidden:document.getElementById('addRecordModal')?.classList.contains('hidden'),cloudStatus:document.getElementById('cloudSyncStatus')?.textContent}));
    console.error('QA manual add diagnostic',JSON.stringify({state,errors:errors.slice(0,10)}));throw error;
   };
   try{
    await sender.locator('#btnConfirmAddRecord').click();
    if(manual==='retry'){
     await sender.waitForFunction(()=>window.__qaScheduleCalls.some(c=>c.result==='retryable-failure')&&(window.p79V5ReadPendingQueue?.()||[]).some(q=>q.payload?.action==='addRecord'&&q.attempts>0),null,{timeout:30000});
     const rejected=await sender.evaluate(()=>({stored:JSON.parse(localStorage.getItem('qa-schedule-manual-added')||'[]').length,notice:localStorage.getItem('port79_attendance_sync_notice_v1'),id:window.__qaScheduleCalls.find(c=>c.result==='retryable-failure').id}));
     assert.equal(rejected.stored,0);assert.equal(rejected.notice,null);
     assert.equal(await cell('QA-A').getAttribute('data-display-shift'),'打卡待核');
     assert.equal(await page.evaluate(()=>p79ScheduleRestClient().status('2026-10').evidence.auditSummary.restDayWorked),1);
     await sender.evaluate(()=>localStorage.setItem('qa-schedule-retry-enabled','1'));
     // The records toolbar's compact status is the visible retry control.
     await sender.locator('#attendanceSyncCompactStatus').click();
     await sender.waitForFunction(id=>window.__qaScheduleCalls.some(c=>c.result==='confirmed'&&String(c.id)===String(id)),rejected.id,{timeout:30000});
    }
    await sender.waitForFunction(()=>JSON.parse(localStorage.getItem('qa-schedule-manual-added')||'[]').length===1,null,{timeout:30000});
    await page.waitForFunction(()=>{const saved=JSON.parse(localStorage.getItem('qa-schedule-manual-added')||'[]');return saved.length===1&&window.__qaScheduleNotices.some(n=>n.action==='addRecord'&&String(n.id)===String(saved[0].id));},null,{timeout:30000});
    await sender.waitForFunction(()=>{const saved=JSON.parse(localStorage.getItem('qa-schedule-manual-added')||'[]');return saved.length===1&&!(window.p79V5ReadPendingQueue?.()||[]).some(q=>String(q.payload?.record?.id)===String(saved[0].id));},null,{timeout:30000});
   }catch(error){await diagnose(error)}
   const stored=await sender.evaluate(()=>JSON.parse(localStorage.getItem('qa-schedule-manual-added')));
   assert.equal(stored.length,1);assert.equal(stored[0].empId,'QA-A');
   assert.match(stored[0].timeStr,/^2026[/-]10[/-]01 16:00(?::00)?$/);
   if(manual==='retry')assert.equal(confirmed.length,1,'one confirmed fixture record after retry');
  }else{
   await sender.goto(server.origin+'/__sandbox/');
   await sender.evaluate(()=>{localStorage.setItem('qa-schedule-fixture-corrected','1');localStorage.setItem('port79_attendance_sync_notice_v1',JSON.stringify({at:Date.now(),month:'2026-10'}));});
  }
  await page.waitForFunction(expected=>document.querySelector('tr[data-p79-drag-emp="QA-A"] td[data-rest-date="2026-10-01"]')?.dataset.displayShift===expected,manual?'早':'晚',{timeout:30000});
  assert.match(await cell('QA-A').getAttribute('title'),/休假日有出勤/);
  assert.equal(await cell('QA-A').locator('select').getAttribute('data-p79-roster-value'),'休');
  assert.equal(await cell('QA-B').getAttribute('data-display-shift'),'早');
  const proof=await page.evaluate(()=>({calls:window.__qaScheduleCalls.slice(),summary:p79ScheduleRestClient().status('2026-10').evidence.auditSummary,roster:monthlyScheduleData['QA-A']['2026-10-01']}));
  assert.equal(proof.summary.restDayWorked,2);assert.equal(proof.summary.missingDays,0);assert.equal(proof.roster,'休');
  assert(proof.calls.some(c=>c.action==='gcGetSyncMeta'));
  assert(proof.calls.some(c=>c.action==='getScheduleDataSecure'));
  assert(proof.calls.filter(c=>c.action==='getAttendanceMainDirect'&&c.month==='2026-10').length>=2);
  assert(proof.calls.every(c=>c.method==='GET'||(c.method==='POST'&&c.action==='getMonthRowDelta'&&c.read==='getScheduleDataSecure'&&c.result==='read-only')),'only authenticated read operations during UI refresh: '+JSON.stringify(proof.calls.filter(c=>c.method!=='GET')));
  if(manual){
   const detail=await page.evaluate(()=>p79ScheduleRestClient().status('2026-10').evidence.actualShiftDetails['QA-A|2026-10-01']);
   assert(detail.some(r=>r.start==='2026/10/01 08:00:17'),'original clock-in second precision survives supplemental punch');
  }
  await sender.close();
  if(devicePage){
   await devicePage.bringToFront();
   assert.equal(await devicePage.evaluate(()=>localStorage.getItem('qa-schedule-manual-added')),null,'different context has no local write state');
   assert.equal(await devicePage.evaluate(()=>window.__qaScheduleNotices.length),0,'different context receives no write event');
   await devicePage.clock.fastForward(71000);
   await devicePage.waitForFunction(()=>document.querySelector('tr[data-p79-drag-emp="QA-A"] td[data-rest-date="2026-10-01"]')?.dataset.displayShift==='早',null,{timeout:30000});
   const remote=await devicePage.evaluate(()=>({notices:window.__qaScheduleNotices.length,summary:p79ScheduleRestClient().status('2026-10').evidence.auditSummary,roster:monthlyScheduleData['QA-A']['2026-10-01'],calls:window.__qaScheduleCalls}));
   assert.equal(remote.notices,0);assert.equal(remote.summary.restDayWorked,2);assert.equal(remote.summary.missingDays,0);assert.equal(remote.roster,'休');assert(remote.calls.every(c=>c.method==='GET'||(c.method==='POST'&&c.action==='getMonthRowDelta'&&c.read==='getScheduleDataSecure'&&c.result==='read-only')),'only authenticated reads on independent viewer: '+JSON.stringify(remote.calls.filter(c=>c.method!=='GET')));
   console.log('PASS B-00-05 independent browser context: separate login/storage, real periodic attendance refresh, updated shift and counts without cross-tab notice or roster write.');
  }
  if(manual==='retry')console.log('PASS B-00-05 supplemental failure/retry UI: no premature attendance or notice, same record ID retried, one persisted record, roster unchanged.');
  console.log(manual?'PASS B-00-05 actual attendance manual-add UI: synthetic authenticated addRecord receipt, real cross-tab write notification, schedule shift and counts updated without roster write, original seconds retained.':'PASS B-00-05 actual candidate schedule UI: view login, role filter, pending/actual shift cells, cross-tab synthetic attendance notice refresh, counts and original roster preserved; no write.');
 }finally{if(deviceCtx)await deviceCtx.close();await ctx.close()}
}
module.exports={verifyScheduleUi};
