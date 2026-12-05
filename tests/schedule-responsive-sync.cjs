'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('schedule/index.html','utf8');
function section(start,end){
  const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'source section '+start);
  return html.slice(a,b);
}
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(/\bsrc\s*=|type\s*=\s*["'](?:application\/json|application\/ld\+json)/i.test(m[1]))continue;
  new vm.Script(m[2]);
}
async function roster(){
  let month='2026-12',token='A',epoch=1,calls=0,now=1000000,resolveRead;
  let mode='pending';
  const ctx=vm.createContext({
    currentScheduleMonthKey:()=>month,currentPort79SsoToken:()=>token,
    get p79SchedulePreviewEpoch(){return epoch},
    isGasUrlConfigured:()=>true,port79ScheduleAutoSyncBusy:false,port79ScheduleDirty:false,
    scheduleSaveTimer:null,personnelSaveTimer:null,port79ScheduleWriteInFlight:null,
    p79ScheduleProtectLocalUntil:0,port79ScheduleLastAutoSyncAt:0,
    scheduleEditLockState:{mine:false},p79ScheduleHasOfficialData:()=>true,
    document:{getElementById:()=>({value:month})},
    Date:{now:()=>now},console,setTimeout:fn=>{fn();return 1},
    loadCloudData:()=>{calls++;return mode==='pending'?new Promise(r=>resolveRead=r):Promise.resolve(mode==='ok')},
    buildRoleTabsAndRender:()=>{},p79SchedulePreviewRenderError:e=>{throw e}
  });
  vm.runInContext('let p79ScheduleReadTask=null,p79ScheduleBackgroundFailureCount=0,p79ScheduleBackgroundRetryAt=0,p79ScheduleLastAppliedSnapshot=null;'+section('    function p79ScheduleSnapshotSignature(', '    let p79ScheduleCloudReadController')+section('    async function loadScheduleCloudWithRetry(', '    const p79ScheduleNoPunchTasks'),ctx);
  const old=ctx.loadScheduleCloudWithRetry('timer',2);
  month='2026-11';epoch++;mode='ok';
  const next=ctx.loadScheduleCloudWithRetry('month',1);
  resolveRead(false);
  assert.equal(await old,false);
  assert.equal(await next,true);
  assert.equal(calls,2,'cancelled request must not retry the newly selected month');
  now+=9000;mode='fail';
  assert.equal(await ctx.loadScheduleCloudWithRetry('timer',2),false);
  assert.equal(calls,4);
  assert.equal(await ctx.loadScheduleCloudWithRetry('focus',2),false);
  assert.equal(calls,4,'passive failure must back off');
  mode='ok';
  assert.equal(await ctx.loadScheduleCloudWithRetry('manual',1),true);
  assert.equal(calls,5,'manual read bypasses passive backoff');
  const payload={scheduleBaseDigest:'a'.repeat(64),employees:[{empId:'A'}],schedules:[{empId:'A'}],leaveRecords:[],leaveCoverAssignments:[],scheduleGroups:['A']};
  const signature=ctx.p79ScheduleSnapshotSignature(payload);
  assert.equal(signature,ctx.p79ScheduleSnapshotSignature({...payload,serverTime:42}));
  for(const [k,v] of Object.entries({employees:[{empId:'B'}],schedules:[{empId:'B'}],leaveRecords:[{status:'已核准'}],leaveCoverAssignments:[{empId:'A'}],scheduleGroups:['B']}))
    assert.notEqual(signature,ctx.p79ScheduleSnapshotSignature({...payload,[k]:v}),k+' must invalidate reuse');
  let lockCalls=0;
  ctx.navigator={locks:{request:async(_name,options,fn)=>{assert.equal(options.ifAvailable,true);return fn(null)}}};
  assert.equal(await ctx.p79ScheduleWithPassiveReadLock(()=>{lockCalls++;return true}),false);
  assert.equal(lockCalls,0,'another tab owns the passive lock');
  ctx.navigator={locks:{request:async(_name,_options,fn)=>fn({})}};
  assert.equal(await ctx.p79ScheduleWithPassiveReadLock(()=>{lockCalls++;return true}),true);
  assert.equal(lockCalls,1);
}
function evidence(){
  const ctx=vm.createContext({p79SchedulePreviewEpoch:1,p79ScheduleLocalMutationVersion:0,scheduleTaipeiTodayKey:()=> '2026-12-06',Date:{now:()=>100000}});
  vm.runInContext(section('    function p79ScheduleEvidenceRenderKey(', '    function p79ScheduleRestLeaveDates('),ctx);
  const state={rosterSignature:'a',personnelSignature:'b',evidence:{complete:true,checkedAt:1,days:{A:'worked'}}};
  const key=ctx.p79ScheduleEvidenceRenderKey('2026-12',state);
  assert.equal(key,ctx.p79ScheduleEvidenceRenderKey('2026-12',{...state,evidence:{...state.evidence,checkedAt:2}}));
  assert.notEqual(key,ctx.p79ScheduleEvidenceRenderKey('2026-12',{...state,evidence:{...state.evidence,days:{A:'rest'}}}));
  ctx.p79SchedulePreviewEpoch++;
  assert.notEqual(key,ctx.p79ScheduleEvidenceRenderKey('2026-12',state));
}
async function poll(){
  let now=100000,visible='visible',live=true,calls=0,seq=0;
  const timers=new Map(),listeners={};
  const ctx=vm.createContext({
    Date:{now:()=>now},
    document:{get visibilityState(){return visible},addEventListener:(n,fn)=>listeners[n]=fn},
    window:{addEventListener:(n,fn)=>listeners[n]=fn},
    scheduleCanShowLiveAttendance:()=>live,
    p79ScheduleAttendanceStateTimer:null,p79ScheduleAttendanceAuthExpired:false,
    p79ScheduleAttendanceStateBusy:false,p79ScheduleAttendanceLastAttemptAt:0,p79ScheduleAttendanceRetryAt:0,
    refreshScheduleAttendanceState:async()=>{calls++;ctx.p79ScheduleAttendanceLastAttemptAt=now;return true},
    setTimeout:(fn,delay)=>{timers.set(++seq,{fn,delay});return seq},
    clearTimeout:id=>timers.delete(id)
  });
  vm.runInContext(section('    function scheduleNextAttendanceStatePoll(', '    function showScheduleNotice('),ctx);
  async function tick(){assert.equal(timers.size,1);const [id,t]=timers.entries().next().value;timers.delete(id);now+=t.delay;await t.fn();}
  ctx.startScheduleAttendanceStateAutoSync();listeners.focus();listeners.visibilitychange();
  await tick();assert.equal(calls,1,'focus and visibility coalesce');
  visible='hidden';await tick();assert.equal(calls,1,'hidden page skips network');
  visible='visible';live=false;listeners.visibilitychange();await tick();assert.equal(calls,1,'historical month skips live query');
  live=true;ctx.p79ScheduleAttendanceRetryAt=now+30000;listeners.focus();
  assert.ok(timers.values().next().value.delay>=30000,'resume respects backoff');
  await tick();assert.equal(calls,2);
}
(async()=>{
  await roster();evidence();await poll();
  assert.doesNotMatch(section('    async function refreshScheduleAttendanceState(', '    function scheduleNextAttendanceStatePoll('),/renderRoleScheduleView\s*\(/);
  assert.match(html,/if\(forceFullRead\)p79ScheduleRestClient\(\)\.refresh\(requestMonth\)/);
  assert.match(html,/else p79ScheduleRestClient\(\)\.refreshIfStale\(requestMonth\)/);
  console.log('Schedule responsive sync: syntax, cancelled month, passive backoff, manual read, hidden tabs, event coalescing and live-only rendering passed');
})().catch(e=>{console.error(e);process.exitCode=1});
