'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const month='2026-12',today=month+'-24',day=n=>month+'-'+String(n).padStart(2,'0');
const now=Date.parse(today+'T09:20:00+08:00');
class Clock extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
const people=Array.from({length:32},(_,i)=>({empId:'E'+i,name:'Worker '+i,dept:'D'+i%3,jobTitle:'J'+i%4,weeklyCycleStart:day(1)}));
const rules=['休','國'].flatMap(c=>[['08','16'],['16','24'],['24','08']].map(([s,e])=>[c,c+s+'-'+e,8,8,'','',s,e,'full']));
const rows=people.map((emp,i)=>{const schedule=Object.fromEntries(Array.from({length:31},(_,j)=>[day(j+1),j>=23?(['中','晚','早'][i%3]):'早']));schedule.__meta={};for(const d of [1,2,3,4])schedule[day(d)]='例';for(const d of [5,6,7,8])schedule[day(d)]='休';return {empId:emp.empId,schedule};});
const slots=[...Array.from({length:4},(_,i)=>({category:'例',sourceDate:day(i+1)})),...Array.from({length:4},(_,i)=>({category:'休',sourceDate:day(i+5)})),{category:'國',sourceDate:day(25)}];
const window={P79RestAttendance:{state:(snap,emp,d)=>d<today?(Number(d.slice(-2))<=8?'rest':'worked'):'open',isLeaveDay:(snap,emp,d)=>snap.leaveDates?.includes(emp+'|'+d),verifiedNoWork:()=>false,period:(d,r)=>({known:true,start:Date.parse(d+'T00:00:00+08:00')+({早:8,中:16,晚:24}[r[d]]||8)*3600000,end:Date.parse(d+'T00:00:00+08:00')+({早:16,中:24,晚:32}[r[d]]||16)*3600000})},P79Overtime:{inferRule:()=>null,ruleAttendanceIssue:()=>''},p79RestQuota:()=>({days:31,slots}),p79MonthlyRestContext:{employmentStart:()=>null},p79AllocateRestMonth:(r)=>({meta:Object.fromEntries(Object.entries(r).filter(([d,v])=>['例','休','國'].includes(v)).map(([d,v])=>[d,{restCategory:v}]))})};
// Reuse equivalent Intl formatters in this deterministic VM. Creating thousands
// of identical ICU formatters measures harness overhead, not the 32-person logic.
const formatters=new Map();
const fixtureIntl={DateTimeFormat:function(locale,options){const key=JSON.stringify([locale,options]);if(!formatters.has(key))formatters.set(key,new Intl.DateTimeFormat(locale,options));return formatters.get(key);}};
const ctx={window,Date:Clock,Intl:fixtureIntl,crypto:{randomUUID},console};vm.createContext(ctx);vm.runInContext(fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8'),ctx);
const api=window.P79MonthlyRest;
const snapshot={schedules:rows,pairs:[],leaveDates:[],leaveCoverAssignments:[],attendanceEvidence:{month,complete:true,absenceAuditReady:true},requiresVerifiedAbsence:true,saveContext:{ready:true,cloud:{revision:'r1'}}};
const model=()=>api.plan(snapshot,people,month,rules,{cutoff:day(20)});
const before=JSON.stringify(snapshot);
let result=model();
assert.equal(result.plannedRows.length,32);assert(result.plannedRows.every(r=>r.date===today&&r.category==='國'&&r.planned===true&&r.rule[2]===8));assert.equal(result.rows.length,0);assert.equal(JSON.stringify(snapshot),before);
assert.equal(result.balances[0].remaining.國,1,'preplan is not saved until cloud acknowledgement');
const emp=people[0],r=rows[0].schedule,rule=rules.find(x=>x[1]==='國16-24');
assert.equal(api.manualRestPlanIssue(snapshot,emp,month,today,rule,today,day(20)),'');
assert.equal(api.monthlyQuotaWriteIssue(snapshot,emp,month,'國',today,'new'),'');
snapshot.leaveDates=[emp.empId+'|'+today];result=model();assert(!result.plannedRows.some(x=>x.empId===emp.empId&&x.date===today));snapshot.leaveDates=[];
r.__meta[today]={overtimeReport:{id:'prior',planned:true,category:'國',code:'國16-24'}};result=model();assert(!result.plannedRows.some(x=>x.empId===emp.empId));delete r.__meta[today];
window.P79RestAttendance.state=(snap,emp,d)=>d===today?'rest':d<today?(Number(d.slice(-2))<=8?'rest':'worked'):'open';result=model();assert(!result.plannedRows.some(x=>x.date===today));assert.equal(result.rows.length,0);
const reconciliation=require('../assets/port79-planned-rest-reconciliation.js');
const date=day(24),proof={complete:true,days:{[emp.empId+'|'+date]:{state:'rest',shiftEnd:Date.parse(day(25)+'T08:00:00+08:00')}}};
const saved={empId:emp.empId,schedule:{[date]:'晚',__meta:{[date]:{reportOriginalShift:'晚',restCategory:'國',restQuotaOvertime:true,restAllocationSource:'manual',overtimeReport:{id:'P',planned:true,category:'國',note:'每月未休假加班預排（正式配休）'}}}}};
let cancelled=reconciliation.plan({rows:[saved],date,today:day(25),evidence:proof,confirmed:true,now:day(25)+'T12:00:00+08:00'});assert.equal(cancelled.cancelled,1);assert.equal(cancelled.rows[0].schedule[date],'國');assert.equal(cancelled.rows[0].schedule.__meta[date].plannedRestResolution.reportId,'P');
proof.days[emp.empId+'|'+date].state='missing';assert.equal(reconciliation.plan({rows:[saved],date,today:day(25),evidence:proof,confirmed:true,now:day(25)+'T12:00:00+08:00'}).cancelled,0);
console.log('PASS: 32 national holiday preplans across roles, no prior punches required, original date, no formal filing, no duplicate or leave overlap, expired shift blocked, audited no-show cancellation, single punch protected');
