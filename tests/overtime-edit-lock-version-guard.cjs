'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const patch = require('../scripts/apply-gas-direct-overtime-edit-lock.cjs');

const core = fs.readFileSync('backend/night-cover-dual-date-v108-core.gs', 'utf8');
const baseline = core
  .replace(' const config=getSystemConfig_()', ' const lease=scheduleReadEditLock_();\n const config=getSystemConfig_()')
  .replace(/ if\(data.adjustedRosterShift!=null[\s\S]+?正式調班權限'\);/, " if(!retry&&lease&&(normalizeEmpId_(lease.ownerEmpId)!==normalizeEmpId_(session.empId)||String(lease.clientId)!==String(data.scheduleClientId||'')))throw Error('班表正在編輯，請待儲存完成後再申報');")
  .replace('p79SaveDirectOvertimeReport_(ss,data,writeLock)', 'p79SaveDirectOvertimeReport_(ss,data)')
  .replace(/^  (?:if\(!writeLock|PropertiesService).*\n/gm, '');
const source = baseline + `
function touchScheduleSyncRevision_() {
  const revision = String(Date.now());
  PropertiesService.getScriptProperties().setProperty(SCHEDULE_SYNC_REVISION_PROPERTY, revision);
  return revision;
}
function saveOvertime(ss,data,lock) {
  const saved=p79SaveDirectOvertimeReport_(ss,data);
  return saved;
}
function saveMonth(ss, data, lock) {
  let scheduleSaveUnchanged = false;
        const saved = syncSchedules_(ss, data);
  return saved;
}
`;
const patched = patch(source);
assert.throws(() => patch(patched), /Cannot locate direct overtime writer/);
assert.throws(() => patch(source.replace('        const saved = syncSchedules_(ss, data);', '')), /GAS source differs/);

const month = '2026-12';
const properties = new Map();
let revision = '100', writes = 0;
const runtime = {
  PropertiesService: {getScriptProperties: () => ({getProperty: key => properties.get(key), setProperty: (key, value) => properties.set(key, value)})},
  SCHEDULE_SYNC_REVISION_PROPERTY: 'revision',
  Date: {now: () => 100},
  getScheduleSyncRevision_: () => properties.get('revision') || revision,
  getLeaveSyncRevision_: () => 'L',
  getEmployeeAuthRevision_: () => 'A',
  normalizeScheduleMonth_: value => value,
  jsonOutput: value => value,
  syncSchedules_: () => { writes++; return {ok: true}; }
};
vm.createContext(runtime);
vm.runInContext(patched, runtime);
const lock = {hasLock: () => true};
assert.equal(runtime.saveMonth(null, {month}, lock).ok, true);
properties.set('P79_DIRECT_OVERTIME_ROSTER_CAS_' + month, '1');
revision = runtime.touchScheduleSyncRevision_();
assert.equal(revision, '101');
for (const expectedRosterRevision of [undefined, '100:L:A:' + month]) {
  const result = runtime.saveMonth(null, {month, expectedRosterRevision}, lock);
  assert.equal(result.ok, false);
  assert.equal(result.rejectedBeforeWrite, true);
}
const data = {month, expectedRosterRevision: '101:L:A:' + month};
assert.equal(runtime.saveMonth(null, data, {hasLock: () => false}).ok, false);
assert.equal(runtime.saveMonth(null, data, lock).ok, true);
assert.equal(writes, 2);
console.log('PASS deployment patch, old snapshot rejection, required write lock and fresh schedule save');
