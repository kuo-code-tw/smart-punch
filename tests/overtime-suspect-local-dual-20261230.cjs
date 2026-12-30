'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const engine=require('../attendance/v6-engine.js'),html=fs.readFileSync('work-hours/index.html','utf8');
const fn=name=>{const a=html.indexOf('        function '+name+'('),b=html.indexOf('\n        }',a);assert(a>=0&&b>a,name);return html.slice(a,b+10);};
const month='2026-12',previous='2026-11',date=n=>month+'-'+String(n).padStart(2,'0');
const now=Date.parse('2026-12-30T12:00:00+08:00'),ts=r=>Date.parse(r.timeStr.replaceAll('/','-').replace(' ','T')+'+08:00');
const people=Array.from({length:23},(_,i)=>({empId:'P'+i,attNo:String(i+1),name:'Fixture '+i}));
const report=(p)=>({id:p.empId+'-CLAIM',category:'國',code:'國08-16',declaredHours:8,planned:false,workDate:date(28)});
const rows=people.map(p=>({empId:p.empId,month,schedule:{...Object.fromEntries(Array.from({length:31},(_,i)=>[date(i+1),'早'])),...Object.fromEntries([1,8,15,22].map(n=>[date(n),'例'])),...Object.fromEntries([2,9,16,23].map(n=>[date(n),'休'])),[date(25)]:p.empId==='P0'?'休':'早',__meta:{[date(28)]:{overtimeReport:report(p)}}}}));
let token='T',scope='S',revision='42',quotaReads=0,network=0,render=0;
const c={console,Intl,Date:class extends Date{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}},Map,Set,JSON,
 p79WorkOvertimeMonths:new Map(),p79MainBulkQuotaPreviews:new Map(),p79VerifiedPunchMonthVersions:new Map(),lastAttendanceCloudRevision:revision,
 p79WorkRestMonths:()=>[previous,month],p79StatusReadIdentity:()=>token+'|'+scope,
 currentPort79SsoToken:()=>token,getActiveGasUrl:()=> 'https://fixture.invalid',
 p79WorkRestLeaveDates:()=>[],p79EmploymentStartDate:()=>'',p79CanReportOvertime:()=>true,p79PlannedBulkBusy:false,
 p79WorkOvertimeOfficialReport:r=>!!r?.id,p79WorkhoursIsEditing:()=>false,renderOvertimeStats:()=>render++,p79DeferredOvertimeDisplay:false,
 AbortController,p79WorkOvertimeMonthVerified:()=>!c.p79WorkOvertimeMonths.get(month)?.pending,p79OvertimeCalculationCache:null,p79MainBulkQuotaPreview:()=>quotaReads++,fetch:()=>{network++;throw Error('unexpected network');},
 p79WorkhoursLosslessMerge:groups=>[...new Map(groups.flat().map(r=>[r.id,r])).values()],p79DirectAttendanceTimestamp:ts};
c.window=c;vm.createContext(c);
for(const f of ['rest-allocation','rest-attendance','overtime-reason','monthly-rest-overtime','schedule-rest-evidence'])vm.runInContext(fs.readFileSync('assets/port79-'+f+'.js','utf8'),c);
c.p79MonthlyRestContext={employmentStart:()=>''};
c.P79SchedulePunchRestore={buildAttendanceShifts:engine.buildShifts,displayShiftFromClockIn:()=>null};
c.p79BuildWorkRestAttendance=(m,roster,punches)=>{
 const sessions=engine.buildShifts(punches).map(r=>({empId:r.empId,date:r.accountingDateKey||r.dateKey,workDate:r.accountingDateKey||r.dateKey,
  start:r.clockIn?ts(r.clockIn):null,end:r.clockOut?ts(r.clockOut):null,time:ts(r.clockIn||r.clockOut)}));
 const attendanceEvidence=c.P79RestAttendance.build({complete:true,month:m,schedules:roster.schedules,sessions,leaveDates:[],now});
 return {employees:people,attendanceEvidence,pairs:sessions.filter(s=>s.start&&s.end)};
};
vm.runInContext('const p79StandaloneSuspectReviews=new Map();',c);
for(const name of ['p79StartStandaloneSuspectAudit','p79SuspectSourceBundle','p79StartLocalSuspectAudit','p79OvertimeMonthlySuspectAudit'])vm.runInContext(fn(name),c);
function punches(m,days){
 return people.flatMap(p=>days.flatMap(n=>['上班簽到','下班簽退'].map((status,i)=>({id:p.empId+'|'+m+'|'+n+'|'+i,empId:p.empId,attNo:p.attNo,timeStr:m+'/'+String(n).padStart(2,'0')+(i?' 15:45:00':' 07:35:00'),status})).map(x=>({...x,timeStr:x.timeStr.replace('-','/')}))));
}
const raw={};
for(const [m,days] of [[previous,[29,30]],[month,Array.from({length:29},(_,i)=>i+1).filter(n=>![1,2,8,9,15,16,22,23,25].includes(n))]]){
 const records=punches(m,days),indices=records.map((_,i)=>i);
 raw[m]={ok:true,month:m,revision:'42',deltaSeq:'7',records,auditSources:{schema:1,raw:indices,direct:indices}};
 c.p79VerifiedPunchMonthVersions.set(m,{token,revision:42,seq:7});
}
const meta={ok:true,month,revisions:{attendance:'42',attendanceDelta:'7',schedule:'1',leave:'2',employees:'3'}};
const bundle={month,meta,roster:{ok:true,month,revision:'1:2:3:'+month,schedules:rows},raw};
const accepted=Object.values(raw);
const source=c.p79SuspectSourceBundle(month,bundle,token,accepted);assert(source);
assert.equal(c.p79SuspectSourceBundle(month,{...bundle,preview:true},token,accepted),null);
assert.equal(c.p79SuspectSourceBundle(month,bundle,token,[raw[month]]),null);
const bad={...raw[month],auditSources:{schema:1,raw:[-1],direct:[0]}};
assert.equal(c.p79SuspectSourceBundle(month,{...bundle,raw:{...raw,[month]:bad}},token,[raw[previous],bad]).months[month].feeds,null);
const base=c.p79BuildWorkRestAttendance(month,bundle.roster,accepted.flatMap(b=>b.records));
const state={token,ready:true,revision:bundle.roster.revision,restEvidenceRevision:revision,rows,covers:[],leaveRecords:[],attendanceEvidence:base.attendanceEvidence,restPairs:base.pairs,suspectSources:source};
c.p79WorkOvertimeMonths.set(month,state);
const rosters=new Map(rows.map(r=>[r.empId,r.schedule])),count=result=>[...result.byEmployee.values()].reduce((sum,m)=>sum+m.size,0);
(async()=>{
 const initial=c.p79OvertimeMonthlySuspectAudit(month,state,rosters,people,true),pending=state.suspectLocalAudit;
 assert(pending?.pending);assert(!initial.ready);assert.equal(c.p79StartLocalSuspectAudit(month,state),pending,'one shared audit');
 await pending.promise;assert(pending.snapshot,pending.error);assert.equal(network,0);assert.equal(quotaReads,0);
 const final=c.p79OvertimeMonthlySuspectAudit(month,state,rosters,people,true);
 assert.equal(count(final),23,'all exact formal IDs after verified national-rest allocation');
 assert(final.ready);assert(!state.attendanceEvidence.absenceAuditReady,'display proof cannot bypass formal write preflight');
 assert.equal(count(initial),1,'unverified rest must not be treated as confirmed');
 assert.equal(c.p79StartLocalSuspectAudit(month,state),pending);
 scope='CHANGED';assert.equal(c.p79StartLocalSuspectAudit(month,state),null,'scope guard');scope='S';
 c.p79VerifiedPunchMonthVersions.set(month,{token,revision:42,seq:8});assert.equal(c.p79StartLocalSuspectAudit(month,state),null,'delta guard');
 c.p79VerifiedPunchMonthVersions.set(month,{token,revision:42,seq:7});
 const legacy=c.p79SuspectSourceBundle(month,{...bundle,raw:{...raw,[month]:bad}},token,[raw[previous],bad]);
 state.suspectSources=legacy;state.suspectLocalAudit=null;
 let sidecarReads=0;
 c.P79WorkhoursCache={statusInputs:async()=>{sidecarReads++;return {raw:{[month]:raw[month]},direct:{[month]:raw[month]}};}};
 const restored=c.p79StartLocalSuspectAudit(month,state);await restored.promise;
 assert(restored.snapshot,restored.error);assert.equal(sidecarReads,1);assert.equal(network,0);assert.equal(quotaReads,0);
 assert.equal(count(c.p79OvertimeMonthlySuspectAudit(month,state,rosters,people,true)),23);
 // Reproduce production preview: existing report IDs loaded, whole ledger
 // pending, stale shared revision, and no permitted full-write audit.
 const snapshot=restored.snapshot;
 state.pending=true;state.cachePreview=true;state.attendanceEvidence={complete:false,days:{}};
 c.lastAttendanceCloudRevision='41';
 let independentReads=0;
 c.p79OvertimeStatusContext={canOpen:()=>true,snapshot:async()=>{independentReads++;return {...snapshot,verifiedReadMeta:meta,saveContext:{cloud:{revision:bundle.roster.revision}}};}};
 const independent=c.p79StartStandaloneSuspectAudit(month,people);
 assert(independent.pending);assert.equal(c.p79StartStandaloneSuspectAudit(month,people),independent);
 await independent.promise;
 assert(independent.result,independent.error);assert.equal(count(independent.result),23);
 assert.equal(independent.officialIds.size,23);assert.equal(independentReads,1);
 assert.equal(state.pending,true);assert.equal(state.cachePreview,true);assert(!state.attendanceEvidence.complete);
 assert.equal(c.p79StartStandaloneSuspectAudit(month,people),independent,'reuse read-only result');
 scope='NEW';c.p79OvertimeStatusContext.snapshot=async()=>({...snapshot,verifiedReadMeta:null,saveContext:{cloud:{revision:bundle.roster.revision}}});
 const rejected=c.p79StartStandaloneSuspectAudit(month,people);await rejected.promise;
 assert(rejected.error);assert(!rejected.result,'no version proof, no classification');
 assert(render>0);
 assert(html.includes('officialOnly||!isLocallyDeletedAttendanceRecord(r)'));

 console.log('PASS real dual-source audit: '+count(initial)+' pending → '+count(final)+' exact formal IDs; no extra GET, no full preview, no write authorization, stale delta and scope rejected');
})().catch(e=>{console.error(e);process.exitCode=1;});
