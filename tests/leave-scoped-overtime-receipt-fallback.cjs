'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('leave/index.html','utf8');
const a=html.indexOf('function p79LeaveReportDates('),b=html.indexOf('function p79ApplyCompletion(',a);
const ctx={Date,Map,Set};vm.createContext(ctx);vm.runInContext(html.slice(a,b),ctx);
const day='2026-12-12',next='2026-12-13',entry={date:day,empId:'W',forEmpId:'P'};
const report={id:'R',leaveId:'L',coverDate:day,workDate:next,overtimeDate:day,planned:false,code:'延04-16'};
const data=d=>({ok:true,empId:'W',date:d,revision:'1:2:3:2026-12',report:d===next?report:null,schedules:[{empId:'W',schedule:{__meta:{[d]:d===next?{overtimeReport:report,forEmpId:'P'}:{}}}}]});
(async()=>{
const read=fn=>ctx.p79ReadScopedLeaveOvertime('L',entry,fn);
assert.equal((await read(async d=>data(d))).state,'reported');
assert.equal((await read(async d=>({...data(d),empId:'OTHER'}))).state,'unverified');
assert.equal((await read(async d=>({...data(d),revision:d===next?'9:2:3:2026-12':'1:2:3:2026-12'}))).state,'unverified');
// A transient revision mismatch restarts all three candidate dates.
let calls=[];
const recovered=await read(async d=>{
 calls.push(d);
 const revision=calls.length<3?'1:2:3:2026-12':'9:2:3:2026-12';
 return {...data(d),revision};
});
assert.equal(recovered.state,'reported');assert.equal(recovered.report.id,'R');
assert.equal(calls.length,6);assert.equal(calls[0],calls[3]);
// A stale candidate must not survive into a stable second attempt.
calls=[];
const cleared=await read(async d=>{
 calls.push(d);
 const current=data(d);
 if(calls.length<=3)return {...current,revision:calls.length===3?'9:2:3:2026-12':'1:2:3:2026-12'};
 return {...current,revision:'9:2:3:2026-12',report:null,schedules:[{empId:'W',schedule:{__meta:{}}}]};
});
assert.equal(cleared.state,'pending');assert.equal(calls.length,6);
// Continuous changes remain unverified and retries are bounded.
calls=[];
const busy=await read(async d=>{calls.push(d);return {...data(d),revision:d===next?'9:2:3:2026-12':'1:2:3:2026-12'};});
assert.equal(busy.state,'unverified');assert.equal(calls.length,6);
// Authorization errors and missing records never trigger a retry.
calls=[];
const invalid=await read(async d=>{calls.push(d);return {...data(d),empId:'OTHER'};});
assert.equal(invalid.state,'unverified');assert.equal(calls.length,1);

assert.equal((await read(async()=>{throw Error('timeout')})).state,'unverified');
assert.equal((await read(async d=>({...data(d),report:null,schedules:[{empId:'W',schedule:{__meta:{}}}]}))).state,'pending');
assert.equal((await read(async d=>({...data(d),schedules:[{empId:'W',schedule:{__meta:{}}}]}))).state,'unverified');
const independent={id:'R',planned:false,actualPunchFormalEditV1:true,actualPunchFormalIndependentV1:true,workDate:day,overtimeDate:day,attendanceInId:'IN',attendanceOutId:'OUT',adjustedIndependentFrom:{reason:'actual-punch-outside-cover',leaveId:'L',forEmpId:'P',coverDate:day,overtimeDate:day}};
const independentData=d=>({...data(d),report:d===day?independent:null,schedules:[{empId:'W',schedule:{__meta:{[d]:d===day?{overtimeReport:independent}:{}}}}]});
assert.equal((await read(async d=>independentData(d))).state,'independent');
// V174 formal receipt readback: both valid reason codes must survive the
// authenticated fallback, retain the original ID, and never claim cover pay.
const legacy={...independent,adjustedIndependentFrom:{...independent.adjustedIndependentFrom,reason:'legacy-independent-reconciliation'}};
const legacyData=d=>({...independentData(d),report:d===day?legacy:null,schedules:[{empId:'W',schedule:{__meta:{[d]:d===day?{overtimeReport:legacy}:{}}}}]});
const confirmedLegacy=await read(async d=>legacyData(d));
assert.equal(confirmedLegacy.state,'independent');assert.equal(confirmedLegacy.report.id,'R');
assert.equal(confirmedLegacy.report.leaveId,undefined);
const mismatch=await read(async d=>({...legacyData(d),revision:d===next?'9:2:3:2026-12':'1:2:3:2026-12'}));
assert.equal(mismatch.state,'unverified');
assert.equal((await read(async d=>{const x=independentData(d);if(d===day)x.schedules[0].schedule.__meta[d].overtimeReport={...independent,adjustedIndependentFrom:{...independent.adjustedIndependentFrom,leaveId:'OTHER'}};return x})).state,'unverified');
console.log('PASS scoped direct overtime receipt fallback and safe negative states');
})().catch(e=>{console.error(e);process.exitCode=1});
