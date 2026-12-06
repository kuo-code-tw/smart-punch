'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const home=fs.readFileSync('attendance/index.html','utf8'),core=fs.readFileSync('assets/port79-attendance-core.js','utf8');
const start=home.indexOf('  // Full-month reads must yield to mutations.');
const end=home.indexOf('  async function fetchBoundaryMonth(',start);
assert(start>0&&end>start);
const syncStart=home.indexOf('  async function syncMonth(month, options={}){',end);
const syncEnd=home.indexOf('  async function startup(',syncStart);
assert(syncStart>0&&syncEnd>syncStart);
function harness(){
 const state={month:'2026-12',token:'T',writing:false,calls:[],responses:{},timers:new Map(),id:0,applied:0,notices:[],deleted:[],visible:'visible'};
 const V2={busy:new Map(),lastSyncAt:new Map(),readRetry:null,lastSourceCounts:{}};
 const rows=[{id:'KEEP',month:'2026-12',timeStr:'2026/12/01 08:00'}];
 const ctx={V2,records:rows,lastAttendanceCloudRevision:'',selectedMonth:()=>state.month,authToken:()=>state.token,
  validMonth:m=>/^\d{4}-\d{2}$/.test(m),navigator:{onLine:true},document:{get visibilityState(){return state.visible}},
  window:{p79V5GetStatus:()=>({writing:state.writing})},console:{debug(){},warn(){},info(){}},
  setTimeout:(fn,ms)=>{const id=++state.id;state.timers.set(id,{fn,ms});return id},clearTimeout:id=>state.timers.delete(id),
  readApi:async(action,params,label,timeout)=>{state.calls.push({action,timeout});const data=state.responses[action];if(data instanceof Error)throw data;return data||{ok:true,records:[]}},
  normRows:r=>(r||[]).filter(x=>!state.deleted.includes(x.id)),attendanceRecordMonthKey:r=>r.month,
  losslessMerge:groups=>[...new Map(groups.flat().map(r=>[r.id,r])).values()],normalizeImportedAttendanceTime:r=>r,
  getAttendanceRecordType:r=>r.status||'OTHER',getAttendanceDateKey:r=>String(r||'').slice(0,10),
  applyMonth:(m,r)=>{state.applied++;V2.lastSourceCounts.totalMonth=r.length;rows.splice(0,rows.length,...r)},
  setCloudSyncStatus:(...x)=>state.notices.push(x),showToast:(...x)=>state.notices.push(x)
 };
 const api=new Function('ctx','with(ctx){'+home.slice(start,end)+home.slice(syncStart,syncEnd)+';return {syncMonth,fetchCurrentMonthSources,p79ScheduleMonthReadRetry};}')(ctx);
 return {state,V2,api,rows,delay:()=>[...state.timers.values()].map(x=>x.ms)};
}
async function run(){
 const opts={boundary:false,showMessage:true};
 let x=harness();x.state.writing=true;assert.equal(await x.api.syncMonth('2026-12',opts),false);assert.equal(x.state.calls.length,0);assert.deepEqual(x.delay(),[30000]);
 x=harness();for(const a of ['getAttendanceMonthRaw','getAttendanceMainDirect','getAttendanceMonthData','getAttendanceCoreData'])x.state.responses[a]=Error('timeout');
 assert.equal(await x.api.syncMonth('2026-12',opts),false);assert.equal(x.state.applied,0);assert.equal(x.rows[0].id,'KEEP');assert.deepEqual(x.delay(),[30000]);assert.equal(x.state.calls.length,4);assert(x.state.calls.every(c=>c.timeout===30000));
 assert(x.state.notices.some(n=>String(n[0]).includes('非刪除或寫入結果')));
 x.state.responses.getAttendanceMonthRaw={ok:true,records:[{id:'KEEP',month:'2026-12',timeStr:'valid'},{id:'DELETED',month:'2026-12',timeStr:'valid'}]};
 x.state.responses.getAttendanceMainDirect={ok:true,records:[]};x.state.deleted=['DELETED'];
 assert.equal(await x.api.syncMonth('2026-12',{boundary:false,readRetryAttempt:1}),true);
 assert.deepEqual(x.rows.map(r=>r.id),['KEEP'],'confirmed deleted record cannot return from a stale snapshot');assert.deepEqual(x.delay(),[]);
 x=harness();assert.equal(x.api.p79ScheduleMonthReadRetry('2026-12',{readRetryAttempt:2}),false);assert.deepEqual(x.delay(),[]);
 x.api.p79ScheduleMonthReadRetry('2026-12',opts);const timer=[...x.state.timers.values()][0];x.state.token='OTHER';timer.fn();assert.equal(x.state.calls.length,0,'retry cannot cross login sessions');
 x=harness();x.api.p79ScheduleMonthReadRetry('2026-12',opts);const timer2=[...x.state.timers.values()][0];x.state.month='2026-11';timer2.fn();assert.equal(x.state.calls.length,0,'retry cannot cross selected month');
 x=harness();assert.equal(await x.api.syncMonth('2026-12',opts),true);assert.equal(x.state.applied,0,'empty snapshot does not clear existing local data');
 assert(core.includes('p79AttendanceForceRepair({showMessage:false,boundary:false})'),'background reset must not trigger a manual failure toast or boundary fanout');
 assert(home.includes('if(ok)try{flushCloudOutbox(false);'),'failed read must not force the write queue');
 console.log('PASS attendance read-only retry, write priority, timeouts, deletion protection, scope and quiet reset');
}
run().catch(e=>{console.error(e);process.exitCode=1});
