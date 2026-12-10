'use strict';
const fs=require('fs'),assert=require('assert/strict');
async function run(html,assert){
 const fn=n=>{let start=html.indexOf('        function '+n+'(');if(start<0)start=html.indexOf('        async function '+n+'(');if(start<0)throw Error(n);return html.slice(start,html.indexOf('\n        }',start)+10);};
 const source=['getFirstPunchVerificationKey','isFirstPunchVerified','p79VerifyFirstPunchFromMaster','submitFirstPunchVerification'].map(fn).join('\n');
 const setup=({employee={},master={},readFail=false,writeFail=false,readBackFail=false}={})=>{
  const data=new Map(),events=[],errorBox={textContent:'',classList:{remove(){}}};
  const initial={empId:'FIXTURE1',phone:'0911111111',deviceId:'',...employee};
  const cloud={empId:'FIXTURE1',phone:'0911111111',deviceId:'DEV_FIXTURE_A',...master};
  const ctx={currentEmp:initial,employees:[{...initial}],sysConfig:{gasUrl:'fixture.invalid'},pendingFirstPunchStatus:'上班簽到',pendingDeviceRebindAfterPhoneVerify:false,pendingFirstPunchBindingAttempt:null,pendingFirstPunchBindingAck:null,
   document:{getElementById:k=>k==='firstPunchPhone'?{value:'0911111111'}:errorBox},
   localStorage:{get length(){return data.size},key:i=>[...data.keys()][i]||null,getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},
   getDeviceId:()=> 'DEV_FIXTURE_A',normalizeAdminRole:()=> 'employee',normalizeVerificationPhone:v=>String(v||'').replace(/\D/g,''),isSamePhysicalDeviceId:(a,b)=>a===b,normalizeEmployeeIdentifiers:x=>x,
   markFirstPunchVerifiedLocally(e){events.push('mark');const k=e.allowPunchWithoutDeviceBinding===true?'sp_first_punch_exempt_v2_FIXTURE1':'sp_first_punch_verified_v1_FIXTURE1_DEV_FIXTURE_A';data.set(k,'1');data.set(k+'_phone',e.phone)},
   saveEmployees(){},savePersistentEmployeeSession(){},loginEmployee(){},handlePunch(){events.push('punch')},closeFirstPunchVerifyModal(){events.push('close');ctx.pendingFirstPunchBindingAttempt=null;ctx.pendingFirstPunchBindingAck=null;ctx.pendingFirstPunchStatus=''},
   openFirstPunchVerifyModal(s,o){events.push(o.deviceRebind?'rebind':'modal')},showToast(){events.push('warning')},
   p79RefreshPunchDeviceFromMaster:async()=>{events.push('refresh');if(readFail)throw Error('offline');ctx.currentEmp={...cloud}},
   performCloudRequest:async()=>{events.push('write');return{ok:!writeFail}},
   window:{P79PunchDeviceIdentity:{prepareBinding:async()=> 'DEV_FIXTURE_A',confirm:async()=>true},P79PunchDeviceState:{read:async()=>{events.push('readback');if(readBackFail)throw Error('offline');return cloud}}}};
  const api=new Function('ctx','with(ctx){'+source+';return {isFirstPunchVerified,p79VerifyFirstPunchFromMaster,submitFirstPunchVerification}}')(ctx);
  return{ctx,api,events,data,errorBox};
 };
 let t=setup();assert.equal(await t.api.p79VerifyFirstPunchFromMaster('上班簽到'),true);assert.equal(t.events.includes('modal'),false);
 t=setup({readFail:true});assert.equal(await t.api.p79VerifyFirstPunchFromMaster('上班簽到'),false);assert.deepEqual(t.events,['refresh','warning']);
 t=setup({master:{deviceId:''}});assert.equal(await t.api.p79VerifyFirstPunchFromMaster('上班簽到'),false);assert.deepEqual(t.events,['refresh','modal']);
 t=setup({master:{deviceId:'DEV_OTHER_B'}});assert.equal(await t.api.p79VerifyFirstPunchFromMaster('上班簽到'),false);assert.deepEqual(t.events,['refresh','rebind']);
 t=setup({employee:{phone:'',allowPunchWithoutDeviceBinding:true},master:{deviceId:'',allowPunchWithoutDeviceBinding:true}});const key='sp_first_punch_verified_v1_FIXTURE1_DEV_FIXTURE_A';t.data.set(key,'1');t.data.set(key+'_phone','0911111111');assert.equal(t.api.isFirstPunchVerified(t.ctx.currentEmp),false);assert.equal(t.data.get(key),'1');assert.equal(await t.api.p79VerifyFirstPunchFromMaster('上班簽到'),true);
 // A verified exemption survives a newly generated device ID or browser restart.
 const stable='sp_first_punch_exempt_v2_FIXTURE1';
 assert.equal(t.data.get(stable),'1');
 t.ctx.getDeviceId=()=> 'DEV_FIXTURE_NEW';
 assert.equal(t.api.isFirstPunchVerified(t.ctx.currentEmp),true);
 t=setup({employee:{allowPunchWithoutDeviceBinding:true},master:{deviceId:'',allowPunchWithoutDeviceBinding:true}});
 t.ctx.getDeviceId=()=> 'DEV_FIXTURE_NEW';
 t.data.set(key,'1');t.data.set(key+'_phone','0911111111');
 assert.equal(await t.api.p79VerifyFirstPunchFromMaster('上班簽到'),true,'migrate prior successful proof even after a device ID changes');
 assert.equal(t.data.get(stable),'1');
 assert.equal(t.api.isFirstPunchVerified({...t.ctx.currentEmp,phone:'0922222222'}),false);
 assert.equal(t.api.isFirstPunchVerified({...t.ctx.currentEmp,empId:'FIXTURE2'}),false);
 assert.equal(t.api.isFirstPunchVerified({...t.ctx.currentEmp,allowPunchWithoutDeviceBinding:false}),false);
 t.data.set(stable,'0');
 assert.equal(t.api.isFirstPunchVerified(t.ctx.currentEmp),false,'invalidated proof must not migrate again');
 t=setup({master:{deviceId:'DEV_OTHER_B',allowPunchWithoutDeviceBinding:true}});
 assert.equal(await t.api.p79VerifyFirstPunchFromMaster('上班簽到'),false);
 assert.deepEqual(t.events,['refresh','modal'],'new exempt user verifies identity, never enters rebind mode');
 const event={preventDefault(){}};
 // Exempt employee with an existing HR phone and a stale binding must not
 // issue any binding write. A fresh authenticated read is required.
 t=setup({employee:{allowPunchWithoutDeviceBinding:true,deviceId:'DEV_OLD_B'},master:{allowPunchWithoutDeviceBinding:true,deviceId:'DEV_OLD_B'}});
 await t.api.submitFirstPunchVerification(event);
 assert.deepEqual(t.events,['readback','mark','close','punch']);
 assert.equal(t.ctx.currentEmp.deviceId,'DEV_OLD_B','old cloud binding remains untouched');
 assert.equal(t.api.isFirstPunchVerified(t.ctx.currentEmp),true);
 t=setup({employee:{allowPunchWithoutDeviceBinding:true},master:{allowPunchWithoutDeviceBinding:false}});
 await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['readback']);assert.equal(t.data.size,0);
 t=setup({employee:{allowPunchWithoutDeviceBinding:true},master:{allowPunchWithoutDeviceBinding:true,phone:'0922222222'}});
 await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['readback']);assert.equal(t.data.size,0);
 t=setup({employee:{allowPunchWithoutDeviceBinding:true},master:{allowPunchWithoutDeviceBinding:true,empId:'FIXTURE2'}});
 await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['readback']);assert.equal(t.data.size,0);
 t=setup({employee:{allowPunchWithoutDeviceBinding:true},master:{allowPunchWithoutDeviceBinding:true},readBackFail:true});
 await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['readback']);assert.equal(t.data.size,0);assert.match(t.errorBox.textContent,/電話身分核對未完成/);

 t=setup();await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['write','readback','mark','close','punch']);assert.equal(t.ctx.currentEmp.deviceId,'DEV_FIXTURE_A');
 t=setup({master:{deviceId:''}});await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['write','readback']);assert.equal(t.ctx.pendingFirstPunchBindingAck,null);assert.equal(t.data.size,0);
 t=setup({readBackFail:true});await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['write','readback']);assert(t.ctx.pendingFirstPunchBindingAck);t.ctx.window.P79PunchDeviceState.read=async()=>{t.events.push('readback');return{empId:'FIXTURE1',phone:'0911111111',deviceId:'DEV_FIXTURE_A'}};await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['write','readback','readback','mark','close','punch']);
 t=setup({writeFail:true});await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['write']);assert.equal(t.data.size,0);
 t=setup();let resolve;t.ctx.performCloudRequest=()=>{t.events.push('write');return new Promise(r=>resolve=r)};const first=t.api.submitFirstPunchVerification(event);await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['write']);t.ctx.currentEmp={empId:'FIXTURE2'};resolve({ok:true});await first;assert.deepEqual(t.events,['write']);assert.equal(t.data.size,0);
 t=setup({master:{empId:'FIXTURE2'}});await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,['write','readback']);assert.equal(t.data.size,0);
 t=setup();t.ctx.window.P79PunchDeviceIdentity.prepareBinding=async()=>'';await t.api.submitFirstPunchVerification(event);assert.deepEqual(t.events,[]);assert.match(t.errorBox.textContent,/雲端綁定尚未變更/);
 return 24;
}
if(require.main===module)run(fs.readFileSync('attendance/index.html','utf8'),assert).then(n=>console.log('PASS '+n+' synthetic repeat-phone scenarios')).catch(e=>{console.error(e);process.exitCode=1});
module.exports=run;
