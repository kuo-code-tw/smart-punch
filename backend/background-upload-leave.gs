/** An add must carry a stable leave ID and the condition that it is unused. */
function p79RunLeaveCreateBackgroundUpload_(ss, data, apply) {
  const session = userRequireTokenCore_(ss, data.token || data.userToken || data.gcToken || '');
  const owner = normalizeEmpId_(session.empId);
  const input = data.leave || data.record || data;
  if (!normalizeId_(input.id)) throw Error('背景請假需要固定單號');
  const leave = normalizeLeavePayload_(data);
  const {id, expectedVersion} = data.backgroundUpload;
  const request = {id, expectedVersion, action:'addLeaveRecord', leave};
  return p79RunBackgroundRoute_(ss, owner, request, {
    version: () => {
      const sheet = ss.getSheetByName(SHEET_LEAVE);
      return sheet && findRowById_(sheet, leave.id) >= 2 ? 'present' : 'absent';
    },
    apply: () => {
      // The legacy entry point allows an upsert. This route only permits creation.
      if (expectedVersion !== 'absent') {
        return {ok:false, conflict:true, error:'請假單號已存在，請重新讀取'};
      }
      const saved = apply();
      if (saved.ok !== true || saved.verified !== true || saved.id !== leave.id) {
        throw Error('請假寫入未通過正式讀回');
      }
      return {ok:true, action:'addLeaveRecord', id:saved.id, days:saved.days,
        verified:saved.verified, message:saved.message};
    }
  });
}

function p79BackgroundLeaveCoverVersion_() {
  return [getLeaveSyncRevision_(), getScheduleSyncRevision_(), getEmployeeAuthRevision_()].join(':');
}

function p79RunLeaveCoverBackgroundUpload_(ss, data, apply) {
  const session = gcRequireSystemPermission_(ss, data.token || data.gcToken || '', 'leave', 'manage');
  const owner = normalizeEmpId_(session.empId);
  const leaveId = String(data.leaveId || '').trim();
  const {id, expectedVersion} = data.backgroundUpload;
  const daily = Object.prototype.hasOwnProperty.call(data, 'dailyAssignments');
  if (!leaveId || !Array.isArray(data.workerIds) || (daily &&
      (typeof p79SaveDailyLeaveCoverAssignments_ !== 'function' ||
        !Array.isArray(data.dailyAssignments) || !data.dailyAssignments.length ||
        data.dailyAssignments.length > 62 || data.dailyAssignments.some(row =>
          !row || !Array.isArray(row.workerIds))))) {
    throw Error('缺少可核對的請假代班資料');
  }
  const leave = readLeaveRecords_(getSheetFast_(ss, SHEET_LEAVE, LEAVE_HEADERS))
    .find(row => String(row.id) === leaveId);
  const allowed = p79ScopeEmployeeIdSet_(ss, session, 'leave');
  const workers = daily ? data.workerIds.concat(...data.dailyAssignments.map(row => row.workerIds)) : data.workerIds;
  if (!leave || ![leave.empId,...workers].every(empId => allowed.has(normalizeEmpId_(empId)))) {
    throw Error('請假或代班人員不在此帳號可管理範圍');
  }
  const request = {id, expectedVersion, action:'saveLeaveCoverAssignment', leaveId,
    mode:data.mode, workerIds:data.workerIds, ...(daily ? {dailyAssignments:data.dailyAssignments} : {})};
  return p79RunBackgroundRoute_(ss, owner, request, {
    version:p79BackgroundLeaveCoverVersion_,
    apply:() => {
      const saved = apply();
      if (saved.ok !== true || String(saved.leaveId) !== leaveId ||
          (daily && saved.dailyAssignmentsSaved !== true)) throw Error('代班未通過正式讀回');
      if (daily) {
        SpreadsheetApp.flush();
        const rows = p79ReadLeaveCoverAssignments_(ss).filter(row => row.leaveId === leaveId);
        const verified = data.dailyAssignments.every(item => rows.some(row =>
          row.startDate <= item.date && item.date <= row.endDate &&
          row.mode === item.mode &&
          JSON.stringify(row.workerIds.map(normalizeEmpId_)) ===
            JSON.stringify(item.workerIds.map(normalizeEmpId_))));
        if (!verified) throw Error('逐日代班明細未通過正式讀回');
      }
      return {ok:true, action:'saveLeaveCoverAssignment', leaveId, mode:saved.mode,
        dates:saved.dates, message:saved.message, handoffDeferred:saved.handoffDeferred,
        ...(daily ? {dailyAssignmentsSaved:true} : {})};
    }
  });
}
