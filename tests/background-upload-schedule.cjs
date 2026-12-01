'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const entries = new Map();
let failNextFinalReceipt = false;
const journal = {
  get: key => entries.get(key),
  put(key, value) {
    if (failNextFinalReceipt && value.reply?.state === 'committed') {
      failNextFinalReceipt = false;
      throw Error('injected final receipt failure');
    }
    entries.set(key, value);
  }
};
let currentRevision = 's1';
let authorized = true;
let lease = true;
let writes = 0;
const roster = [{empId:'TEST', month:'2030-07', schedule:{'2030-07-01':'早'}}];
let readback = roster;
const authorize = () => {
  if (!authorized) throw Error('permission denied');
  return {empId:'TEST-OPERATOR'};
};
const context = vm.createContext({
  Utilities:{
    DigestAlgorithm:{SHA_256:'sha256'},
    Charset:{UTF_8:'utf8'},
    computeDigest:(algorithm, data) => crypto.createHash(algorithm).update(data).digest(),
    base64EncodeWebSafe: bytes => bytes.toString('base64url')
  },
  SpreadsheetApp:{flush() {}},
  normalizeEmpId_: value => value,
  normalizeScheduleMonth_: value => value,
  normalizeSchedulePayload_: value => value,
  p79OtHistoryCanonical_: JSON.stringify,
  readScheduleMonthOnly_: () => readback,
  gcRequireSystemPermission_: authorize,
  scheduleRequireCachedPermission_: authorize,
  getScheduleSyncRevision_: () => currentRevision,
  getLeaveSyncRevision_: () => 'l1',
  getEmployeeAuthRevision_: () => 'e1',
  p79SpecialDaysReadFromSheet_: () => ({revision:'days1'})
});
for (const file of ['background-upload-receipts.gs', 'background-upload-route.gs', 'background-upload-schedule.gs']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'backend', file), 'utf8'), context);
}

context.p79OpenBackgroundUploadJournal_ = () => journal;

const envelope = {id:'schedule_request_01', expectedVersion:'s1:l1:e1:2030-07'};
const payload = {month:'2030-07', schedules:roster, backgroundUpload:envelope, token:'token1'};
const write = () => {
  writes++;
  context.p79VerifyBackgroundScheduleRows_(null, payload.month, roster);
  return {ok:true, count:1};
};
const run = (data = payload, apply = write) =>
  context.p79RunScheduleBackgroundUpload_(null, 'syncSchedules', data, apply, () => {
    if (!lease) throw Error('lease unavailable');
  });

lease = false;
assert.throws(() => run(), /lease unavailable/);
assert.equal(entries.size, 0);
lease = true;

failNextFinalReceipt = true;
assert.throws(() => run(), /final receipt failure/);
assert.equal(writes, 1);
lease = false;
currentRevision = 's2';
assert.equal(run({...payload, token:'new-token'}).state, 'committed');
assert.equal(run().receiptId, envelope.id);
assert.equal(writes, 1);
assert.throws(() => run({...payload, schedules:[]}), /不同內容/);
authorized = false;
assert.throws(() => run(), /permission denied/);
authorized = true;
lease = true;

const conflict = {...payload, backgroundUpload:{...envelope, id:'schedule_conflict_1'}};
assert.equal(run(conflict).state, 'conflict');
assert.equal(writes, 1);
const interrupted = {...payload, backgroundUpload:{
  id:'schedule_interrupted', expectedVersion:'s2:l1:e1:2030-07'
}};
readback = [];
assert.throws(() => run(interrupted), /未通過正式讀回/);
assert.equal(run(interrupted).state, 'uncertain');
assert.equal(writes, 2);

const daysEnvelope = {id:'schedule_days_req_1', expectedVersion:'days1'};
const days = context.p79RunScheduleBackgroundUpload_(null, 'saveScheduleSpecialDays',
  {rows:[], backgroundUpload:daysEnvelope}, data => {
    assert.equal(data.expectedRevision, 'days1');
    return {ok:true, revision:'days2'};
  });
assert.equal(days.state, 'committed');
assert.equal(days.revision, 'days2');
console.log('PASS schedule version, authorization, lease, readback, receipt recovery and replay');
