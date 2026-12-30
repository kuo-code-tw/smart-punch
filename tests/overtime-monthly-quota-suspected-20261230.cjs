'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const c={console,Intl,Date};c.window=c;vm.createContext(c);
for(const f of ['port79-rest-allocation','port79-rest-attendance','port79-overtime-reason','port79-monthly-rest-overtime'])vm.runInContext(fs.readFileSync('assets/'+f+'.js','utf8'),c);
c.p79MonthlyRestContext={employmentStart:()=>''};
const month='2026-12',date=n=>month+'-'+String(n).padStart(2,'0'),emp={empId:'F1',name:'Fixture'};
const fixture=()=>{
 const roster={...Object.fromEntries(Array.from({length:31},(_,i)=>[date(i+1),'早'])),__meta:{}};
 const evidence={complete:true,month,absenceAuditReady:true,days:Object.fromEntries(Array.from({length:31},(_,i)=>['F1|'+date(i+1),{state:'worked'}]))};
 const snapshot={attendanceEvidence:evidence,leaveCoverAssignments:[],leaveDates:[],schedules:[{empId:'F1',schedule:roster}]};
 const report=(d,id,category='國',extra={})=>({id,category,code:category+'08-16',declaredHours:8,planned:false,workDate:date(d),...extra});
 const put=(d,id,category='國',extra={})=>roster.__meta[date(d)]={overtimeReport:report(d,id,category,extra)};
 const audit=()=>c.P79MonthlyRest.monthlyRestReportSuspicions(emp,roster,month,snapshot,'');
 return {roster,evidence,snapshot,report,put,audit};
};
assert.equal(c.p79RestQuota(month).counts.國,1);
{
 const x=fixture();x.put(26,'A');x.put(28,'B','國',{code:'國24-08',overtimeDate:date(29)});
 const before=JSON.stringify(x.roster),r=x.audit();assert.equal(r.issues.size,2);assert.match(r.issues.get(date(28)+'|B'),/國定假日.*2／1.*超額 1 天/);
 assert.equal(JSON.stringify(x.roster),before);assert.equal(r.ready,true);
 x.roster.__meta[date(28)].overtimeRevocations=[{confirmed:true,reportId:'B'}];assert.equal(x.audit().issues.size,0);
}
{
 const x=fixture();x.put(26,'A');x.roster[date(25)]='國';x.evidence.days['F1|'+date(25)].state='rest';
 assert.match(x.audit().issues.get(date(26)+'|A'),/國定假日.*2／1/);
}
{
 const x=fixture();x.put(26,'A');x.put(28,'B','國',{planned:true});
 assert.equal(x.audit().issues.size,1,'reservation occupies quota but itself is not a formal report');
}
{
 const x=fixture();x.put(26,'A');x.roster.__meta[date(26)].overtimeReports=[x.report(26,'SECOND')];
 assert.equal(x.audit().issues.size,0,'multiple IDs on same work date do not create extra days');
 x.put(28,'EXT','延');x.roster.__meta[date(28)].overtimeReports=[x.report(28,'B')];
 assert.equal(x.audit().issues.size,3,'all three exact IDs on two distinct workdays are included');assert.equal(x.audit().categoryDays.國,2);
}
{
 const x=fixture();x.put(26,'A');x.put(28,'C','國',{leaveId:'L',forEmpId:'F2'});
 x.snapshot.leaveCoverAssignments=[{leaveId:'L',leaveEmpId:'F2',workerIds:['F1'],startDate:date(28),endDate:date(28)}];
 x.put(29,'T','國',{code:'颱08-16'});x.put(30,'E','國',{code:'選08-16'});
 assert.equal(x.audit().issues.size,0,'pure leave cover, typhoon and election do not consume own quota');
 x.put(28,'C','國',{revoked:true});assert.equal(x.audit().issues.size,0);
}
{
 const x=fixture();x.put(26,'A');x.put(28,'B');x.evidence.complete=false;assert.equal(x.audit().issues.size,0);assert.equal(x.audit().ready,false);
 x.evidence.complete=true;x.evidence.absenceAuditReady=false;assert.equal(x.audit().ready,false);assert.equal(x.audit().issues.size,2,'definite formal excess remains visible pending absence audit');
}
{
 const x=fixture();x.put(28,'A');for(const n of [1,2,3,4,5,6,7,8,9]){x.roster[date(n)]='休';x.evidence.days['F1|'+date(n)].state='rest';}
 const r=x.audit();assert(r.rawTotalExcess>0);assert(r.issues.has(date(28)+'|A'),'surplus roster rest cannot silently hide total over-allocation');
 assert.match(r.issues.get(date(28)+'|A'),/超額/);
}
// Own-rest leave cover must be excluded from the *calculation*, not merely
// hidden from results. Ordinary balance (write guard) remains unchanged.
{
 const x=fixture();
 for(const n of [1,2,3,4,5,6,7,8]){x.roster[date(n)]='休';x.evidence.days['F1|'+date(n)].state='rest';}
 x.put(26,'OWN','國');x.put(28,'COVER','休',{leaveId:'L',forEmpId:'F2'});
 x.roster[date(28)]='休08-16';Object.assign(x.roster.__meta[date(28)],{restCategory:'休',reportOriginalShift:'休',restQuotaOvertime:true});
 const before=JSON.stringify(x.roster),r=x.audit();
 assert.equal(r.rawTotalExcess,0);assert.equal(r.issues.size,0);
 assert.equal(JSON.stringify(x.roster),before);
 x.put(30,'OWN2','國');const excess=x.audit();
 assert(excess.issues.has(date(26)+'|OWN'));assert(excess.issues.has(date(30)+'|OWN2'));
 assert(!excess.issues.has(date(28)+'|COVER'));assert.equal(excess.rawTotalExcess,1);
}
{
 const x=fixture();x.put(26,'OWN','國');x.put(28,'COVER','國',{leaveHandoffId:'H'});
 Object.assign(x.roster.__meta[date(28)],{restCategory:'國',forEmpId:'F2',reportOriginalShift:'國',restQuotaOvertime:true});
 x.roster.__meta[date(28)].overtimeReports=[x.report(28,'ORDINARY')];
 const r=x.audit();assert.equal(r.categoryDays.國,2);
 assert(r.issues.has(date(28)+'|ORDINARY'));assert(!r.issues.has(date(28)+'|COVER'));
 x.roster.__meta[date(28)].overtimeReports=[];assert.equal(x.audit().issues.size,0);
}
{
 const x=fixture();x.put(26,'OWN','國');x.put(28,'OWN2','國',{mixedLeaveCoverWork:[{leaveId:'L'}],leaveId:'L'});
 Object.assign(x.roster.__meta[date(28)],{restCategory:'國',reportOriginalShift:'國',restQuotaOvertime:true});
 assert.equal(x.audit().issues.size,2,'a combined claim is not a pure cover exemption');
}
{
 const x=fixture();x.put(26,'OWN','國');x.put(28,'COVER','國',{overtimeStart:8,overtimeEnd:16});
 Object.assign(x.roster.__meta[date(28)],{restCategory:'國',restQuotaOvertime:true,reportOriginalShift:'國'});
 x.snapshot.leaveCoverAssignments=[{leaveId:'L',leaveEmpId:'F2',workerIds:['F1'],mode:'one',startDate:date(28),endDate:date(28)}];
 x.snapshot.schedules.push({empId:'F2',schedule:{[date(28)]:'早'}});
 assert.equal(x.audit().issues.size,0,'exact legacy assignment also excluded');
 x.snapshot.leaveCoverAssignments=[];assert.equal(x.audit().issues.size,2,'without a formal link, ordinary report still counts');
}
const html=fs.readFileSync('work-hours/index.html','utf8');
assert(html.includes('p79OvertimeMonthlySuspectAudit(workMonth,state,rosters,suspectPeople'));
assert(html.includes('claims?.get(workDate'));
assert(html.includes('row.p79SuspectedQuotaLabel'));
assert(html.indexOf('row.p79SuspectedQuotaReason=')<html.indexOf('const filingSelection=p79MainBulkReportSelection(scopedRows'));
console.log('PASS monthly 例休國 excess, formal ID matching, secondary and cross-day claims, exclusions, reservation, missing proof, no writes and pre-filter audit');
