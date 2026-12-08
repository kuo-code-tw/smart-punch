'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');

const guard = String.raw`
function p79AssertOctoberInteractiveRosterChange_(before, incoming) {
  const month = '2026-10';
  const validDate = /^2026-10-(0[1-9]|[12][0-9]|3[01])$/;
  const prior = new Map(before.map(row => [normalizeEmpId_(row.empId), row.schedule]));
  const seen = new Set();
  const quotaFields = ['restCategory', 'restSourceDate', 'restHolidayName',
    'restQuotaOvertime', 'restAllocationSource', 'restPreferredCategory', 'restSegmentSource'];
  const same = (a, b) => p79OtHistoryCanonical_(a) === p79OtHistoryCanonical_(b);
  const denied = () => { throw Error('2026年10月班表受保護，只允許單一日期的人工修正，未寫入'); };
  const dates = new Set();
  for (const row of incoming) {
    const id = normalizeEmpId_(row.empId), previous = prior.get(id), next = row.schedule;
    if (!id || seen.has(id) || !previous || !next) denied();
    seen.add(id);
    const oldMeta = previous.__meta || {}, newMeta = next.__meta || {};
    for (const date of new Set([...Object.keys(previous), ...Object.keys(next), ...Object.keys(oldMeta), ...Object.keys(newMeta)])) {
      if (date === '__meta') continue;
      if (same(previous[date], next[date]) && same(oldMeta[date], newMeta[date])) continue;
      if (!date.startsWith(month) || !validDate.test(date)) denied();
      if (Object.hasOwn(previous, date) && !Object.hasOwn(next, date)) denied();
      const oldDay = oldMeta[date] || {}, newDay = newMeta[date] || {};
      const isAutomatic = /^auto(?:-|$)/i.test(String(oldDay.restAllocationSource || '')) ||
        /^auto(?:-|$)/i.test(String(newDay.restAllocationSource || ''));
      if (isAutomatic && quotaFields.some(field => !same(oldDay[field], newDay[field]))) denied();
      dates.add(id + '|' + date);
      if (dates.size > 1) denied();
    }
  }
}
`;

function applyOfflineGuard(source) {
  const replacements = [
    ["        const saved = syncSchedules_(ss, data);", "        const saved = syncSchedules_(ss, data, undefined, true);"],
    ["function syncSchedules_(ss,data,leaveDeletePermit){", guard + "\nfunction syncSchedules_(ss,data,leaveDeletePermit,publicRosterSave){"],
    [" var before=readScheduleMonthOnly_(ss,month)||[];\n normalized=p79ScheduleRetainOmittedRows_(before,normalized);",
     " var before=readScheduleMonthOnly_(ss,month)||[];\n if(publicRosterSave===true&&month==='2026-10')p79AssertOctoberInteractiveRosterChange_(before,normalized);\n normalized=p79ScheduleRetainOmittedRows_(before,normalized);"]
  ];
  for (const [from, to] of replacements) {
    assert.equal(source.split(from).length, 2, 'Expected exactly one GAS v160 patch anchor');
    source = source.replace(from, to);
  }
  return source;
}

if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  assert(input && output && path.resolve(input) !== path.resolve(output), 'Use separate input and output GAS files');
  fs.writeFileSync(output, applyOfflineGuard(fs.readFileSync(input, 'utf8')), { flag: 'wx', mode: 0o600 });
}

module.exports = { applyOfflineGuard };
