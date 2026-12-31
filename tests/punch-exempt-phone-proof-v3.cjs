'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const g={};new Function('window',fs.readFileSync('assets/port79-punch-phone-proof.js','utf8'))(g);
const profile={empId:'FIXTURE1',endpoint:'https://fixture.invalid/exec',phone:'0900000000',deviceId:'DEV_FIXTURE_A',exempt:true};
const make=(third=false)=>{
 const local=new Map(),backup=new Map(),extra=new Map(),fault={localRead:false,localWrite:false,backupRead:false,backupWrite:false,extraRead:false,extraWrite:false};
 const clone=v=>v===undefined?null:JSON.parse(JSON.stringify(v));
 const io={
  readLocal:k=>{if(fault.localRead)throw Error('local unavailable');return clone(local.get(k))},
  writeLocal:(k,v)=>{if(fault.localWrite)throw Error('local blocked');local.set(k,clone(v));return true},
  readBackup:async k=>{if(fault.backupRead)throw Error('backup unavailable');return clone(backup.get(k))},
  writeBackup:async(k,v)=>{if(fault.backupWrite)throw Error('backup blocked');backup.set(k,clone(v));return true},
  salt:()=>crypto.randomBytes(16).toString('hex'),digest:async v=>crypto.createHash('sha256').update(v).digest('hex')
 };
 if(third)Object.assign(io,{readExtra:async k=>{if(fault.extraRead)throw Error('cache unavailable');return clone(extra.get(k))},writeExtra:async(k,v)=>{if(fault.extraWrite)throw Error('cache blocked');extra.set(k,clone(v));return true}});
 return {local,backup,extra,fault,io,open:()=>g.P79CreatePunchPhoneProof(io)};
};
(async()=>{
 let t=make(),api=t.open();
 assert.equal(await api.restore(profile),false,'first verification still required');
 assert.equal(await api.remember(profile),true);
 assert.equal(api.has(profile),true);
 assert(!JSON.stringify([...t.local,...t.backup]).includes(profile.phone),'no raw phone in new persistent proof');
 t.local.clear();api=t.open();
 assert.equal(await api.restore(profile),true,'restart after localStorage loss restores IDB proof');
 assert.equal(t.local.size,1,'restore repairs local copy');
 t.backup.clear();api=t.open();assert.equal(await api.restore(profile),true,'restart after IDB loss restores local proof');
 assert.equal(t.backup.size,1);
 assert.equal(await api.restore({...profile,empId:'OTHER'}),false);
 assert.equal(await api.restore({...profile,endpoint:'https://other.invalid/exec'}),false);
 let revoked=0;assert.equal(await api.restore({...profile,phone:'0911111111'},{legacyValid:true,legacyInvalidate:()=>revoked++}),false);
 assert.equal(revoked,1);api=t.open();
 assert.equal(await api.restore(profile,{legacyValid:true}),false,'old number cannot resurrect revoked proof');
 assert.equal(await api.remember({...profile,phone:'0911111111'}),true);
 assert.equal(await t.open().restore({...profile,phone:'0911111111'}),true);
 t=make();api=t.open();await api.remember(profile);
 assert.equal(await api.restore({...profile,deviceId:''}),false,'HR unbinding requires verification even for exempt users');
 assert.equal(await t.open().restore(profile,{legacyValid:true}),false);
 t=make();api=t.open();await api.remember(profile);
 assert.equal(await api.restore({...profile,exempt:false}),false);
 assert.equal(await t.open().restore(profile,{legacyValid:true}),false,'observed exemption revocation invalidates proof');
 t=make();api=t.open();assert.equal(await api.restore(profile,{legacyValid:true}),true);
 assert.equal(await t.open().restore(profile),true,'migrated old phone proof retains real cloud binding marker');
 t=make();api=t.open();assert.equal(await api.restore(profile,{legacyValid:true,legacyInvalidated:true}),false);
 t=make();api=t.open();t.fault.localWrite=true;await api.remember(profile);
 t.fault.localRead=true;api=t.open();assert.equal(await api.restore(profile),true,'blocked localStorage can use IDB');
 t=make();api=t.open();t.fault.backupWrite=true;assert.equal(await api.remember(profile),true);
 t.fault.backupRead=true;assert.equal(await t.open().restore(profile),true);
 t=make();api=t.open();await api.remember(profile);t.fault.backupWrite=true;
 const changed={...profile,phone:'0911111111'};
 assert.equal(await api.restore(changed),false);assert.equal(await api.remember(changed),true);
 t.fault.backupWrite=false;api=t.open();assert.equal(await api.restore(changed),true,'fresh verification supersedes stale backup after interrupted write');
 assert.equal(await t.open().restore(profile),false,'old proof cannot override later revocation');
 t=make();api=t.open();await api.remember(profile);
 Object.assign(t.fault,{localWrite:true,backupWrite:true});
 assert.equal(await api.restore(changed),false);assert.equal(await api.remember(changed),false);
 assert.equal(await api.restore(changed),true,'new explicit verification in current tab supersedes stale unwriteable records');
 assert.equal(await t.open().restore(changed),false,'new tab must not claim missing durable verification');
 t=make();api=t.open();Object.assign(t.fault,{localRead:true,localWrite:true,backupRead:true,backupWrite:true});
 assert.equal(await api.remember(profile),false,'all storage unavailable, do not claim persistent success');
 assert.equal(await api.restore(profile),true,'same tab can use explicitly verified in-memory proof');
 await assert.rejects(t.open().restore(profile),/暫時無法讀取/,'unknown storage must not be mistaken for first verification');
 // V4: a changed nonempty binding is not a phone identity change.
 t=make(true);api=t.open();await api.remember(profile);
 assert.equal(await t.open().restore({...profile,deviceId:'DEV_FIXTURE_CHANGED'}),true);
 assert.equal(await t.open().restore({...profile,deviceId:''}),false,'explicit unbind remains revocable');
 assert.equal(await t.open().restore(profile),false);
 // Initially exempt and unbound: a later nonempty binding is not a reason
 // to re-enter phone; observing its subsequent removal is still revocation.
 t=make(true);await t.open().remember({...profile,deviceId:''});
 assert.equal(await t.open().restore(profile),true);
 assert.equal(await t.open().restore({...profile,deviceId:''}),false);
 // Third browser-only copy recovers after loss of both original copies.
 t=make(true);await t.open().remember(profile);t.local.clear();t.backup.clear();
 assert.equal(await t.open().restore(profile),true);assert.equal(t.local.size,1);assert.equal(t.backup.size,1);
 assert(!JSON.stringify([...t.extra]).includes(profile.phone));
 Object.assign(t.fault,{localRead:true,backupRead:true,extraRead:true});
 await assert.rejects(t.open().restore(profile),/暫時無法讀取/);
 Object.assign(t.fault,{localRead:false,backupRead:false,extraRead:false});
 assert.equal(await t.open().restore(profile),true,'transient failure does not destroy proof');
 // First read timeout, automatic retry in the same punch recovers.
 let tries=0;const readLocal=t.io.readLocal,readBackup=t.io.readBackup,readExtra=t.io.readExtra;
 t.io.readLocal=k=>{if(++tries===1)throw Error('timeout');return readLocal(k)};
 let b=0,e=0;t.io.readBackup=k=>{if(++b===1)throw Error('timeout');return readBackup(k)};
 t.io.readExtra=k=>{if(++e===1)throw Error('timeout');return readExtra(k)};
 assert.equal(await t.open().restore(profile),true);
 // Exact real V3 digest migrates; old open tab can no longer revoke V4.
 t=make(true);const oldKey='port79_exempt_phone_proof_v3:'+encodeURIComponent(profile.endpoint)+':'+profile.empId;
 const salt='fixture-salt',digest=await t.io.digest(JSON.stringify([salt,JSON.stringify([profile.endpoint,profile.empId,profile.phone,profile.deviceId,true])]));
 t.local.set(oldKey,{v:3,generation:7,salt,digest});
 assert.equal(await t.open().restore(profile),true);
 t.local.set(oldKey,{v:3,generation:8,revoked:true});
 assert.equal(await t.open().restore({...profile,deviceId:'DEV_FIXTURE_NEW'}),true,'old tab cannot revoke isolated V4 key');
 assert.equal(await t.open().restore({...profile,phone:'0911111111'}),false);
 assert.equal(await t.open().restore(profile),false,'revocation does not fall back to V3');
 console.log('PASS V4 exempt phone proof: initial check, restart, independent storage loss, employee/endpoint isolation, HR phone/binding/policy revocation, legacy migration, stale-copy recovery, blocked storage and in-tab fallback');
})().catch(e=>{console.error(e);process.exitCode=1});

// Run the exact page verification and submit functions in a synthetic session.
// This detects regressions in the hand-off from successful phone verification
// to the next real punch, rather than testing the persistence helper alone.
(async()=>{
 const html=fs.readFileSync('attendance/index.html','utf8');
 const fn=n=>{let i=html.indexOf('        function '+n+'(');if(i<0)i=html.indexOf('        async function '+n+'(');assert(i>=0,n);return html.slice(i,html.indexOf('\n        }',i)+10);};
 const src=['getFirstPunchVerificationKey','p79ExemptPhoneProofProfile','isFirstPunchVerified','markFirstPunchVerifiedLocally','p79VerifyFirstPunchFromMaster','submitFirstPunchVerification'].map(fn).join('\n');
 const t=make(),legacy=new Map(),events=[];
 const master={empId:profile.empId,phone:profile.phone,deviceId:profile.deviceId,allowPunchWithoutDeviceBinding:true};
 const context={currentEmp:{...master},employees:[{...master}],sysConfig:{gasUrl:profile.endpoint},getActiveGasUrl:()=>profile.endpoint,pendingFirstPunchStatus:'上班簽到',pendingDeviceRebindAfterPhoneVerify:false,pendingFirstPunchBindingAttempt:null,pendingFirstPunchBindingAck:null,
  localStorage:{get length(){return legacy.size;},key:i=>[...legacy.keys()][i]||null,getItem:k=>legacy.get(k)??null,setItem:(k,v)=>legacy.set(k,v),removeItem:k=>legacy.delete(k)},
  getDeviceId:()=> 'DEV_FIXTURE_A',normalizeAdminRole:()=> 'employee',normalizeVerificationPhone:v=>String(v||''),normalizeEmployeeIdentifiers:x=>x,isSamePhysicalDeviceId:(a,b)=>a===b,
  document:{getElementById:id=>id==='firstPunchPhone'?{value:profile.phone}:{textContent:'',classList:{remove(){}}}},
  saveEmployees(){},savePersistentEmployeeSession(){},loginEmployee(){},showToast:x=>events.push('warning'),handlePunch:s=>events.push(s),
  closeFirstPunchVerifyModal(){context.pendingFirstPunchStatus='';context.pendingFirstPunchBindingAttempt=null;events.push('close')},
  openFirstPunchVerifyModal(s,o){context.pendingFirstPunchStatus=s;events.push('phone-modal')},
  p79RefreshPunchDeviceFromMaster:async()=>{context.currentEmp={...master}},
  performCloudRequest:async()=>{throw Error('exempt flow must never write device binding')},
  window:{P79PunchPhoneProof:t.open(),P79PunchDeviceState:{read:async()=>({...master})}}};
 const api=new Function('ctx','with(ctx){'+src+';return {p79VerifyFirstPunchFromMaster,submitFirstPunchVerification}}')(context);
 assert.equal(await api.p79VerifyFirstPunchFromMaster('上班簽到'),false);
 assert.deepEqual(events,['phone-modal']);
 await api.submitFirstPunchVerification({preventDefault(){}});
 assert(events.includes('上班簽到'));assert.equal(t.backup.size,1);
 legacy.clear();t.local.clear();context.window.P79PunchPhoneProof=t.open();events.length=0;
 assert.equal(await api.p79VerifyFirstPunchFromMaster('下班簽退'),true);
 assert.deepEqual(events,[],'no phone modal after losing localStorage and reopening page');
 master.deviceId='DEV_NEW_B';context.window.P79PunchPhoneProof=t.open();
 assert.equal(await api.p79VerifyFirstPunchFromMaster('上班簽到'),true);
 assert.deepEqual(events,[]);
 Object.assign(t.fault,{localRead:true,backupRead:true});context.window.P79PunchPhoneProof=t.open();
 assert.equal(await api.p79VerifyFirstPunchFromMaster('下班簽退'),false);
 assert.deepEqual(events,['warning'],'read failure gives a retry warning, not a phone modal');
 Object.assign(t.fault,{localRead:false,backupRead:false});events.length=0;
 assert.equal(await api.p79VerifyFirstPunchFromMaster('下班簽退'),true);
 assert.deepEqual(events,[]);
 master.phone='0911111111';assert.equal(await api.p79VerifyFirstPunchFromMaster('上班簽到'),false);
 assert.deepEqual(events,['phone-modal']);
 console.log('PASS actual page path: first clock-in verifies once, reopened clock-out recovers IDB, HR phone change requires verification; no device write');
})().catch(e=>{console.error(e);process.exitCode=1});
