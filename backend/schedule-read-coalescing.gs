// Integration replacement for getScheduleDataSecure_ in GAS v158.
function getScheduleDataSecure_(existingSs, options) {
  const opt = options || {};
  const targetMonth = normalizeScheduleMonth_(opt.month || scheduleCurrentMonthKey_()) || scheduleCurrentMonthKey_();
  function readRevisionParts() {
    return [getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_()];
  }
  function monthCacheKey(parts) {
    return 'SCHEDULE_MONTH_V4_' + targetMonth + '_' + parts.join('_');
  }
  const requestedRevisions=readRevisionParts();
  const revision = [...requestedRevisions,targetMonth].join(':');
  const knownRevision = normalizeText_(opt.knownRevision || '');

  // V10.33：前端已經有同版本時直接回極小 JSON，不碰 Sheet / Drive。
  if (knownRevision && knownRevision === revision) {
    return jsonOutput({
      ok:true,
      action:'getScheduleDataSecure',
      month:targetMonth,
      revision:revision,
      notModified:true,
      cached:true,
      serverTime:Date.now()
    });
  }

  const lockRequestedAt=Date.now();
  const scopeSnapshot = result => jsonOutput(p79FilterScheduleSnapshot_(
    existingSs||getSpreadsheet_(true),opt.scopeSession,result));
  function readCached(parts) {
    const cached=p79FastCacheGetJson_(monthCacheKey(parts));
    if(!cached||!Array.isArray(cached.employees)||!Array.isArray(cached.schedules))return null;
    return Object.assign({},cached,{cached:true,revision:[...parts,targetMonth].join(':'),month:targetMonth,
      overtimeLinkedDelete:true,mixedRestExtensionV1:true,overtimeRevocationVersion:1,serverTime:Date.now()});
  }
  const cached=readCached(requestedRevisions);
  if(cached)return scopeSnapshot(cached);

  // V10.38：正式排班首次下載需容忍其他系統短暫持有 ScriptLock。
  // 此鎖只保護讀取期間的一致性；不更動任何編輯鎖、班別或儲存權限。
  // 先前 650ms 會在其他模組 / 心跳短暫佔用時頻繁回傳「排班資料正在寫入」。
  const lock = LockService.getScriptLock();
  let acquired=lock.tryLock(250);
  if(!acquired){
    const warm=readCached(readRevisionParts());
    if(warm)return scopeSnapshot(Object.assign(warm,{lockWaitMs:Date.now()-lockRequestedAt}));
    const remaining=8000-(Date.now()-lockRequestedAt);
    acquired=remaining>0&&lock.tryLock(remaining);
  }
  const lockWaitMs=Date.now()-lockRequestedAt;
  if (!acquired) {
    // Another reader may have published the correct snapshot at the timeout.
    // Recheck current revisions and reuse it without taking the global lock.
    const latestRevisions=readRevisionParts();
    const warm=readCached(latestRevisions);
    if(warm)return scopeSnapshot(Object.assign(warm,{lockWaitMs}));
    return jsonOutput({
      ok:false,
      retryable:true,
      action:'getScheduleDataSecure',
      month:targetMonth,
      lockWaitMs:lockWaitMs,
      revision:[...latestRevisions,targetMonth].join(':'),
      error:'雲端正處理其他操作，排班讀取等候 8 秒後仍未取得鎖，請稍後重新讀取'
    });
  }

  const result=Object.assign(readWithLock(),{lockWaitMs});
  return result.ok===true?scopeSnapshot(result):jsonOutput(result);

  function readWithLock() {
    try {
      // A preceding reader can fill the cache while this request waits for the lock.
      const revisions=readRevisionParts();
      const warm=readCached(revisions);
      if(warm)return warm;
      return readMonth(revisions);
    } finally {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  }

  function readMonth(revisions) {
    const [scheduleRevision,leaveRevision,employeeRevision]=revisions;
    const revision=[...revisions,targetMonth].join(':');
    const ss = existingSs || getSpreadsheet_(true);
    const rawEmployees = p79GetEmployeeMasterCached_(ss).filter(function(emp) {
      return normalizeEmpId_(emp.empId) !== 'ADMIN';
    });

    const employees = rawEmployees.map(function(emp) {
      const normalized = normalizeEmployeePayload_(emp);
      delete normalized.password;
      return normalized;
    });

    // 請假資料依 leave revision 快取，避免每次切月份都掃一次請假 Sheet。
    const leaveCacheKey = 'SCHEDULE_LEAVES_V2_' + leaveRevision;
    let leaveRecords = p79FastCacheGetJson_(leaveCacheKey);
    if (!Array.isArray(leaveRecords)) {
      leaveRecords = readLeaveRecords_(getSheetFast_(ss, SHEET_LEAVE, LEAVE_HEADERS));
      p79FastCachePutJson_(leaveCacheKey, leaveRecords, 300);
    }

    const result = {
      ok:true,
      action:'getScheduleDataSecure',
      overtimeLinkedDelete:true,
      mixedRestExtensionV1:true,
      overtimeRevocationVersion:1,
      month:targetMonth,
      revision:revision,
      scheduleRevision:scheduleRevision,
      leaveRevision:leaveRevision,
      employeeRevision:employeeRevision,
      employees:employees,
      employeeCount:employees.length,
      // V10.33：只回目前查看月份，不再掃全部歷史月份 Drive。
      schedules:readScheduleMonthOnly_(ss, targetMonth),
      scheduleGroups:getScheduleGroups_(),
      leaveRecords:leaveRecords,
      leaveCoverAssignments:p79ReadLeaveCoverAssignments_(ss),
      leaveCoverCancellations:p79LinkedCancellationViewsV102_(ss),
      // 出勤中狀態由 getScheduleAttendanceState 小端點獨立更新。
      todayAttendanceActiveEmpIds:[],
      cached:false,
      serverTime:Date.now()
    };

    // Some HR/leave writers use independent locks. Avoid caching a mixed-version read.
    if(readRevisionParts().some((part,index)=>part!==revisions[index])){
      return {ok:false,retryable:true,action:'getScheduleDataSecure',month:targetMonth,
        error:'讀取期間雲端資料已更新，請稍後重新讀取'};
    }
    p79FastCachePutJson_(monthCacheKey(revisions), result, 300);
    return result;
  }
}
