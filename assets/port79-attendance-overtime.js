(function(g){
'use strict';
const id=x=>String(x||'').trim().toUpperCase();
let opening=false;
function context(){
 return {config:()=>sysConfig,gasUrl:()=>getActiveGasUrl(),token:()=>getAttendanceEmployeeMasterToken(),employees:()=>getAdminVisibleEmployees(),canReport:()=>p79CanReportOvertime(),canEditRules:()=>p79CanManageOvertime(),persistConfig:()=>saveConfig(),saveReport:save};
}
async function request(action,payload=null){
 const token=getAttendanceEmployeeMasterToken(),url=getActiveGasUrl();if(!token||!p79CanReportOvertime())throw Error('沒有加班申報權限，請重新登入核對');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
 try{
  const response=await fetch(url,payload?{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,token,gcToken:token,...payload}),signal:controller.signal}:{cache:'no-store',signal:controller.signal});
  const result=await response.json();
  if(!response.ok||result.ok!==true)throw Error(result.error||'雲端核對未完成');
  if(getAttendanceEmployeeMasterToken()!==token||getActiveGasUrl()!==url||!p79CanReportOvertime())throw Error('登入或資料來源已變更，請重新開啟申報');
  return result;
 }finally{clearTimeout(timer)}
}
async function readContext(empId,date){
 // Each request has its own parameters; overlapping dialog operations cannot share mutable state.
 return requestContext({month:date.slice(0,7),empId,date});
}
async function requestContext(params){
 const token=getAttendanceEmployeeMasterToken(),url=getActiveGasUrl();if(!token||!p79CanReportOvertime())throw Error('沒有加班申報權限');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
 try{
  const response=await fetch(url+'?'+new URLSearchParams({action:'getOvertimeReportContext',token,gcToken:token,...params,_:String(Date.now())}),{cache:'no-store',signal:controller.signal});
  const data=await response.json();if(!response.ok||data.ok!==true)throw Error(data.error||'出勤與班表核對失敗');
  if(token!==getAttendanceEmployeeMasterToken()||url!==getActiveGasUrl()||!p79CanReportOvertime())throw Error('登入或資料來源已變更');return data;
 }finally{clearTimeout(timer)}
}
async function refreshSpecialDates(){
 const token=getAttendanceEmployeeMasterToken(),url=getActiveGasUrl();
 if(!token||!p79CanReportOvertime()||typeof g.P79SpecialOvertime?.refreshCloudDates!=='function')throw Error('正式特殊日期未確認');
 return g.P79SpecialOvertime.refreshCloudDates(url,token,()=>getAttendanceEmployeeMasterToken()===token&&getActiveGasUrl()===url&&p79CanReportOvertime());
}
function ruleRow(r){return [r.category,r.code,r.declaredHours,r.convertedHours??'',r.normalStart||'',r.normalEnd||'',r.overtimeStart,r.overtimeEnd,r.position||'full',r.typeName||''];}
function buildOfficialOvertimeRows(cloud,empId){
 const employeeId=id(empId);
 const records=(cloud?.records||[]).filter(record=>employeeId&&id(record.empId)===employeeId);
 return buildDailyAttendanceRows(records.map(record=>({...record,__p79PairIdentity:employeeId})));
}
// Open punches are evidence for a plan only, never a synthetic IN/OUT pair.
function openPunch(cloud,empId,date,visibleId,expectedStart){
 const now=Date.now(),base=Date.parse(date+'T00:00:00+08:00');
 const rows=buildOfficialOvertimeRows(cloud,empId);
 const matches=rows.filter(row=>String(row.clockIn?.id||'')===String(visibleId||''));
 const row=matches[0],start=row?.clockIn&&getAttendanceTimestamp(row.clockIn);
 const day=row&&String(row.accountingDateKey||row.dateKey||(Number.isFinite(start)?new Date(start+8*3600000).toISOString().slice(0,10):'')).replaceAll('/','-');
 if(!visibleId||matches.length!==1||!row?.clockIn||row.clockOut||row.overlapIssue||row.pairingIssue||row.timePrecisionIssue||
  !Number.isFinite(start)||!Number.isFinite(base)||day!==date||start>now||now-start>18*3600000||
  (expectedStart!=null&&start!==expectedStart))throw Error('正式簽到已變更、班次已結束或打卡待核對；請重新讀取考勤');
 return {row,start};
}
function activeReports(meta={}){
 return [...new Map([meta.overtimeReport,...(meta.overtimeReports||[])].filter(r=>P79Overtime.activeSavedOvertimeReport(r,meta)).map(r=>[String(r.id),r])).values()];
}
function singlePlan(meta={}){
 const active=activeReports(meta),r=active[0];
 return active.length===1&&r===meta.overtimeReport&&r.planned===true&&!r.approved&&!r.approvalId&&!['approvalStatus','approvedBy','approvedAt','reviewedBy','reviewedAt'].some(k=>String(r[k]??'').trim()!=='')?r:null;
}
function verifyPlanPair(cloud,empId,date,visible,roster,saved){
 const pair=p79OfficialOvertimePair(cloud,empId,date,visible,roster,saved);
 if(pair.row.timePrecisionIssue||pair.row.timeCheckRequired||!visible.clockIn?.id||!visible.clockOut?.id||
  String(pair.row.clockIn.id)!==String(visible.clockIn.id)||String(pair.row.clockOut.id)!==String(visible.clockOut.id))
  throw Error('正式打卡已變更，請重新讀取考勤');
 return pair;
}
// Only the affected employee/day is read after an OUT appears. Coalesce repeated
// renders and bound concurrency; never write, promote, revoke or scan months here.
const reviewChecks=new Map(),reviewQueue=[];let reviewRunning=0;
function completedPlanCheck({row,employee,date,plan}){
 if(!row.clockIn?.id||!row.clockOut?.id||!plan?.id||!p79CanReportOvertime()||!getAdminVisibleEmployees().some(e=>id(e.empId)===id(employee.empId)))return null;
 const token=getAttendanceEmployeeMasterToken(),url=getActiveGasUrl();
 const key=JSON.stringify([token,url,id(employee.empId),date,plan,row.clockIn.id,row.clockOut.id,getAttendanceTimestamp(row.clockIn),getAttendanceTimestamp(row.clockOut)]);
 let state=reviewChecks.get(key);if(state)return state;
 if(reviewChecks.size>=1024){for(const [k,v] of reviewChecks)if(v.status!=='pending'){reviewChecks.delete(k);break;}}
 state={status:'pending'};reviewChecks.set(key,state);
 reviewQueue.push(async()=>{
  try{
   if(token!==getAttendanceEmployeeMasterToken()||url!==getActiveGasUrl())throw Error('登入已變更');
   const cloud=await readContext(employee.empId,date),roster=cloud.schedules?.find(r=>id(r.empId)===id(employee.empId))?.schedule;
   const saved=singlePlan(roster?.__meta?.[date]);if(!saved||saved.id!==plan.id)throw Error('原預排已變更或撤回');
   const pair=verifyPlanPair(cloud,employee.empId,date,row,roster,saved);
   state.status='ready';
   state.issue=P79Overtime.ruleAttendanceIssue(pair.start,pair.end,date,ruleRow(saved),roster);
  }catch(e){state.status='blocked';state.issue=String(e.message||e);}
  finally{if(token===getAttendanceEmployeeMasterToken()&&url===getActiveGasUrl()&&typeof p79QueueAttendanceOvertimeRepaint==='function')p79QueueAttendanceOvertimeRepaint();}
 });drainReviews();return state;
}
function drainReviews(){while(reviewRunning<2&&reviewQueue.length){reviewRunning++;Promise.resolve().then(reviewQueue.shift()).finally(()=>{reviewRunning--;drainReviews();});}}
async function save(draft){
 const token=getAttendanceEmployeeMasterToken(),url=getActiveGasUrl();
 const authorized=()=>token===getAttendanceEmployeeMasterToken()&&url===getActiveGasUrl()&&p79CanReportOvertime()&&getAdminVisibleEmployees().some(e=>id(e.empId)===id(draft.empId));
 if(!authorized()||draft.gasUrl&&draft.gasUrl!==url)throw Error('沒有此人員的加班申報權限');
 const plan=draft.attendanceOpenPlan===true&&draft.manualPlan===true,review=draft.attendancePlanReview===true&&draft.plannedReview===true;
 if(draft.manualPlan===true&&!plan||draft.plannedReview===true&&!review)throw Error('申報模式已變更，請重新開啟');
 const cloud=P79Overtime.takeSaveContext?.(draft)||await readContext(draft.empId,draft.date);
 if(!authorized()||cloud.revision==null)throw Error('班表版本或登入尚未確認，未送出申報');
 const roster=cloud.schedules?.find(r=>id(r.empId)===id(draft.empId))?.schedule;
 if(!roster)throw Error('正式班表尚未確認');
 const meta=roster.__meta?.[draft.date]||{},previous=meta.overtimeReport,active=activeReports(meta);
 if((meta.overtimeRevocations||[]).some(r=>r.confirmed===true&&String(r.reportId)===String(draft.id)))throw Error('原申報已撤回，不重新送出');
 const same=active.find(r=>String(r.id)===String(draft.id));
 if(same&&same.category===draft.rule.category&&same.code===draft.rule.code&&(!plan&&!review||same.planned===plan)){
  if(plan||review){P79Overtime.verifySavedReport(draft,{report:same});if(String(same.note||'').trim()!==String(draft.note||'').trim()||String(same.forEmpId||'')!==String(draft.forEmpId||''))throw Error('原申報內容已變更，請核對原紀錄');}
  if(!review||same.planned===false)return {ok:true,directOvertimeSaved:true,id:draft.id,report:same};
 }
 if(active.some(r=>String(r.id)!==String(draft.id))||(!review&&active.length))throw Error('當日已有有效預排或申報，保留原紀錄');
 if(review&&(!singlePlan(meta)||String(previous.id)!==String(draft.id)||previous.category!==draft.expectedOriginalCategory||previous.code!==draft.expectedOriginalCode))throw Error('原預排已變更、撤回或核准，不建立第二筆');
 if((plan||review)&&((draft.overtimeDate&&draft.overtimeDate!==draft.date)||(draft.coverDate&&draft.coverDate!==draft.date)))throw Error('跨日歸屬或拆段請沿用工時管理原申報核對');
 // Monthly quota or linked/split review must stay on its existing specialised route.
 const monthly=g.P79MonthlyRest;
 if(plan||review){
  if(!monthly?.monthlyQuotaRequiresCheck)throw Error('加班額度核對模組尚未載入');
  const issue=monthly?.monthlyRestDraftHoursIssue?.(draft,meta)||monthly?.electionMonthlyRestWriteIssue?.(draft,meta);
  if(issue)throw Error(issue);
  if(monthly?.monthlyQuotaRequiresCheck?.(draft,meta,cloud)||draft.monthlyRestEightHour||draft.monthlyRestPlanMonth)throw Error('此筆涉及未休假額度，請於工時管理原預排流程核對');
 }
 let pair=null;
 if(plan){
  openPunch(cloud,draft.empId,draft.date,draft.expectedInId,draft.expectedPunchStart);
  if(P79Overtime.specialFullRuleKind(draft.rule)||P79Overtime.specialExtensionKind(ruleRow(draft.rule))){await refreshSpecialDates();if(P79Overtime.specialFullRuleKind(draft.rule)&&!P79Overtime.specialFullRuleAllowed(draft.date,draft.rule))throw Error('正式特殊日期與規則不符');}
 }else{
  const officialRows=buildOfficialOvertimeRows(cloud,draft.empId);
  if(officialRows.some(row=>row.overlapIssue && String(row.accountingDateKey||row.dateKey||'').replaceAll('/','-')===draft.date))throw Error('同一工作日有重疊出勤班次，已停止加班申報；請先核對完整原始打卡');
  const pairs=officialRows.filter(r=>r.clockIn&&r.clockOut).map(row=>({row,start:getAttendanceTimestamp(row.clockIn),end:getAttendanceTimestamp(row.clockOut)})).filter(p=>P79Overtime.overtimeMinutes(p.start,p.end,draft.date,{overtimeReport:draft.rule})>0);
  if(pairs.length!==1)throw Error(pairs.length?'有多組出勤配對，請先核對考勤':'尚無包含所選時段的完整出勤，請先核對考勤');
  pair=pairs[0];if(pair.row.pairingIssue||pair.end-pair.start>18*3600000)throw Error('出勤配對待核對，未送出申報');
  if(review&&(pair.row.overlapIssue||pair.row.timePrecisionIssue||pair.row.timeCheckRequired||pair.start!==draft.expectedPunchStart||pair.end!==draft.expectedPunchEnd||String(pair.row.clockIn.id)!==draft.expectedInId||String(pair.row.clockOut.id)!==draft.expectedOutId))throw Error('實際打卡已變更，請重新核對原預排');
  if(review&&(previous.leaveId||previous.leaveHandoffId||previous.forEmpId||draft.leaveHandoffId||draft.forEmpId))throw Error('代班關聯請於工時管理沿用原申報核對');
  if(P79Overtime.specialFullRuleKind(draft.rule)||P79Overtime.specialExtensionKind(ruleRow(draft.rule))||review)await refreshSpecialDates();
  const issue=P79Overtime.ruleAttendanceIssue(pair.start,pair.end,draft.date,ruleRow(draft.rule),roster);if(issue)throw Error(issue);
  if(review){
   const election=P79Overtime.plannedElectionReview?.(pair.start,pair.end,draft.date,roster,P79Overtime.activeReportRules());
   if(election&&!P79Overtime.isElectionRule(draft.rule))throw Error('實際出勤涉及選舉日，請依正式規則核對');
   const matched=g.P79OvertimeShiftMatch?.resolve?.({date:draft.date,roster,report:draft.rule,rules:[ruleRow(draft.rule)],start:pair.start,end:pair.end,attendanceIssue:false});
   if(!P79Overtime.isElectionRule(draft.rule)&&(!matched?.confirmed||matched.state!=='completed'||matched.suggested?.code!==draft.rule.code||matched.suggested?.category!==draft.rule.category))throw Error('申報時段與正式考勤尚未吻合，請在工時管理核對原預排');
  }
 }
 if(!authorized())throw Error('登入或權限已變更，未送出');
 const result=await request('saveOvertimeReportDirect',{id:draft.id,empId:draft.empId,date:draft.date,category:draft.rule.category,code:draft.rule.code,typeName:draft.rule.typeName,forEmpId:draft.forEmpId||'',leaveHandoffId:draft.leaveHandoffId||'',note:draft.note||'',expectedRevision:cloud.revision,replaceReportId:review?previous.id:'',planned:plan,attendanceInId:plan?'':pair.row.clockIn.id||'',attendanceOutId:plan?'':pair.row.clockOut.id||''});
 if(result.directOvertimeSaved!==true||result.id!==draft.id||!result.report||((plan||review)&&result.report.planned!==plan))throw Error('加班儲存尚未確認，請重新讀取核對');
 if(plan||review)P79Overtime.verifySavedReport(draft,result);
 if(!authorized())return result;
 const month=draft.date.slice(0,7),prior=p79AttendanceOvertimeMonths.get(month);
 if(prior?.token===token&&!prior.pending&&!prior.auditPending&&prior.source!=='2026-10-provisional'){
  const rows=JSON.parse(JSON.stringify(prior.rows||[]));
  let savedRow=rows.find(r=>id(r.empId)===id(draft.empId));
  if(!savedRow){savedRow=JSON.parse(JSON.stringify(cloud.schedules.find(r=>id(r.empId)===id(draft.empId))));rows.push(savedRow);}
  savedRow.schedule=savedRow.schedule||{};savedRow.schedule.__meta=savedRow.schedule.__meta||{};
  savedRow.schedule.__meta[draft.date]={...(roster.__meta?.[draft.date]||{}),overtimeReport:result.report,forEmpId:draft.forEmpId||''};
  // Preserve the existing completeness flag. A scoped read cannot make an
  // unverified month ready, and other staff's cached records remain intact.
  p79AttendanceOvertimeMonths.set(month,{...prior,rows});
 }
 try{localStorage.setItem('p79_schedule_overtime_changed_v1',JSON.stringify({month:draft.date.slice(0,7),empId:draft.empId,date:draft.date,at:Date.now()}));}catch(_){}
 const table=document.getElementById('adminRecordsTableContainer'),scrollTop=table?.scrollTop,scrollLeft=table?.scrollLeft;
 renderAdminRecordsTable();if(table){table.scrollTop=scrollTop;table.scrollLeft=scrollLeft;}return result;
}
// A cached table cell may retain the old clock-out after manual correction.
// Always prefll from the authoritative complete pair returned by cloud context.
function p79OfficialOvertimePair(cloud,empId,date,visible,roster,saved){
 const base=Date.parse(date+'T00:00:00+08:00');
 if(!Number.isFinite(base))throw Error('加班工作日期無效，已停止申報');
 const next=new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 const sessions=buildOfficialOvertimeRows(cloud,empId)
  .filter(p=>p.clockIn&&p.clockOut&&!p.pairingIssue)
  .map(row=>({row,start:getAttendanceTimestamp(row.clockIn),end:getAttendanceTimestamp(row.clockOut)}))
  .filter(p=>{
   if(!Number.isFinite(p.start)||!Number.isFinite(p.end)||p.end<=p.start||p.end-p.start>18*3600000)return false;
   const local=new Date(p.start+8*3600000),day=local.toISOString().slice(0,10);
   return day===date||(day===next&&local.getUTCHours()<8);
  });
 if(sessions.some(p=>p.row.overlapIssue))throw Error('正式考勤有同人重疊班次，請先核對，不可依其中一筆直接申報加班');
 const inId=String(visible?.clockIn?.id||'').trim(),outId=String(visible?.clockOut?.id||'').trim();
 const same=sessions.filter(p=>(inId&&String(p.row.clockIn.id||'').trim()===inId)||
                              (outId&&String(p.row.clockOut.id||'').trim()===outId));
 if(same.length===1)return same[0];
 if(same.length>1)throw Error('正式上下班打卡配對與目前顯示不同，請先核對原始打卡 ID');
 // Replaced IDs must be resolved against a known shift, never against just a name or date.
 let slot=null;
 try{
  if(saved?.overtimeStart&&saved?.overtimeEnd){
   const [start,end]=P79Overtime.interval(date,saved.overtimeStart,saved.overtimeEnd);
   slot={start,end};
  }else{
   const scheduled=g.P79RestAttendance?.period(date,roster||{});
   if(scheduled?.known)slot=scheduled;
  }
 }catch(_){}
 const choices=slot?sessions.filter(p=>p.start<slot.end&&p.end>slot.start):[];
 if(choices.length!==1)throw Error(choices.length?'正式考勤有多組可能的上下班配對，請先核對原始打卡':'找不到這個工作日唯一、完整的正式上下班打卡；請先重新讀取考勤');
 return choices[0];
}
async function open({row,employee,date,plan:requestedPlan}){
 if(opening)return;opening=true;
 try{
  if(row?.overlapIssue)throw Error('此員工有同時段重疊班次，請先核對原始考勤再申報加班');
  if(!p79CanReportOvertime()||!getAdminVisibleEmployees().some(e=>id(e.empId)===id(employee.empId)))throw Error('沒有此人員加班申報權限');
  g.p79OvertimeContext=context();
  const loading=P79Overtime.showReportLoading();
  let cloud,options;
  try{[cloud,options]=await Promise.all([readContext(employee.empId,date),P79Overtime.loadRules(),refreshSpecialDates()]);}
  finally{loading.close?.();loading.remove?.();}
  Object.assign(sysConfig,options.config);
  const verifiedOvertimeRules={source:'getOvertimeConfig',checkedAt:Date.now(),token:getAttendanceEmployeeMasterToken(),url:getActiveGasUrl(),config:options.config,rows:options.rows};
  const roster=cloud.schedules?.find(r=>id(r.empId)===id(employee.empId))?.schedule||{},saved=roster.__meta?.[date]?.overtimeReport;
  const meta=roster.__meta?.[date]||{},active=activeReports(meta);
  if(!cloud.schedules?.some(r=>id(r.empId)===id(employee.empId))||cloud.revision==null)throw Error('正式班表版本尚未確認');
  if(!row.clockOut){
   if(active.length)throw Error('已有有效預排或申報，請核對原申報');
   const punch=openPunch(cloud,employee.empId,date,row.clockIn?.id,null);
   const category=['國','休','例'].includes(roster[date])?roster[date]:'延';
   await P79Overtime.openReport({empId:String(employee.empId),date,roster,verifiedOvertimeRules,manualPlan:true,attendanceOpenPlan:true,
    expectedInId:String(punch.row.clockIn.id),expectedPunchStart:punch.start,category,requirePeriodSelection:true,
    periodHint:'正式簽到已確認；請選預計加班時段。儲存仍為預排，簽退後核對才可正式申報。'});
   return;
  }
  if(requestedPlan){
   const plan=singlePlan(meta);
   if(!plan||String(plan.id)!==String(requestedPlan.id))throw Error('原預排已變更或撤回，請重新讀取');
   if(plan.leaveId||plan.leaveHandoffId||plan.forEmpId||plan.overtimeDate&&plan.overtimeDate!==date||plan.workDate&&plan.workDate!==date)
    throw Error('原預排涉及代班或跨日歸屬，請於工時管理核對原申報');
   const pair=verifyPlanPair(cloud,employee.empId,date,row,roster,plan);
   const election=P79Overtime.plannedElectionReview?.(pair.start,pair.end,date,roster,options.rows);
   const matched=g.P79OvertimeShiftMatch?.resolve?.({date,roster,report:plan,rules:options.rows,start:pair.start,end:pair.end,attendanceIssue:false});
   const suggested=election?election.rule:matched?.confirmed&&matched.state==='completed'?options.rows.find(r=>r[0]===matched.suggested.category&&r[1]===matched.suggested.code&&String(r[6])===String(matched.suggested.overtimeStart)&&String(r[7])===String(matched.suggested.overtimeEnd)):null;
   await P79Overtime.openReport({empId:String(employee.empId),date,roster,verifiedOvertimeRules,savedReport:true,reportId:String(plan.id),lockOriginal:true,plannedReview:true,attendancePlanReview:true,
    expectedInId:String(pair.row.clockIn.id),expectedOutId:String(pair.row.clockOut.id),originalReportCode:plan.code,originalReportCategory:plan.category,
    attendance:{start:pair.start,end:pair.end},code:suggested?.[1]||'',category:suggested?.[0]||plan.category,
    preferredType:suggested?P79Overtime.ruleType(suggested):plan.typeName,note:plan.note||'',requirePeriodSelection:!suggested,
    periodHint:'依完整正式打卡核對，確認後沿用原申報 ID；不符合時不得正式申報。'});
   return;
  }
  if(active.length)throw Error('已有有效申報，請核對原紀錄');
  const official=p79OfficialOvertimePair(cloud,employee.empId,date,row,roster,saved);
  const start=official.start,end=official.end;
  const parts=P79SpecialOvertime.forShift(start,end,official.row.clockIn.timeStr),kinds=parts.flatMap(p=>p.kinds);
  const inferred=saved?null:P79Overtime.suggestRule(start,end,date,roster,options.rows,kinds);
  // The official roster's day category applies to EVERY employee, including
  // ordinary 國/休/例 shifts that are not typhoon or election special days.
  const dayCategory=String(roster?.[date]||'').trim();
  const rosterCategory=['國','休','例'].includes(dayCategory)?dayCategory:'';
  await P79Overtime.openReport({empId:String(employee.empId),date,roster,verifiedOvertimeRules,savedReport:!!saved,attendanceTypeAutoSelect:!saved,attendance:{start,end},code:saved?.code||inferred?.[1]||'',category:saved?.category||inferred?.[0]||rosterCategory||(parts.length?'國':'延'),preferredType:saved?.typeName||(inferred?P79Overtime.ruleType(inferred):''),requirePeriodSelection:!saved&&!inferred,periodHint:'依排定班別起算，下班分鐘達45分（含）即進位。尚無相符時段，請新增或核對出勤時段。'});
 }catch(error){showToast('申報未開啟：'+String(error.message||error),'warning');}
 finally{opening=false;}
}

/** Attendance date-strip indicators based on saved cloud overtime reports. */
function auditChanged(report,meta){
 const history=Array.isArray(meta.overtimeAmendments)?meta.overtimeAmendments:
  Array.isArray(meta.overtimeRevisions)?meta.overtimeRevisions:
  Array.isArray(report?.amendments)?report.amendments:[];
 const verified=history.some(a=>a?.confirmed===true&&String(a.at||'').trim()&&String(a.actor||'').trim()&&(!a.reportId||String(a.reportId)===String(report?.id||'')));
 const modified=String(report?.modifiedAt||'').trim();
 const created=String(report?.reportedAt||report?.createdAt||'').trim();
 return verified||!!(String(report?.replacesReportId||'').trim()&&String(report.replacesReportId).trim()!==String(report?.id||'').trim())||!!(modified&&created&&modified!==created);
}
function isPendingPlan(report){return report?.planned===true||report?.planned==='true'||report?.status==='預排待出勤';}
// One presentation policy for all staff/dates; retain original report codes and audit history.
function overtimeNoteTime(value){
 const text=String(value??'').trim(),m=/^(\d{1,2})(?::(\d{2}))?$/.exec(text);
 if(!m)return text;
 const h=Number(m[1]),minute=Number(m[2]||0);
 if(h>24||minute>59||(h===24&&minute))return text;
 return String(h).padStart(2,'0')+(minute?':'+String(minute).padStart(2,'0'):'');
}
function overtimeNotePeriod(report){
 const start=overtimeNoteTime(report.overtimeStart),end=overtimeNoteTime(report.overtimeEnd);
 return start&&end?start+'-'+end:'未提供';
}
function overtimeNoteStatus(kind,reviewed){
 if(kind==='planned')return {label:'預排待核對',detail:'尚未正式申報，不列入加班費'};
 if(kind==='amended')return {label:'正式申報・已修改',detail:reviewed?'已人工查核，修改歷史保留':'正式申報已修改，請重新核對'};
 return {label:'正式申報',detail:reviewed?'已人工查核':'正式加班申報已登錄'};
}
function overtimeDayIndicator(date,monthState,reviewed=false){
 if(monthState?.ready!==true)return null;
 const people=new Map((monthState.people||[]).map(p=>[id(p.empId),p.name||p.empId]));
 const entries=[],seen=new Set();
 for(const item of monthState.rows||[]){
  const empId=id(item.empId),name=people.get(empId)||String(item.name||empId);
  const meta=item.schedule?.__meta?.[date];
  if(!meta)continue;
  const reports=[meta.overtimeReport,...(Array.isArray(meta.overtimeReports)?meta.overtimeReports:[])].filter(Boolean);
  for(const report of reports){
   if(!report?.id||meta.overtimeExcluded===true||
      (meta.overtimeRevocations||[]).some(a=>a?.confirmed===true&&String(a.reportId)===String(report.id)))continue;
   const kind=isPendingPlan(report)?'planned':auditChanged(report,meta)?'amended':'reported';
   const key=empId+'|'+date+'|'+report.id;
   if(seen.has(key))continue;seen.add(key);
   const status=overtimeNoteStatus(kind,reviewed);
   entries.push({kind,name,code:String(report.code||'').trim()||'未提供',
     period:overtimeNotePeriod(report),hours:report.declaredHours==null||String(report.declaredHours).trim()===''?'未提供':String(report.declaredHours)+'小時',
     label:status.label,detail:status.detail});
  }
 }
 if(!entries.length)return null;
 const counts={reported:0,amended:0,planned:0};
 for(const row of entries)counts[row.kind]++;
 // 僅顯示目前有效申報；取消歷史保留在正式資料，不顯示於日期列。
 const activeCount=counts.reported+counts.amended;
 const kind=counts.planned?'pending':counts.amended&&!reviewed?'amended':'reported';
 const summary=['正式申報 '+activeCount+'（已修改 '+counts.amended+(counts.amended?(reviewed?'，已查核':'，待核對'):'')+'）','預排待核對 '+counts.planned].join('｜');
 const lines=entries.slice(0,24).map(row=>row.name+'：'+row.label+
  '｜申報代碼：'+row.code+'｜加班時段：'+row.period+'｜申報時數：'+row.hours+'｜'+row.detail);
 if(entries.length>24)lines.push('其餘 '+(entries.length-24)+' 筆請開啟申報明細核對');
 return {kind,count:entries.length,activeCount,amendedCount:counts.amended,plannedCount:counts.planned,revokedCount:0,title:date+'\n'+summary+'\n'+lines.join('\n')};
}
// 查核只確認「當下讀到的正式申報版本」，不會修改 GAS 申報或歷史稽核。
// 只存 hash，避免舊日期一旦查核就永遠把後續新修改誤標為綠色。
const reviewVersionKey='p79.attendance.date.reviewed.confirmed.v2';
function cloudMonth(date){
 try{
  return typeof p79AttendanceOvertimeMonths!=='undefined'
   ?p79AttendanceOvertimeMonths.get(String(date).slice(0,7)):null;
 }catch(_){return null;}
}
// A date review tracks the actual overtime audit payload, not incidental
// schedule day metadata. Opening the monthly-rest dialog is read-only and may
// cause a fresh cloud snapshot with different row/property ordering.

const p79ReviewCloudCache=new Map();
function p79ReviewCloudToken(){try{return String(getAttendanceEmployeeMasterToken()||'').trim();}catch(_){return '';}}
function p79ReviewCloudKey(month,token){return month+'|'+token;}
function p79ReviewCloudState(date){const token=p79ReviewCloudToken();return token?p79ReviewCloudCache.get(p79ReviewCloudKey(date.slice(0,7),token)):null;}
function p79ReviewCloudRead(month){
 const token=p79ReviewCloudToken(),base=typeof getActiveGasUrl==='function'?String(getActiveGasUrl()||''):'';
 if(!token||!base)return Promise.resolve(null);
 const key=p79ReviewCloudKey(month,token),prior=p79ReviewCloudCache.get(key);
 if(prior&&(prior.pending||Date.now()-prior.at<120000))return prior.task||Promise.resolve(prior);
 const state={at:Date.now(),pending:true,ready:false,reviewed:{}};p79ReviewCloudCache.set(key,state);
 state.task=(async()=>{
  const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),20000);
  try{
   const u=new URL(base,g.location?.href||location.href);
   for(const [k,v] of Object.entries({action:'getOvertimeDateReviewState',gcToken:token,month,_:Date.now()}))u.searchParams.set(k,v);
   const response=await g.fetch(u.toString(),{cache:'no-store',signal:ctl.signal}),d=await response.json();
   if(!response.ok||d?.ok!==true||d.action!=='getOvertimeDateReviewState'||d.source!=='cloud'||
      d.month!==month||d.schemaVersion!==1||!d.reviewed||typeof d.reviewed!=='object'||Array.isArray(d.reviewed))
    throw Error(d?.error||'GAS 尚未支援雲端加班日期查核');
   if(p79ReviewCloudCache.get(key)!==state||p79ReviewCloudToken()!==token)return null;
   state.ready=true;state.reviewed=d.reviewed;return state;
  }catch(e){console.warn('雲端加班核對狀態讀取未完成',String(e?.message||e));return null;}
  finally{clearTimeout(tm);state.pending=false;if(p79ReviewCloudCache.get(key)===state&&p79ReviewCloudToken()===token)refreshCurrentStrip();}
 })();return state.task;
}
// Retry reads and explicit lock refusals. An ambiguous write is never replayed.
async function p79ReviewCloudRequest(send,token,signal,readOnly=false){
 for(let attempt=0;;attempt++){
  if(signal.aborted)throw new DOMException('雲端讀取逾時','AbortError');
  if(p79ReviewCloudToken()!==token)throw Error('查核期間登入已改變');
  const response=await send(),data=await response.json();
  const retryable=data?.ok===false&&data.retryable===true&&
   (readOnly||data.rejectedBeforeWrite===true);
  if(!retryable)return {response,data};
  if(attempt===3)throw Error('雲端持續忙碌，已自動重試三次，請稍後再查核');
  const delay=Math.min(5000,Math.max(1500*(attempt+1),Number(data.retryAfterMs)||0));
  await new Promise(resolve=>setTimeout(resolve,delay));
 }
}
async function p79ReviewCloudWrite(date,signature,checked,token){
 const base=typeof getActiveGasUrl==='function'?String(getActiveGasUrl()||''):'';
 if(!base||!token||p79ReviewCloudToken()!==token)throw Error('登入狀態已失效');
 const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),30000);
 try{
  const body=JSON.stringify({action:'setOvertimeDateReviewState',gcToken:token,date,fingerprint:signature,checked});
  const {response:r,data:d}=await p79ReviewCloudRequest(()=>g.fetch(base,{method:'POST',
   headers:{'Content-Type':'text/plain;charset=utf-8'},body,signal:ctl.signal}),token,ctl.signal);
  if(!r.ok||d?.ok!==true||d.action!=='setOvertimeDateReviewState'||d.date!==date||
     d.fingerprint!==signature||d.checked!==checked)throw Error(d?.error||'GAS 尚未部署雲端核對儲存接口');
  if(p79ReviewCloudToken()!==token)throw Error('查核期間登入已改變');
  const key=p79ReviewCloudKey(date.slice(0,7),token),prior=p79ReviewCloudCache.get(key);
  p79ReviewCloudCache.set(key,{at:Date.now(),pending:false,ready:true,reviewed:{...(prior?.reviewed||{}),[date]:checked?signature:''}});
  refreshCurrentStrip();return d;
 }finally{clearTimeout(tm);}
}

function p79ReviewStableObject(value){
 if(Array.isArray(value))return value.map(p79ReviewStableObject);
 if(value&&typeof value==='object'){
  const out={};
  for(const key of Object.keys(value).sort())out[key]=p79ReviewStableObject(value[key]);
  return out;
 }
 return value;
}
function p79ReviewStableAuditRows(date,state){
 const list=[];
 for(const row of state.rows||[]){
  const meta=row.schedule?.__meta?.[date];
  if(!meta)continue;
  const report=meta.overtimeReport||null;
  const reports=Array.isArray(meta.overtimeReports)?meta.overtimeReports.filter(Boolean):[];
  const amendments=Array.isArray(meta.overtimeAmendments)?meta.overtimeAmendments.filter(Boolean):[];
  const revisions=Array.isArray(meta.overtimeRevisions)?meta.overtimeRevisions.filter(Boolean):[];
  const revocations=Array.isArray(meta.overtimeRevocations)?meta.overtimeRevocations.filter(Boolean):[];
  // Rest-day evidence, scheduling notes and newly present empty __meta entries
  // must never invalidate a previously confirmed overtime review.
  if(!report&&!reports.length&&!amendments.length&&!revisions.length&&!revocations.length&&meta.overtimeExcluded!==true)continue;
  const normalized=collections=>collections.map(p79ReviewStableObject)
   .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  list.push([id(row.empId),p79ReviewStableObject(report),
    normalized(reports),normalized(amendments),normalized(revisions),
    normalized(revocations),meta.overtimeExcluded===true]);
 }
 return list.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
function p79ReviewHash(value){
 const json=JSON.stringify(value);
 let hash=2166136261;
 for(let i=0;i<json.length;i++)hash=Math.imul(hash^json.charCodeAt(i),16777619);
 return (hash>>>0).toString(36);
}
function p79ReviewSemanticAudit(value){
 if(Array.isArray(value))return value.map(p79ReviewSemanticAudit);
 if(value&&typeof value==='object'){const out={};for(const key of Object.keys(value).sort())if(!['updatedAt','lastSyncedAt','syncedAt','lastReadAt'].includes(key))out[key]=p79ReviewSemanticAudit(value[key]);return out;}
 return value;
}
function p79ReviewV4ViewerScope(state){
 try{const session=JSON.parse(g.sessionStorage?.getItem('port79_user_session')||'null');if(session?.empId)return p79ReviewStableObject({empId:id(session.empId),role:session.adminRole||session.role||'',scope:session.dataScope||{},permissions:session.systemPermissions||{},fine:session.finePermissions||{}});}catch(_){}
 return String(state.token||'');
}
function p79ReviewViewerScope(state){
 // Permission refreshes on another module do not alter an overtime filing.
 // Authorization is enforced by the cloud read; the actual visible filing set
 // below still changes when the caller's accessible employee set changes.
 try{const session=JSON.parse(g.sessionStorage?.getItem('port79_user_session')||'null');if(session?.empId)return id(session.empId);}catch(_){}
 return String(state.token||'');
}
function p79ReviewReportContent(report,owner='',date=''){
 if(!report||!String(report.id||'').trim())return null;
 const text=key=>String(report[key]??(key==='empId'?owner:key==='date'?date:'')).trim();
 const fields=['id','empId','date','category','code','typeName','forEmpId','leaveHandoffId','leaveId','note','overtimeStart','overtimeEnd','normalStart','normalEnd','position'];
 const result=Object.fromEntries(fields.map(key=>[key,text(key)]));
 for(const key of ['declaredHours','convertedHours'])result[key]=text(key)===''?null:Number.isFinite(Number(report[key]))?Number(report[key]):text(key);
 result.planned=report.planned===true||report.planned==='true';
 return result;
}
function p79ReviewContentRows(date,state){
 const list=[];
 for(const row of state.rows||[]){
  const meta=row.schedule?.__meta?.[date];if(!meta)continue;
  // Primary and plural report slots are alternative representations of the
  // same reports. Property additions, order and repeated copies are not edits.
  const reports=[meta.overtimeReport,...(Array.isArray(meta.overtimeReports)?meta.overtimeReports:[])]
   .map(report=>p79ReviewReportContent(report,id(row.empId),date)).filter(Boolean);
  const unique=values=>[...new Set(values.map(value=>JSON.stringify(p79ReviewStableObject(value))))].sort();
  const revocations=(Array.isArray(meta.overtimeRevocations)?meta.overtimeRevocations:[])
   .filter(a=>a?.confirmed===true&&String(a.reportId||'').trim())
   .map(a=>({reportId:String(a.reportId).trim(),report:p79ReviewReportContent(a.report,id(row.empId),date),reason:String(a.reason||'').trim()}));
  if(!reports.length&&!revocations.length&&meta.overtimeExcluded!==true)continue;
  list.push([id(row.empId),unique(reports),unique(revocations),meta.overtimeExcluded===true]);
 }
 return [...new Set(list.map(value=>JSON.stringify(value)))].sort();
}
function reviewFingerprint(date,state){
 if(state?.ready!==true)return '';
 const list=p79ReviewContentRows(date,state);
 return 'v5-'+list.length+'-'+p79ReviewHash([p79ReviewViewerScope(state),list]);
}
function p79V4ReviewFingerprint(date,state){
 if(state?.ready!==true)return '';
 const list=p79ReviewSemanticAudit(p79ReviewStableAuditRows(date,state));
 return 'v4-'+list.length+'-'+p79ReviewHash([p79ReviewV4ViewerScope(state),list]);
}

function p79PriorStableReviewFingerprint(date,state){
 if(state?.ready!==true)return '';
 const list=p79ReviewStableAuditRows(date,state);
 return 'v3-'+list.length+'-'+p79ReviewHash([String(state.token||''),list]);
}
// Keep existing users' verified marks if the saved legacy hash still exactly
// matches the official cloud snapshot. A mismatched legacy mark is not trusted.
// Read-only rest-quota inspection must never silently promote an unmatched old hash.
function p79LegacyReviewFingerprint(date,state){
 if(state?.ready!==true)return '';
 const list=(state.rows||[]).map(row=>{
  const meta=row.schedule?.__meta?.[date];
  return meta?[id(row.empId),meta.overtimeReport||null,meta.overtimeReports||null,
   meta.overtimeAmendments||null,meta.overtimeRevisions||null,
   meta.overtimeRevocations||null,meta.overtimeExcluded===true]:null;
 }).filter(Boolean).sort((a,b)=>a[0].localeCompare(b[0]));
 return list.length+'-'+p79ReviewHash([String(state.token||''),list]);
}

function reviewMarks(){
 try{
  const data=JSON.parse(g.localStorage?.getItem(reviewVersionKey)||'{}');
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{};
 }catch(_){return {};}
}
function isReviewed(date){
 const state=cloudMonth(date);
 const signature=reviewFingerprint(date,state);
 if(!signature)return false;
 const cloud=p79ReviewCloudState(date);
 if(cloud?.ready&&Object.prototype.hasOwnProperty.call(cloud.reviewed,date))return cloud.reviewed[date]===signature;
 const marks=reviewMarks();
 if(marks[date]===signature)return true;
 if(marks[date]&&(marks[date]===p79V4ReviewFingerprint(date,state)||marks[date]===p79PriorStableReviewFingerprint(date,state)||marks[date]===p79LegacyReviewFingerprint(date,state))){
  // One-time conservative migration: the legacy hash must match exactly.
  marks[date]=signature;
  try{g.localStorage?.setItem(reviewVersionKey,JSON.stringify(marks));}catch(_){}
  return true;
 }
 return false;
}
function refreshCurrentStrip(){
 const host=g.document?.getElementById?.('p79AttendanceDateStrip');
 if(!host)return;
 const dates=[...host.querySelectorAll('button[onclick^="goToRecordsPage("]')]
  .map(button=>button.getAttribute?.('data-p79-attendance-date')||button.dataset?.p79AttendanceDate).filter(Boolean);
 const selected=typeof recordsSelectedDateKey==='undefined'?'':recordsSelectedDateKey;
 decorateOvertimeDateStrip(dates,selected);
}
function markReviewed(date,checked){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date||'')))return false;
 const current=cloudMonth(date);
 const signature=reviewFingerprint(date,current);
 if(!signature)return false; // 不可在正式資料未確認時假稱已查核。
 if(checked&&!overtimeDayIndicator(date,current)?.activeCount)return false; // 無有效申報不得偽裝成綠色。
 const marks=reviewMarks();
 if(checked)marks[date]=signature;
 else delete marks[date];
 try{
  if(typeof g.localStorage?.setItem!=='function')return false;
  g.localStorage.setItem(reviewVersionKey,JSON.stringify(marks));
 }catch(_){return false;}
 refreshCurrentStrip();
 return true;
}
g.addEventListener?.('storage',event=>{
 if(event.key===reviewVersionKey)refreshCurrentStrip();
});
// List what the attendance schedule snapshot actually contained. This is NOT
// an authoritative check that the user never filed a report in work-hours.
function attendanceReviewEvidence(date,state){
 const found=new Set();
 const counts={candidate:0,revoked:0,matchedCancelId:0,excluded:0,missingId:0,staff:0};
 for(const row of state?.rows||[]){
  const meta=row?.schedule?.__meta?.[date];
  if(!meta)continue;
  counts.staff++;
  const person=id(row.empId);
  const cancellations=Array.isArray(meta.overtimeRevocations)?meta.overtimeRevocations:[];
  const revokedIds=new Set(cancellations.filter(a=>a?.confirmed===true).map(a=>String(a.reportId||'').trim()));
  for(const audit of cancellations){
   if(audit?.confirmed!==true||!audit?.reportId)continue;
   const key=person+'|'+String(audit.reportId)+'|'+String(audit.at||'');
   if(found.has('revoked|'+key))continue;
   found.add('revoked|'+key);counts.revoked++;
  }
  const reports=[meta.overtimeReport,...(Array.isArray(meta.overtimeReports)?meta.overtimeReports:[])].filter(Boolean);
  for(const report of reports){
   const reportId=String(report?.id||'').trim();
   const key=person+'|'+(reportId||'unknown');
   if(found.has('candidate|'+key))continue;
   found.add('candidate|'+key);counts.candidate++;
   if(!reportId)counts.missingId++;
   else if(meta.overtimeExcluded===true)counts.excluded++;
   else if(revokedIds.has(reportId))counts.matchedCancelId++;
  }
 }
 return counts;
}

// Right-click review always performs a fresh authorized GAS read, rather than trusting
// a 60-second month cache or a previous revocation state.
const activeReviewRequests=new Map();
async function recheckAndMarkReviewed(date,checked=true){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date||'')))
  return {ok:false,message:'日期格式不正確，無法核對申報'};
 if(!checked){
  const signature=reviewFingerprint(date,cloudMonth(date)),token=p79ReviewCloudToken();
  if(!signature||!token)return {ok:false,message:date+' 尚未讀到正式資料，不能取消雲端查核'};
  try{await p79ReviewCloudWrite(date,signature,false,token);markReviewed(date,false);
   return {ok:true,message:date+' 已在雲端取消查核，原申報與歷史未更動'};}
  catch(e){return {ok:false,message:date+' 取消雲端查核失敗：'+String(e?.message||e)};}
 }
 const month=date.slice(0,7);
 if(activeReviewRequests.has(date))return activeReviewRequests.get(date);
 const run=(async()=>{
  const token=typeof getAttendanceEmployeeMasterToken==='function'
   ?String(getAttendanceEmployeeMasterToken()||'').trim():'';
  const base=typeof getActiveGasUrl==='function'?String(getActiveGasUrl()||'').trim():'';
  if(!token||!base)return {ok:false,message:date+' 雲端登入或連線資訊不足，請重新登入後核對'};
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),120000);
  try{
   const url=new URL(base,g.location?.href||location.href);
   url.searchParams.set('action','getScheduleDataSecure');
   url.searchParams.set('gcToken',token);
   url.searchParams.set('month',month);
   url.searchParams.set('_',String(Date.now()));
   const {response,data:snapshot}=await p79ReviewCloudRequest(
    ()=>g.fetch(url.toString(),{cache:'no-store',signal:controller.signal}),token,controller.signal,true);
   let data=snapshot;
   if(!response.ok||data?.ok!==true)throw Error(data?.error||'雲端未完成正式資料核對');
   let attendanceConfirmation=null;
   if(data.plannedRestAttendanceVersion===1&&data.plannedRestAttendanceCanConfirm===true){
    const body=JSON.stringify({action:'confirmAttendanceDayAndReconcile',gcToken:token,date,
     expectedRevision:data.revision,requestId:'ATTCONF-'+g.crypto.randomUUID()});
    const {response:receipt,data:result}=await p79ReviewCloudRequest(
     ()=>g.fetch(base,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body,
      signal:controller.signal}),token,controller.signal);
    if(!receipt.ok||result?.ok!==true||result.plannedRestAttendanceVersion!==1||result.date!==date||!Array.isArray(result.schedules))throw Error(result?.error||'正式考勤確認未完成，未標記查核成功');
    attendanceConfirmation=result;data=result;
   }
   if(!Array.isArray(data.schedules))throw Error('雲端未提供可查核的正式班表');
   if(String(getAttendanceEmployeeMasterToken()||'').trim()!==token)
    throw Error('登入狀態已變更，請重新操作');
   const state={
    token,at:Date.now(),ready:true,pending:false,rows:data.schedules,
    people:Array.isArray(data.employees)?data.employees:[],
    covers:Array.isArray(data.leaveCoverAssignments)?data.leaveCoverAssignments:[]
   };
   // Old asynchronous month fetches check identity before writing; replacing this
   // cache state prevents a stale in-flight response from reverting the audit view.
   const months=typeof p79AttendanceOvertimeMonths!=='undefined'?p79AttendanceOvertimeMonths:null;
   if(!months)throw Error('考勤月份資料尚未初始化，請重新開啟考勤頁');
   months.set(month,state);
   refreshCurrentStrip();
   const info=overtimeDayIndicator(date,state);
   if(!info?.activeCount){
    if(attendanceConfirmation)return {ok:true,attendanceConfirmed:attendanceConfirmation.attendanceConfirmed,kind:info?.kind||'none',message:date+' 雲端考勤核對完成；取消預排 '+attendanceConfirmation.cancelled+' 筆、打卡待核 '+attendanceConfirmation.punchReview+' 筆、已審核交管理員確認 '+attendanceConfirmation.approvedReview+' 筆；原休假類別與異動紀錄保留，無有效申報不強制顯示綠色'};
    const evidence=attendanceReviewEvidence(date,state);
    // No active candidate in this snapshot does not prove that the authoritative filing is absent.
    return {ok:false,kind:'unverified',evidence,
     message:date+' 目前考勤班表尚未確認有效申報；如加班管理已有正常申報，請核對兩邊資料。'};
   }
   const signature=reviewFingerprint(date,state);
   if(!signature)throw Error('正式申報指紋未完成');
   await p79ReviewCloudWrite(date,signature,true,token);
   markReviewed(date,true);
   return {ok:true,kind:'reported',message:date+' 雲端已確認 '+info.activeCount+' 筆有效正式申報，查核已跨裝置保存'+(info.plannedCount?'；另有 '+info.plannedCount+' 筆預排待核對，維持黃色':'並顯示綠色')+'；修改／取消歷史仍保留'+(attendanceConfirmation?'；取消無出勤預排 '+attendanceConfirmation.cancelled+' 筆、打卡待核 '+attendanceConfirmation.punchReview+' 筆、已審核待管理員確認 '+attendanceConfirmation.approvedReview+' 筆':'；預排自動取消尚未啟用，原預排保留')};
  }catch(error){
   const reason=error?.name==='AbortError'?'雲端讀取逾時':String(error?.message||error||'未知錯誤');
   return {ok:false,message:date+' 查核失敗：'+reason+'。不會修改正式申報或強制變綠。'};
  }finally{clearTimeout(timer);}
 })();
 activeReviewRequests.set(date,run);
 try{return await run;}finally{if(activeReviewRequests.get(date)===run)activeReviewRequests.delete(date);}
}

// 10 月正式排班歷史分頁缺失：為日期顏色讀取既有唯讀備援。
// 顏色只反映 10/28 備援申報，不應冒充 10 月月底核薪定稿。
const p79OctoberOvertimeBackupFetches=new Map();
function p79OctoberOvertimeNeedsFallback(state){
 if(state?.source==='2026-10-provisional'||state?.pending===true)return false;
 if(state?.ready!==true)return true; // 正式月份讀取失敗，也不可讓歷史加班日期永遠沒顏色。
 const rows=Array.isArray(state.rows)?state.rows:[];
 return !rows.some(row=>{
  const meta=row?.schedule?.__meta||{};
  return Object.entries(meta).some(([date,value])=>date.startsWith('2026-10-')&&
   (value?.overtimeReport||(Array.isArray(value?.overtimeReports)&&value.overtimeReports.length)||
    (Array.isArray(value?.overtimeRevocations)&&value.overtimeRevocations.length)));
 });
}
function p79RestoreOctoberOvertimeColors(months){
 const month='2026-10',state=months.get(month);
 if(!p79OctoberOvertimeNeedsFallback(state))return;
 const token=p79ReviewCloudToken();
 const base=typeof getActiveGasUrl==='function'?String(getActiveGasUrl()||''):'';
 if(!token||!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec/.test(base))return;
 const id=month+'|'+token;
 const previous=p79OctoberOvertimeBackupFetches.get(id);
 if(previous&&Date.now()-previous.at<120000)return;
 const attempt={at:Date.now(),pending:true};
 p79OctoberOvertimeBackupFetches.set(id,attempt);
 (async()=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
  try{
   const u=new URL(base);
   u.searchParams.set('action','historyGetProvisionalScheduleMonth');
   u.searchParams.set('month',month);
   u.searchParams.set('gcToken',token);
   u.searchParams.set('_',String(Date.now()));
   const response=await g.fetch(u.toString(),{cache:'no-store',signal:controller.signal});
   const data=await response.json();
   if(!response.ok||data?.ok!==true||data.provisional!==true||data.month!==month||
      !Array.isArray(data.schedules)||!data.schedules.length||
      data.schedules.some(row=>row.month!==month||!row.empId||!row.schedule))throw Error(data?.error||'10月加班備援尚未取得');
   if(p79ReviewCloudToken()!==token||p79OctoberOvertimeBackupFetches.get(id)!==attempt)return;
   const latest=months.get(month);
   if(latest?.source==='2026-10-provisional')return;
   // Never replace a month with newer valid cloud overtime metadata.
   if(latest?.ready===true&&!p79OctoberOvertimeNeedsFallback(latest))return;
   months.set(month,{...(latest||{}),token,at:Date.now(),pending:false,ready:true,
      rows:data.schedules,people:latest?.people||[],covers:latest?.covers||[],
      source:'2026-10-provisional',archiveStatus:data.archiveStatus||'10/28 備援未核對月底'});
   refreshCurrentStrip();
  }catch(error){
   console.warn('10月備援加班日期讀取失敗，沒有修改正式申報',String(error?.message||error));
  }finally{clearTimeout(timer);attempt.pending=false;}
 })();
}

function decorateOvertimeDateStrip(keys,selectedDate=''){
 const host=g.document?.getElementById?.('p79AttendanceDateStrip');
 if(!host||!Array.isArray(keys))return;
 let months;
 try{months=typeof p79AttendanceOvertimeMonths!=='undefined'?p79AttendanceOvertimeMonths:null;}catch(_){return;}
 if(!months)return;
 if(keys.some(date=>String(date).startsWith('2026-10-')))p79RestoreOctoberOvertimeColors(months);
 const buttons=[...host.querySelectorAll('button[onclick^="goToRecordsPage("]')];
 const seenMonths=new Set();
 for(let i=0;i<buttons.length;i++){
  const button=buttons[i];
  const date=String(button.getAttribute?.('data-p79-attendance-date')||button.dataset?.p79AttendanceDate||keys[i]||'').replaceAll('/','-'),state=months.get(date.slice(0,7));
  if(state?.ready===true&&!seenMonths.has(date.slice(0,7))){
   seenMonths.add(date.slice(0,7));void p79ReviewCloudRead(date.slice(0,7));
  }
  button.removeAttribute('data-p79-overtime-audit');
  button.style.removeProperty('background-color');
  button.style.removeProperty('color');
  button.style.removeProperty('border-color');
  button.style.removeProperty('box-shadow');
  button.removeAttribute('title');
  // 白色只代表「正式雲端月份已讀取、當日沒有有效申報」。
  // 尚未讀到完整月份時不可誤當作無申報；查核標記不參與顏色判斷。
  const ready=state?.ready===true;
  // 修改經人工核對且申報版本未再變動，恢復綠色；新的修改仍須重新核對。
  const reviewed=ready&&isReviewed(date);
  // Color, individual note, summary and accessible label use the same review result.
  const info=overtimeDayIndicator(date,state,reviewed);
  const effectiveKind=info?.kind;
  const palette=!ready?['#f1f5f9','#64748b','#94a3b8']:
   !info?['#ffffff','#334155','#cbd5e1']:
   ['amended','pending'].includes(effectiveKind)?['#fef3c7','#92400e','#f59e0b']:
   ['#dcfce7','#166534','#4ade80'];
  button.style.setProperty('background-color',palette[0],'important');
  button.style.setProperty('color',palette[1],'important');
  button.style.setProperty('border-color',palette[2],'important');
  if(date===selectedDate)button.style.setProperty('box-shadow','inset 0 0 0 2px #4f46e5','important');
  button.dataset.p79OvertimeAudit=effectiveKind||(ready?'none':'unknown');
  button.dataset.p79OvertimeReview=reviewed?'reviewed':'not-reviewed';
  button.dataset.p79OvertimeContentVersion=ready?reviewFingerprint(date,cloudMonth(date)):'';
  button.title=(info?.title||(date+(ready?'｜沒有有效加班申報':'｜正式申報資料尚未確認')))
   +(state?.source==='2026-10-provisional'?'\n⚠️ 10/28歷史備援，非月底核薪定稿':'')
   +(reviewed&&info?.activeCount?'\n此版本已人工查核；修改歷史保留':'');
  button.setAttribute('aria-label',date+'｜'+button.title.replaceAll('\n','；'));
 }
 if(!host.querySelector('#p79OvertimeDateLegend')){
  const legend=g.document.createElement('span');
  legend.id='p79OvertimeDateLegend';
  legend.style.cssText='flex-shrink:0;white-space:nowrap;margin-left:6px;font-size:11px;color:#64748b';
  legend.textContent='白：未見申報｜綠：有效正式申報｜黃：預排／修改待核｜灰：尚未確認；10月備援非最終核薪';
  host.appendChild(legend);
 }
}
function installOvertimeDateIndicators(){
 const original=g.renderRecordsPagination;
 if(typeof original!=='function'||original.p79OvertimeDecorated)return;
 const wrapped=function(...args){
  const result=original.apply(this,args);
  decorateOvertimeDateStrip(args[0],args[1]);
  return result;
 };
 wrapped.p79OvertimeDecorated=true;
 g.renderRecordsPagination=wrapped;
 try{
  if(typeof recordsDatePageKeys!=='undefined'&&Array.isArray(recordsDatePageKeys))
   decorateOvertimeDateStrip(recordsDatePageKeys,typeof recordsSelectedDateKey==='undefined'?'':recordsSelectedDateKey);
 }catch(_){}
}
if(g.document?.readyState==='loading')g.document.addEventListener('DOMContentLoaded',installOvertimeDateIndicators);
else installOvertimeDateIndicators();
g.addEventListener?.('load',installOvertimeDateIndicators);
g.addEventListener?.('focus',()=>{
 try{if(typeof recordsDatePageKeys!=='undefined'&&Array.isArray(recordsDatePageKeys))decorateOvertimeDateStrip(recordsDatePageKeys,typeof recordsSelectedDateKey==='undefined'?'':recordsSelectedDateKey);}catch(_){}
});
g.P79AttendanceOvertimeDayStatus={auditChanged,overtimeDayIndicator,decorateOvertimeDateStrip,isReviewed,markReviewed,recheckAndMarkReviewed,reviewFingerprint};

g.P79AttendanceOvertime={open,save,singlePlan,completedPlanCheck};
})(window);
