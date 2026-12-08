'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { productionFunction } = require('./schedule-functions.cjs');

const file = process.argv[2];
assert(file, 'Pass the path to an offline GAS source copy.');
const source = fs.readFileSync(file, 'utf8');
const writes = [];
const context = vm.createContext({
  P79_LEAVE_DELETE_PERMIT_: {},
  normalizeScheduleMonth_: value => value,
  normalizeSchedulePayload_: row => row,
  p79ValidateScheduleOvertime_: () => {},
  p79AssertLeaveScheduleIntact_: () => {},
  scheduleCurrentMonthKey_: () => '2026-12',
  getScheduleMonthlySheet_: month => ({ month, getName: () => 'Synthetic schedule' }),
  rewriteScheduleSheet_: (sheet, rows, stats) => {
    writes.push({ month: sheet.month, employees: Array.from(rows, row => row.empId) });
    stats.changedRows = rows.length;
  },
  touchSyncRevision_: () => {}
});
const save = vm.runInContext(
  productionFunction(source, 'p79WriteSchedulesWithoutHistory_') +
  '\np79WriteSchedulesWithoutHistory_', context);
const month = '2026-10';
const schedules = [{ empId: 'SYNTHETIC-1' }];
assert.throws(() => save({}, { month, schedules: [] }), /員工班表為空/);
assert.throws(() => save({}, { month, schedules, expectedEmployeeCount: 2 }), /筆數不一致/);
assert.deepEqual(writes, []);
assert.equal(save({}, { month, schedules, expectedEmployeeCount: 1 }).ok, true);
assert.deepEqual(writes, [{ month, employees: ['SYNTHETIC-1'] }]);
console.log('PASS offline v160 writer: empty/mismatched batches blocked, valid historical batch reached mocked writer; no real Apps Script services');
