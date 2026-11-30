// The two segments share the same authoritative roster cell and write receipt.
function p79MixedOvertimeRules_(date, original, rules, attendance) {
  const hour = 3600000;
  const base = Date.parse(date + 'T00:00:00+08:00');
  const {start, end} = attendance;
  const cutoff = Math.floor((end + 15 * 60000) / hour) * hour;
  const restRules = rules.filter(r => r[0] === '休' &&
    (!r[9] || r[9] === '休息日加班') && Number(r[2]) === 8);
  const originalRules = restRules.filter(r => r[1] === original.code &&
    p79DirectMinute_(r[6]) === p79DirectMinute_(original.overtimeStart) &&
    p79DirectMinute_(r[7]) === p79DirectMinute_(original.overtimeEnd));
  if (originalRules.length !== 1) throw Error('原休息日換算規則無法唯一確認');
  const originalSpan = p79DirectRuleEnvelope_(date, originalRules[0]).overtime;
  const extensions = rules.filter(r => r[0] === '延' &&
    (!r[9] || ['平日延時加班','平日延長加班'].includes(r[9])) && Number(r[2]) === 4 &&
    !p79V145SpecialExtension_(r));
  const choices = [];
  for (const rest of restRules) {
    const [restStart, restEnd] = p79DirectRuleEnvelope_(date, rest).overtime;
    if (restEnd - restStart !== 8 * hour) continue;
    for (const extension of extensions) {
      const [normalStart, normalEnd] = p79DirectInterval_(date, extension[4], extension[5]);
      if (normalStart !== restStart || normalEnd !== restEnd) continue;
      const envelope = p79DirectRuleEnvelope_(date, extension);
      if (envelope.overtime[1] - envelope.overtime[0] !== 4 * hour ||
          envelope.start < base || envelope.end - envelope.start !== 12 * hour ||
          Math.abs(start - envelope.start) > 45 * 60000 ||
          Math.abs(end - envelope.end) > 45 * 60000 || cutoff < envelope.end) continue;
      const anchored = originalSpan[0] === restStart && originalSpan[1] === restEnd ||
        originalSpan[0] === envelope.start && originalSpan[1] === envelope.end;
      if (anchored || originalSpan[1] - originalSpan[0] === 8 * hour) {
        choices.push({rest, extension, envelope, anchored});
      }
    }
  }
  const preferred = choices.some(choice => choice.anchored) ? choices.filter(choice => choice.anchored) : choices;
  if (preferred.length !== 1) throw Error('完整打卡無法唯一對應休息日8小時與延時4小時');
  const choice = preferred[0];
  for (const row of [choice.rest, choice.extension]) {
    if (row[3] == null || String(row[3]).trim() === '' ||
        !Number.isFinite(Number(row[3])) || Number(row[3]) < 0 || Number(row[3]) > 100) {
      throw Error('混合加班分段換算時數待核');
    }
  }
  return choice;
}

// Convert the existing reservation in place. The monthly ledger counts
// the primary rest report once per roster date, including saved preplans.
function p79MixedMonthlyRestQuota_(meta, original, date) {
  const notes = [original.note, meta.note].map(note => String(note || ''));
  const crossMonth = notes.filter(note => /跨月補報/.test(note));
  const monthly = notes.filter(note => /每月未休假|未休假加班預排/.test(note));
  if (!crossMonth.length && !monthly.length) return null;

  const sourceMonth = date.slice(0, 7);
  const month = '20\\d{2}-(?:0[1-9]|1[0-2])';
  const backfill = new RegExp('跨月補報[（(]\\s*(' + month +
    ')\\s*補報[，,]\\s*原加班歸屬\\s*(' + month + ')\\s*[）)]');
  const handlingMonths = new Set();
  for (const note of crossMonth) {
    const match = note.match(backfill);
    if (!match || match[2] !== sourceMonth || match[1] <= sourceMonth) {
      throw Error('跨月補報的原加班歸屬或處理月份無法核對');
    }
    handlingMonths.add(match[1]);
  }
  if (handlingMonths.size > 1 || monthly.some(note => {
    const recorded = note.match(new RegExp(month, 'g')) || [];
    return recorded.some(value => value !== sourceMonth);
  })) throw Error('原未休假預排的歸屬月份不一致');
  if (meta.restCategory && meta.restCategory !== original.category) {
    throw Error('原未休假預排與正式假別額度不一致');
  }
  return {sourceMonth, handlingMonth:handlingMonths.values().next().value || sourceMonth,
    category:original.category, hours:Number(original.declaredHours)};
}

// A dated, approved assignment blocks only the window it actually covers.
function p79AssertMixedLeaveCoverWindow_(rows, request, envelope, covers, leaves) {
  const {date, empId} = request;
  const ranges = {早:[8,16], 中:[16,24], 晚:[24,32]};
  const hour = 3600000;
  const base = Date.parse(date + 'T00:00:00+08:00');
  const dayAt = instant => new Date(instant + 8 * hour).toISOString().slice(0,10);
  const firstDay = dayAt(base - 24 * hour);
  const lastDay = dayAt(envelope.end - 1);
  for (const cover of covers) {
    const index = (cover.workerIds || []).map(normalizeEmpId_).indexOf(empId);
    if (index < 0 || cover.endDate < firstDay || cover.startDate > lastDay) continue;
    const leave = leaves.find(item => String(item.id) === String(cover.leaveId) &&
      normalizeEmpId_(item.empId) === normalizeEmpId_(cover.leaveEmpId) && item.status === '已核准');
    if (!leave) continue;
    const leaveStart = p79DateOnly_(leave.startDate || leave.startTime);
    const leaveEnd = p79DateOnly_(leave.endDate || leave.endTime || leaveStart);
    for (let midnight = base - 24 * hour; dayAt(midnight) <= lastDay; midnight += 24 * hour) {
      const day = dayAt(midnight);
      if (day < cover.startDate || day > cover.endDate || day < leaveStart || day > leaveEnd) continue;
      const target = rows.find(row => normalizeEmpId_(row.empId) === normalizeEmpId_(cover.leaveEmpId) &&
        p79DirectCoverShiftV107_(row,day));
      const shift = p79DirectCoverShiftV107_(target,day);
      const bounds = ranges[shift];
      if (!bounds) throw Error(day + ' 已核准的代班原班別無法確認，請核對代班時段');
      const split = cover.mode === 'two';
      const start = midnight + (bounds[0] + (split ? 4 * index : 0)) * hour;
      const end = start + (split ? 4 : 8) * hour;
      if (start < envelope.end && envelope.start < end) {
        const stamp = instant => new Date(instant + 8 * hour).toISOString().slice(0,16).replace('T',' ');
        throw Error(day + ' 原請假日的核准代班時段 ' + stamp(start) + ' 至 ' + stamp(end) +
          ' 與本人加班重疊，請核對代班歸屬');
      }
    }
  }
}

function p79PlanMixedOvertime_(rows, guardRows, request, attendance, covers, leaves, specialDays) {
  const {date, id, empId, rules} = request;
  const schedule = rows.find(row => normalizeEmpId_(row.empId) === empId)?.schedule;
  const meta = schedule?.__meta?.[date], original = meta?.overtimeReport;
  const secondaryId = id + '-MIX-EXT';
  if (!original || original.id !== id || original.planned !== true || original.category !== '休' ||
      Number(original.declaredHours) !== 8 || original.code !== request.expectedOriginalCode ||
      request.replaceReportId !== id || secondaryId.length > 80 ||
      meta.overtimeExcluded || meta.overtimeReports?.length ||
      meta.forEmpId || meta.coverAssignmentId || meta.leaveId || original.leaveId || original.forEmpId ||
      p79OtAutoApproved_(original) ||
      ['workDate','overtimeDate','coverDate'].some(key => String(original[key] || date) !== date) ||
      p79PlannedRestOriginalForAuto_(meta) !== '休') {
    throw Error('原預排、休息日或既有關聯需要核對');
  }
  const quota = p79MixedMonthlyRestQuota_(meta, original, date);
  const {rest, extension, envelope} = p79MixedOvertimeRules_(date, original, rules, attendance);
  if (quota && (rest[0] !== quota.category || Number(rest[2]) !== quota.hours)) {
    throw Error('混合加班的休息日段須沿用同一筆未休假額度');
  }
  if (request.expectedRules && JSON.stringify([rest,extension].map(r => r.slice(0,10).map(String))) !==
      JSON.stringify(request.expectedRules)) throw Error('混合加班換算規則已變更');
  const firstDay = new Date(Math.min(attendance.start, envelope.start) + 8 * 3600000).toISOString().slice(0, 10);
  const lastDay = new Date(Math.max(attendance.end, envelope.end - 1) + 8 * 3600000).toISOString().slice(0, 10);
  if (specialDays.some(day => day >= firstDay && day <= lastDay)) throw Error('涉及特殊日，請沿用特殊日核對');
  p79AssertMixedLeaveCoverWindow_(guardRows, request, envelope, covers, leaves);
  p79AssertOvertimeReportNotRevoked_(guardRows, secondaryId);
  for (const row of guardRows) {
    for (const day of Object.values(row.schedule?.__meta || {})) {
      if ([day?.overtimeReport, ...(day?.overtimeReports || [])].some(report => report?.id === secondaryId)) {
        throw Error('混合加班分段識別碼已存在');
      }
    }
  }
  const common = {id, empId, date, month: date.slice(0, 7), planned:false, replaceReportId:id, note:original.note || ''};
  for (const rule of [rest, extension]) {
    p79AssertElectionNoOverlapV140_(guardRows, {...common, specialPairV145:true}, rule);
  }
  const primary = p79PlanDirectReport_(rows, common, rest, attendance, covers, leaves, []);
  const extra = p79PlanDirectReport_(rows, {...common, id:secondaryId, replaceReportId:id, note:''}, extension, attendance, covers, leaves, []);
  const next = primary.rows.find(row => normalizeEmpId_(row.empId) === empId).schedule.__meta[date];
  const clock = instant => {
    const minute = (instant / 60000 + 480) % 1440;
    const hour = Math.floor(minute / 60);
    return String(hour || 24).padStart(2,'0') + (minute % 60 ? ':'+String(minute % 60).padStart(2,'0') : '');
  };
  next.overtimeReport.mixedOvertimeExtensionId = secondaryId;
  next.overtimeReport.mixedOvertimeAttendanceCode = '休'+clock(envelope.start)+'-'+clock(envelope.end);
  if (Object.prototype.hasOwnProperty.call(meta, 'note')) next.note = meta.note;
  if (quota) next.overtimeReport.mixedMonthlyRestQuota = quota;
  next.overtimeReports = [{...extra.report, mixedOvertimeOriginalId:id}];
  return {rows:primary.rows, rest, extension, secondaryId, quota, originalNote:common.note, rosterNote:next.note};
}

function p79MixedOvertimeReceipt_(meta, request, plan, attendance) {
  const report = meta?.overtimeReport;
  const secondary = meta?.overtimeReports?.[0];
  const datesAndPunchesMatch = item => item?.planned === false &&
    item.workDate === request.date && item.overtimeDate === request.date &&
    item.attendanceInId === attendance.inId && item.attendanceOutId === attendance.outId;
  if (meta?.overtimeReports?.length !== 1 ||
      report?.mixedOvertimeExtensionId !== plan.secondaryId || secondary?.mixedOvertimeOriginalId !== request.id ||
      !p79DirectConversionReceipt_(report, request.id, plan.rest) ||
      !p79DirectConversionReceipt_(secondary, plan.secondaryId, plan.extension) ||
      ![report, secondary].every(datesAndPunchesMatch) ||
      report.note !== plan.originalNote || meta.note !== plan.rosterNote ||
      (plan.quota && (meta.restQuotaOvertime !== true || meta.restCategory !== plan.quota.category ||
        Object.keys(plan.quota).some(key => report.mixedMonthlyRestQuota?.[key] !== plan.quota[key]))) ||
      secondary.mixedMonthlyRestQuota != null || (plan.quota && secondary.note)) {
    throw Error('混合加班兩段未通過正式讀回核對，請保留原申報編號');
  }
  return [report, secondary];
}

// Runs under the existing direct-report ScriptLock after official punch lookup.
function p79SaveMixedOvertime_(ss, session, rows, request, attendance, covers, leaves) {
  const revision = () => [getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),request.month].join(':');
  const months = new Set();
  const base = Date.parse(request.date + 'T00:00:00Z');
  for (const offset of [-2,-1,1,2]) {
    const month = new Date(base + offset * 86400000).toISOString().slice(0,7);
    if (month !== request.month) months.add(month);
  }
  const guardRows = rows.concat(...[...months].map(month => readScheduleMonthOnly_(ss,month) || []));
  const specialDays = p79SpecialDaysReadFromSheet_(ss).rows.map(row => row.date);
  specialDays.push(P79_SPECIAL_DAYS_DEFAULT_ELECTION);
  if (!attendance || attendance.start !== request.expectedPunchStart || attendance.end !== request.expectedPunchEnd ||
      !Array.isArray(request.expectedRules)) throw Error('正式打卡或換算規則已變更，請重新核對');
  const plan = p79PlanMixedOvertime_(rows, guardRows, request, attendance, covers, leaves, specialDays);
  if (request.expectedRevision !== revision()) throw Error('班表或請假資料已更新，請重新讀取再申報');
  P79_OT_HISTORY_ACTOR_ = {empId:session.empId,name:session.name};
  const result = syncSchedules_(ss,{month:request.month,schedules:plan.rows,expectedEmployeeCount:plan.rows.length},P79_LEAVE_DELETE_PERMIT_);
  if (result.overtimeHistoryVerified !== true) throw Error('混合加班異動稽核尚未確認');
  const saved = readScheduleMonthOnly_(ss,request.month).find(row => normalizeEmpId_(row.empId) === request.empId);
  const day = saved?.schedule?.__meta?.[request.date];
  const reports = p79MixedOvertimeReceipt_(day, request, plan, attendance);
  return {ok:true,id:request.id,empId:request.empId,date:request.date,workDate:request.date,
    overtimeDate:request.date,report:reports[0],reports,day,revision:revision(),directOvertimeSaved:true};
}
