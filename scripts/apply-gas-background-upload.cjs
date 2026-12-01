'use strict';

const fs = require('node:fs');
const path = require('node:path');

function replaceOnce(source, original, replacement) {
  if (source.split(original).length !== 2) {
    throw new Error('正式 GAS 原始碼不符：' + original.slice(0, 80));
  }
  return source.replace(original, replacement);
}

function apply(source) {
  let result = replaceOnce(source,
    "'saveScheduleShiftTimes'\n    ].includes(action)) {",
    "'saveScheduleShiftTimes'\n    ].includes(action) && !(data.backgroundUpload && ['syncSchedules','saveSchedules','saveScheduleMonth','deleteOvertimeAssignment'].includes(action))) {");
  result = replaceOnce(result,
    "'saveScheduleGroups','saveScheduleShiftTimes'].includes(action)) {",
    "'saveScheduleGroups','saveScheduleShiftTimes'].includes(action) &&\n          !(data.backgroundUpload && ['syncSchedules','saveSchedules','saveScheduleMonth','deleteOvertimeAssignment'].includes(action))) {");
  result = replaceOnce(result,
    "      case 'saveScheduleSpecialDays':\n        return jsonOutput(p79SaveScheduleSpecialDays_(ss,data));",
    `      case 'saveScheduleSpecialDays':
        if (data.backgroundUpload) {
          scheduleSaveUnchanged=true;
          const reply=p79RunScheduleBackgroundUpload_(ss,action,data,request=>{
            scheduleSaveUnchanged=false;
            const saved=p79SaveScheduleSpecialDays_(ss,request);
            scheduleSaveUnchanged=!!(saved.unchanged || saved.conflict);
            return saved;
          });
          return jsonOutput(reply);
        }
        return jsonOutput(p79SaveScheduleSpecialDays_(ss,data));`);
  result = replaceOnce(result,
    "      case 'saveScheduleMonth': {\n",
    `      case 'saveScheduleMonth': {
        if (data.backgroundUpload) {
          scheduleSaveUnchanged=true;
          const reply=p79RunScheduleBackgroundUpload_(ss,action,data,request=>{
            scheduleSaveUnchanged=false;
            const saved=syncSchedules_(ss,request,undefined,true);
            scheduleSaveUnchanged=!!saved.unchanged;
            return saved;
          },()=>{
            const token=data.gcToken || data.token || '';
            const clientId=data.scheduleClientId || data.clientId || '';
            scheduleRequireEditLockOwner_(ss,token,clientId);
            scheduleRenewEditLockForWriteUnderScriptLock_(ss,token,clientId);
          });
          return jsonOutput(reply);
        }
`);
  result = replaceOnce(result, 'function syncSchedules_(ss,data,leaveDeletePermit){',
    'function syncSchedules_(ss,data,leaveDeletePermit,verifyBackgroundWrite){');
  result = replaceOnce(result,
    " p79OtHistoryAppend_(journal,plan.events.concat(pending),'COMMITTED');",
    " p79OtHistoryAppend_(journal,plan.events.concat(pending),'COMMITTED');\n if(verifyBackgroundWrite)p79VerifyBackgroundScheduleRows_(ss,month,plan.rows);");

  result = replaceOnce(result,
    "      case 'addLeaveRecord':\n",
    [
      "      case 'addLeaveRecord':",
      "        if (data.backgroundUpload) {",
      "          scheduleSaveUnchanged=true;",
      "          return jsonOutput(p79RunLeaveCreateBackgroundUpload_(ss,data,()=>{",
      "            scheduleSaveUnchanged=false;",
      "            return addLeave_(ss,data);",
      "          }));",
      "        }",
      ""
    ].join('\n'));
  result = replaceOnce(result,
    'if (acquiredDataWriteLock && action && p79IsLeaveMutationAction_(action)) {',
    'if (acquiredDataWriteLock && action && !scheduleSaveUnchanged && p79IsLeaveMutationAction_(action)) {');
  result = replaceOnce(result,
    "      case 'saveOvertimeReportDirect': {\n",
    "      case 'saveOvertimeReportDirect': {\n        const applyOvertime=()=>{\n");
  result = replaceOnce(result,
    "        return jsonOutput(saved);\n      }\n      case 'setOvertimeDateReviewState':",
    [
      "          return saved;",
      "        };",
      "        if (data.backgroundUpload) {",
      "          scheduleSaveUnchanged=true;",
      "          return jsonOutput(p79RunOvertimeBackgroundUpload_(ss,data,()=>{",
      "            scheduleSaveUnchanged=false;",
      "            return applyOvertime();",
      "          }));",
      "        }",
      "        return jsonOutput(applyOvertime());",
      "      }",
      "      case 'setOvertimeDateReviewState':"
    ].join('\n'));

  result = replaceOnce(result,
    "    P79_OT_HISTORY_ACTION_=action;\n",
    [
      "    if (action === 'backgroundUpload') {",
      "      const supported = ['syncSchedules','saveSchedules','saveScheduleMonth',",
      "        'saveScheduleSpecialDays','addLeaveRecord','saveOvertimeReportDirect','editRecord','updateRecord','addRecord','deleteOvertimeAssignment','saveLeaveCoverAssignment','deleteRecord'];",
      "      if (!supported.includes(data.operation) || !data.backgroundUpload) throw Error('不支援的背景上傳操作');",
      "      action = data.action = data.operation;",
      "      delete data.operation;",
      "    }",
      "    P79_OT_HISTORY_ACTION_=action;",
      ""
    ].join('\n'));
  result = replaceOnce(result,
    "        action: 'getSessionMeta',",
    "        action: 'getSessionMeta',\n        backgroundUploadVersion: 1,");

  result = replaceOnce(result,
    "    if (action === 'getAttendanceWriteStatus') {",
    "    if (action === 'getBackgroundAttendanceEditVersion') {\n" +
    "      return jsonOutput(p79GetBackgroundAttendanceEditVersion_(params));\n" +
    "    }\n    if (action === 'getAttendanceWriteStatus') {");
  result = replaceOnce(result,
    "      case 'updateRecord':\n        return jsonOutput(editRecord_(ss, data));",
    [
      "      case 'updateRecord':",
      "        if (data.backgroundUpload) {",
      "          scheduleSaveUnchanged=true;",
      "          return jsonOutput(p79RunAttendanceBackgroundUpload_(ss,data,()=>{",
      "            scheduleSaveUnchanged=false;",
      "            return editRecord_(ss,data,true);",
      "          }));",
      "        }",
      "        return jsonOutput(editRecord_(ss, data));"
    ].join('\n'));
  result = replaceOnce(result, 'function editRecord_(ss, data) {',
    'function editRecord_(ss, data, userLockAlreadyHeld) {');
  result = replaceOnce(result, "publishAttendanceUpsertDelta_(record, [], 'editRecord-fast');",
    "publishAttendanceUpsertDelta_(record, [], 'editRecord-fast', userLockAlreadyHeld);");

  result = replaceOnce(result,
    "publishAttendanceUpsertDelta_(record, [], 'editRecord-fast', userLockAlreadyHeld);\n    p79SyncConfirmedManualPunchGuard_(record);",
    "publishAttendanceUpsertDelta_(record, [], 'editRecord-fast', userLockAlreadyHeld);\n    p79SyncConfirmedManualPunchGuard_(record,userLockAlreadyHeld);");
  result = replaceOnce(result, 'function p79SyncConfirmedManualPunchGuard_(record) {',
    'function p79SyncConfirmedManualPunchGuard_(record, userLockAlreadyHeld) {');
  result = replaceOnce(result,
    "  const lock=LockService.getUserLock();\n  if (!lock.tryLock(4000)) return; // Next duplicate check reconciles from the persisted row.",
    "  const lock=userLockAlreadyHeld ? null : LockService.getUserLock();\n  if (lock && !lock.tryLock(4000)) return; // Next duplicate check reconciles from the persisted row.");
  result = replaceOnce(result,
    "    p79WritePunchGuardState_(record);\n  } finally { lock.releaseLock(); }",
    "    p79WritePunchGuardState_(record);\n  } finally { if (lock) lock.releaseLock(); }");

  result = replaceOnce(result,
    "      case 'addRecord':\n        return jsonOutput(addRecord_(ss, data));",
    `      case 'addRecord':
        if (data.backgroundUpload) {
          scheduleSaveUnchanged=true;
          return jsonOutput(p79RunAttendanceCreateBackgroundUpload_(ss,data,()=>{
            scheduleSaveUnchanged=false;
            return addRecord_(ss,data,true);
          }));
        }
        return jsonOutput(addRecord_(ss, data));`);
  result = replaceOnce(result, 'function addRecord_(ss, data) {',
    'function addRecord_(ss, data, userLockAlreadyHeld) {');
  result = replaceOnce(result, "publishAttendanceUpsertDelta_(record, [], 'manual-attendance-fast');",
    "publishAttendanceUpsertDelta_(record, [], 'manual-attendance-fast', userLockAlreadyHeld);");
  result = replaceOnce(result, "publishAttendanceUpsertDelta_(reciprocal, [], 'manual-attendance-reciprocal');",
    "publishAttendanceUpsertDelta_(reciprocal, [], 'manual-attendance-reciprocal', userLockAlreadyHeld);");
  result = replaceOnce(result, "    p79SyncConfirmedManualPunchGuard_(record);\n    return {\n      ok:true,\n      message:existingRow",
    "    p79SyncConfirmedManualPunchGuard_(record,userLockAlreadyHeld);\n    return {\n      ok:true,\n      message:existingRow");

  result = replaceOnce(result,
    "      case 'deleteOvertimeAssignment':\n        return jsonOutput(p79DeleteOvertimeAssignment_(ss,data));",
    `      case 'deleteOvertimeAssignment':
        if (data.backgroundUpload) {
          scheduleSaveUnchanged=true;
          const reply=p79RunOvertimeDeleteBackgroundUpload_(ss,data,()=>{
            scheduleSaveUnchanged=false;
            return p79DeleteOvertimeAssignment_(ss,data);
          },()=>{
            const token=data.gcToken || data.token || '';
            const clientId=data.scheduleClientId || data.clientId || '';
            scheduleRenewEditLockForWriteUnderScriptLock_(ss,token,clientId);
          });
          return jsonOutput(reply);
        }
        return jsonOutput(p79DeleteOvertimeAssignment_(ss,data));`);

  result = replaceOnce(result,
    "      action:'getLeaveData',\n      revision:getSyncRevision_(),",
    "      action:'getLeaveData',\n      coverVersion:p79BackgroundLeaveCoverVersion_(),\n      dailyCoverQueueSupported:typeof p79SaveDailyLeaveCoverAssignments_==='function',\n      revision:getSyncRevision_(),");
  result = replaceOnce(result,
    "      case 'saveLeaveCoverAssignment':\n        return jsonOutput(p79SaveLeaveCoverAssignment_(ss, data));",
    `      case 'saveLeaveCoverAssignment':
        if (data.backgroundUpload) {
          scheduleSaveUnchanged=true;
          return jsonOutput(p79RunLeaveCoverBackgroundUpload_(ss,data,()=>{
            scheduleSaveUnchanged=false;
            return p79SaveLeaveCoverAssignment_(ss,data);
          }));
        }
        return jsonOutput(p79SaveLeaveCoverAssignment_(ss, data));`);

  result = replaceOnce(result,
    "if (action === 'addRecord' && p79IsRealtimeEmployeePunchPayload_(data)) return jsonOutput(addEmployeePunchFast_(data));",
    "if (action === 'addRecord' && !data.backgroundUpload && p79IsRealtimeEmployeePunchPayload_(data)) return jsonOutput(addEmployeePunchFast_(data));");

  result = replaceOnce(result, 'function deleteRecord_(ss, data) {',
    'function deleteRecord_(ss, data, userLockAlreadyHeld) {');
  result = replaceOnce(result, "publishAttendanceDeleteDelta_(id, 'deleteRecord', false, deletedIdentity);",
    "publishAttendanceDeleteDelta_(id, 'deleteRecord', userLockAlreadyHeld, deletedIdentity);");

  result = replaceOnce(result,
    "      case 'deleteRecord':\n        return jsonOutput(deleteRecord_(ss, data));",
    `      case 'deleteRecord':
        if (data.backgroundUpload) {
          scheduleSaveUnchanged=true;
          return jsonOutput(p79RunAttendanceDeleteBackgroundUpload_(ss,data,()=>{
            scheduleSaveUnchanged=false;
            return deleteRecord_(ss,data,true);
          }));
        }
        return jsonOutput(deleteRecord_(ss, data));`);

  for (const file of [
    'background-upload-receipts.gs', 'background-upload-route.gs', 'background-upload-schedule.gs',
    'background-upload-leave.gs', 'background-upload-overtime.gs', 'background-upload-attendance.gs'
  ]) {
    result += '\n' + fs.readFileSync(path.join(__dirname, '..', 'backend', file), 'utf8');
  }
  return result;
}

module.exports = {apply};
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  fs.writeFileSync(output, apply(fs.readFileSync(input, 'utf8')), {mode:0o600});
}
