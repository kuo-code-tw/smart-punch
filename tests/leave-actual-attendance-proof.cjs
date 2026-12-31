'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'leave/index.html'),'utf8'),backend=fs.readFileSync(path.join(root,'backend/leave-overtime-receipts-v1.gs'),'utf8');
const ctx=vm.createContext({console,normalizeEmpId_:x=>String(x||'').trim().toUpperCase(),p79DateOnly_:x=>String(x||'').slice(0,10)});
vm.runInContext(backend+'\nglobalThis.engine=p79LeaveReceiptProofEngineV1_();globalThis.rest=p79LeaveWorkerRestV2_;',ctx);
const date='2026-12-23',worker='W',target='T',entry={date,empId:worker,forEmpId:target,approvedLeave:{start:date,end:date}};
const make=(shift='晚',start='08',end='16',note='',opts={})=>{
 const r={id:'original',planned:false,category:'休',code:'休'+start+'-'+end,declaredHours:8,convertedHours:8,normalStart:'',normalEnd:'',overtimeStart:start,overtimeEnd:end,position:'full',typeName:'休息日加班',workDate:date,overtimeDate:date,attendanceInId:'in',attendanceOutId:'out',note,...opts};
 const clock=(hour)=>hour==='24'?'2026/12/24 00:00:00':'2026/12/23 '+hour+':00:00';
 const records=[{empId:worker,id:'in',status:'IN',timeStr:clock(start)},{empId:worker,id:'out',status:'OUT',timeStr:start==='24'?'2026/12/24 '+end+':00:00':clock(end)}];
 const schedules=[{empId:worker,schedule:{[date]:'休',__meta:{[date]:{overtimeReport:r}}}},{empId:target,schedule:{[date]:'特休',__meta:{[date]:{leaveOriginalShift:shift}}}}];
 const cloud={ok:true,records,schedules,leaveCoverAssignments:[{leaveId:'L',leaveEmpId:target,startDate:date,endDate:date,mode:'one',workerIds:[worker]}],leaveCoverCancellations:[]};
 const resolved={state:'unverified',reason:'已有加班紀錄，但尚未證實屬於本筆請假代班；請核對原報單。',other:[{report:r,date,primary:true}]};
 return {r,cloud,resolved,contexts:new Map([[date,cloud]])};
};
let a=make(),out=ctx.engine.prove('L',entry,a.resolved,a.contexts);
assert.equal(out.state,'outside-cover','08-16 is not a cover for the next midnight shift');
assert.equal(out.report.id,'original');assert.equal(out.report.declaredHours,8);
// Historical full-day cover: authoritative target roster says night, but
// formal unlinked report explicitly says leave cover, paid early shift.
a=make('晚','08','16','請假代班加班',{actualMinutes:466,convertedHours:12.7});
a.cloud.schedules[0].schedule[date]='早';
Object.assign(a.cloud.schedules[0].schedule.__meta[date],{manualRosterShift:'休',overtimeAssignedShift:'早',note:'請假代班加班'});
a.cloud.schedules[1].schedule[date]='晚';
a.cloud.schedules[1].schedule.__meta[date]={manualRosterShift:'晚'};
a.cloud.records[0].timeStr='2026/12/23 07:33:00';
a.cloud.records[1].timeStr='2026/12/23 15:46:00';
const before=JSON.stringify(a.cloud);
out=ctx.engine.prove('L',entry,a.resolved,a.contexts);
assert.equal(out.state,'reported');assert.equal(out.actualCoverShift,'早');assert.equal(out.report.id,'original');
assert.equal(out.report.declaredHours,8);assert.equal(out.report.convertedHours,12.7);
assert.equal(out.actual[1]-out.actual[0],8*3600000);
assert.equal(out.expected[0]-out.actual[0],16*3600000);
assert.equal(JSON.stringify(a.cloud),before,'no roster, report or punch mutation');
// Without a persisted worker assignment, the target-roster conflict is real.
delete a.cloud.schedules[0].schedule.__meta[date].overtimeAssignedShift;
assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'cover-conflict');
a.cloud.schedules[0].schedule.__meta[date].overtimeAssignedShift='中';
assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'cover-conflict');
a.cloud.schedules[0].schedule.__meta[date].overtimeAssignedShift='早';
a.cloud.schedules[0].schedule[date]='休';
assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'cover-conflict');
a.cloud.schedules[0].schedule[date]='早';
a.cloud.schedules[1].schedule[date]='早';
a.cloud.schedules[1].schedule.__meta[date]={manualRosterShift:'早'};
assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'reported','corrected authoritative roster can confirm without altering original report');
a=make('晚','08','16','請假代班加班｜本人加班');assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'outside-cover','explicit personal exclusion wins');
a=make('晚','08','16','請假代班加班');a.cloud.records.pop();assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'unverified');
a=make('晚','08','16','請假代班加班');a.cloud.leaveCoverAssignments.push({...a.cloud.leaveCoverAssignments[0],leaveId:'other'});assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'unverified');
const display=vm.createContext({p79LeaveOvertimeVerified:new Map(),p79ApplyCompletion:()=>{}});
vm.runInContext(html.slice(html.indexOf('function p79LeaveUnitKey('),html.indexOf('function p79ApplyCompletion(')),display);
assert.equal(display.p79LeaveFilingComplete('cover-conflict'),false);
assert.equal(display.p79LeaveProgressText({states:{one:'cover-conflict'}},false),'加班：已正式申報｜代班班表時段待核對');
assert(html.includes("['outside-cover','cover-conflict'].includes(resolved.state)"));
a=make('早');assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'reported','unique assignment and exact original punches permit read-only attribution');
a=make('早','08','16','本人加班');assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'unverified','explicit personal report must not be attributed to cover');
a=make('晚');a.cloud.records.pop();assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'unverified','missing punch is not proof');
a=make('晚');a.cloud.leaveCoverAssignments.push({...a.cloud.leaveCoverAssignments[0],leaveId:'other'});assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'unverified','ambiguous assignment remains exception');
a=make('晚','24','08');assert.equal(ctx.engine.prove('L',entry,a.resolved,a.contexts).state,'reported','next-calendar-day midnight pair retains roster accounting date');
const roster=value=>new Map([['2026-12',{schedules:[{empId:worker,schedule:{[date]:value}}]}]]);
assert.equal(ctx.rest(entry,roster('早'),[]),false);assert.equal(ctx.rest(entry,roster('休'),[]),true);
assert.equal(ctx.rest(entry,roster('早'),[{empId:worker,status:'已核准',startDate:date,endDate:date,days:0.5}]),false);
assert.equal(ctx.rest(entry,roster('早'),[{empId:worker,status:'已核准',startDate:date,endDate:date,days:1}]),true);
assert.equal(ctx.rest(entry,roster('早'),[{empId:target,status:'已核准',startDate:date,endDate:date,days:1}]),false);
assert(!html.includes('if(issues.length===1)nextAction=()=>issues[0].onclick()'));
assert(html.includes("row.noCoverRosterGuardV2===true"));
const proofText=src=>src.slice(src.indexOf('function p79ProveActualOutsideCover('),src.indexOf('function p79ProveGeneralLeaveOvertime('));
assert.equal(proofText(html),proofText(backend),'same proof in browser and GAS');
console.log('PASS actual punches, cross-midnight, disjoint personal report, exact read-only attribution, ambiguity, normal absence and approved whole-day leave');
// End-to-end GAS receipt: a previously cached coverage-v2 outside receipt
// must not be reused; conflict is not a completed/cached paid-cover receipt.
{
 const crypto=require('node:crypto'),fixture=make('晚','08','16','請假代班加班',{actualMinutes:466,convertedHours:12.7});
 fixture.cloud.schedules[0].schedule[date]='早';fixture.cloud.records[0].timeStr='2026/12/23 07:33:00';fixture.cloud.records[1].timeStr='2026/12/23 15:46:00';
 let rev='1',writes=0;
 const ledger=[['P79_LEAVE_OVERTIME_RECEIPT_V1']];
 const sheet={getLastRow:()=>ledger.length,getRange:(r,c,n=1)=>({getValue:()=>ledger[r-1]?.[0],getValues:()=>ledger.slice(r-1,r-1+n),setValues:v=>{writes+=v.length;ledger.push(...v);}})};
 const ss={getSheetByName:()=>sheet};
 Object.assign(ctx,{getSpreadsheet_:()=>ss,userRequireToken_:()=>({adminRole:'admin'}),hasSystemPermission_:()=>true,hasFinePermission_:()=>true,p79CanReadScopedEmployee_:()=>true,
 getScheduleSyncRevision_:()=>rev,getLeaveSyncRevision_:()=>rev,getEmployeeAuthRevision_:()=>rev,getSyncRevision_:()=>rev,getAttendanceDeltaSeq_:()=>rev,
 p79GetEmployeeMasterCached_:()=>[{empId:worker},{empId:target}],getSheetFast_:()=>({}),SHEET_LEAVE:'leave',LEAVE_HEADERS:[],
 readLeaveRecords_:()=>[{id:'L',empId:target,status:'已核准',startDate:date,endDate:date}],
 p79ReadLeaveCoverAssignments_:()=>fixture.cloud.leaveCoverAssignments,p79LinkedCancellationViewsV102_:()=>[],readScheduleMonthOnly_:()=>fixture.cloud.schedules,
 p79GroupValue_:(_g,_k,fn)=>fn(),p79GetOvertimeReportContext_:()=>fixture.cloud,
 Utilities:{base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),computeDigest:(_a,s)=>crypto.createHash('sha256').update(s).digest(),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'}},
 LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},SpreadsheetApp:{flush(){}},jsonOutput:x=>x});
 const read=(knownRevision='')=>ctx.p79ReadLeaveReceiptsV1_({token:'qa',leaveIds:'["L"]',knownRevision});
 const previous=read('coverage-v3:1:1:1:1:1');
 assert.equal(previous.notModified,undefined);
 assert.equal(previous.rows[0].states['W|'+date],'cover-conflict');
 assert.equal(previous.rows[0].receipts['W|'+date].report.id,'original');
 assert.equal(writes,0,'conflict must not persist a false completed receipt');
 assert.equal(read().rows[0].states['W|'+date],'cover-conflict');assert.equal(writes,0);
 fixture.cloud.schedules[0].schedule.__meta[date].overtimeAssignedShift='早';rev='2';
 const verified=read();
 assert.equal(verified.rows[0].states['W|'+date],'reported');
 assert.equal(verified.rows[0].receipts['W|'+date].actualCoverShift,'早');
 assert.equal(verified.rows[0].receipts['W|'+date].report.id,'original');
 assert.equal(fixture.cloud.schedules[1].schedule.__meta[date].leaveOriginalShift,'晚');
 assert.equal(writes,1,'only verified receipt, not original report');
 assert.equal(read().rows[0].receipts['W|'+date].actualCoverShift,'早','warm receipt retains actual shift evidence');
 assert.equal(writes,1,'no duplicate ledger write');
 delete fixture.cloud.schedules[0].schedule.__meta[date].overtimeAssignedShift;rev='3';
 assert.equal(read().rows[0].states['W|'+date],'cover-conflict','changed source invalidates prior receipt');
}
console.log('PASS GAS receipt conflict propagation, old version invalidation and read-only source correction');
