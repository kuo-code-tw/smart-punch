/**
 * Prepare a change to one formal report. The leave and cover sheets are not
 * write targets. Report workDate is the roster key, including overnight work.
 */
function p79PlanReportDeletion_(rows, empId, date, reportId, at) {
  const index = rows.findIndex(row => normalizeEmpId_(row.empId) === empId);
  const original = rows[index];
  const schedule = original?.schedule;
  const meta = schedule?.__meta?.[date];
  const primary = meta?.overtimeReport;
  const secondary = Array.isArray(meta?.overtimeReports) ? meta.overtimeReports : [];
  const reports = [primary, ...secondary].filter(Boolean);
  const matches = reports.filter(report => report.id === reportId);
  if (!reportId || matches.length !== 1) throw Error('原申報已變更或無法唯一確認，未刪除');
  const report = matches[0];
  if (report.workDate && report.workDate !== date) throw Error('原申報工作日期不符，未刪除');

  const next = {...meta};
  const roster = {...schedule, __meta:{...schedule.__meta, [date]:next}};
  if (primary !== report) {
    next.overtimeReports = secondary.filter(other => other !== report);
    if (!next.overtimeReports.length) delete next.overtimeReports;
    if (primary?.mixedOvertimeExtensionId === reportId) {
      next.overtimeReport = {...primary};
      for (const key of ['mixedOvertimeExtensionId','mixedOvertimeAttendanceCode',
        'mixedMonthlyRestQuota','mixedLeaveCoverWork']) delete next.overtimeReport[key];
    }
  } else {
    if (schedule[date] === meta.overtimeAssignedShift) {
      const originalShift = meta.reportOriginalShift ?? meta.overtimeOriginalShift;
      if (originalShift !== undefined) roster[date] = originalShift;
    }
    for (const key of ['overtimeReport','overtimeReports','overtime','overtimeType',
      'overtimeOriginalShift','overtimeAssignedShift','overtimeStart','overtimeEnd',
      'overtimeDate','reportOriginalShift','restQuotaOvertime']) delete next[key];
    if (meta.type === 'overtime' || meta.type === 'substitute') {
      for (const key of ['type','forEmpId','forName','note','assignedAt']) delete next[key];
    }
    if (meta.restAllocationSource === 'manual' && meta.restCategory === report.category) {
      delete next.restCategory;
      delete next.restAllocationSource;
    }
    if (secondary.length) {
      const [survivor, ...remaining] = secondary;
      const promoted = {...survivor};
      if (promoted.mixedOvertimeOriginalId === reportId) delete promoted.mixedOvertimeOriginalId;
      const baseShift = roster[date];
      const rest = ['休','國','例','颱','選'].includes(promoted.category) ||
        promoted.category === '代' && !['早','中','晚'].includes(baseShift);
      const canonicalTime = value => {
        const [hour, minute = '00'] = String(value).split(':');
        return (hour === '24' ? '00' : hour.padStart(2,'0')) + ':' + minute;
      };
      const overtimeStart = canonicalTime(promoted.overtimeStart);
      const overtimeEnd = canonicalTime(promoted.overtimeEnd);
      const startHour = Number(overtimeStart.slice(0,2));
      const assigned = rest ? (startHour < 8 ? '晚' : startHour < 16 ? '早' : '中') : baseShift;
      if (rest && schedule[date] === meta.overtimeAssignedShift) roster[date] = assigned;
      Object.assign(next, {
        overtimeReport:promoted,
        type:promoted.category === '代' ? 'substitute' : 'overtime',
        overtime:true,
        overtimeType:rest ? 'rest' : 'extended',
        overtimeOriginalShift:rest ? '休' : baseShift,
        reportOriginalShift:baseShift,
        overtimeAssignedShift:assigned,
        overtimeStart,
        overtimeEnd,
        overtimeDate:promoted.overtimeDate || date,
        note:promoted.note || ''
      });
      if (remaining.length) next.overtimeReports = remaining;
      delete next.overtimeExcluded;
      delete next.overtimeDeletedAt;
    } else {
      next.overtimeExcluded = true;
      next.overtimeDeletedAt = at;
    }
  }
  const updated = rows.slice();
  updated[index] = {...original, schedule:roster};
  return {rows:updated, report, affected:[empId]};
}

/**
 * Called from the authenticated schedule write router under its existing lock.
 * Reuse the internal leave-write permit only for this server-built schedule.
 */
function p79DeleteReportById_(ss, data, session, rows, empId, date) {
  const month = date.slice(0, 7);
  const reportId = String(data.expectedReportId || '').trim();
  const employee = p79GetEmployeeMasterCached_(ss).find(e => normalizeEmpId_(e.empId) === empId);
  if (!employee || !p79CanReadScopedEmployee_(session, 'schedule', employee) ||
      !p79CanReadScopedEmployee_(session, 'workhours', employee)) throw Error('人員不在此帳號可管理範圍');
  const getMeta = monthRows => monthRows.find(row => normalizeEmpId_(row.empId) === empId)
    ?.schedule?.__meta?.[date];
  const auditFor = meta => (meta?.overtimeRevocations || []).find(a =>
    a.confirmed === true && a.reportId === reportId && a.empId === empId && a.date === date);
  const contains = meta => [meta?.overtimeReport, ...(meta?.overtimeReports || [])]
    .some(report => report?.id === reportId);
  const receipt = (audit, duplicate) => ({ok:true, empId, date, reportId,
    affectedEmployeeIds:[empId], reportDeletionVerified:true, duplicate,
    revocationVerified:audit.reason === '休假超額', revocation:audit});
  const original = getMeta(rows);
  const previous = auditFor(original);
  if (previous && !contains(original)) {
    if (previous.source === 'deleteOvertimeAssignment' && previous.eventId) {
      const journal = p79OtHistoryJournal_(ss, month, true);
      p79OtHistoryAppend_(journal, [previous], 'COMMITTED');
    }
    return receipt(previous, true);
  }
  const revision = [getScheduleSyncRevision_(), getLeaveSyncRevision_(), getEmployeeAuthRevision_(), month].join(':');
  if (!data.expectedRevision || data.expectedRevision !== revision)
    throw Error('班表或代班資料已更新，請重新整理後再刪除');
  const at = new Date().toISOString();
  const plan = p79PlanReportDeletion_(rows, empId, date, reportId, at);
  const payload = schedules => ({month, schedules, expectedEmployeeCount:schedules.length});
  const next = getMeta(plan.rows);
  const quotaAudit = data.reason === 'rest_quota_excess'
    ? p79OvertimeRevocationAudit_(rows, empId, date, reportId, session).audit : null;
  const snapshot = meta => {
    const result = {...meta};
    for (const key of ['overtimeRevocations','overtimeAmendments','overtimeRevisions']) delete result[key];
    return p79OtHistoryCopy_(result);
  };
  const event = {
    ...quotaAudit, version:1, eventId:Utilities.getUuid(), confirmed:true, at,
    actorEmpId:normalizeEmpId_(session.empId), actor:String(session.name||session.empId),
    empId, date, reportId, action:'deleted', reason:quotaAudit?.reason || '刪除加班申報',
    report:p79OtHistoryCopy_(plan.report), note:String(plan.report.note ?? original.note ?? ''),
    originalShift:original.reportOriginalShift ?? original.overtimeOriginalShift ?? '',
    source:'deleteOvertimeAssignment', before:snapshot(original), after:snapshot(next)
  };
  next.overtimeRevocations = [...(next.overtimeRevocations || []), event];
  const journal = p79OtHistoryJournal_(ss, month, true);
  p79OtHistoryAppend_(journal, [event], 'PREPARED');
  const write = schedules => p79WriteSchedulesWithoutHistory_(ss, payload(schedules), P79_LEAVE_DELETE_PERMIT_);
  try {
    write(plan.rows);
    const meta = getMeta(readScheduleMonthOnly_(ss, month) || []);
    const audit = auditFor(meta);
    const same = (a,b) => p79OtHistoryCanonical_(a) === p79OtHistoryCanonical_(b);
    if (!audit || contains(meta) || !same(audit,event) || !same(snapshot(meta),event.after)) {
      throw Error('原申報未通過正式班表讀回核對');
    }
    touchScheduleSyncRevision_();
    p79OtHistoryAppend_(journal, [event], 'COMMITTED');
    return receipt(audit, false);
  } catch (error) {
    try {
      write(rows);
      touchScheduleSyncRevision_();
    } catch (rollback) {
      throw Error('刪除及回復未確認，請重新讀取正式班表：' + error.message);
    }
    throw error;
  }
}

/** Apply to every incoming schedule sync, with formally persisted rows as the source of revocations. */
function p79AssertNoDeletedReportsInSchedule_(before, incoming) {
  const revoked = new Set();
  for (const row of before) {
    for (const meta of Object.values(row.schedule?.__meta || {})) {
      for (const event of meta?.overtimeRevocations || []) {
        if (event.confirmed === true && event.reportId) revoked.add(event.reportId);
      }
    }
  }
  if (!revoked.size) return;
  for (const row of incoming) {
    for (const meta of Object.values(row.schedule?.__meta || {})) {
      for (const report of [meta?.overtimeReport, ...(meta?.overtimeReports || [])]) {
        if (revoked.has(report?.id)) throw Error('此申報已撤銷，不能透過整月同步恢復舊申報');
      }
    }
  }
}
