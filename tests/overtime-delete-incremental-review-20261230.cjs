'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('work-hours/index.html','utf8');
const fn=name=>{const a=html.indexOf('        function '+name+'('),b=html.indexOf('\n        }',a);assert(a>=0&&b>a,name);return html.slice(a,b+10);};
const month='2026-12',date=month+'-20',id=r=>r.empId;
const roster=(empId,ids)=>({empId,month,schedule:{[date]:'休',__meta:{[date]:{overtimeReport:ids[0]?{id:ids[0],category:'休',code:'休08-16'}:undefined,overtimeReports:ids.slice(1).map(id=>({id,category:'休',code:'休08-16'}))}}}});
const before=[roster('A',['A1','A2']),roster('B',['B1']),roster('C',['C1'])],after=[roster('A',['A2']),roster('B',['B1']),roster('C',['C1'])];
const people=before.map(r=>({empId:r.empId}));
const ms=Date.parse(date+'T08:00:00+08:00'),sessions=people.map(p=>({empId:p.empId,date,workDate:date,start:ms,end:ms+8*3600000}));
let rawReads=0,quotaReads=0,render=0,now=Date.parse('2026-12-30T12:00:00+08:00'),fail=true;
const ctx={console,Intl,Date:class extends Date{static now(){return now;}},Map,Set,JSON,
 p79WorkOvertimeMonths:new Map(),p79MainBulkQuotaPreviews:new Map(),lastAttendanceCloudRevision:'AT1',
 currentPort79SsoToken:()=> 'T',getActiveGasUrl:()=> 'https://fixture.invalid',
 p79WorkRestLeaveDates:()=>[],p79WorkhoursEligibleEmployees:()=>people,p79EnsureWorkRestEvidence:()=>rawReads++,
 p79OvertimeCalculationCache:null,p79EmploymentStartDate:()=>'',p79CanReportOvertime:()=>true,p79PlannedBulkBusy:false,
 p79WorkOvertimeOfficialReport:r=>!!r?.id,p79WorkhoursIsEditing:()=>false,renderOvertimeStats:()=>render++,p79DeferredOvertimeDisplay:false};
ctx.window=ctx;vm.createContext(ctx);
vm.runInContext(fs.readFileSync('assets/port79-rest-attendance.js','utf8'),ctx);
let calculated=[];
ctx.P79MonthlyRest={monthlyRestReportSuspicions:(emp,roster,m,snapshot)=>{calculated.push(emp.empId);return {issues:new Map([...(roster.__meta[date].overtimeReport?[ [date+'|'+roster.__meta[date].overtimeReport.id,'check'] ]:[])]),ready:snapshot.attendanceEvidence.absenceAuditReady===true}}};
for(const name of ['p79AcceptConfirmedDeleteRoster','p79OvertimeMonthlySuspectAudit','p79MainBulkQuotaPreview','p79RefreshVisibleOvertimeEvidence'])vm.runInContext(fn(name),ctx);
const evidence={...ctx.P79RestAttendance.build({complete:true,month,schedules:before,sessions,now}),absenceAuditReady:true};
const oldResult={byEmployee:new Map([['A',new Map([[date+'|A1','old'],[date+'|A2','old']])],['B',new Map([[date+'|B1','old']])],['C',new Map([[date+'|C1','old']])]]),readyByEmployee:new Map(people.map(p=>[p.empId,true])),ready:true};
const old={token:'T',rows:before,covers:[],leaveRecords:[],revision:'R1',ready:true,restEvidenceRevision:'AT1',restEvidenceLoaded:true,attendanceEvidence:evidence,restSessions:sessions,restPairs:sessions,monthlySuspectAudit:{result:oldResult,evidence}};
ctx.p79WorkOvertimeMonths.set(month,old);
const prior={token:'T',month,fixture:'previous independent evidence'};
ctx.p79MainBulkQuotaPreviews.set(month,{token:'T',url:ctx.getActiveGasUrl(),revision:'R1',snapshot:{preplanEvidence:prior}});
const fresh={ok:true,revision:'R2',overtimeLinkedDelete:true,schedules:after,leaveCoverAssignments:[],leaveRecords:[]};
const state=ctx.p79AcceptConfirmedDeleteRoster(month,fresh,'T');
assert(state&&state!==old);assert.equal(state.revision,'R2');assert.equal(rawReads,0,'no second full attendance/roster GET');assert.equal(state.restEvidenceLoaded,true);
assert.equal(state.attendanceEvidence.days['B|'+date],evidence.days['B|'+date],'unaffected evidence retained');
assert.equal(state.deleteAuditCarry.byEmployee.has('A'),false);assert.equal(state.deleteAuditCarry.byEmployee.has('B'),true);
assert.equal(state.deleteAuditPrior,prior);assert.equal(old.rows[0].schedule.__meta[date].overtimeReport.id,'A1','original input not mutated');
const rosters=new Map(after.map(r=>[r.empId,r.schedule]));
let audit=ctx.p79OvertimeMonthlySuspectAudit(month,state,rosters,people,false);
assert.deepEqual(calculated,['A']);assert.equal(audit.byEmployee.get('A').has(date+'|A1'),false);
assert.equal(audit.byEmployee.get('A').has(date+'|A2'),true);assert.equal(audit.byEmployee.get('B').has(date+'|B1'),true);assert.equal(audit.ready,false);
ctx.p79MonthlyRestContext={snapshot:async(...args)=>{quotaReads++;assert.equal(args[6].prior,prior);assert.equal(args[6].receiptRevision,'R2');assert.equal(args[6].displayQuotaAudit,true);if(fail)throw Error('timeout');return {saveContext:{token:'T',month,ready:true,cloud:{revision:'R2'}},attendanceEvidence:evidence,pairs:sessions,sessions,preplanEvidence:prior};}};
(async()=>{
 let entry=ctx.p79MainBulkQuotaPreview(month,state);await entry.promise;assert(entry.error);assert.equal(quotaReads,1);
 assert.equal(ctx.p79MainBulkQuotaPreview(month,state),entry);assert.equal(quotaReads,1,'bounded retry, no busy loop');
 assert.equal(state.deleteAuditCarry.byEmployee.has('C'),true,'failure keeps independent verified results');
 now+=61000;fail=false;entry=ctx.p79MainBulkQuotaPreview(month,state);await entry.promise;assert.equal(quotaReads,2);assert(entry.snapshot);
 calculated=[];audit=ctx.p79OvertimeMonthlySuspectAudit(month,state,rosters,people,true);
 assert.deepEqual(calculated,['A'],'only changed employee recomputed when full proof agrees');assert(audit.ready);assert.equal(audit.byEmployee.get('B').has(date+'|B1'),true);
 assert.equal(ctx.p79AcceptConfirmedDeleteRoster(month,{...fresh,revision:'R3'},'OTHER'),null);
 const changedCover={...fresh,revision:'R3',leaveCoverAssignments:[{leaveEmpId:'A',workerIds:['B']}]};
 const next=ctx.p79AcceptConfirmedDeleteRoster(month,changedCover,'T');assert.equal(next.deleteAuditCarry.byEmployee.size,0,'changed shared relationships invalidate all relevant prior conclusions');
 assert(html.includes('if(!accepted)p79QueueConfirmedRosterRecheck(month)'));
 assert(html.includes('let refreshed=p79AcceptConfirmedDeleteRoster(month,fresh,token)'));
 assert(html.includes('state.restEvidenceLoaded=false;state.restEvidenceFailures='));
 console.log('PASS confirmed-readback incremental suspected review, original IDs, unchanged staff, shared-link invalidation, bounded retry and no additional full raw read');
})().catch(e=>{console.error(e);process.exitCode=1});
