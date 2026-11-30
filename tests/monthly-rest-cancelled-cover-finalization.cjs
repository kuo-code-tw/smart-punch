'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const alloc=fs.readFileSync('assets/port79-rest-allocation.js','utf8'),att=fs.readFileSync('assets/port79-rest-attendance.js','utf8'),source=fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8');
const check=(v,msg)=>assert.ok(v,msg);
const month='2026-11',d=n=>month+'-'+String(n).padStart(2,'0'),who='QA';
const g={};g.window=g;g.p79MonthlyRestContext={employmentStart:()=>''};
const FakeDate=class extends Date{constructor(...x){super(...(x.length?x:['2026-11-30T14:00:00+08:00']))}};
const FakeIntl={DateTimeFormat:function(){return {format:()=>d(30)}}};
new Function('globalThis','window',alloc+'\nObject.assign(window,{p79RestQuota,p79AllocateRestMonth,p79RestElectionQuotaExcluded});')(g,g);
new Function('window',att)(g);
new Function('window','Date','Intl',source)(g,FakeDate,FakeIntl);
const api=g.P79MonthlyRest,roster=Object.fromEntries(Array.from({length:30},(_,i)=>[d(i+1),'早']));
roster.__meta={};
const off=[1,7,8,14,20,21,28];for(const n of off){roster[d(n)]='休';roster.__meta[d(n)]={restCategory:[1,8,14,20,21].includes(n)?'例':'休',restAllocationSource:'manual'};}
function report(id,planned,a,b,extra={}){return {id,category:'休',code:'休'+a+'-'+b,declaredHours:8,planned,overtimeStart:a,overtimeEnd:b,note:'每月未休假加班預排（正式配休）',...extra}}
roster[d(26)]='中';roster.__meta[d(26)]={restCategory:'休',restQuotaOvertime:true,reportOriginalShift:'中',overtimeReport:report('FORMAL',false,'16','24')};
roster[d(27)]='晚';roster.__meta[d(27)]={restCategory:'休',restQuotaOvertime:true,reportOriginalShift:'休',forEmpId:'OTHER',overtimeReport:report('CANCELLED',true,'24','08',{leaveId:'L',note:''})};
roster.__meta[d(30)]={restCategory:'休',restQuotaOvertime:true,reportOriginalShift:'早',overtimeReport:report('PLAN',true,'08','16')};
const emp={empId:who,name:'QA'},schedules=[{empId:who,schedule:roster}],days={},abs={};
for(let n=1;n<=30;n++){const isOff=off.includes(n)||n===27;days[who+'|'+d(n)]={state:isOff?'rest':n===30?'missing':'worked'};if(isOff)abs[who+'|'+d(n)]=true;}
const snapshot={schedules,attendanceEvidence:{complete:true,month,days,absenceAuditReady:true,absenceConfirmedDays:abs},requiresVerifiedAbsence:true,saveContext:{ready:true,cloud:{revision:'r'}}};
const b=()=>api.balance(emp,roster,month,snapshot,'');
const original=JSON.stringify(roster),first=b();
check(first.ledger.some(x=>x.date===d(27)&&x.kind==='off'),'27 restored rest');
check(!first.ledger.some(x=>x.date===d(27)&&['reported','reportedPendingAttendance'].includes(x.kind)),'27 never overtime');
check(first.quotaAudit.totalOccupied===10,'10 occupied with 30 plan: '+JSON.stringify(first.quotaAudit));
check(first.quotaAudit.totalExcess===1,'over quota');
check(first.remaining.休===0,'no more');
check(first.quotaAudit.manualCorrectionPlanIds.includes('PLAN'),'current ordinary shift excess plan can be explicitly cancelled despite single punch');
check(!first.quotaAudit.manualCorrectionPlanIds.includes('FORMAL'),'formal report protected');
check(api.monthlyQuotaRequiresCheck({id:'PLAN',rule:roster.__meta[d(30)].overtimeReport,plannedReview:true},roster.__meta[d(30)]),'same-id finalization must check');
check(/超額/.test(api.monthlyQuotaWriteIssue(snapshot,emp,month,'休',d(30),'PLAN')),'formalization blocked');
check(JSON.stringify(roster)===original,'no mutation');
roster.__meta[d(30)].overtimeReport.approvedAt='confirmed';check(!b().quotaAudit.manualCorrectionPlanIds.length,'approved plan protected');delete roster.__meta[d(30)].overtimeReport.approvedAt;
roster.__meta[d(30)].overtimeReport.overtimeStart='07';check(!b().quotaAudit.manualCorrectionPlanIds.length,'different work interval protected');roster.__meta[d(30)].overtimeReport.overtimeStart='08';
delete abs[who+'|'+d(27)];check(b().quotaAudit.absenceReviewPending,'unverified absence blocks');
abs[who+'|'+d(27)]=true;delete roster.__meta[d(30)];check(b().quotaAudit.totalOccupied===9,'9 after excess plan removed');check(b().remaining.休===0,'full month no gap');

console.log('PASS cancelled rest plan reconciliation and quota recheck before finalization');
