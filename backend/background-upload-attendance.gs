function p79BackgroundAttendanceSession_(ss, data, permission = 'attendanceEdit') {
  const system = data.system;
  if (system !== 'attendance' && system !== 'workhours') throw Error('不支援的考勤寫入來源');
  const session = gcRequireSystemPermission_(ss, data.token || data.gcToken || data.userToken || '',
    system, 'manage');
  const role = String(session.adminRole || '').toLowerCase();
  if (role === 'superadmin') return session;
  const actor = p79GetEmployeeMasterCached_(ss).find(
    employee => normalizeEmpId_(employee.empId) === normalizeEmpId_(session.empId));
  if (role !== 'admin' || !parseList_(actor?.actionPermissions).includes(permission)) {
    throw Error('此帳號沒有執行此考勤操作的權限');
  }
  return session;
}

function p79BackgroundAttendanceSnapshot_(ss, session, system, month, id) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !id) throw Error('缺少正確的考勤月份或識別');
  if (isDeletedRecordId_(ss, id)) return null;
  const sheet = month === attendanceCurrentMonthKey_()
    ? ss.getSheetByName(SHEET_RECORDS) : getAttendanceMonthlySheet_(ss, month, false);
  if (!sheet) return null;
  const row = findRowById_(sheet, id);
  if (row < 2) return null;
  const cells = sheet.getRange(row, 1, 1, RECORD_HEADERS.length).getDisplayValues()[0];
  const record = extractRecordFromLegacyRow_(cells)?.record;
  if (!record || normalizeId_(record.id) !== id || attendanceMonthKeyFromRecord_(record) !== month) {
    throw Error('無法確認正式考勤紀錄');
  }
  const employee = findEmployeeByIdentity_(ss, record.empId, record.attNo, record.name);
  if (!employee || !p79CanReadScopedEmployee_(session, system, employee)) {
    throw Error('該人員不在考勤管理範圍');
  }
  const version = Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, JSON.stringify(cells), Utilities.Charset.UTF_8));
  return {record, version};
}

function p79GetBackgroundAttendanceEditVersion_(params) {
  const ss = getSpreadsheet_(true);
  const session = p79BackgroundAttendanceSession_(ss, params,
    params.operation === 'deleteRecord' ? 'attendanceDelete' : 'attendanceEdit');
  const source = p79BackgroundAttendanceSnapshot_(ss, session, params.system,
    String(params.month || ''), normalizeId_(params.id));
  if (!source) return {ok:false, error:'原考勤已不存在'};
  return {ok:true, version:source.version,
    ...(params.operation==='deleteRecord' ? {
      originalTimeStr:source.record.timeStr, originalEditedAt:String(source.record.manuallyEditedAt || '')
    } : {})};
}

/** The formal edit's ScriptLock is held before the real-time punch lock. */
function p79RunAttendanceBackgroundUpload_(ss, data, apply) {
  const session = p79BackgroundAttendanceSession_(ss, data);
  const record = normalizeRecordPayload_(data);
  const id = normalizeId_(data.record?.id);
  const month = String(data.month || '');
  if (!id || attendanceMonthKeyFromRecord_(record) !== month || data.forceCanonicalCleanup) {
    throw Error('背景考勤修改需要原紀錄識別及相同月份');
  }
  const envelope = data.backgroundUpload;
  const request = {id:envelope.id, expectedVersion:envelope.expectedVersion, action:'updateRecord',
    system:data.system, month, record:data.record,
    originalTimeStr:data.originalTimeStr, originalPunchType:data.originalPunchType};
  const mutex = LockService.getUserLock();
  if (!mutex.tryLock(5000)) {
    return {ok:false, retryable:true, rejectedBeforeWrite:true, error:'員工正在打卡，請稍後自動重試'};
  }
  try {
    let before;
    const snapshot = () => p79BackgroundAttendanceSnapshot_(ss, session, data.system, month, id);
    return p79RunBackgroundRoute_(ss, normalizeEmpId_(session.empId), request, {
      version: () => {
        before = snapshot();
        return before?.version || '';
      },
      apply: () => {
        const expectedTime = p79GuardEventMillis_(data.originalTimeStr);
        const expectedType = ['IN','OUT'].includes(data.originalPunchType) ? data.originalPunchType :
          attendanceRecordTypeCode_({status:data.originalPunchType});
        if (!p79GuardSameEmployee_(before.record, record) ||
            !Number.isFinite(expectedTime) || expectedTime !== p79GuardEventMillis_(before.record.timeStr) ||
            expectedType !== attendanceRecordTypeCode_(before.record)) {
          return {ok:false, conflict:true, error:'考勤紀錄內容已變更，請重新載入'};
        }
        const saved = apply();
        if (saved.ok !== true || saved.ignoredDeleted || saved.id !== id) return {state:'uncertain'};
        SpreadsheetApp.flush();
        const actual = snapshot()?.record;
        if (!actual || !p79GuardSameEmployee_(actual, record) ||
            p79GuardEventMillis_(actual.timeStr) !== p79GuardEventMillis_(record.timeStr) ||
            attendanceRecordTypeCode_(actual) !== attendanceRecordTypeCode_(record)) {
          throw Error('考勤異動未通過正式讀回');
        }
        return {ok:true, action:'updateRecord', id, month, system:data.system,
          deltaSeq:saved.deltaSeq, message:saved.message};
      }
    });
  } finally {
    mutex.releaseLock();
  }
}

/** Keep single-record manual creation on the formal punch writer. */
function p79RunAttendanceCreateBackgroundUpload_(ss, data, apply) {
  const session = p79BackgroundAttendanceSession_(ss, data, 'attendanceCreate');
  const record = normalizeRecordPayload_(data);
  const month = attendanceMonthKeyFromRecord_(record);
  const type = attendanceRecordTypeCode_(record);
  const {id, expectedVersion} = data.backgroundUpload;
  if (!normalizeId_(data.record?.id) || !month || record.source !== 'manual-admin' || type === 'OTHER' ||
      !Number.isFinite(p79GuardEventMillis_(record.timeStr)) || expectedVersion !== 'absent') {
    throw Error('背景補卡缺少有效的人工補卡資料');
  }
  const employee = findEmployeeByIdentity_(ss, record.empId, record.attNo, record.name);
  if (!employee || normalizeEmpId_(employee.empId) !== normalizeEmpId_(record.empId) ||
      !p79CanReadScopedEmployee_(session, data.system, employee)) {
    throw Error('該人員不在考勤管理範圍');
  }
  const replaceIds = Array.isArray(data.replaceIds) ? data.replaceIds.map(normalizeId_) : [];
  const expected = Array.isArray(data.replaceExpected) ? data.replaceExpected : [];
  const expectedById = new Map(expected.map(item => [normalizeId_(item?.id), item]));
  if (replaceIds.length > 50 || expectedById.size !== replaceIds.length ||
      new Set(replaceIds).size !== replaceIds.length ||
      replaceIds.some(oldId => !oldId || oldId === record.id || !expectedById.has(oldId))) {
    throw Error('缺少可核對的原配對補卡資料');
  }
  const request = {id, expectedVersion, action:'addRecord', system:data.system, record:data.record,
    replaceIds, replaceExpected:expected};
  const mutex = LockService.getUserLock();
  if (!mutex.tryLock(5000)) {
    return {ok:false, retryable:true, rejectedBeforeWrite:true, error:'員工正在打卡，請稍後自動重試'};
  }
  try {
    return p79RunBackgroundRoute_(ss, normalizeEmpId_(session.empId), request, {
      version: () => {
        if (isDeletedRecordId_(ss, record.id)) return 'deleted';
        const current = ss.getSheetByName(SHEET_RECORDS);
        if ((current && findRowById_(current, record.id) >= 2) ||
            findAttendanceRecordLocation_(ss, record.id, month)) return 'present';
        return 'absent';
      },
      apply: () => {
        const sheet = month === attendanceCurrentMonthKey_() ? ss.getSheetByName(SHEET_RECORDS) :
          getAttendanceMonthlySheet_(ss, month, false);
        const anchor = manualPairAnchor_(record);
        let pairId;
        if (replaceIds.length && !anchor) {
          return {ok:false, conflict:true, error:'取代補卡需要相同的原始配對'};
        }
        for (const oldId of replaceIds) {
          const prior = p79BackgroundAttendanceSnapshot_(ss, session, data.system, month, oldId)?.record;
          const original = expectedById.get(oldId);
          if (!prior || prior.source !== 'manual-admin' || !p79GuardSameEmployee_(prior, record) ||
              attendanceRecordTypeCode_(prior) !== type || manualPairAnchor_(prior) !== anchor ||
              p79GuardEventMillis_(prior.timeStr) !== p79GuardEventMillis_(original.timeStr) ||
              String(prior.manuallyEditedAt || '') !== String(original.manuallyEditedAt || '')) {
            return {ok:false, conflict:true, error:'原配對補卡已變更，請重新載入確認'};
          }
        }
        if (anchor) {
          const row = sheet ? findManualPairTargetRow_(sheet, record) : -1;
          const target = row >= 2 && extractRecordFromLegacyRow_(
            sheet.getRange(row, 1, 1, RECORD_HEADERS.length).getDisplayValues()[0])?.record;
          if (!target || !p79GuardSameEmployee_(target, record) ||
              attendanceRecordTypeCode_(target) === type) {
            return {ok:false, conflict:true, error:'找不到可核對的原配對考勤'};
          }
          const linked = type === 'IN' ? target.manualPairClockInId : target.manualPairClockOutId;
          if (linked && normalizeId_(linked) !== record.id && !replaceIds.includes(normalizeId_(linked))) {
            return {ok:false, conflict:true, error:'原考勤已有配對，請重新核對'};
          }
          pairId = normalizeId_(target.id);
        }
        const saved = apply();
        if (saved.ok !== true || saved.ignoredDeleted || saved.id !== record.id) return {state:'uncertain'};
        SpreadsheetApp.flush();
        const actual = p79BackgroundAttendanceSnapshot_(ss, session, data.system, month, record.id)?.record;
        if (!actual || !p79GuardSameEmployee_(actual, record) ||
            p79GuardEventMillis_(actual.timeStr) !== p79GuardEventMillis_(record.timeStr) ||
            attendanceRecordTypeCode_(actual) !== type) {
          throw Error('補卡未通過正式讀回');
        }
        if (pairId) {
          const target = p79BackgroundAttendanceSnapshot_(ss, session, data.system, month, pairId)?.record;
          const linked = type === 'IN' ? target?.manualPairClockInId : target?.manualPairClockOutId;
          if (normalizeId_(linked) !== record.id) throw Error('補卡配對未通過正式讀回');
        }
        let deltaSeq = saved.deltaSeq;
        const archivePurgePending = [];
        for (const oldId of replaceIds) {
          const removal = deleteRecord_(ss, {id:oldId}, true);
          if (!removal.ok || !removal.tombstoned || !isDeletedRecordId_(ss, oldId)) {
            throw Error('舊配對補卡尚未確認停用');
          }
          if (removal.archivePurgePending) archivePurgePending.push(oldId);
          if (removal.deltaSeq) deltaSeq = removal.deltaSeq;
        }
        return {ok:true, action:'addRecord', id:record.id, month, system:data.system,
          reciprocalUpdated:!!pairId, replacedIds:replaceIds, archivePurgePending,
          deltaSeq, message:saved.message};
      }
    });
  } finally {
    mutex.releaseLock();
  }
}


function p79RunAttendanceDeleteBackgroundUpload_(ss, data, apply) {
  const session = p79BackgroundAttendanceSession_(ss, data, 'attendanceDelete');
  const recordId = normalizeId_(data.id);
  const month = String(data.month || '');
  if (!recordId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error('缺少原考勤識別');
  const {id, expectedVersion} = data.backgroundUpload;
  const request = {id, expectedVersion, action:'deleteRecord', system:data.system, month, recordId};
  const mutex = LockService.getUserLock();
  if (!mutex.tryLock(5000)) {
    return {ok:false, retryable:true, rejectedBeforeWrite:true, error:'員工正在打卡，請稍後自動重試'};
  }
  try {
    return p79RunBackgroundRoute_(ss, normalizeEmpId_(session.empId), request, {
      version: () => p79BackgroundAttendanceSnapshot_(ss, session, data.system, month, recordId)?.version || '',
      apply: () => {
        const saved = apply();
        if (!saved.ok || saved.id !== recordId || !saved.tombstoned || !isDeletedRecordId_(ss, recordId)) {
          throw Error('刪除未通過正式防復活標記讀回');
        }
        return {ok:true, action:'deleteRecord', id:recordId, month, system:data.system,
          deltaSeq:saved.deltaSeq, archivePurgePending:saved.archivePurgePending, message:saved.message};
      }
    });
  } finally {
    mutex.releaseLock();
  }
}
