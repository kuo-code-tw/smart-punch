'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('assets/port79-overtime-report.js','utf8');
const context={window:null,Date,Intl,Map,Set,console};context.window=context;vm.createContext(context);
for(const f of ['attendance/v6-engine.js','assets/port79-rest-attendance.js','assets/port79-special-overtime.js','assets/port79-overtime-report.js'])vm.runInContext(fs.readFileSync(f,'utf8'),context);
const api=context.P79Overtime,date='2026-12-30',next='2026-12-31',emp='W',type='平日延時加班';
const mk=(id,day,time,status,empId=emp)=>({id,empId,timeStr:day+' '+time+':00',status});
const rules=[
 ['延','延16-20',4,6.02,'08','16','16','20','after',type],
 ['延','延24-04',4,6.02,'16','24','24','04','after',type],
 ['延','延08-12',4,6.02,'24','08','08','12','after',type],
 ['延','延20-24',4,6.02,'24','08','20','24','before',type]
],pick=(begin,end,shift='晚',day=date,endDay=date,rows=rules,overrides={})=>{
 const prefill={date,workDate:date,empId:emp,leaveHandoffId:'L',roster:{[date]:shift},
  leaveHandoffPunchContext:{ok:true,revision:'R',date,empId:emp,records:[mk('I',day,begin,'IN'),mk('O',endDay,end,'OUT')]},...overrides};
 const old=JSON.stringify(prefill);const result=api.leaveHandoffActualPeriod(prefill,emp,date,rows,type);
 assert.equal(JSON.stringify(prefill),old);return result;
};
for(const [start,end,day,endDay,otStart,otEnd] of [
 ['07:35','19:48',date,date,'16','20'],
 ['15:35','03:48',date,next,'24','04'],
 ['23:35','11:48',date,next,'08','12'],
 ['19:35','07:48',date,next,'20','24']
]){
 const match=pick(start,end,'晚',day,endDay);
 assert(match,start+' should auto-select despite stale roster');
 assert.equal(Number(match.row[6]),Number(otStart));assert.equal(Number(match.row[7]),Number(otEnd));
}
assert.equal(pick('07:35','19:44'),null,'rounding cutoff');
assert.equal(pick('07:35','15:48'),null,'ordinary 8h not extension');
assert.equal(pick('07:35','19:48','晚',date,date,[]),null,'disabled/missing rule');
assert.equal(pick('07:35','19:48','晚',date,date,rules,{savedReport:true}),null,'never alter original report');
assert.equal(pick('07:35','19:48','晚',date,date,rules,{manualPlan:true}),null);
const scope={ok:true,revision:'R',date,empId:emp,records:[mk('I',date,'07:35','IN'),mk('O',date,'19:48','OUT')]};
const pref={date,empId:emp,workDate:date,leaveHandoffId:'L',leaveHandoffPunchContext:scope};
const choose=(p=pref,e=emp,d=date,r=rules,t=type)=>api.leaveHandoffActualPeriod(p,e,d,r,t);
assert(choose());
assert.equal(choose(pref,'X'),null);assert.equal(choose(pref,emp,next),null);
for(const bad of [{...scope,empId:'X'},{...scope,date:next},{...scope,revision:''},{...scope,records:scope.records.slice(0,1)},{...scope,records:scope.records.map(r=>({...r,empId:'X'}))}])assert.equal(choose({...pref,leaveHandoffPunchContext:bad}),null);
const original=choose().row;
const alternative=[...original];alternative[1]='延08-20';alternative[3]='7';
assert.equal(choose(pref,emp,date,[original,alternative]),null,'do not guess between two active conversions');
const leave=fs.readFileSync('leave/index.html','utf8');
assert(leave.includes('leaveHandoffPunchContext={ok:data.ok,empId:data.empId,date:data.date,revision:data.revision,records:data.records}'));
assert(leave.includes('roster:ownSchedule,leaveHandoffPunchContext'));
assert(source.includes('autoSelectLeaveHandoffPeriod();\n   if(compactLeaveReview)'));
assert(source.includes('else if(!prefill.leaveHandoffPunchContext||!autoSelectLeaveHandoffPeriod())'));
assert(source.includes('if(!prefill.leaveHandoffPunchContext||editingOriginal||manuallySelectedPeriod)return false'));
for(const m of leave.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g))if(!/\bsrc=|application\/json|importmap/.test(m[1]))new vm.Script(m[2]);
console.log('PASS scoped leave handoff actual periods, early/middle/overnight, stale roster, active rules, cutoff, ambiguity and protected original records');
