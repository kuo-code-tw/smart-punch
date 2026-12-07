'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function replaceOnce(source, before, after) {
  if (source.split(before).length !== 2) {
    throw Error('GAS source differs: ' + before.trim().slice(0, 100));
  }
  return source.replace(before, after);
}

function patch(source) {
  // Preserve the deployed report planner, permissions, and write router.
  const lease = ' const lease=scheduleReadEditLock_();';
  const refusal = " if(!retry&&lease&&(normalizeEmpId_(lease.ownerEmpId)!==normalizeEmpId_(session.empId)||String(lease.clientId)!==String(data.scheduleClientId||'')))throw Error('班表正在編輯，請待儲存完成後再申報');";
  const core = fs.readFileSync(path.join(__dirname, '../backend/night-cover-dual-date-v108-core.gs'), 'utf8');
  const start = core.indexOf(' if(data.adjustedRosterShift!=null');
  const end = core.indexOf('\n if(!(Number(rule[2])', start);
  const write = '\n  P79_OT_HISTORY_ACTOR_={empId:session.empId,name:session.name};\n  syncSchedules_';
  const fence = core.indexOf("  if(!writeLock||!writeLock.hasLock())");
  const writeEnd = core.indexOf(write, fence);

  const directStart = source.indexOf('function p79SaveDirectOvertimeReport_(ss,data){');
  const directEnd = source.indexOf('\nfunction ', directStart + 1);
  if (directStart < 0 || directEnd < 0) throw Error('Cannot locate direct overtime writer');
  let direct = source.slice(directStart, directEnd);
  if (!direct.includes('plan.report.adjustedRosterShift.to') || !direct.includes('data.manualAdjustedPeriod')) {
    throw Error('Deploy the verified adjusted-shift writer before enabling the edit-lock change');
  }
  direct = replaceOnce(direct, lease + '\n', '');
  direct = replaceOnce(direct, refusal, core.slice(start, end));
  direct = replaceOnce(direct, write, '\n' + core.slice(fence, writeEnd) + write);
  direct = replaceOnce(direct, 'function p79SaveDirectOvertimeReport_(ss,data){',
    'function p79SaveDirectOvertimeReport_(ss,data,writeLock){');
  let out = source.slice(0, directStart) + direct + source.slice(directEnd);
  out = replaceOnce(out, 'const saved=p79SaveDirectOvertimeReport_(ss,data);',
    'const saved=p79SaveDirectOvertimeReport_(ss,data,lock);');

  const save = '        const saved = syncSchedules_(ss, data);';
  const guard = [
    '        const incoming = Array.isArray(data.schedules) ? data.schedules : [];',
    '        const month = normalizeScheduleMonth_(data.month || data.yearMonth ||',
    '          (incoming[0] && (incoming[0].month || incoming[0].yearMonth)));',
    "        if (month && PropertiesService.getScriptProperties().getProperty('P79_DIRECT_OVERTIME_ROSTER_CAS_'+month)) {",
    "          const revision = [getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),month].join(':');",
    "          if (!lock || !lock.hasLock() || data.expectedRosterRevision !== revision) {",
    '            scheduleSaveUnchanged = true;',
    "            return jsonOutput({ok:false,rejectedBeforeWrite:true,error:'正式班表或請假資料已更新，請重新讀取班表後再儲存'});",
    '          }',
    '        }'
  ].join('\n');
  out = replaceOnce(out, save, guard + '\n' + save);
  const history = "'adjustedCoverReview','adjustedIndependentFrom'";
  if (!out.includes(history + ",'adjustedRosterShift'")) {
    out = replaceOnce(out, history, history + ",'adjustedRosterShift'");
  }
  const timestamp = '  const revision = String(Date.now());\n  PropertiesService.getScriptProperties().setProperty(SCHEDULE_SYNC_REVISION_PROPERTY, revision);';
  out = replaceOnce(out, timestamp, timestamp.replace('Date.now()', 'Math.max(Date.now(), Number(getScheduleSyncRevision_()) + 1)'));
  new vm.Script(out);
  return out;
}

module.exports = patch;

if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || path.resolve(input) === path.resolve(output)) {
    throw Error('Usage: node scripts/apply-gas-direct-overtime-edit-lock.cjs LIVE_Code.gs PATCHED_Code.gs');
  }
  fs.writeFileSync(output, patch(fs.readFileSync(input, 'utf8')));
}
