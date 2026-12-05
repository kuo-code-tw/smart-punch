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
async function snapshots(){
  const digest='a'.repeat(64);
  let data={ok:true,month:'2026-12',scheduleBaseDigest:digest,employees:[{empId:'A'}],schedules:[{empId:'A',month:'2026-12',schedule:{'2026-12-06':'早'}}],leaveRecords:[]};
  let applied=0,verified=0,full=0;
  const ctx=vm.createContext({
    Date,AbortController,setTimeout:()=>1,clearTimeout:()=>{},console,
    GAS_URL:'https://example.invalid/',isGasUrlConfigured:()=>true,
    currentScheduleMonthKey:()=> '2026-12',currentPort79SsoToken:()=> 'token',scheduleTaipeiTodayKey:()=> '2026-12-06',
    p79SchedulePreviewEpoch:1,p79ScheduleLocalMutationVersion:0,p79ScheduleCloudReadController:null,
    port79ScheduleDirty:false,scheduleSaveTimer:null,personnelSaveTimer:null,port79ScheduleWriteInFlight:null,p79ScheduleProtectLocalUntil:0,
    p79ScheduleLastAppliedSnapshot:null,p79ScheduleBaseDigest:digest,p79ScheduleGroupHistoryUnverifiedMonth:'',
    p79ScheduleSourceState:{kind:'live',month:'2026-12',error:''},
    p79ScheduleHasOfficialData:()=>true,p79ApplySchedulePayload:()=>applied++,
    p79ConfirmScheduleSource:()=>{},p79RefreshScheduleRoleHistory:()=>{},applyScheduleAccessUi:()=>{},
    p79RenderScheduleDataSource:()=>{},p79ScheduleRestClient:()=>({refreshIfStale:()=>verified++,refresh:()=>full++}),
    saveAllDataToLocalStorage:()=>{},cloudLoaded:false,
    window:{Port79DataCache:{viewerKey:()=> 'viewer',readScheduleMonthDelta:async()=>data}},
    fetch:async()=>({ok:true,json:async()=>data})
  });
  vm.runInContext(section('    function p79ScheduleSnapshotSignature(', '    let p79ScheduleCloudReadController')+section('    async function loadCloudData(', '    function p79CreateScheduleSaveRequestId('),ctx);
  async function read(force=false){const result={allowUnchanged:true,unchanged:false};assert.equal(await ctx.loadCloudData(false,force,result),true);return result.unchanged}
  assert.equal(await read(),false);assert.equal(applied,1);
  assert.equal(await read(),true);assert.equal(applied,1);
  data={...data,leaveRecords:[{empId:'A',status:'已核准'}]};
  assert.equal(await read(),false);assert.equal(applied,2,'approved leave invalidates identical roster digest');
  ctx.p79ScheduleLocalMutationVersion++;
  assert.equal(await read(),false);assert.equal(applied,3,'local edits invalidate previous applied snapshot');
  assert.equal(await read(true),false);assert.equal(applied,4,'manual read must not skip full apply');
  assert.equal(full,1);assert.equal(verified,4);
}
async function pendingEvidence(){
  let reads=0,leave=[],rejects=[],active=true;
  const context=vm.createContext({window:{},console});
  vm.runInContext(fs.readFileSync('assets/port79-schedule-rest-evidence.js','utf8'),context);
  const client=context.window.P79ScheduleRestEvidence.create({
    now:()=>Date.parse('2026-12-06T00:00:00+08:00'),token:()=> 'A',employees:()=>[],schedules:()=>[],
    leaveDates:()=>leave,isCurrentMonth:()=>active,
    read:()=>{reads++;return new Promise((_resolve,reject)=>rejects.push(reject))}
  });
  const p=client.refresh('2026-12'),q=client.refreshIfStale('2026-12'),q2=client.refreshIfStale('2026-12');
  await Promise.resolve();assert.equal(reads,2);
  rejects.splice(0).forEach(reject=>reject(Error('temporary')));
  await Promise.all([p,q,q2]);
  assert.equal(reads,2,'failed shared read must not start a retry storm');
  leave=['A|2026-12-06'];
  const next=client.refreshIfStale('2026-12');
  assert.equal(client.status('2026-12').leaveSignature,JSON.stringify(leave));
  const waiting=client.refreshIfStale('2026-12');active=false;
  await Promise.resolve();assert.equal(reads,4);
  rejects.splice(0).forEach(reject=>reject(Error('temporary')));
  await Promise.all([next,waiting]);assert.equal(reads,4);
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
  await roster();await snapshots();await pendingEvidence();evidence();await poll();
  assert.doesNotMatch(section('    async function refreshScheduleAttendanceState(', '    function scheduleNextAttendanceStatePoll('),/renderRoleScheduleView\s*\(/);
  assert.match(html,/if\(forceFullRead\)p79ScheduleRestClient\(\)\.refresh\(requestMonth\)/);
  assert.match(html,/else p79ScheduleRestClient\(\)\.refreshIfStale\(requestMonth\)/);
  console.log('Schedule responsive sync: syntax, cancelled month, passive backoff, manual read, hidden tabs, event coalescing and live-only rendering passed');
})().catch(e=>{console.error(e);process.exitCode=1});

// The cloud payload is replaced atomically. Repeated cell reads reuse the same immutable input.
{
  let normalized=0;
  const employeeCount=250;
  const leaves=Array.from({length:employeeCount},(_,i)=>({
    empId:'T'+i,name:'同行',status:'已核准',startTime:'2026-11-29',endTime:'2026-12-03'
  }));
  const cover={leaveEmpId:'T0',workerIds:[' t1 ','T1'],startDate:'2026-12-01',endDate:'2026-12-03'};
  const ctx=vm.createContext({
    leaveRecords:leaves,leaveCoverAssignments:[cover],
    normalizeScheduleDate:value=>{normalized++;return String(value).slice(0,10);}
  });
  vm.runInContext(section('    let p79ApprovedLeaveSource;', '    function scheduleLeaveTypeText(')+
    section('    let p79CoverIndexSource;', '    function p79CoverageShift('),ctx);
  for(let i=0;i<employeeCount;i++){
    const result=ctx.approvedLeaveForEmployee('T'+i,'2026-12-02','同行');
    assert.equal(result.empId,'T'+i);
  }
  assert.equal(normalized,employeeCount*2,'one date normalization pair per leave, not per cell');
  assert.equal(ctx.approvedLeaveForEmployee('NOT-ON-LEAVE','2026-12-02','同行'),null);
  assert.equal(ctx.p79LeaveCoverOnDay('T1','2026-12-02').length,1);
  assert.equal(ctx.p79LeaveCoverOnDay('T1','2026-12-04').length,0);
  assert.equal(ctx.p79LeaveCoverOnDay('T0','2026-12-02')[0].kind,'leave');
  ctx.leaveRecords=[{...leaves[0],status:'已取消'}];
  ctx.leaveCoverAssignments=[];
  assert.equal(ctx.approvedLeaveForEmployee('T0','2026-12-02','同行'),null);
  assert.equal(ctx.p79LeaveCoverOnDay('T1','2026-12-02').length,0);
  console.log('PASS 250 staff: cross-month approved leave and cover indexes, exact identity, no duplicate covers, snapshot replacement');
}
