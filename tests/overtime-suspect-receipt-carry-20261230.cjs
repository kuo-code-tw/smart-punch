'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('work-hours/index.html','utf8');
const fn=name=>{const a=html.indexOf('        function '+name+'('),b=html.indexOf('\n        }',a);assert(a>=0&&b>a,name);return html.slice(a,b+10);};
const month='2026-12',date=month+'-28',people=['A','B','C'].map(empId=>({empId}));
const roster=(empId,id)=>({empId,schedule:{[date]:'休',__meta:{[date]:{overtimeReport:id?{id,category:'休'}:null}}}});
const rows=[roster('A','A1'),roster('B','B1'),roster('C','C1')],after=[roster('A',null),rows[1],rows[2]],last=[after[0],roster('B',null),rows[2]];
const rev=n=>n+':2:3:'+month,meta=n=>({month,revisions:{schema:1,dualDate:1,apiVersion:194,month,viewer:'V',scope:'S',employees:'3',attendance:'42',attendanceDelta:'7',leave:'2',schedule:String(n)}});
let stamp='initial',now=Date.now(),calls=[],reads=0,scope='S',fail=false,currentRows=rows,version=1,delta='7',options;
const c={console,Date:class extends Date{static now(){return ++now;}},Map,Set,JSON,AbortController,
 p79WorkOvertimeMonths:new Map(),p79MainBulkQuotaPreviews:new Map(),lastAttendanceCloudRevision:'42',
 currentPort79SsoToken:()=> 'T',getActiveGasUrl:()=> 'fixture',p79StatusReadIdentity:()=>scope+'|'+stamp,
 sessionStorage:{setItem:(k,v)=>{stamp=v;}},p79EmploymentStartDate:()=>'',p79WorkOvertimeOfficialReport:r=>!!r?.id,
 p79WorkOvertimeMonthVerified:()=>true,p79WorkhoursIsEditing:()=>false,renderOvertimeStats:()=>{},p79DeferredOvertimeDisplay:false,
 p79EnsureWorkRestEvidence:()=>{},p79OvertimeCalculationCache:null,
 P79MonthlyRest:{monthlyRestReportSuspicions:(emp,schedule)=>{calls.push(emp.empId);return {ready:true,issues:new Map([[date+'|'+schedule.__meta[date].overtimeReport.id,'over']])};}},
 p79OvertimeStatusContext:{canOpen:()=>true,snapshot:async(m,o)=>{options=o;reads++;if(fail)throw Error('timeout');const proof=meta(version);proof.revisions.attendanceDelta=delta;o.onMeta(proof);return {verifiedReadMeta:proof,saveContext:{cloud:{revision:rev(version)}},attendanceEvidence:{complete:true,absenceAuditReady:true},schedules:currentRows};}}
};
c.window=c;vm.createContext(c);vm.runInContext('const p79StandaloneSuspectReviews=new Map();',c);
for(const n of ['p79AcceptConfirmedDeleteRoster','p79StartStandaloneSuspectAudit'])vm.runInContext(fn(n),c);
c.p79WorkOvertimeMonths.set(month,{token:'T',revision:rev(1),rows,covers:[],leaveRecords:[],ready:true,attendanceEvidence:{complete:false}});
const receipt=(n,schedules)=>({ok:true,month,revision:rev(n),schedules,leaveCoverAssignments:[],leaveRecords:[]});
(async()=>{
 let entry=c.p79StartStandaloneSuspectAudit(month,people);await entry.promise;assert(entry.result,entry.error);assert.equal(entry.result.byEmployee.size,3);
 currentRows=after;version=2;calls=[];fail=true;
 let state=c.p79AcceptConfirmedDeleteRoster(month,receipt(2,after),'T');assert(state.suspectReceiptCarry);
 entry=c.p79StartStandaloneSuspectAudit(month,people);assert(entry.pending);assert.deepEqual([...entry.result.byEmployee.keys()],['B','C']);assert.equal(entry.officialIds.has('A|'+date+'|A1'),false);
 await entry.promise;assert(entry.error);assert.equal(options.receiptRevision,rev(2));assert.equal(entry.result.byEmployee.size,2);assert.equal(c.p79StartStandaloneSuspectAudit(month,people),entry);
 // Another confirmed delete before the first recheck succeeds.
 currentRows=last;version=3;fail=false;state=c.p79AcceptConfirmedDeleteRoster(month,receipt(3,last),'T');
 entry=c.p79StartStandaloneSuspectAudit(month,people);assert.deepEqual([...entry.result.byEmployee.keys()],['C']);await entry.promise;
 assert.equal(options.receiptRevision,rev(3));assert(entry.result.ready);assert.equal(entry.result.byEmployee.size,1);assert.deepEqual(calls,[]);
 // New attendance delta invalidates carried computations even with same attendance revision.
 currentRows=last;version=4;delta='8';state=c.p79AcceptConfirmedDeleteRoster(month,receipt(4,last),'T');
 entry=c.p79StartStandaloneSuspectAudit(month,people);assert.equal(entry.result.byEmployee.size,1);await entry.promise;
 assert.deepEqual(calls,['C']);assert(entry.result.ready);assert.equal(state.suspectReceiptCarry,null);
 // Another scope can never see a previous scope's carried result.
 version=5;state=c.p79AcceptConfirmedDeleteRoster(month,receipt(5,last),'T');scope='OTHER';entry=c.p79StartStandaloneSuspectAudit(month,people);assert(!entry.result);await entry.promise;
 assert.equal(options.receiptRevision,undefined);assert.equal(reads,5);
 console.log('PASS standalone receipt carry: partial list survives timeout and repeated deletion; unchanged quota reused; delta and scope invalidate; exact receipt fast path');
})().catch(e=>{console.error(e);process.exitCode=1;});
