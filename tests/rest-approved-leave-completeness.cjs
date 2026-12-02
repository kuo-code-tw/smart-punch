'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const c={window:null,console,Date,Intl};c.window=c;vm.createContext(c);
for(const f of ['rest-allocation','rest-attendance','monthly-rest-overtime','schedule-rest-summary'])vm.runInContext(fs.readFileSync('assets/port79-'+f+'.js','utf8'),c);
const month='2026-12',days=Array.from({length:31},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
const json=v=>JSON.parse(JSON.stringify(v));
for(const role of ['AQC','ARMG','F/L','領班','組長','指揮手']){
 const emp={empId:'E1',id:'E1',name:'測試',role},leave=[days[4],days[6]],roster={...Object.fromEntries(days.map((d,i)=>[d,[1,2,8,9,15,21,22,28,29].includes(i+1)?'休':'早'])),__meta:{}};
 leave.forEach(d=>delete roster[d]);
 const before=JSON.stringify(roster),snapshot={leaveDates:leave.map(d=>'E1|'+d),attendanceEvidence:{complete:false}};
 const result=c.P79MonthlyRest.balance(emp,roster,month,snapshot,'');
 const used=Object.fromEntries(['例','休','國'].map(k=>[k,result.off[k]+result.reported[k]+result.reserved[k]]));
 assert.deepEqual(used,{例:4,休:4,國:1},role);
 assert.equal(result.ledger.filter(x=>x.kind==='leave').length,2);
 const plan=c.p79AllocateRestMonth(roster,{},month,[],'','',[],[],[],[],'',leave);
 assert.equal(plan.unresolved.length,0);
 assert(leave.every(d=>!plan.meta[d]?.restCategory));
 c.P79ScheduleRestSummary.acceptRows([{empId:'E1',schedule:roster}],month);
 const sum=c.P79ScheduleRestSummary.summary(emp,roster,roster.__meta,month,snapshot,'');
 assert.equal(sum.error,undefined);assert.deepEqual(json(sum.remaining),{例:0,休:0,國:0});
 assert.equal(JSON.stringify(roster),before);
 assert.throws(()=>c.P79MonthlyRest.balance(emp,roster,month,{leaveDates:leave.map(d=>'OTHER|'+d)},''),/班表未排完整/);
 assert.throws(()=>c.p79AllocateRestMonth(roster,{},month,leave),/未排班日期/,'generic exclusions cannot authorize missing dates');
 const missing={...roster};delete missing[days[9]];
 assert.throws(()=>c.P79MonthlyRest.balance(emp,missing,month,snapshot,''),/班表未排完整/);
}
console.log('PASS approved leave covers missing roster cells for all roles; real gaps remain blocked; shared summary and original data preserved');
