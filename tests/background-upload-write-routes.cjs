'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const operator = {empId:'OPERATOR', adminRole:'admin', actionPermissions:['attendanceEdit','attendanceCreate']};
const employee = {empId:'TEST'};
const entries = new Map();
const journal = {get:key => entries.get(key), put:(key,value) => entries.set(key,value)};
const before = {id:'PUNCH',empId:'TEST',timeStr:'2030-07-01 07:00:00',status:'IN'};
let stored = before;
let created;
let leaveExists = false;
let scoped = true;
let held = false;
const attendanceSheet = {
  getRange:row => ({getDisplayValues:() => [[JSON.stringify(row===3?created:stored)]]})
};
const ss = {getSheetByName:name => name === 'records' ? attendanceSheet : {}};
const context = vm.createContext({
  Utilities:{
    DigestAlgorithm:{SHA_256:'sha256'}, Charset:{UTF_8:'utf8'},
    computeDigest:(algorithm,data) => crypto.createHash(algorithm).update(data).digest(),
    base64EncodeWebSafe:bytes => bytes.toString('base64url')
  },
  SpreadsheetApp:{flush() {}},
  LockService:{getUserLock:() => ({
    tryLock() { assert.equal(held,false); held=true; return true; },
    releaseLock() { assert.equal(held,true); held=false; }
  })},
  SHEET_RECORDS:'records', SHEET_LEAVE:'leave', LEAVE_HEADERS:['leave'], RECORD_HEADERS:['fixture'],
  userRequireTokenCore_:() => operator,
  gcRequireActionPermission_:() => operator,
  gcRequireSystemPermission_:(sheet, token, system, permission) => {
    assert.ok(['attendance','workhours','schedule','leave'].includes(system));
    assert.equal(permission,'manage');
    return operator;
  },
  normalizeEmpId_:value => value,
  normalizeId_:value => value,
  normalizeLeavePayload_:data => data.leave,
  normalizeRecordPayload_:data => data.record,
  parseList_:value => value || [],
  p79GetEmployeeMasterCached_:() => [operator,employee],
  p79CanReadScopedEmployee_:() => scoped,
  findEmployeeByIdentity_:() => employee,
  p79DateOnly_:value => value,
  attendanceCurrentMonthKey_:() => '2030-07',
  attendanceMonthKeyFromRecord_:record => record.timeStr.slice(0,7),
  attendanceRecordTypeCode_:record => record.status,
  isDeletedRecordId_:() => false,
  extractRecordFromLegacyRow_:cells => ({record:JSON.parse(cells[0])}),
  findRowById_:(sheet,id) => sheet === attendanceSheet ? (id==='PUNCH'?2:created?.id===id?3:-1) : Number(leaveExists)*2,
  findAttendanceRecordLocation_:() => null,
  manualPairAnchor_:() => '',
  getSheetFast_:() => ({}),
  readLeaveRecords_:() => [{id:'TEST-LEAVE',empId:'TEST'}],
  p79ScopeEmployeeIdSet_:() => new Set(['TEST','WORKER']),
  p79GuardSameEmployee_:(a,b) => a.empId === b.empId,
  p79GuardEventMillis_:value => Date.parse(value),
  getScheduleSyncRevision_:() => 'schedule1',
  getLeaveSyncRevision_:() => 'leave1',
  getEmployeeAuthRevision_:() => 'auth1'
});
for (const file of ['receipts','route','leave','attendance','overtime']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','backend','background-upload-'+file+'.gs'),'utf8'),context);
}
context.p79OpenBackgroundUploadJournal_ = () => journal;

const leave = {leave:{id:'TEST-LEAVE'}, backgroundUpload:{id:'test_leave_request_1',expectedVersion:'absent'}};
const createLeave = data => context.p79RunLeaveCreateBackgroundUpload_(ss,data,() => {
  assert.equal(leaveExists,false);
  leaveExists = true;
  return {ok:true,id:'TEST-LEAVE',verified:true};
});
assert.equal(createLeave(leave).state,'committed');
assert.equal(createLeave(leave).state,'committed');
assert.equal(createLeave({...leave,backgroundUpload:{...leave.backgroundUpload,id:'test_leave_request_2'}}).state,'conflict');

const record = {...before,timeStr:'2030-07-01 08:00:00'};
const expectedVersion = context.p79BackgroundAttendanceSnapshot_(ss,operator,'attendance','2030-07','PUNCH').version;
const edit = {record,system:'attendance',month:'2030-07',originalTimeStr:before.timeStr,originalPunchType:'IN',
  backgroundUpload:{id:'test_punch_request_1',expectedVersion}};
const update = data => context.p79RunAttendanceBackgroundUpload_(ss,data,() => {
  assert.equal(held,true);
  stored = data.record;
  return {ok:true,id:'PUNCH',deltaSeq:42};
});
assert.equal(update(edit).deltaSeq,42);
assert.equal(held,false);
assert.equal(update(edit).state,'committed');
assert.equal(update({...edit,system:'workhours',backgroundUpload:{...edit.backgroundUpload,id:'test_work_request_1'}}).state,'conflict');

const expectedRevision = 'schedule1:leave1:auth1:2030-07';
const report = {empId:'TEST',date:'2030-07-01',id:'TEST-REPORT',expectedRevision,
  backgroundUpload:{id:'test_ot_request_101',expectedVersion:expectedRevision}};
let writes = 0;
const saveReport = data => context.p79RunOvertimeBackgroundUpload_(ss,data,() => {
  writes++;
  return {ok:true,id:'TEST-REPORT',directOvertimeSaved:true,report:{id:'TEST-REPORT'}};
});
assert.equal(saveReport({...report,token:'original'}).state,'committed');
assert.equal(saveReport({...report,token:'refreshed'}).state,'committed');
assert.equal(writes,1);
scoped = false;
assert.throws(() => saveReport(report),/不在加班管理範圍/);
scoped = true;
const add = {record:{...before,id:'SUPPLEMENT',source:'manual-admin'},system:'attendance',
  backgroundUpload:{id:'test_add_request_1',expectedVersion:'absent'}};
const createPunch = data => context.p79RunAttendanceCreateBackgroundUpload_(ss,data,() => {
  assert.equal(held,true);
  assert.equal(created,undefined);
  created=data.record;
  return {ok:true,id:created.id,deltaSeq:43};
});
assert.equal(createPunch(add).state,'committed');
assert.equal(createPunch(add).deltaSeq,43);
assert.equal(createPunch({...add,backgroundUpload:{...add.backgroundUpload,id:'test_add_request_2'}}).state,'conflict');

const oldPair={...add.record,anchor:'pair',manuallyEditedAt:'2030-06-30T12:00:00Z'};
const originalPunch={...before,id:'ORIGINAL',status:'OUT',manualPairClockInId:oldPair.id};
const rows=new Map([[2,originalPunch],[3,oldPair]]);
const tombstones=new Set();
attendanceSheet.getRange=row=>({getDisplayValues:()=>[[JSON.stringify(rows.get(row))]]});
context.findRowById_=(sheet,id)=>[...rows].find(([, row])=>row.id===id)?.[0] ?? -1;
context.manualPairAnchor_=record=>record.anchor||'';
context.findManualPairTargetRow_=()=>2;
context.isDeletedRecordId_=(sheet,id)=>tombstones.has(id);
context.deleteRecord_=(sheet,{id},userLockAlreadyHeld)=>{
  assert.equal(userLockAlreadyHeld&&held,true);
  assert.equal(id,oldPair.id);
  assert.equal(rows.get(2).manualPairClockInId,'NEW-PAIR');
  tombstones.add(id);
  rows.delete(3);
  return {ok:true,tombstoned:true,deltaSeq:45};
};
const replacement={...add,record:{...oldPair,id:'NEW-PAIR',timeStr:'2030-07-01 07:30:00'},
  replaceIds:[oldPair.id],replaceExpected:[{id:oldPair.id,timeStr:oldPair.timeStr,
    manuallyEditedAt:oldPair.manuallyEditedAt}],
  backgroundUpload:{id:'test_replace_pair_01',expectedVersion:'absent'}};
const replace = data=>context.p79RunAttendanceCreateBackgroundUpload_(ss,data,()=>{
  assert.equal(held,true);
  rows.set(4,data.record);
  rows.set(2,{...originalPunch,manualPairClockInId:data.record.id});
  return {ok:true,id:data.record.id,deltaSeq:44};
});
const stale={...replacement,replaceExpected:[{...replacement.replaceExpected[0],timeStr:'2030-07-01 06:30:00'}],
  backgroundUpload:{...replacement.backgroundUpload,id:'test_replace_stale_1'}};
assert.equal(replace(stale).state,'conflict');
assert.equal(rows.get(2).manualPairClockInId,oldPair.id);
assert.equal(replace(replacement).deltaSeq,45);
assert.equal(replace(replacement).state,'committed');
assert.equal(rows.get(2).id,'ORIGINAL');
assert.equal(rows.get(3),undefined);

const deleting = {empId:'TEST',date:'2030-07-01',expectedReportId:'TEST-REPORT',expectedRevision,
  backgroundUpload:{id:'test_delete_request_1',expectedVersion:expectedRevision}};
let deleteWrites=0;
let leaseChecks=0;
const remove = data => context.p79RunOvertimeDeleteBackgroundUpload_(ss,data,() => {
  deleteWrites++;
  return {ok:true,reportId:'TEST-REPORT',reportDeletionVerified:true,affectedEmployeeIds:['TEST']};
},()=>leaseChecks++);
assert.equal(remove(deleting).reportDeletionVerified,true);
assert.equal(remove(deleting).state,'committed');
assert.equal(deleteWrites,1);
assert.equal(leaseChecks,1);
assert.throws(()=>remove({...deleting,expectedReportId:'SIBLING'}),/不同內容/);

const cover={leaveId:'TEST-LEAVE',mode:'one',workerIds:['WORKER'],
  backgroundUpload:{id:'test_cover_request_1',expectedVersion:'leave1:schedule1:auth1'}};
let coverWrites=0;
const saveCover=data=>context.p79RunLeaveCoverBackgroundUpload_(ss,data,()=>{
  coverWrites++;
  return {ok:true,leaveId:'TEST-LEAVE',mode:'one',dates:1};
});
assert.equal(saveCover(cover).state,'committed');
assert.equal(saveCover(cover).state,'committed');
assert.equal(coverWrites,1);
assert.throws(()=>saveCover({...cover,workerIds:['OTHER']}),/可管理範圍/);
console.log('PASS leave creation and cover, attendance/work-hours edits and supplemental punch, overtime deletion and scoped replay');
