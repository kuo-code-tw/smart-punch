'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),crypto=require('crypto');
let version='1',writes=0,deny=false,scope='all',sourceReads=0;
const day='2026-12-03',report={id:'R',planned:false,leaveId:'L',forEmpId:'TARGET',coverDate:day,workDate:day,overtimeDate:day,category:'延',code:'延16-20'};
const roster={empId:'W',schedule:{__meta:{[day]:{overtimeReport:report}}}};
const workers=[{empId:'W'},{empId:'X'},{empId:'TARGET'}],leave={id:'L',empId:'TARGET',status:'已核准',startDate:day,endDate:day};
const cover={leaveId:'L',leaveEmpId:'TARGET',mode:'two',workerIds:['W','X'],startDate:day,endDate:day};
const db=new Map();
function sheet(){const a=[];return{getLastRow:()=>a.length,getRange:(r,c,h=1)=>({getValue:()=>a[r-1],setValue:v=>a[r-1]=v,getValues:()=>Array.from({length:h},(_,i)=>[a[r+i-1]]),setValues:v=>{writes+=v.length;v.forEach((x,i)=>a[r+i-1]=x[0]);}})};}
const ss={getSheetByName:n=>db.get(n),insertSheet:n=>{const s=sheet();db.set(n,s);return s;}};
const ctx=vm.createContext({console,getSpreadsheet_:()=>ss,userRequireToken_:(_s,t)=>{if(deny||!t)throw Error('invalid token');return{adminRole:'admin'};},
 hasSystemPermission_:()=>true,hasFinePermission_:()=>true,p79CanReadScopedEmployee_:(_s,_sys,e)=>scope==='all'||e.empId!=='W',
 getScheduleSyncRevision_:()=>version,getLeaveSyncRevision_:()=>version,getEmployeeAuthRevision_:()=>version,getSyncRevision_:()=>version,getAttendanceDeltaSeq_:()=>version,
 normalizeEmpId_:v=>String(v||'').trim().toUpperCase(),p79DateOnly_:v=>String(v||'').slice(0,10),
 p79GetEmployeeMasterCached_:()=>workers,getSheetFast_:()=>({}),SHEET_LEAVE:'leave',LEAVE_HEADERS:[],readLeaveRecords_:()=>[leave],
 p79ReadLeaveCoverAssignments_:()=>[cover],p79LinkedCancellationViewsV102_:()=>[],readScheduleMonthOnly_:()=>{sourceReads++;return[roster,{empId:'X',schedule:{}},{empId:'TARGET',schedule:{}}];},
 p79GroupValue_:(_g,_k,fn)=>fn(),p79GetOvertimeReportContext_:()=>{throw Error('unexpected individual retry');},
 Utilities:{base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),computeDigest:(_a,s)=>crypto.createHash('sha256').update(s).digest(),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'}},
 LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},SpreadsheetApp:{flush(){}},jsonOutput:x=>x});
vm.runInContext(fs.readFileSync('backend/leave-overtime-receipts-v1.gs','utf8'),ctx);
const read=(token='one',knownRevision='')=>ctx.p79ReadLeaveReceiptsV1_({token,leaveIds:'["L"]',knownRevision});
let first=read();assert.equal(first.rows[0].states['W|'+day],'reported');assert.equal(first.rows[0].states['X|'+day],'pending');assert.equal(writes,1);
assert.equal(read('new-session').rows[0].states['W|'+day],'reported');assert.equal(writes,1,'refresh/relogin must not append duplicate receipts');
const reads=sourceReads;assert.equal(read('new-session',first.revision).notModified,true);assert.equal(reads,sourceReads);
roster.schedule.__meta[day].overtimeReport={...report,code:'延20-24'};version='2';assert.equal(read().rows[0].receipts['W|'+day].report.code,'延20-24');assert.equal(writes,2);
roster.schedule.__meta[day].overtimeRevocations=[{confirmed:true,reportId:'R'}];version='3';assert.equal(read().rows[0].states['W|'+day],'pending');assert.equal(writes,3);
scope='department';assert.equal(read().rows[0].states['W|'+day],undefined,'never disclose out-of-scope receipts');
deny=true;assert.throws(()=>read(),/invalid token/);
console.log('PASS receipt durable cloud write/readback, separate employees, refresh/relogin, revision, update, revocation, permissions');
// The screenshot case: unrelated personal plan remains intact; no actual or
// pending punch for any assigned worker, all day receipts become no-cover.
deny=false;scope='all';version='4';
const d0='2026-12-02',d2='2026-12-04';
roster.schedule={ [d0]:'休',[day]:'休',[d2]:'休',__meta:{[day]:{overtimeReport:{id:'PERSONAL-PLAN',planned:true,code:'休24-08'}}}};
const other={empId:'X',schedule:{[d0]:'休',[day]:'休',[d2]:'休',__meta:{}}};
ctx.readScheduleMonthOnly_=()=>[roster,other,{empId:'TARGET',schedule:{}}];
let pending=[];
ctx.p79OfficialOvertimePunchesV1_=()=>[];
ctx.p79OvertimePunchEpochV1_=r=>Date.parse(r.timeStr);
ctx.getAttendanceMonthData_=month=>({ok:true,month,availableMonths:[month],records:pending});
let noCover=read();
assert.equal(noCover.noCoverReceiptV1,true);
assert.deepEqual(Array.from(noCover.rows[0].noCoverDates),[day]);
assert.equal(roster.schedule.__meta[day].overtimeReport.id,'PERSONAL-PLAN');
const count=writes;assert.deepEqual(Array.from(read('new-session').rows[0].noCoverDates),[day]);assert.equal(writes,count);
pending=[{empId:'X',timeStr:day+'T08:00:00+08:00'}];version='5';
assert.deepEqual(Array.from(read().rows[0].noCoverDates),[]);
pending=[];version='6';roster.schedule.__meta[day].overtimeReport.planned=false;
assert.deepEqual(Array.from(read().rows[0].noCoverDates),[]);
console.log('PASS no-cover personal plan preserved; multi-worker no-punch cloud receipt, relogin, pending and formal report invalidation');
// Actual regression: 23:31 prior roster day IN / 07:45 next calendar day OUT.
// A previous night's complete pair must not block the no-show receipt.
roster.schedule.__meta[day].overtimeReport.planned=true;
roster.schedule[d0]='晚';roster.schedule[day]='晚';
const prevIn={empId:'W',id:'P-IN',timeStr:d0+'T23:31:00+08:00',status:'IN'};
const prevOut={empId:'W',id:'P-OUT',timeStr:day+'T07:45:00+08:00',status:'OUT'};
ctx.attendanceRecordTypeCode_=r=>r.status;
let official=[prevOut,prevIn];ctx.p79OfficialOvertimePunchesV1_=(_ss,w)=>w==='W'?official:[];
pending=[prevIn,prevOut];version='7';
assert.deepEqual(Array.from(read().rows[0].noCoverDates),[],'normal night roster without a punch is not a rest day');
roster.schedule[day]='休';version='7-rest';
assert.deepEqual(Array.from(read().rows[0].noCoverDates),[day]);
assert.equal(roster.schedule.__meta[day].overtimeReport.id,'PERSONAL-PLAN');
for(const [i,extra] of [[0,{empId:'W',id:'NEW',timeStr:day+'T23:31:00+08:00',status:'IN'}],[1,{...prevOut,id:'UNMATCHED'}],[2,{...prevIn,id:'EXTRA-IN'}]]){
 pending=[prevIn,prevOut,extra];version='8-'+i;assert.deepEqual(Array.from(read().rows[0].noCoverDates),[]);
}
pending=[prevOut];official=[prevOut];version='9';assert.deepEqual(Array.from(read().rows[0].noCoverDates),[]);
pending=[prevIn,prevOut];official=[prevIn,prevOut];roster.schedule[d0]='早';version='10';assert.deepEqual(Array.from(read().rows[0].noCoverDates),[]);
console.log('PASS previous night exit attribution; real current attendance, unmatched punches and wrong roster remain blocked');
