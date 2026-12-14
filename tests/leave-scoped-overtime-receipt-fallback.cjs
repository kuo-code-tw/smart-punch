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
assert.equal((await read(async()=>{throw Error('timeout')})).state,'unverified');
assert.equal((await read(async d=>({...data(d),report:null,schedules:[{empId:'W',schedule:{__meta:{}}}]}))).state,'pending');
assert.equal((await read(async d=>({...data(d),schedules:[{empId:'W',schedule:{__meta:{}}}]}))).state,'unverified');
console.log('PASS scoped direct overtime receipt fallback and safe negative states');
})().catch(e=>{console.error(e);process.exitCode=1});
