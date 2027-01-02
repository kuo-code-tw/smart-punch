'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const g={};g.window=g;g.p79MonthlyRestContext={employmentStart:()=>''};
const FakeDate=class extends Date{constructor(...x){super(...(x.length?x:['2026-11-29T18:00:00+08:00']))}};
new Function('globalThis','window',fs.readFileSync('assets/port79-rest-allocation.js','utf8')+'\nObject.assign(window,{p79RestQuota,p79AllocateRestMonth,p79RestElectionQuotaExcluded});')(g,g);
new Function('window',fs.readFileSync('assets/port79-rest-attendance.js','utf8'))(g);
new Function('window','Date',fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8'))(g,FakeDate);
const month='2026-11',who='QA',d=n=>month+'-'+String(n).padStart(2,'0');
const roster=Object.fromEntries(Array.from({length:30},(_,i)=>[d(i+1),'早']));
const off=[3,4,8,14,15,21,22,29],examples=[3,8,14,21,29];
roster.__meta={};
for(const n of off){roster[d(n)]='休';const c=examples.includes(n)?'例':'休';roster.__meta[d(n)]={manualRosterShift:c,restCategory:c,restAllocationSource:'manual'};}
roster[d(27)]='晚';roster[d(28)]='中';
roster.__meta[d(30)]={restCategory:'休',restQuotaOvertime:true,restAllocationSource:'manual',reportOriginalShift:'早',overtimeAssignedShift:'早',overtimeReport:{id:'PLAN',category:'休',code:'休08-16',planned:true,note:'每月未休假加班預排（正式配休）',overtimeStart:'08',overtimeEnd:'16'}};
const emp={empId:who,name:'QA'},schedules=[{empId:who,schedule:roster}];
const start=Date.parse(d(27)+'T23:36:00+08:00'),end=Date.parse(d(28)+'T07:46:00+08:00');
const sessions=[{empId:who,workDate:d(27),start,end}];
for(let n=1;n<=26;n++)if(!off.includes(n))sessions.push({empId:who,workDate:d(n),start:Date.parse(d(n)+'T08:00:00+08:00'),end:Date.parse(d(n)+'T16:00:00+08:00')});
const e=g.P79RestAttendance.build({complete:true,month,now:Date.parse(d(29)+'T18:00:00+08:00'),schedules,sessions});
assert.equal(e.days[who+'|'+d(27)].state,'worked');assert.equal(e.days[who+'|'+d(28)].state,'rest');
e.absenceAuditReady=true;e.absenceConfirmedDays={[who+'|'+d(28)]:true};
const snapshot={schedules,attendanceEvidence:e,pairs:sessions.map(x=>({...x,date:x.workDate})),requiresVerifiedAbsence:true};
const before=JSON.stringify(roster),balance=()=>g.P79MonthlyRest.balance(emp,roster,month,snapshot,'');
const b=balance();assert.equal(b.quotaAudit.totalQuota,9);assert.equal(b.quotaAudit.totalOccupied,9);assert.equal(b.quotaAudit.totalExcess,0);
assert.equal(b.quotaAudit.categoryExcess.休,0);assert.deepEqual(b.quotaAudit.excessPlanIds,[]);
assert.equal(b.ledger.find(x=>x.date===d(28)).kind,'attendancePending');
assert.equal(b.quotaAudit.absenceReviewPending,true);
assert.equal(b.remaining.休,0);assert.equal(JSON.stringify(roster),before);
delete e.absenceConfirmedDays[who+'|'+d(28)];const pending=balance();assert.equal(pending.quotaAudit.absenceReviewPending,true);assert.equal(pending.remaining.休,0);assert(!pending.ledger.some(x=>x.date===d(28)&&x.verifiedNoWorkRest));
console.log('PASS previous night work date, election-date ordinary absence remains pending, 9 occupied versus 9 quota, no false excess preplan, incomplete evidence guard');

// A past formal report with zero paired attendance but without completed
// absence verification still occupies one day in EVERY quota category.
for(const category of ['例','休','國']){
 const date=d(28);
 const old=roster.__meta[date];
 roster.__meta[date]={overtimeReport:{id:'FORMAL-'+category,category,code:category+'16-24',planned:false,overtimeStart:'16',overtimeEnd:'24'}};
 // Use a non-election date in the real month: replace one previous shift.
 const other=d(25),prior=roster.__meta[other];
 roster.__meta[other]=roster.__meta[date];delete roster.__meta[date];
 const previous=e.days[who+'|'+other].state;e.days[who+'|'+other].state='rest';
 const result=balance(),rows=result.ledger.filter(x=>x.date===other&&x.reportId==='FORMAL-'+category);
 assert.equal(rows.length,1);assert.equal(rows[0].kind,'reportedPendingAttendance');assert.equal(rows[0].category,category);
 e.days[who+'|'+other].state=previous;if(prior)roster.__meta[other]=prior;else delete roster.__meta[other];
 if(old)roster.__meta[date]=old;else delete roster.__meta[date];
}
console.log('PASS no-punch formal records retain quota in all three categories');
