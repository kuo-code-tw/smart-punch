/** Uses the formal overtime context revision and the existing report readback. */
function p79RunOvertimeBackgroundUpload_(ss, data, apply) {
  const session = gcRequireActionPermission_(ss, data.gcToken || data.token || '',
    'workhours', 'overtime.report');
  const empId = normalizeEmpId_(data.empId);
  const date = p79DateOnly_(data.date);
  if (!empId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('缺少有效人員或日期');
  const employee = p79GetEmployeeMasterCached_(ss).find(row => normalizeEmpId_(row.empId) === empId);
  if (!employee || !p79CanReadScopedEmployee_(session, 'workhours', employee)) {
    throw Error('該人員不在加班管理範圍');
  }
  // Authentication changes after a new login. The request digest binds the
  // report, not the login credential used to authorize this attempt.
  const {token, gcToken, userToken, backgroundUpload, ...report} = data;
  const {id, expectedVersion} = backgroundUpload;
  if (typeof report.id !== 'string' || !report.id || report.expectedRevision !== expectedVersion) {
    throw Error('背景加班申報需要固定編號及相符的正式資料版本');
  }
  const request = {id, expectedVersion, action:'saveOvertimeReportDirect', report};
  return p79RunBackgroundRoute_(ss, normalizeEmpId_(session.empId), request, {
    version: () => [getScheduleSyncRevision_(), getLeaveSyncRevision_(), getEmployeeAuthRevision_(),
      date.slice(0,7)].join(':'),
    apply: () => {
      const saved = apply();
      if (saved.ok !== true || saved.id !== report.id || !saved.directOvertimeSaved) {
        throw Error('加班申報未通過正式讀回');
      }
      return {ok:true, action:'saveOvertimeReportDirect', id:saved.id, empId, date,
        revision:saved.revision, report:saved.report, directOvertimeSaved:true,
        ...(data.mixedRestExtension===true ? {day:saved.day} : {})};
    }
  });
}

/** A confirmed deletion always names one original report and uses the V149 audit route. */
function p79RunOvertimeDeleteBackgroundUpload_(ss, data, apply, beforeWrite) {
  const token = data.gcToken || data.token || '';
  const session = gcRequireSystemPermission_(ss, token, 'schedule', 'manage');
  gcRequireSystemPermission_(ss, token, 'workhours', 'manage');
  const empId = normalizeEmpId_(data.empId);
  const date = p79DateOnly_(data.date);
  const month = date.slice(0, 7);
  const reportId = String(data.expectedReportId || '').trim();
  const {id, expectedVersion} = data.backgroundUpload;
  if (!empId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !reportId ||
      data.expectedRevision !== expectedVersion) {
    throw Error('背景刪除需要原申報識別及相符的雲端版本');
  }
  const employee = p79GetEmployeeMasterCached_(ss).find(row => normalizeEmpId_(row.empId) === empId);
  if (!employee || !p79CanReadScopedEmployee_(session, 'schedule', employee) ||
      !p79CanReadScopedEmployee_(session, 'workhours', employee)) {
    throw Error('人員不在此帳號可管理範圍');
  }
  const request = {id, expectedVersion, action:'deleteOvertimeAssignment', empId, date,
    reportId, reason:data.reason || ''};
  return p79RunBackgroundRoute_(ss, normalizeEmpId_(session.empId), request, {
    beforeWrite,
    version: () => [getScheduleSyncRevision_(), getLeaveSyncRevision_(), getEmployeeAuthRevision_(),
      month].join(':'),
    apply: () => {
      const saved = apply();
      if (saved.ok !== true || saved.reportDeletionVerified !== true || saved.reportId !== reportId) {
        throw Error('加班刪除未通過正式讀回');
      }
      return {ok:true, action:'deleteOvertimeAssignment', reportDeletionVerified:true, reportId,
        empId, date, month, affectedEmployeeIds:saved.affectedEmployeeIds,
        revocationVerified:saved.revocationVerified};
    }
  });
}
