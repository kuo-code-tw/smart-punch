'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const month='2026-12',today=month+'-26',day=n=>month+'-'+String(n).padStart(2,'0');
const now=Date.parse(today+'T09:20:00+08:00');
class Clock extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
const people=Array.from({length:25},(_,i)=>({empId:'E'+i,name:'Worker '+i,dept:'D'+i%3,jobTitle:'J'+i%4,weeklyCycleStart:day(1)}));
const ordinary=['休','國'].flatMap(c=>[['08','16'],['16','24'],['24','08']].map(([s,e])=>[c,c+s+'-'+e,8,8,'','',s,e,'full']));
const rules=[...ordinary.filter(r=>r[0]==='國').map(r=>[...r.slice(0,1),'選'+r[1].slice(1),...r.slice(2),'選舉日加班']),...ordinary.filter(r=>r[0]==='國').map(r=>[...r.slice(0,1),'颱'+r[1].slice(1),...r.slice(2),'颱風日加班']),...ordinary];
const rows=people.map((emp,i)=>{const schedule=Object.fromEntries(Array.from({length:31},(_,j)=>[day(j+1),j>=23?(['中','晚','早'][i%3]):'早']));schedule.__meta={};for(const d of [1,2,3,4])schedule[day(d)]='例';for(const d of [5,6,7,8])schedule[day(d)]='休';return {empId:emp.empId,schedule};});
const slots=[...Array.from({length:4},(_,i)=>({category:'例',sourceDate:day(i+1)})),...Array.from({length:4},(_,i)=>({category:'休',sourceDate:day(i+5)})),{category:'國',sourceDate:day(25)}];
const window={P79RestAttendance:{state:(snap,emp,d)=>d<today?(Number(d.slice(-2))<=8?'rest':'worked'):'open',isLeaveDay:(snap,emp,d)=>snap.leaveDates?.includes(emp+'|'+d),verifiedNoWork:()=>false,period:(d,r)=>({known:true,start:Date.parse(d+'T00:00:00+08:00')+({早:8,中:16,晚:24}[r[d]]||8)*3600000,end:Date.parse(d+'T00:00:00+08:00')+({早:16,中:24,晚:32}[r[d]]||16)*3600000})},P79Overtime:{inferRule:()=>null,ruleAttendanceIssue:()=>''},p79RestQuota:()=>({days:31,slots}),p79MonthlyRestContext:{employmentStart:()=>null},p79AllocateRestMonth:(r)=>({meta:Object.fromEntries(Object.entries(r).filter(([d,v])=>['例','休','國'].includes(v)).map(([d,v])=>[d,{restCategory:v}]))})};
const ctx={window,Date:Clock,Intl,crypto:{randomUUID},console};vm.createContext(ctx);vm.runInContext(fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8'),ctx);
const api=window.P79MonthlyRest;
const snapshot={schedules:rows,pairs:[],leaveDates:[],leaveCoverAssignments:[],attendanceEvidence:{month,complete:true,absenceAuditReady:true},requiresVerifiedAbsence:true,saveContext:{ready:true,cloud:{revision:'r1'}}};
const model=()=>api.plan(snapshot,people,month,rules,{cutoff:day(20)});
const before=JSON.stringify(snapshot);
let result=model();
assert.equal(result.plannedRows.length,25);assert(result.plannedRows.every(r=>r.date===today&&r.category==='國'&&r.planned===true&&r.rule[2]===8));assert.equal(result.rows.length,0);assert.equal(JSON.stringify(snapshot),before);
assert.equal(result.balances[0].remaining.國,1,'preplan is not saved until cloud acknowledgement');

assert(result.plannedRows.every(r=>r.rule[1].startsWith('國')&&!r.rule[9]),'ordinary date must never choose special rule');
const isolated={localStorage:{getItem:()=>null},P79OfficialCalendar:{get:()=>null}};isolated.window=isolated;vm.createContext(isolated);for(const file of ['port79-special-overtime.js','port79-overtime-report.js'])vm.runInContext(fs.readFileSync('assets/'+file,'utf8'),isolated);
const report=isolated.P79Overtime,regular=ordinary.find(r=>r[1]==='國08-16'),election=rules.find(r=>r[1]==='選08-16'),typhoon=rules.find(r=>r[1]==='颱08-16');
const t=d=>Date.parse(d+'T08:00:00+08:00'),end=d=>t(d)+8*3600000;
for(const pool of [[election,typhoon,regular],[typhoon,election,regular],[regular,election,typhoon]])assert.equal(report.inferRule(t(today),end(today),today,pool,'國')[1],'國08-16');
assert(report.ruleAttendanceIssue(t(today),end(today),today,typhoon));assert(report.ruleAttendanceIssue(t(today),end(today),today,election));
assert.equal(report.ruleAttendanceIssue(t('2026-11-28'),end('2026-11-28'),'2026-11-28',election),'');
const gas=fs.readFileSync('backend/night-cover-dual-date-v108-core.gs','utf8');const gasctx={};vm.createContext(gasctx);vm.runInContext(gas,gasctx);
assert.throws(()=>gasctx.p79AssertOrdinaryRestRuleV1_({note:'每月未休假加班預排'},election),/專用規則/);assert.throws(()=>gasctx.p79AssertOrdinaryRestRuleV1_({note:'每月未休假加班預排'},typhoon),/專用規則/);assert.doesNotThrow(()=>gasctx.p79AssertOrdinaryRestRuleV1_({note:'每月未休假加班預排'},regular));
console.log('PASS 25 ordinary national preplans across units; mixed rule ordering; real election preserved; server ordinary-rule guard');

(async()=>{const values=new Map([['p79-manual-election-days-v1','["2026-12-26"]'],['p79-manual-typhoon-days-v1','["2026-12-26"]']]);const win={localStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},fetch:async()=>({ok:true,json:async()=>({ok:true,source:'cloud',schemaVersion:1,rows:[],revision:'r2'})})};win.window=win;const c={window:win,URL,AbortController,setTimeout,clearTimeout};vm.createContext(c);vm.runInContext(fs.readFileSync('assets/port79-special-overtime.js','utf8'),c);assert.equal(win.P79SpecialOvertime.kindsForDate(today).length,2);await win.P79SpecialOvertime.refreshCloudDates('https://example.test/gas','test');assert.equal(win.P79SpecialOvertime.kindsForDate(today).length,0);assert.equal(win.P79SpecialOvertime.kindsForDate('2026-11-28').length,1);console.log('PASS authoritative empty date list clears stale December markers; November preserved');})().catch(e=>{console.error(e);process.exitCode=1;});
