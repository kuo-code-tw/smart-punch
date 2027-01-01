'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const month='2026-12',d=n=>month+'-'+String(n).padStart(2,'0'),emp={empId:'E1',id:'E1'};
const quota={例:4,休:4,國:1};
const g={console,Intl,Date};g.window=g;vm.createContext(g);
for(const asset of ['rest-allocation','rest-attendance','overtime-reason','monthly-rest-overtime','schedule-rest-summary']){
 vm.runInContext(fs.readFileSync('assets/port79-'+asset+'.js','utf8'),g);
}
const html=fs.readFileSync('schedule/index.html','utf8');
const a=html.indexOf('    function p79ScheduleRestCountCells('),b=html.indexOf('    function p79RefreshScheduleRestCounts(',a);
const visible={例:[6,12,19,26].map(d),休:[5,13,22,25].map(d),國:[d(27)]};
function fixture(){
 const roster=Object.fromEntries(Array.from({length:31},(_,i)=>[d(i+1),'早']));
 roster.__meta={};
 for(const day of [6,12,19,26])roster[d(day)]='例';
 roster[d(5)]='休';roster[d(20)]='晚';
 for(const [day,category,code,shift,start,end] of [[13,'休','休08-16','早','08','16'],[22,'休','休24-08','晚','24','08'],[25,'休','休24-08','晚','24','08'],[27,'國','國16-24','中','16','24']]){
  roster[d(day)]=shift;
  roster.__meta[d(day)]={restCategory:category,restQuotaOvertime:true,restAllocationSource:'manual',overtime:true,reportOriginalShift:shift,overtimeReport:{id:'synthetic-'+day,category,code,planned:false,overtimeStart:start,overtimeEnd:end,workDate:d(day),overtimeDate:d(day)}};
 }
 const evidence=g.P79RestAttendance.build({month,complete:true,schedules:[{empId:emp.id,schedule:roster}],sessions:[],now:Date.parse('2026-12-29T14:00:00+08:00')});
 for(const [key,day] of Object.entries(evidence.days))if(!['例','休'].includes(roster[key.slice(-10)])&&key!==emp.id+'|'+d(20)&&day.state!=='open')day.state='worked';
 evidence.absenceAuditReady=true;evidence.absenceConfirmedDays={[emp.id+'|'+d(20)]:true};evidence.absenceConfirmationModes={[emp.id+'|'+d(20)]:'dual'};
 return {roster,snapshot:{attendanceEvidence:evidence,leaveDates:[],leaveCoverAssignments:[]}};
}
function render(roster,snapshot,balance){
 const c={console,window:null,p79RestQuota:()=>({counts:quota}),p79ScheduleRestLeaveDates:()=>[],p79ScheduleRestClient:()=>({status:()=>({evidence:snapshot.attendanceEvidence})}),p79EmployeeDateEligible:()=>true,p79RestElectionQuotaExcluded:()=>false,scheduleEscapeHtml:s=>String(s).replace(/"/g,'&quot;'),monthlyScheduleData:{E1:roster},monthlyScheduleMeta:{E1:roster.__meta},P79ScheduleRestSummary:g.P79ScheduleRestSummary};
 c.window=c;vm.createContext(c);vm.runInContext(html.slice(a,b),c);
 const h=c.p79ScheduleRestCountCells(emp,month,null,[],[],visible,{typhoon:false,election:false},balance);
 return {h,counts:Object.fromEntries([...h.matchAll(/data-rest-category="([^"]+)"[^>]*><span>([^<]+)<\/span>/g)].map(m=>[m[1],m[2]]))};
}
const {roster,snapshot}=fixture(),before=JSON.stringify({roster,snapshot});
g.P79ScheduleRestSummary.acceptRows([{empId:emp.id,schedule:roster}],month);
let balance=g.P79MonthlyRest.balance(emp,roster,month,snapshot,'');
const extra=balance.ledger.find(x=>x.date===d(20)&&x.kind==='inferredRest');
assert(extra,'dual-source elapsed ordinary shift with all nine slots used gets unmatched inferred-rest ledger row');
assert.equal(balance.quotaAudit.totalOccupied,9);
assert.equal(balance.quotaAudit.rawTotalOccupied,10);
assert.equal(balance.quotaAudit.rawTotalExcess,1);
assert.equal(balance.quotaAudit.sourceAuditBlocked,true);
assert.equal(balance.quotaAudit.inferredExcessDates.join(','),d(20));
assert(Object.values(balance.remaining).every(n=>n===0));
assert(!balance.quotaAudit.excessPlanIds.length,'unmatched inference cannot auto-revoke any original report');
let r=render(roster,snapshot,balance);
assert.deepEqual(r.counts,{例:'4/0',休:'5/0',國:'1/0'});
assert(r.h.includes('額度異常'));assert(r.h.includes(d(20)));assert(r.h.includes('不是正式核准休假'));
assert.equal(JSON.stringify({roster,snapshot}),before);
for(const state of ['worked','missing','open','unknown']){
 const f=fixture();f.snapshot.attendanceEvidence.days[emp.id+'|'+d(20)].state=state;
 balance=g.P79MonthlyRest.balance(emp,f.roster,month,f.snapshot,'');
 assert(!balance.ledger.some(x=>x.date===d(20)&&x.kind==='inferredRest'),state);
 r=render(f.roster,f.snapshot,balance);assert.equal(r.counts.休,'4/0',state);
}
const single=fixture();single.snapshot.attendanceEvidence.absenceConfirmationModes[emp.id+'|'+d(20)]='official-coverage';
balance=g.P79MonthlyRest.balance(emp,single.roster,month,single.snapshot,'');
assert(!balance.ledger.some(x=>x.date===d(20)&&x.kind==='inferredRest'));
assert.equal(render(single.roster,single.snapshot,balance).counts.休,'4/0');
assert(html.includes("inferredRest?.kind==='inferredRest'?'休'"));
console.log('PASS: synthetic 9+1 date case, compact warning and async counter, shared guard, no revocation, correction removes extra, incomplete evidence excluded');
// The actual two page adapters must use the same official source, not the
// capped ledger aggregate (9) or an independently inferred rest allocation.
const expectedOfficial={例:[4,0],休:[5,0],國:[1,0]};
const official=g.P79ScheduleRestSummary.officialCounts(emp,roster,month,snapshot,'','');
assert.deepEqual(JSON.parse(JSON.stringify(official.counts)),expectedOfficial);
const sharedSchedule={console,window:null,p79RestQuota:()=>({counts:quota}),p79ScheduleRestLeaveDates:()=>[],p79ScheduleRestClient:()=>({status:()=>({evidence:snapshot.attendanceEvidence})}),p79EmployeeDateEligible:()=>true,p79RestElectionQuotaExcluded:()=>false,scheduleEscapeHtml:s=>String(s).replace(/"/g,'&quot;'),monthlyScheduleData:{E1:roster},monthlyScheduleMeta:{E1:roster.__meta},P79ScheduleRestSummary:g.P79ScheduleRestSummary,p79ScheduleHasOfficialData:()=>true,port79ScheduleDirty:false,p79ScheduleCloudRows:[{empId:emp.id,month,schedule:roster}],p79EmploymentStartDate:()=>'',p79ScheduleEmploymentDate:()=>'',p79EmploymentEndDate:()=>'',leaveCoverAssignments:[]};
sharedSchedule.window=sharedSchedule;vm.createContext(sharedSchedule);vm.runInContext(html.slice(a,b),sharedSchedule);
const scheduleMarkup=sharedSchedule.p79ScheduleRestCountCells(emp,month,null,[],[],visible,{typhoon:false,election:false},g.P79MonthlyRest.balance(emp,roster,month,snapshot,''));
const scheduleCounts=Object.fromEntries([...scheduleMarkup.matchAll(/data-rest-category="([^"]+)"[^>]*><span>([^<]+)<\/span>/g)].map(m=>[m[1],m[2]]));
assert.deepEqual(scheduleCounts,{例:'4/0',休:'5/0',國:'1/0'});
const attendance=fs.readFileSync('attendance/index.html','utf8');
const begin=attendance.indexOf('        function p79AttendanceApprovedLeaveDates('),finish=attendance.indexOf('        function p79AttendanceRosterGroup(',begin);
const officialState={token:'test',ready:true,rows:[{empId:emp.id,month,schedule:roster}],people:[emp],leaveRecords:[],covers:[],attendanceEvidence:snapshot.attendanceEvidence};
const at={window:g,p79AttendanceOvertimeDate:()=>d(29),p79AttendanceLoadViewMonth:()=>{},p79AttendanceOvertimeMonths:new Map([[month,officialState]]),getAttendanceEmployeeMasterToken:()=> 'test',p79AttendanceRosterRows:state=>state.rows,p79RestQuota:g.p79RestQuota,p79AllocateRestMonth:g.p79AllocateRestMonth,p79RestElectionQuotaExcluded:g.p79RestElectionQuotaExcluded,getTodayAttendanceIso:()=>d(29)};
vm.createContext(at);vm.runInContext(attendance.slice(begin,finish),at);
const attResult=at.p79AttendanceOfficialRestCategory({},emp,{token:'test',restSummary:new Map()});
assert.equal(attResult.state,'ready');assert.deepEqual(JSON.parse(JSON.stringify(attResult.counts)),expectedOfficial);
// Verified evidence is not confused with loading, and no source record is mutated.
officialState.attendanceEvidence=undefined;officialState.auditPending=true;
assert.equal(at.p79AttendanceOfficialRestCategory({},emp,{token:'test',restSummary:new Map()}).state,'loading');
sharedSchedule.p79ScheduleRestClient=()=>({status:()=>({evidence:null})});
const pendingMarkup=sharedSchedule.p79ScheduleRestCountCells(emp,month,null,[],[],visible,{typhoon:false,election:false},g.P79MonthlyRest.balance(emp,roster,month,snapshot,''));
if(g.P79ScheduleRestSummary.needsEvidence(month))assert.equal((pendingMarkup.match(/<span>…<\/span>/g)||[]).length,3,'official roster cannot display a conflicting provisional count');
assert.equal(JSON.stringify({roster,snapshot}),before);
assert.deepEqual(JSON.parse(JSON.stringify(g.P79ScheduleRestSummary.employmentBounds({startDate:'115/12/1',reportingDate:'2026-12-02',lastWorkDate:'',terminationDate:'2026-12-31'}))),{start:'2026-12-02',end:'2026-12-31'});
const fallback=g.P79ScheduleRestSummary.readAttendanceSources({status:'rejected',reason:Error('unavailable')},{status:'fulfilled',value:{records:[{id:1}]}});
assert.equal(fallback.records.length,1);assert.equal(fallback.absenceReferenceRecords,null);
assert(html.includes("localStorage.setItem('p79_schedule_roster_changed_v1'"));
assert(attendance.includes("event.key==='p79_schedule_roster_changed_v1'&&!p79AttendanceOvertimeMonths.has(month)"));
console.log('PASS both real page adapters return identical counts for verified over-quota rest, and invalidate saved month only');
