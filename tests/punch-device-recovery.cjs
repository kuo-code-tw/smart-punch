'use strict';
const fs=require('fs'),assert=require('assert/strict');
async function run(source,html,assert){
 const g={};new Function('window',source)(g);
 const old='DEV_FIXTURE_ORIGINAL',fresh='DEV_FIXTURE_NEW',other='DEV_FIXTURE_OTHER';
 function setup({local='',cookie='',backup='',blocked=false,broken=false}={}){
  const data={local,cookie,backup,writes:0,generated:0};
  const api=g.P79CreatePunchDeviceIdentity({
   readLocal:()=>{if(blocked)throw Error('blocked');return data.local},readCookie:()=>{if(blocked)throw Error('blocked');return data.cookie},
   writeLocal:v=>{if(blocked)throw Error('blocked');data.local=v},writeCookie:v=>{if(blocked)throw Error('blocked');data.cookie=v},
   generate:()=>{data.generated++;return fresh},readBackup:async()=>{if(broken)throw Error('offline');return data.backup},
   writeBackup:async v=>{if(broken)throw Error('offline');data.backup=v;data.writes++}
  });return{api,data};
 }
 let t=setup({local:old});assert.equal(await t.api.ready(),old);assert.equal(t.data.cookie,'');assert.equal(await t.api.confirm(old),true);assert.equal(t.data.cookie,old);assert.equal(t.data.backup,old);
 t=setup({cookie:old});assert.equal(await t.api.ready(),old);assert.equal(t.data.local,'');
 t=setup({backup:old});assert.equal(t.api.get(),fresh);assert.equal(await t.api.ready(),old);assert.equal(t.data.local,'');assert.equal(t.data.cookie,'');assert.equal(t.data.writes,0);
 t=setup({local:fresh,backup:old});assert.equal(await t.api.ready(),fresh);assert.equal(t.data.backup,old);assert.equal(t.api.matchCloud(old),true);assert.equal(t.api.get(),old);
 t=setup({backup:old,blocked:true});assert.equal(await t.api.ready(),old);assert.equal(t.api.get(),old);
 t=setup({local:old,broken:true});assert.equal(await t.api.ready(),old);assert.equal(await t.api.confirm(old),true);assert.equal(t.api.get(),old);
 t=setup({blocked:true,broken:true});assert.equal(await t.api.ready(),fresh);assert.equal(t.api.get(),fresh);assert.equal(t.api.get(),fresh);assert.equal(t.data.generated,1);
 t=setup();await t.api.ready();assert.equal(t.api.matchCloud(old),false);assert.equal(await t.api.confirm(old),false);assert.equal(t.data.writes,0);
 t=setup({local:old});await t.api.ready();assert.equal(t.api.matchCloud(other),false);assert.equal(t.api.get(),old);assert.equal(t.api.matchCloud(''),false);
 t=setup({local:old,cookie:other});await t.api.ready();assert.equal(t.api.matchCloud(other),true);assert.equal(t.api.get(),other);
 t=setup({backup:old});const p=t.api.ready(),q=t.api.ready();assert.equal(p,q);assert.equal(await q,old);
 let pending='';
 const io={readLocal:()=>old,readCookie:()=>'',readBackup:async()=>'',writeLocal(){},writeCookie(){},
  generate:()=>fresh,writePending:async id=>{pending=id;return true;},readPending:async()=>pending};
 const first=g.P79CreatePunchDeviceIdentity({...io,readLocal:()=>''});
 assert.equal(await first.prepareBinding(),fresh);
 const reopened=g.P79CreatePunchDeviceIdentity(io);
 assert.equal(await reopened.ready(),old,'pending request does not overwrite the existing identity');
 assert.equal(await reopened.recover(other),false,'unrelated cloud ID is never adopted');
 assert.equal(await reopened.recover(fresh),true,'recover the saved request after the server commits');
 assert.equal(reopened.get(),fresh);
 // An existing employee-specific successful verification can survive loss of the
 // generic local/cookie/IDB device slots. It must never restore another employee
 // or a different cloud identifier, and cannot restore an unbound cloud master.
 const oldProof=g.P79CreatePunchDeviceIdentity({...io,readLocal:()=>'',readPending:async()=>'',readVerified:(emp,id)=>emp==='E1'&&id===old});
 assert.equal(await oldProof.recover(other,'E1'),false);
 assert.equal(await oldProof.recover(old,'E2'),false);
 assert.equal(await oldProof.recover('','E1'),false);
 assert.equal(await oldProof.recover(old,'e1'),true);
 assert.equal(oldProof.get(),old);
 assert(html.includes('P79PunchDeviceIdentity.recover(boundId,empId)'));
 const start=html.indexOf('        function isSamePhysicalDeviceId(');
 const same=new Function(html.slice(start,html.indexOf('\n        }',start)+10)+';return isSamePhysicalDeviceId')();
 assert.equal(same(old,old),true);assert.equal(same(old,other),false);assert.equal(same('',''),false);
 assert(html.includes('await p79VerifyFirstPunchFromMaster(statusText,preparedChecks.device)'));
 assert(html.includes('void window.P79PunchDeviceIdentity.confirm(boundId)'));
 assert(html.includes('await window.P79PunchDeviceIdentity.ready()'));
 return 18;
}
if(require.main===module)run(fs.readFileSync('assets/port79-punch-device-identity.js','utf8'),fs.readFileSync('attendance/index.html','utf8'),assert).then(n=>console.log('PASS '+n+' device recovery scenarios')).catch(e=>{console.error(e);process.exitCode=1});
module.exports=run;
