function p79DeleteOvertimeAssignment_(ss,data){
  const token=data.gcToken||data.token||'';
  const session=gcRequireSystemPermission_(ss,token,'schedule','manage');
  gcRequireSystemPermission_(ss,token,'workhours','manage');
  const empId=normalizeEmpId_(data.empId),date=p79DateOnly_(data.date),month=date.slice(0,7);
  if(!empId||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error('缺少有效的加班人員或日期');
  const rows=readScheduleMonthOnly_(ss,month)||[];
  if(String(data.expectedReportId||'').trim()){
    return p79DeleteReportById_(ss,data,session,rows,empId,date);
  }
  if(data.reason==='rest_quota_excess')throw Error('缺少原申報識別碼，未撤銷');
  const revision=[getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),month].join(':');
  if(!data.expectedRevision||data.expectedRevision!==revision)throw new Error('班表或代班資料已更新，請重新整理後再刪除');
  const target=rows.find(row=>normalizeEmpId_(row.empId)===empId);
  const meta=target?.schedule?.__meta?.[date];
  if(meta?.overtimeReport||(meta?.overtimeReports||[]).some(report=>report?.id)){
    throw Error('缺少原申報識別碼，未刪除');
  }
  if(!rows.some(function(row){return normalizeEmpId_(row.empId)===empId;}))throw new Error('找不到該人員的正式班表');
  const sheet=ss.getSheetByName(P79_LEAVE_COVER_SHEET);
  const covers=sheet&&sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,P79_LEAVE_COVER_HEADERS.length).getValues():[];
  if(p79ReadLeaveCoverAssignments_(ss).some(function(c){return date>=c.startDate&&date<=c.endDate&&(normalizeEmpId_(c.leaveEmpId)===empId||(c.workerIds||[]).some(function(id){return normalizeEmpId_(id)===empId;}));}))throw Error('此日期仍連結請假與代班，請先到請假管理完成連動刪除，再修改排班或刪除加班');
 const plan=p79OvertimeDeletionPlan_(rows,covers,empId,date);
  const master=p79GetEmployeeMasterCached_(ss);
  plan.affected.forEach(function(id){const employee=master.find(function(e){return normalizeEmpId_(e.empId)===id;});if(!employee||!p79CanReadScopedEmployee_(session,'schedule',employee)||!p79CanReadScopedEmployee_(session,'workhours',employee))throw new Error('對應代班人員不在此帳號可管理範圍');});
  try{
    syncSchedules_(ss,{month:month,schedules:plan.rows,expectedEmployeeCount:plan.rows.length});
    if(sheet)p79WriteLeaveCoverRows_(sheet,plan.covers);
    touchLeaveSyncRevision_();touchScheduleSyncRevision_();
  }catch(error){
    try{syncSchedules_(ss,{month:month,schedules:rows,expectedEmployeeCount:rows.length});if(sheet)p79WriteLeaveCoverRows_(sheet,covers);}catch(rollback){throw new Error('刪除未完成且回復未確認，請重新載入核對：'+error.message);}
    throw error;
  }
  return {ok:true,date:date,empId:empId,affectedEmployeeIds:plan.affected,revocationVerified:false,revocation:null,message:'當日加班及對應代班安排已取消，可重新申報'};
}

