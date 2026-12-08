'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { productionFunction } = require('./schedule-functions.cjs');

assert(process.argv[2], 'Pass an offline GAS source copy.');
const source = fs.readFileSync(process.argv[2], 'utf8');
const month = '2026-10';
const day = month + '-05';
const nextDay = month + '-06';
const rows = ['SYNTH-1', 'SYNTH-2'].map(empId => ({ empId, month, schedule: { [day]: '早', [nextDay]: '晚', __meta: {} } }));
const writes = [];
const normalize = value => String(value || '').trim();
const context = vm.createContext({
  normalizeText_: normalize, normalizeEmpId_: normalize,
  scheduleRequireCachedPermission_: (token, permission) => {
    assert.equal(permission, 'manage');
    if (token !== 'synthetic-editor') throw Error('No schedule manage permission');
    return { empId: 'SYNTH-EDITOR' };
  },
  scheduleReadEditLock_: () => ({ ownerEmpId: 'SYNTH-EDITOR', clientId: 'test-client' }),
  normalizeScheduleMonth_: normalize, normalizeSchedulePayload_: value => value,
  p79ValidateScheduleOvertime_: () => {}, readScheduleMonthOnly_: () => rows,
  P79_LEAVE_DELETE_PERMIT_: {}, p79AssertLeaveScheduleIntact_: () => {},
  P79_OT_HISTORY_ROLLBACK_: false, P79_OT_HISTORY_ACTOR_: null,
  p79AssertNoDeletedReportsInSchedule_: () => {},
  p79OtHistoryPlan_: (_, incoming) => ({ rows: incoming, events: [] }),
  p79OtHistoryJournal_: () => ({ rows: [] }), p79OtHistoryAppend_: () => {},
  p79WriteSchedulesWithoutHistory_: (_, data) => {
    writes.push(JSON.parse(JSON.stringify(data.schedules)));
    return { ok: true };
  }
});
assert.match(source, /const saved = syncSchedules_\(ss, data, undefined, true\);/);
const names = ['scheduleRequireEditLockOwner_', 'p79ScheduleRetainOmittedRows_', 'p79OtHistoryCopy_',
  'p79OtHistoryCanonical_', 'p79AssertOctoberInteractiveRosterChange_', 'syncSchedules_'];
const { check, save } = vm.runInContext(
  names.map(name => productionFunction(source, name)).join('\n') +
  '\n({check:scheduleRequireEditLockOwner_,save:syncSchedules_})', context);
const submit = (token, client, schedules) => {
  check({}, token, client);
  return save({}, { month, schedules, expectedEmployeeCount: schedules.length }, undefined, true);
};
const correction = { ...rows[0], schedule: { ...rows[0].schedule, [day]: '中' } };
assert.throws(() => submit('synthetic-viewer', 'test-client', [correction]), /manage permission/);
assert.throws(() => submit('synthetic-editor', 'other-client', [correction]), /禁止儲存/);
assert.equal(writes.length, 0);
assert.equal(submit('synthetic-editor', 'test-client', [correction]).ok, true);
assert.deepEqual(writes[0].find(row => row.empId === rows[1].empId), rows[1]);
assert.equal(writes[0].find(row => row.empId === rows[0].empId).schedule[day], '中');
console.log('PASS offline historical correction: permission and client-lock rejection; authorized one-row change keeps the other row');
const automatic = rows.map(row => ({
  ...row, schedule: { ...row.schedule, __meta: { [day]: { restCategory: '休', restAllocationSource: 'auto-v1' } } }
}));
const protectedMonth = /2026年10月班表受保護/;
for (const batch of [automatic, [automatic[0]], [correction, {
  ...rows[1], schedule: { ...rows[1].schedule, [day]: '中' }
}], [{ ...correction, schedule: { ...correction.schedule, [nextDay]: '早' } }],
  [{ ...rows[0], schedule: { [day]: '中', __meta: {} } }]]) {
  assert.throws(() => submit('synthetic-editor', 'test-client', batch), protectedMonth);
  assert.equal(writes.length, 1, 'October protection must reject before reaching the writer');
}
// A full monthly snapshot may express a legitimate one-day change.
assert.equal(submit('synthetic-editor', 'test-client', [correction, rows[1]]).ok, true);
assert.deepEqual(writes[1], writes[0]);
// Other months retain the current bulk-save path.
assert.equal(save({}, { month: '2026-12', schedules: automatic,
  expectedEmployeeCount: automatic.length }, undefined, true).ok, true);
assert.equal(writes.length, 3);
console.log('PASS isolated October guard: blocked automatic and bulk changes, retained a permitted single-day correction and other-month behavior');
