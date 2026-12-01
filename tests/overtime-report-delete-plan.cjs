'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');

const context = vm.createContext({normalizeEmpId_: value => String(value).toUpperCase()});
vm.runInContext(readFileSync('backend/overtime-report-delete-plan.gs', 'utf8'), context);

const date = '2026-11-30';
const primary = {id:'A1', category:'休', workDate:date, overtimeDate:'2026-12-01', mixedOvertimeExtensionId:'A2'};
const secondary = {
  id:'A2', category:'延', workDate:date, overtimeDate:'2026-12-01',
  overtimeStart:'00:00', overtimeEnd:'04:00', mixedOvertimeOriginalId:'A1'
};
const other = {empId:'B', schedule:{[date]:'特', __meta:{[date]:{overtimeReport:{id:'B1'}}}}};
const rows = [{empId:'A', schedule:{[date]:'晚', __meta:{[date]:{
  type:'overtime', overtime:true, leaveType:'特', overtimeReport:primary, overtimeReports:[secondary],
  overtimeAssignedShift:'晚', reportOriginalShift:'中', restCategory:'休', restAllocationSource:'manual'
}}}}, other];
const original = JSON.stringify(rows);
const plan = id => context.p79PlanReportDeletion_(rows, 'A', date, id, '2026-12-01T01:00:00Z');

const promoted = plan('A1');
const schedule = promoted.rows[0].schedule;
const meta = schedule.__meta[date];
assert.equal(schedule[date], '中');
assert.equal(meta.leaveType, '特');
assert.equal(meta.overtimeReport.id, 'A2');
assert.equal(meta.overtimeReport.overtimeDate, '2026-12-01');
assert.equal(meta.overtimeReport.mixedOvertimeOriginalId, undefined);
assert.equal(meta.overtimeExcluded, undefined);
assert.equal(promoted.rows[1], other);

const removedSecondary = plan('A2');
const surviving = removedSecondary.rows[0].schedule.__meta[date];
assert.equal(surviving.overtimeReport.id, 'A1');
assert.equal(surviving.overtimeReport.mixedOvertimeExtensionId, undefined);
assert.equal(surviving.overtimeReports, undefined);
assert.equal(removedSecondary.rows[0].schedule[date], '晚');
assert.equal(removedSecondary.rows[1], other);
assert.throws(() => plan('B1'), /未刪除/);
assert.equal(JSON.stringify(rows), original);
console.log('PASS exact-ID plan preserves other employee and surviving segment across month boundary');

for (const id of ['A1', 'A2']) {
  let cloud = JSON.parse(original);
  let revision = 1;
  let writes = 0;
  const journal = new Map();
  const permit = {};
  Object.assign(context, {
    p79DateOnly_: String,
    gcRequireSystemPermission_: () => ({empId:'ADMIN'}),
    p79GetEmployeeMasterCached_: () => [{empId:'A'}],
    p79CanReadScopedEmployee_: () => true,
    getScheduleSyncRevision_: () => revision,
    getLeaveSyncRevision_: () => 1,
    getEmployeeAuthRevision_: () => 1,
    touchScheduleSyncRevision_: () => revision++,
    Utilities:{getUuid:() => 'EVENT-' + id},
    P79_LEAVE_DELETE_PERMIT_:permit,
    readScheduleMonthOnly_: () => JSON.parse(JSON.stringify(cloud)),
    p79OtHistoryCanonical_: JSON.stringify,
    p79OtHistoryCopy_: data => JSON.parse(JSON.stringify(data)),
    p79OtHistoryJournal_: () => journal,
    p79OtHistoryAppend_: (entries, events, stage) => {
      for (const event of events) entries.set(event.eventId, stage);
    },
    p79WriteSchedulesWithoutHistory_: (ss, payload, internalPermit) => {
      assert.equal(internalPermit, permit);
      assert.equal(journal.get('EVENT-' + id), 'PREPARED');
      cloud = JSON.parse(JSON.stringify(payload.schedules));
      writes++;
    }
  });
  vm.runInContext(readFileSync('backend/overtime-revocation-delete-route.gs', 'utf8'), context);
  const request = {empId:'A', date, expectedReportId:id, expectedRevision:'1:1:1:2026-11'};
  const ss = {getSheetByName(){throw Error('leave and cover sheets must remain untouched');}};
  const result = context.p79DeleteOvertimeAssignment_(ss, request);
  assert.equal(result.reportDeletionVerified, true);
  assert.equal(result.revocation.report.id, id);
  assert.equal(cloud[0].schedule.__meta[date].overtimeReport.id, id === 'A1' ? 'A2' : 'A1');
  assert.deepEqual(cloud[1], other);
  assert.equal(journal.get('EVENT-' + id), 'COMMITTED');
  assert.equal(context.p79DeleteOvertimeAssignment_(ss, request).duplicate, true);
  assert.equal(writes, 1);
  assert.throws(() => context.p79AssertNoDeletedReportsInSchedule_(cloud, rows), /已撤銷/);
}
console.log('PASS both segments delete through the route with journal, readback and retry');
