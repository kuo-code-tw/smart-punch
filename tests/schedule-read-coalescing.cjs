'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('backend/schedule-read-coalescing.gs','utf8');
const month='2026-12';
let rosterReads=0, scopeReads=0, writes=0, releases=0, leaveSheetOpens=0;
let held=false, waitCanAcquire=true, fillWhileWaiting=null, changeDuringRead=false;
let revision=['S1','L1','E1'];
let now=1000;const waits=[];
const cache=new Map();
const row={empId:'EMP01',schedule:{'2026-12-06':'早'}};
const scope={
 Date:{now:()=>now},normalizeScheduleMonth_:x=>x, scheduleCurrentMonthKey_:()=>month, normalizeText_:x=>x,
 getScheduleSyncRevision_:()=>revision[0],getLeaveSyncRevision_:()=>revision[1],getEmployeeAuthRevision_:()=>revision[2],
 p79FastCacheGetJson_:key=>cache.get(key),p79FastCachePutJson_:(key,value)=>{writes++;cache.set(key,value);},
 LockService:{getScriptLock:()=>({
  tryLock:ms=>{waits.push(ms);fillWhileWaiting?.();if(!waitCanAcquire){now+=ms;return false;}held=true;return true;},
  releaseLock:()=>{assert(held);held=false;releases++;}
 })},
 SHEET_LEAVE:'leave',LEAVE_HEADERS:[],getSpreadsheet_:()=>({}),
 getSheetFast_:()=>{leaveSheetOpens++;return {};},p79GetEmployeeMasterCached_:()=>[{empId:'EMP01',password:'synthetic'}],
 normalizeEmpId_:id=>id,normalizeEmployeePayload_:emp=>({...emp}),
 readLeaveRecords_:()=>[],getScheduleGroups_:()=>[],p79ReadLeaveCoverAssignments_:()=>[],
 p79LinkedCancellationViewsV102_:()=>[],
 readScheduleMonthOnly_:()=>{assert(held);rosterReads++;if(changeDuringRead)revision[1]='L2';return [row];},
 jsonOutput:x=>x,
 p79FilterScheduleSnapshot_:(_,session,x)=>{assert(!held,'authorization filtering must not hold the shared read lock');scopeReads++;return {...x,schedules:session.id==='EMP01'?x.schedules:[]};}
};
vm.createContext(scope);
vm.runInContext(source,scope);
const request=(id='EMP01',knownRevision='')=>scope.getScheduleDataSecure_({}, {month,scopeSession:{id},knownRevision});
assert.equal(request().cached,false);
assert.equal(rosterReads,1);
const existing=cache.get('SCHEDULE_MONTH_V4_2026-12_S1_L1_E1');
for(let n=0;n<50;n++){
 cache.delete('SCHEDULE_MONTH_V4_2026-12_S1_L1_E1');
 fillWhileWaiting=()=>cache.set('SCHEDULE_MONTH_V4_2026-12_S1_L1_E1',existing);
 const response=request(n%2?'EMP02':'EMP01');
 assert.equal(response.cached,true);
 assert.equal(response.schedules.length,n%2?0:1);
}
assert.equal(rosterReads,1,'50 queued cache misses must reuse the previous locked read');
assert.equal(releases,51);
assert.equal(scopeReads,51);
assert.equal(request('EMP01','S1:L1:E1:2026-12').notModified,true);
fillWhileWaiting=null;cache.clear();waitCanAcquire=false;
assert.equal(request().lockWaitMs,8000);
assert.deepEqual(waits.slice(-2),[250,7750]);
fillWhileWaiting=()=>cache.set('SCHEDULE_MONTH_V4_2026-12_S1_L1_E1',existing);
const warm=request('EMP02');
assert.equal(warm.schedules.length,0,'warm cache still applies requesting account scope');
assert.equal(warm.lockWaitMs,250);
assert.equal(waits.at(-1),250);
assert.equal(rosterReads,1);
assert(!held);
fillWhileWaiting=null;cache.clear();
cache.set('SCHEDULE_LEAVES_V2_L1',[]);
waitCanAcquire=true;
assert.equal(request().ok,true);
assert.equal(leaveSheetOpens,1,'a cold roster with a warm leave cache never opens the leave sheet');
cache.clear();
waitCanAcquire=true;changeDuringRead=true;
const writesBefore=writes;
assert.equal(request().retryable,true);
assert.equal(writes,writesBefore+1,'only the independently keyed leave read may enter cache');
assert(!cache.has('SCHEDULE_MONTH_V4_2026-12_S1_L1_E1'));
assert(!held);
console.log('PASS: 50 simulated waiting requests add zero roster scans, scope filtering, busy lock, revision change and lock release');
