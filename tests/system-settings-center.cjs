'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'settings/index.html'),'utf8');
const home=fs.readFileSync(path.join(root,'index.html'),'utf8');
const shell=fs.readFileSync(path.join(root,'assets/port79-management-workspace.js'),'utf8');
const notice=fs.readFileSync(path.join(root,'assets/port79-system-notice.js'),'utf8');
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(Boolean);
assert.equal(scripts.length,1);
new vm.Script(scripts[0]);
new vm.Script(notice);
new vm.Script(shell);
assert.match(home,/port79-system-notice\.js/);
assert.ok(home.includes("get('openBackup')!=='1'"));
assert.match(home,/Port79AllBackup\.show\(\)/);
assert.match(shell,/const order=.*'settings'/);
assert.deepEqual([...html.matchAll(/data-nav="([^"]+)"/g)].map(m=>m[1]),
 ['home','attendance','schedule','efficiency','hr','workhours','leave','history','settings'],
 'Settings sidebar module order must match real homepage navigation');

assert.match(shell,/role==='superadmin'/);
assert.match(shell,/if\(key==='settings'\)return settingsNavAllowed\(s\)/);
const navStart=shell.indexOf('function settingsNavAllowed('),navEnd=shell.indexOf('function decorateNav()',navStart);
const navCtx={};vm.createContext(navCtx);vm.runInContext(shell.slice(navStart,navEnd),navCtx);
assert.equal(navCtx.settingsNavAllowed({adminRole:'superadmin'}),true);
for(const session of [{adminRole:'admin'},{adminRole:'employee'},{adminRole:'superadmin',punchOnly:true}])assert.equal(navCtx.settingsNavAllowed(session),false,'settings entry remains superadmin-only');
assert.match(shell,/\.\/settings\//);
assert.match(html,/hrGetOrgOptions/);
assert.match(html,/saveConfig/);
assert.match(html,/getSessionMeta/);
assert.match(html,/verifiedSuperadmin/);
assert.match(html,/#desktopDownload/);
assert.match(html,/p79_hr_idle_logout_minutes_v1/);
assert.match(html,/id="idleMinutes"/);
assert.match(html,/id="yearMode"/);assert.match(html,/id="themeMode"/);
assert.doesNotMatch(html,/<a[^>]+data-route=/,'No redirect-only setting cards');
assert.match(html,/port79-session-timeout\.js/);
assert.match(html,/id="desktopDownloadEnabled"/);
assert.match(html,/windowsDownload:\{enabled:false\}/);
assert.match(html,/JSON\.stringify\(actual\)!==JSON\.stringify\(draft\)/);
assert.match(html,/TextEncoder/);
assert.doesNotMatch(html,/alert\(['"](?:成功|已儲存)/);
for(const match of html.matchAll(/href="(\.\.\/[^"#?]+)(?:[?#][^"]*)?"/g)){
 const local=match[1];const target=path.resolve(root,'settings',local);
 assert.ok(fs.existsSync(target), 'Local settings destination missing: '+local);
}
async function simulate(adminRole){
 const fields=new Map(),events={};
 function field(id){if(!fields.has(id))fields.set(id,{value:'',checked:false,disabled:false,textContent:'',dataset:{},hidden:false,
  listeners:{},addEventListener(name,fn){this.listeners[name]=fn},focus(){this.focused=true},setAttribute(){}});return fields.get(id);}
 const stored=new Map([['port79_admin_token','real-test-token'],['port79_user_session',JSON.stringify({adminRole})]]);
 const local=new Map();
 let persisted={unrelatedOrganizationKey:{keep:true},p79_hr_idle_logout_minutes_v1:30},writes=0,failNextWrite=false,activeRole=adminRole;
 const doc={readyState:'loading',documentElement:{setAttribute(){}},getElementById:field,
  querySelectorAll(){return[]},addEventListener(name,fn){events[name]=fn}};
 const ctx={
  document:doc,window:{dispatchEvent(){}},location:{hash:'',href:'https://example.test/settings/'},URL,URLSearchParams,TextEncoder,AbortController,Event:class{},
  sessionStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)},
  localStorage:{getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v)},
  setTimeout,clearTimeout,confirm:()=>true,console,
  fetch:async function(endpoint,options){
   const action=options&&options.method==='POST'?JSON.parse(options.body).action:new URL(endpoint).searchParams.get('action');
   let data={ok:true};
   if(action==='getSessionMeta')data={ok:true,adminRole:activeRole};
   if(action==='hrGetOrgOptions')data={ok:true,config:JSON.parse(JSON.stringify(persisted))};
   if(action==='saveConfig'){
    if(failNextWrite){failNextWrite=false;data={ok:false,error:'測試雲端寫入失敗'};}
    else{writes++;persisted=JSON.parse(options.body).config;}
   }
   if(action==='ping')data={ok:true};
   return {ok:true,json:async()=>data};
  }
 };
 vm.runInNewContext(scripts[0],ctx,{timeout:2000});
 assert.equal(typeof events.DOMContentLoaded,'function');
 await events.DOMContentLoaded();
 // Let the cloud read and nested promise callbacks settle.
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(field('loginGate').hidden,adminRole==='superadmin');
 if(adminRole!=='superadmin'){
  field('systemNewTab').checked=false;field('systemNewTab').listeners.change.call(field('systemNewTab'));
  assert.equal(local.get('port79_system_new_tab_v1'),undefined,'Unauthorised setting changes must be ignored');
  await field('save').listeners.click();
  assert.equal(writes,0,'Unauthorized role must not trigger saveConfig');
  return;
 }
 assert.equal(field('annualLeaveCalendar').checked,false);assert.equal(field('annualLeaveAnniversary').checked,false,'no automatic default for existing staff');
 field('annualLeaveCalendar').checked=true;field('annualLeaveCalendar').listeners.change.call(field('annualLeaveCalendar'));
 assert.equal(field('annualLeaveAnniversary').checked,false);
 assert.equal(field('idleMinutes').value,'30','Read existing shared idle policy instead of replacing it');
 assert.equal(field('systemNewTab').checked,true,'New tabs are enabled by default');
 field('systemNewTab').checked=false;field('systemNewTab').listeners.change.call(field('systemNewTab'));
 assert.equal(local.get('port79_system_new_tab_v1'),'0','Unchecked preference is immediately saved in this browser');
 assert.equal(writes,0,'Local navigation must not change cloud configuration');
 field('idleMinutes').value='20';
 field('noticeEnabled').checked=true;field('noticeText').value='測試公告';
 field('desktopDownloadEnabled').checked=true;
 await field('save').listeners.click();
 assert.equal(writes,1,'Save must call backend once');
 assert.equal(persisted.unrelatedOrganizationKey.keep,true,'Save must preserve unrelated canonical configuration');
 assert.equal(persisted.p79_hr_idle_logout_minutes_v1,20);
 assert.equal(JSON.parse(local.get('port79_idle_logout_config_v1')).minutes,20);
 assert.equal(persisted.p79SystemSettingsV1.notice.text,'測試公告');
 assert.equal(persisted.p79SystemSettingsV1.annualLeaveMode,'calendar');
 assert.equal(persisted.p79SystemSettingsV1.windowsDownload.enabled,true,'Only verified superadmin can persist globally enabled download');
 assert.match(field('status').textContent,/雲端.*讀回確認/);
 field('themeMode').checked=true;field('themeMode').listeners.change.call(field('themeMode'));
 assert.equal(local.get('port79_theme'),'dark');
 field('yearMode').checked=true;field('yearMode').listeners.change.call(field('yearMode'));
 assert.equal(local.get('port79_year_mode'),'roc');
 // Every command button is wired and has an observable effect.
 await field('cloudPing').listeners.click();
 assert.match(field('cloudState').textContent,/雲端已回覆/);
 assert.equal(field('cloudPing').disabled,false);
 field('noticeText').value='尚未儲存';
 await field('reloadCloud').listeners.click();
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(field('noticeText').value,'測試公告','Reload discards unsaved local draft and reads canonical cloud data');
 assert.equal(field('desktopDownloadEnabled').checked,true,'Reload reads actual cloud switch');
 assert.equal(field('annualLeaveCalendar').checked,true,'Reload verifies saved annual leave mode');
 field('annualLeaveAnniversary').checked=true;field('annualLeaveAnniversary').listeners.change.call(field('annualLeaveAnniversary'));
 assert.equal(field('annualLeaveCalendar').checked,false,'Annual modes are mutually exclusive');
 // Restore must not silently change local appearance if cloud write fails.
 failNextWrite=true;
 await field('restore').listeners.click();
 assert.equal(local.get('port79_system_new_tab_v1'),'0','Failed restore preserves the chosen navigation preference');
 assert.equal(local.get('port79_theme'),'dark','Failed cloud restore must preserve local theme');
 assert.equal(local.get('port79_year_mode'),'roc','Failed cloud restore must preserve local calendar mode');
 assert.equal(field('noticeEnabled').checked,true,'Failed cloud restore must preserve draft');
 assert.equal(field('annualLeaveAnniversary').checked,true,'Failed restore preserves draft mode');
 assert.equal(field('desktopDownloadEnabled').checked,true,'Failed restore must preserve download switch');
 assert.equal(writes,1,'Failed cloud write must not be counted as successful');
 assert.match(field('status').textContent,/測試雲端寫入失敗/);
 // Successful restore must update cloud config AND local preferences exactly once.
 await field('restore').listeners.click();
 assert.equal(writes,2);
 assert.equal(persisted.p79SystemSettingsV1.notice.enabled,false);
 assert.equal(persisted.p79SystemSettingsV1.annualLeaveMode,'calendar','Restore does not alter saved payroll policy');
 assert.equal(persisted.p79SystemSettingsV1.notice.text,'');
 assert.equal(persisted.p79SystemSettingsV1.windowsDownload.enabled,false,'Restore closes download by default');
 assert.equal(persisted.p79_hr_idle_logout_minutes_v1,5);
 assert.equal(local.get('port79_system_new_tab_v1'),'1','Successful restore enables new tabs');
 assert.equal(field('systemNewTab').checked,true);
 assert.equal(local.get('port79_theme'),'light');
 assert.equal(local.get('port79_year_mode'),'gregorian');
 assert.match(field('status').textContent,/讀回確認/);
 // A concurrent change to an editable setting must never be overwritten by a stale draft.
 persisted.p79SystemSettingsV1.notice={enabled:true,text:'其他管理員已修改'};
 field('desktopDownloadEnabled').checked=true;
 await field('save').listeners.click();
 assert.equal(writes,2);assert.equal(persisted.p79SystemSettingsV1.notice.text,'其他管理員已修改');assert.match(field('status').textContent,/其他管理員已修改/);
 // Role revoked while settings page is open: the next cloud save must be denied.
 activeRole='admin';field('desktopDownloadEnabled').checked=true;
 await field('save').listeners.click();
 assert.equal(writes,2,'A demoted session must never change the cloud download switch');
 assert.equal(persisted.p79SystemSettingsV1.windowsDownload.enabled,false);
 assert.match(field('status').textContent,/超級管理員身分已失效/);
 activeRole='superadmin';await field('reloadCloud').listeners.click();await new Promise(resolve=>setTimeout(resolve,10));
 field('annualLeaveAnniversary').checked=true;field('annualLeaveAnniversary').listeners.change.call(field('annualLeaveAnniversary'));
 await field('save').listeners.click();assert.equal(writes,3);
 assert.equal(persisted.p79SystemSettingsV1.annualLeaveMode,'anniversary','Anniversary selection is saved to the same cloud configuration');
 await field('reloadCloud').listeners.click();await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(field('annualLeaveAnniversary').checked,true);assert.equal(field('annualLeaveCalendar').checked,false);
}

(async function(){
 await simulate('superadmin');await simulate('admin');
 console.log('PASS settings: all controls, real module destinations, cloud health, update, reload, restore success/failure, original config retained, local preferences, superadmin access gate, normal-admin denial');
})().catch(e=>{console.error(e);process.exitCode=1});
