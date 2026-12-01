/** Called from the formal POST routes after acquiring ScriptLock. */
function p79RunScheduleBackgroundUpload_(ss, action, data, apply, beforeWrite) {
  const token = data.gcToken || data.token || '';
  const specialDays = action === 'saveScheduleSpecialDays';
  const session = specialDays ? scheduleRequireCachedPermission_(token, 'manage')
    : gcRequireSystemPermission_(ss, token, 'schedule', 'manage');
  const owner = normalizeEmpId_(session.empId);
  const month = specialDays ? '' : normalizeScheduleMonth_(data.month || data.yearMonth);
  const envelope = data.backgroundUpload;
  if (!specialDays && !month) throw Error('缺少排班月份');
  const request = {
    id: envelope.id,
    expectedVersion: envelope.expectedVersion,
    action,
    month,
    rows: specialDays ? data.rows : data.schedules,
    expectedEmployeeCount: specialDays ? undefined : data.expectedEmployeeCount
  };
  return p79RunBackgroundRoute_(ss, owner, request, {
    beforeWrite,
    version: () => specialDays
      ? p79SpecialDaysReadFromSheet_(ss).revision
      : [getScheduleSyncRevision_(), getLeaveSyncRevision_(), getEmployeeAuthRevision_(), month].join(':'),
    apply: () => {
      const saved = apply(specialDays ? {...data, expectedRevision:request.expectedVersion} : data);
      if (!saved.ok) return saved;
      return {ok:true, action, month, count:saved.count, unchanged:!!saved.unchanged,
        revision:saved.revision};
    }
  });
}

function p79VerifyBackgroundScheduleRows_(ss, month, expected) {
  SpreadsheetApp.flush();
  const canonicalRows = rows => rows.map(normalizeSchedulePayload_)
    .sort((a, b) => a.empId.localeCompare(b.empId));
  const actual = readScheduleMonthOnly_(ss, month);
  if (p79OtHistoryCanonical_(canonicalRows(actual)) !==
      p79OtHistoryCanonical_(canonicalRows(expected))) {
    throw Error('背景班表寫入未通過正式讀回，請保留原請求識別碼核對');
  }
}
