(function(g){
'use strict';
const directFetch=g.fetch?.bind(g);
// GAS roster and attendance reads can contend for the same server lock.
// Keep one fresh read in flight per page; retry only transient lock errors,
// never a denied permission, an expired session or a write operation.
function createReadLane(sleep=ms=>new Promise(resolve=>g.setTimeout(resolve,ms))){
 let tail=Promise.resolve();
 return operation=>{
  const run=tail.then(async()=>{
   for(let attempt=0;;attempt++){
    try{return await operation();}
    catch(error){
     const lockBusy=/未取得鎖|未能取得鎖|雲端正處理其他操作|排班讀取.*等候.*鎖|暫時忙碌/.test(String(error?.message||error));
     if(!lockBusy||attempt>=2)throw error;
     await sleep(1200*(attempt+1));
    }
   }
  });
  tail=run.catch(()=>{});return run;
 };
}
const freshRead=createReadLane();
const labels={reported:'已申報',amended:'已修改・有效',review:'休假超額・待核對',revoked:'已取消／撤銷',unverified:'核對未完成'},uid=x=>String(x||'').trim().toUpperCase(),cats=['例','休','國'];
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Cloud responses may serialize the same object with different key order.
// Preserve every value and array order; never ignore actual report edits.
function sameReport(a,b){
 if(a===b)return true;
 if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return false;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>sameReport(v,b[i]));
 const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
 return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&sameReport(a[k],b[k]));
}
function changedReportFields(a,b){
 if(!a||!b)return '原申報不存在';
 return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>!Object.prototype.hasOwnProperty.call(a,k)||!Object.prototype.hasOwnProperty.call(b,k)||!sameReport(a[k],b[k])).sort().join('、');
}
function status(row){
 if(row.revocation?.confirmed===true&&row.revocation.reportId===row.id)return 'revoked';
 // A confirmed edit must remain visible when accounting filters "已修改",
 // even when attendance/quota validation is separately incomplete.
 if(row.amendment?.verified)return 'amended';
 if(row.issue)return 'unverified';
 return !row.exempt&&row.excessDays>0?'review':'reported';
}
// Filing is a saved-roster fact, distinct from the quota/attendance audit
// used by status(), filters and revocation safety.
function filingLabel(row){
 const st=status(row),base=st==='revoked'?'已撤銷':st==='amended'?'已修改・有效':row.report?.planned===true?'已預排・未正式申報':'已申報';
 return row.statusPreviewSource==='local'?'本機紀錄：'+base:base;
}
function filter(rows,q={}){const term=String(q.name||'').trim().toLowerCase(),employee=uid(q.employee);return rows.filter(r=>(!q.status||status(r)===q.status)&&(!q.category||r.category===q.category)&&(!q.dept||r.dept===q.dept)&&(!q.job||r.job===q.job)&&(!employee||uid(r.empId)===employee)&&(!term||[r.name,r.empId].some(v=>String(v).toLowerCase().includes(term))));}
const strokeCollator=new Intl.Collator('zh-Hant-u-co-stroke',{numeric:true});
function sortEmployeesByStroke(people){
 return [...new Map((people||[]).filter(e=>e?.empId&&String(e.name||'').trim())
   .map(e=>[uid(e.empId),{empId:uid(e.empId),name:String(e.name).trim(),dept:String(e.dept||'').trim(),job:String(e.jobTitle||e.deptDetail||e.job||'').trim()}])).values()]
   .sort((a,b)=>strokeCollator.compare(a.name,b.name)||a.empId.localeCompare(b.empId));
}
function employeeFilterOptions(people,dept='',job=''){
 const staff=sortEmployeesByStroke(people);
 const departments=[...new Set(staff.map(e=>e.dept).filter(Boolean))].sort(strokeCollator.compare);
 const inDept=staff.filter(e=>!dept||e.dept===dept);
 const jobs=[...new Set(inDept.map(e=>e.job).filter(Boolean))].sort(strokeCollator.compare);
 const employees=inDept.filter(e=>!job||e.job===job);
 return {departments,jobs,employees};
}
// Cancellation and original-shift restoration are separate cloud facts.
function revocationRosterState(snapshot,row,expectedOriginal=''){
 const roster=snapshot?.schedules?.find(x=>uid(x.empId)===uid(row.empId))?.schedule;
 const meta=roster?.__meta?.[row.date]||{};
 const archive=(meta.overtimeRevocations||[]).find(a=>a?.confirmed===true&&String(a.reportId)===String(row.id)&&uid(a.empId)===uid(row.empId)&&a.date===row.date);
 const active=[meta.overtimeReport,...(Array.isArray(meta.overtimeReports)?meta.overtimeReports:[])].filter(r=>r?.id&&!r.revoked&&!r.deleted&&!(meta.overtimeRevocations||[]).some(a=>a?.confirmed===true&&String(a.reportId)===String(r.id)));
 const original=String(expectedOriginal||archive?.originalShift||'').trim(),actual=String(roster?.[row.date]||'').trim();
 const cancelled=!!archive&&!!roster&&!active.some(r=>String(r.id)===String(row.id));
 const superseded=cancelled&&active.length>0;
 return {cancelled,superseded,original,actual,restored:cancelled&&!superseded&&!!original&&actual===original,
  residual:cancelled&&!superseded&&!!original&&actual!==original&&(/^[例休國]\s*\d/.test(actual)||actual===String(archive?.assignedShift||'').trim())};
}
// Explicit manager correction, distinct from automatic future-preplan selection.
function manualQuotaRevocationIssue(snapshot,emp,roster,date,meta,report){
 if(!report?.id||meta.overtimeReport?.id!==report.id||meta.overtimeExcluded===true||
    (meta.overtimeRevocations||[]).some(a=>a?.confirmed===true&&String(a.reportId)===String(report.id)))return '原申報已取消或非目前有效申報';
 if(snapshot?.provisional===true||snapshot?.readOnlyDueAttendance===true)return '雲端資料未核對';
 if(!cats.includes(report.category)||/^[選颱]/.test(String(report.code||'')))return '非一般例休國申報';
 if([report,meta].some(x=>['approvedBy','approvedAt','reviewedBy','reviewedAt','settledAt','settledBy','paidAt','paidBy','payrollSettledAt','payrollBatchId','settlementId'].some(k=>x[k]!=null&&x[k]!==''&&x[k]!==false)||
    x.approved===true||x.settled===true||x.paid===true||x.payrollSettled===true||
    /已核准|已核定|已審核|已結算|已付款|已發薪|已入帳|已鎖定|^approved$|^settled$|^paid$/i.test([x.status,x.approvalStatus,x.payrollStatus,x.settlementStatus].filter(Boolean).join(' '))))return '已有核准或薪資結算紀錄，須循更正程序';
 if(meta.forEmpId||meta.coverAssignmentId||meta.type==='substitute'||report.leaveId||report.forEmpId||
    (snapshot.leaveCoverAssignments||[]).some(c=>c.mode!=='cancelled'&&date>=c.startDate&&date<=c.endDate&&(uid(c.leaveEmpId)===uid(emp.empId)||(c.workerIds||[]).some(w=>uid(w)===uid(emp.empId))))||
    g.P79RestAttendance?.isLeaveDay?.(snapshot,emp.empId,date,roster))return '仍有請假或代班關聯';
 if((meta.overtimeReports||[]).some(r=>r?.id&&String(r.id)!==String(report.id)&&!(meta.overtimeRevocations||[]).some(a=>a?.confirmed===true&&String(a.reportId)===String(r.id))))return '同日另有有效加班分段，須個別更正';
 const original=String(meta.reportOriginalShift??meta.overtimeOriginalShift??'').trim(),actual=String(roster[date]||'').trim();
 if(!['早','中','晚','例','休','國'].includes(original)||!(actual===original||actual===String(meta.overtimeAssignedShift||'').trim()))return '原班別無法安全還原';
 if(snapshot.attendanceEvidence?.complete!==true||snapshot.attendanceEvidence.month!==date.slice(0,7)||
    snapshot.requiresVerifiedAbsence&&snapshot.attendanceEvidence.absenceAuditReady!==true)return '考勤未完整核對';
 return '';
}
// Retry only a conflict proven to occur before a deletion request was sent.
async function retryRevocationPreflight(run,reload,onRetry){
 for(let attempt=0;attempt<=2;attempt++){
  try{return await run();}
  catch(error){
   if(error?.revocationPreflightRevisionConflict!==true||attempt===2)throw error;
   onRetry?.(attempt+1);
   await reload();
  }
 }
}
function selectableQuotaRow(r){return !r.linked&&!r.quotaExcluded&&((status(r)==='review'&&r.batchSafe)||(['review','amended'].includes(status(r))&&r.manualRevocation===true));}
function collect(snapshot,people,month,balance,readOnlyOnIncomplete=false){
 const verified=snapshot?.attendanceEvidence?.complete===true&&snapshot.attendanceEvidence.month===month&&(!snapshot.requiresVerifiedAbsence||snapshot.attendanceEvidence.absenceAuditReady===true);
 if(!Array.isArray(snapshot?.schedules)||!verified&&!readOnlyOnIncomplete)throw Error('考勤或班表尚未完整核對，不能判定休假超額');
 const employees=new Map(people.map(e=>[uid(e.empId),e])),rows=[],issues=[],seen=new Set();
 const R=g.P79OvertimeReason;
 if(!R?.classify)throw Error('特殊日及代班申報分類模組未載入，不能安全判定超額');
 for(const entry of snapshot.schedules){
  const emp=employees.get(uid(entry.empId));if(!emp)continue;
  const roster=entry.schedule||{},meta=roster.__meta||{};
  // Saved preplans are visible and reserve quota; they are not completed declarations.
  const valid=([date,m])=>date.startsWith(month+'-')&&!!String(m?.overtimeReport?.id??'').trim()&&
    m.overtimeExcluded!==true&&!(m.overtimeRevocations||[]).some(x=>
     x?.confirmed===true&&String(x.reportId)===String(m.overtimeReport.id));
  const entries=Object.entries(meta).filter(([date])=>date.startsWith(month+'-'));
  const hasActive=entries.some(valid);
  // Do not run the monthly quota ledger for every employee in the roster.
  // Archived-only and no-report personnel cannot have an active quota row.
  if(!hasActive&&!entries.some(([,m])=>m?.overtimeRevocations?.some(a=>a?.confirmed===true)))continue;
  let b,error='',excess={};
  if(hasActive)try{
   if(!verified)throw Error('原始考勤未完成核對，申報僅供查閱，不可認定額度或撤銷');
   b=balance(emp,roster,month,snapshot);const off={...b.off};
   let extras=b.ledger.filter(x=>x.kind==='excessRest').length;
   for(const c of cats){
    const n=Math.min(extras,Math.max(0,b.quota[c]-off[c]-b.reserved[c]-(b.reported[c]||0)));
    off[c]+=n;extras-=n;
    excess[c]=Math.max(0,off[c]+b.reserved[c]+(b.reported[c]||0)-b.quota[c]);
   }
  }catch(e){if(e){error=e.message;issues.push((emp.name||entry.empId)+'：'+error);}}
  const common={empId:emp.empId,name:emp.name||emp.empId,dept:emp.dept||'',job:emp.jobTitle||emp.deptDetail||''};
  for(const [date,m] of entries){
   const add=(report,audit)=>{
    if(!String(report?.id??'').trim())return;
    const key=uid(emp.empId)+'|'+date+'|'+report.id+'|'+(audit?'revoked':'active');
    if(seen.has(key))return;seen.add(key);
    const reason=verified?R.classify({empId:emp.empId,date,meta:m,report,roster,snapshot}):{exempt:false,kind:'',label:'考勤待核對',detail:'未核對完整出勤，不判定休假超額'};
    const amendment=R.amended(report,m);
    // This dialog audits monthly unused-rest overtime only; keep actual rest usage,
    // cloud declarations and accounting history unchanged (including rest-day cover).
    const linked=reason.kind==='cover'||reason.kind==='rest-cover'||!!(m.forEmpId||m.coverAssignmentId||report.leaveId||report.forEmpId||report.coverAssignmentId||m.type==='substitute'||report.category==='代'||/代班/.test(String(report.typeName||'')))||
      (snapshot.leaveCoverAssignments||[]).some(c=>c.mode!=='cancelled'&&date>=c.startDate&&date<=c.endDate&&(c.workerIds||[]).some(w=>uid(w)===uid(emp.empId)));
    const monthly=g.P79MonthlyRest?.monthlyRestReportApplies;
    const isMonthly=typeof monthly==='function'?monthly(report,m):(
      cats.includes(report.category)&&!/^[選颱]/.test(String(report.code||''))&&
      (/每月未休假加班|每月未休假預排|未休假加班預排/.test(String(report.note||'')+' '+String(m.note||''))||
       /跨月補報（.*原加班歸屬/.test(String(report.note||''))||
       m.restQuotaOvertime===true&&(!m.restCategory||m.restCategory===report.category)));
    const quotaExcluded=linked||!isMonthly||reason.exempt;
    const quotaScope=!audit&&verified&&!quotaExcluded;
    const manualCorrection=quotaScope&&b?.quotaAudit?.manualCorrectionPlanIds?.includes(String(report.id))===true;
     const batchSafe=manualCorrection||quotaScope&&b?.quotaAudit?.excessPlanIds?.includes(String(report.id))===true;
    const quotaReview=quotaScope&&(b?.quotaAudit?.totalExcess>0||excess[report.category]>0)&&cats.includes(report.category)&&!reason.exempt&&
      !/^[選颱]/.test(String(report.code||''))&&b.ledger.some(x=>x.date===date&&String(x.reportId)===String(report.id)&&['reported','reportedPendingAttendance'].includes(x.kind));
    const revokeIssue=quotaReview?manualQuotaRevocationIssue(snapshot,emp,roster,date,m,report):'';
    const manualRevocation=quotaReview&&!batchSafe&&!revokeIssue&&!error&&!b?.quotaAudit?.absenceReviewPending;
    rows.push({...common,statusPreviewSource:snapshot.statusPreviewSource||'',id:report.id,date,report:JSON.parse(JSON.stringify(report)),batchSafe,manualCorrection,manualRevocation,quotaReview,batchBlockReason:!batchSafe&&quotaReview?(revokeIssue||(b?.quotaAudit?.absenceReviewPending?'整月考勤仍待核對':'')||b?.quotaAudit?.excessPlanBlockReasons?.[String(report.id)]||'保留原申報，待核對'):'',
      category:report.category,type:(report.typeName==='平日延長加班'?'平日延時加班':report.typeName)||({例:'例假加班',休:'休息日加班',國:'國定假日加班',延:'平日延時加班',代:'休假代班加班'}[report.category])||report.code,
      period:String(report.overtimeStart||'')+'–'+String(report.overtimeEnd||''),hours:report.declaredHours,
      excessDays:quotaScope&&!/^[選颱]/.test(String(report.code||''))?Math.max(excess[report.category]||0,quotaReview?(b.quotaAudit?.totalExcess||0):0):0,issue:!audit?error:'',
      linked,quotaExcluded,reasonLabel:reason.label,
      exemptionNote:!audit&&linked?'請假代班不列入未休假加班超額清單；實際休息日額度依原規則核計':!audit&&!isMonthly&&!reason.exempt?'非每月未休假加班，不列入本清單超額核對':reason.detail,exempt:reason.exempt,amendment,note:verified?R.reportNote({empId:emp.empId,date,meta:m,report,roster,snapshot}):String(report.note||''),
      revocation:audit||null,revocationRoster:audit?revocationRosterState(snapshot,{empId:emp.empId,date,id:report.id}):null});
   };
   if(valid([date,m]))add(m.overtimeReport,null);
   // A verified cloud revocation remains visible whatever its reason:
   // quota correction, manager cancellation, or amended-and-replaced report.
   for(const audit of m.overtimeRevocations||[]){
    if(audit?.confirmed===true&&audit.report?.id===audit.reportId&&
       uid(audit.empId)===uid(emp.empId)&&audit.date===date&&audit.actor&&audit.at)
      add(audit.report,audit);
   }
  }
 }
 rows.sort((a,b)=>b.date.localeCompare(a.date)||a.empId.localeCompare(b.empId)||a.id.localeCompare(b.id));
 return {rows,issues,limited:!verified};
}

/**
 * Lightweight alert driven strictly by saved cloud audit evidence.
 * Do not synthesize "modified" from an ordinary roster update, and never
 * interpret the absence of audit rows as proof that no historical edits happened.
 */
function auditSummary(scheduleEntries,people,month){
 const permitted=new Set((people||[]).map(e=>uid(e.empId)));
 const modified=[],cancelled=[],seen=new Set(),R=g.P79OvertimeReason;
 for(const entry of scheduleEntries||[]){
  const empId=uid(entry.empId);if(!permitted.has(empId))continue;
  const emp=(people||[]).find(e=>uid(e.empId)===empId)||{};
  for(const [date,m] of Object.entries(entry.schedule?.__meta||{})){
   if(!date.startsWith(month+'-')||!m||typeof m!=='object')continue;
   const report=m.overtimeReport;
   const revoked=(m.overtimeRevocations||[]).some(a=>a?.confirmed===true&&String(a.reportId)===String(report?.id));
   if(String(report?.id??'').trim()&&m.overtimeExcluded!==true&&!revoked){
    const amendment=R?.amended?.(report,m);
    if(amendment?.verified===true){
     const key=empId+'|'+date+'|'+report.id+'|modified';
     if(!seen.has(key)){seen.add(key);modified.push({empId,name:emp.name||empId,date,id:report.id,
      at:amendment.modifiedAt||'',kind:'amended'});}
    }
   }
   for(const audit of m.overtimeRevocations||[]){
    if(audit?.confirmed!==true||!String(audit.reportId??'').trim()||
      String(audit.report?.id)!==String(audit.reportId)||
      uid(audit.empId)!==empId||audit.date!==date||!audit.actor||!audit.at)continue;
    const key=empId+'|'+date+'|'+audit.reportId+'|revoked';
    if(seen.has(key))continue;seen.add(key);
    cancelled.push({empId,name:emp.name||empId,date,id:audit.reportId,
      at:audit.at,actor:audit.actor,reason:audit.reason||'',kind:'revoked'});
   }
  }
 }
 const newest=[...modified,...cancelled].sort((a,b)=>String(b.at||b.date).localeCompare(String(a.at||a.date)))[0]||null;
 return {month,modified:modified.length,cancelled:cancelled.length,total:modified.length+cancelled.length,newest};
}
function updateBanner(summary=null,options={}){
 const host=g.document?.getElementById?.('p79OvertimeChangeNotice');if(!host)return;
 const text=host.querySelector('#p79OvertimeChangeText'),edit=host.querySelector('#p79ChangeModified'),
  cancel=host.querySelector('#p79ChangeCancelled'),tip=host.querySelector('#p79ChangeHint');
 if(!text||!edit||!cancel||!tip)return;
 const ready=options.ready===true;
 host.dataset.p79State=!ready?'loading':summary?.total?'changed':'clear';
 if(!ready){
  text.textContent=options.message||'雲端異動紀錄尚未核對';
  tip.textContent='請選擇月份並重新讀取加班紀錄';
 }else if(summary.total){
  text.textContent='本月有 '+summary.total+' 筆加班異動紀錄，請會計核對';
  tip.textContent=summary.newest?
    '最近紀錄：'+summary.newest.name+'／'+summary.newest.date+
      (summary.newest.kind==='revoked'?' 已取消（請勿付款）':' 已修改'):'點選下方查看';
 }else{
  text.textContent='目前未讀到有留痕的加班修改或取消';
  tip.textContent='舊資料若未保留雲端異動歷史，仍須人工核對';
 }
 edit.textContent='查看已修改（'+(ready?summary.modified:'—')+'）';
 cancel.textContent='查看已取消（'+(ready?summary.cancelled:'—')+'）';
 edit.disabled=cancel.disabled=!ready;
}

function accountingCsv(rows){
  const cols=['申報日期','姓名','工號','部門','職稱','申報編號','申報類型','加班時段','申報時數','備註','超額排除原因','會計狀態','修改日期','取代原編號','取消原因','取消人','取消時間'];
  const values=rows.map(r=>[r.date,r.name,r.empId,r.dept,r.job,r.id,r.type,r.period,r.hours,
   r.note,r.exemptionNote||'',status(r)==='revoked'?'已取消（請勿付款）':r.report?.planned===true?'已預排（未正式申報，不得請款）':status(r)==='amended'?'已修改（依目前有效版本）':status(r)==='review'?'已申報待核對':status(r)==='unverified'?'核對未完成':'已申報有效',
   r.amendment?.modifiedAt||'',r.amendment?.priorId||'',r.revocation?.reason||'',r.revocation?.actor||'',r.revocation?.at||'']);
  const safe=v=>{const t=String(v??'');return '"'+(/^[=+@\-]/.test(t)?"'"+t:t).replace(/"/g,'""')+'"';};
  return '\ufeff'+[cols,...values].map(line=>line.map(safe).join(',')).join('\r\n');
 }

function showBatchCancelProgress(parent,total){
 const dialog=document.createElement('dialog');
 dialog.id='p79OvertimeCancelProgress';
 dialog.dataset.state='working';
 dialog.setAttribute('aria-labelledby','osCancelProgressTitle');
 dialog.setAttribute('aria-describedby','osCancelProgressStatus');
 dialog.style.cssText='width:min(470px,calc(100% - 32px));max-height:85vh;overflow:auto;box-sizing:border-box;padding:24px;border:1px solid #bfdbfe;border-radius:16px;color:#123451;background:#fff;box-shadow:0 18px 55px #23395055';
 dialog.innerHTML=`<style>
 #p79OvertimeCancelProgress{--progress-accent:#2563eb;--progress-soft:#eff6ff;--progress-fill:linear-gradient(90deg,#38bdf8,#2563eb)}
 #p79OvertimeCancelProgress[data-state="success"]{--progress-accent:#047857;--progress-soft:#ecfdf5;--progress-fill:linear-gradient(90deg,#34d399,#059669);border-color:#a7f3d0!important}
 #p79OvertimeCancelProgress[data-state="warning"]{--progress-accent:#b45309;--progress-soft:#fffbeb;--progress-fill:linear-gradient(90deg,#fbbf24,#d97706);border-color:#fde68a!important}
 #p79OvertimeCancelProgress[data-state="error"]{--progress-accent:#b91c1c;--progress-soft:#fef2f2;--progress-fill:linear-gradient(90deg,#fb7185,#dc2626);border-color:#fecaca!important}
 #p79OvertimeCancelProgress .oc-head{display:flex;align-items:center;gap:12px;margin:0 0 18px}
 #p79OvertimeCancelProgress .oc-icon{display:grid;place-items:center;width:42px;height:42px;border-radius:12px;background:var(--progress-soft);color:var(--progress-accent);font-size:23px;font-weight:800;flex:none}
 #p79OvertimeCancelProgress h2{margin:0!important;color:var(--progress-accent)!important;font-size:20px!important;font-weight:800!important}
 #p79OvertimeCancelProgress .oc-summary{display:flex;align-items:center;justify-content:space-between;gap:12px;font-weight:700;font-size:14px;color:#334155;margin-bottom:9px}
 #p79OvertimeCancelProgress [data-percent]{color:var(--progress-accent);font-size:26px;font-weight:800;font-variant-numeric:tabular-nums}
 #p79OvertimeCancelProgress .oc-track{height:14px;background:#e0eaf5;border-radius:999px;overflow:hidden;box-shadow:inset 0 1px 2px #1e3a5f15}
 #p79OvertimeCancelProgress .oc-fill{height:100%;width:0%;background:var(--progress-fill);border-radius:999px;transition:width .3s ease}
 #p79OvertimeCancelProgress .oc-activity{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:var(--progress-accent);margin:10px 0 0}
 #p79OvertimeCancelProgress .oc-spinner{width:14px;height:14px;border:2px solid #bfdbfe;border-top-color:#2563eb;border-radius:50%;animation:p79-oc-spin .85s linear infinite;flex:none}
 #p79OvertimeCancelProgress:not([data-state="working"]) .oc-activity{display:none!important}
 #p79OvertimeCancelProgress #osCancelProgressStatus{padding:11px 12px;margin:12px 0 0;border-radius:9px;background:var(--progress-soft);color:#334155;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.55}
 #p79OvertimeCancelProgress [data-detail]{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--progress-accent);font-size:13px;margin:8px 0}
 #p79OvertimeCancelProgress button{padding:9px 20px!important;border:0!important;border-radius:9px!important;background:var(--progress-accent)!important;color:#fff!important;font-weight:700!important;cursor:pointer}
 #p79OvertimeCancelProgress button:disabled{background:#cbd5e1!important;color:#475569!important;cursor:default;opacity:1!important}
 @keyframes p79-oc-spin{to{transform:rotate(360deg)}}
 @media(prefers-reduced-motion:reduce){#p79OvertimeCancelProgress .oc-spinner{animation:none}#p79OvertimeCancelProgress .oc-fill{transition:none}}
 </style><div class="oc-head"><span class="oc-icon" data-icon aria-hidden="true">↻</span><h2 id="osCancelProgressTitle">正在批次撤銷超額加班</h2></div><div class="oc-summary"><span data-count></span><span data-percent></span></div><div class="oc-track" role="progressbar" aria-label="已完成核對筆數" aria-valuemin="0" aria-valuenow="0"><div class="oc-fill"></div></div><div class="oc-activity"><span class="oc-spinner" aria-hidden="true"></span><span>正在處理，請勿關閉視窗</span></div><p id="osCancelProgressStatus" role="status" aria-live="polite"></p><p data-detail></p><div style="display:flex;justify-content:flex-end;margin-top:16px"><button type="button" data-dismiss disabled>確定</button></div>`;
 const q=s=>dialog.querySelector(s),bar=q('[role=progressbar]'),button=q('[data-dismiss]');
 let finished=false;bar.setAttribute('aria-valuemax',String(total));
 function update(message,checked,done,skipped){
  const pct=Math.floor(Math.max(0,Math.min(total,checked))/total*100);
  const count='已完成核對 '+checked+'／'+total+' 筆';
  q('[data-count]').textContent=count;q('[data-percent]').textContent=pct+'%';
  bar.setAttribute('aria-valuenow',String(checked));bar.setAttribute('aria-valuetext',count+'（'+pct+'%）');
  q('.oc-fill').style.width=pct+'%';q('[role=status]').textContent=message;
  q('[data-detail]').textContent='雲端已確認撤銷 '+done+' 筆｜無須處理 '+skipped+' 筆｜尚未完成核對 '+(total-checked)+' 筆';
 }
 function finish(checked,done,skipped,failure=''){
  finished=true;const success=checked===total&&!failure;
  dialog.dataset.state=success?'success':checked||done?'warning':'error';
  q('[data-icon]').textContent=success?'✓':checked||done?'!':'×';
  q('h2').textContent=success?'批次取消處理完成':'批次取消尚未確認完成';
  update(success?'已完成所有勾選項目的核對。可至「已取消／撤銷」查看紀錄。':'處理已停止：'+failure+'。請重新讀取核對，勿連續重送。',checked,done,skipped);
  button.disabled=false;button.focus();
 }
 dialog.addEventListener('cancel',event=>{if(!finished)event.preventDefault();});
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 button.onclick=()=>{if(finished)dialog.close();};
 parent.appendChild(dialog);try{dialog.showModal();}catch(e){dialog.remove();throw e;}
 update('正在核對雲端班表與考勤，尚未撤銷任何資料。',0,0,0);
 return {update,finish};
}
function notifyConfirmedRevocationReceipts(months){
 if(!months.size)return;
 // The verified receipt is evidence of a mutation, not of successful roster
 // restoration. Preserve IndexedDB rows; mark only their verification stale.
 try{g.sessionStorage?.setItem('port79_cache_mutated_at',String(Date.now()));}catch(_){}
 for(const month of months)try{g.localStorage?.setItem('p79_schedule_overtime_changed_v1',JSON.stringify({month,at:Date.now(),source:'revocation-receipt-confirmed'}));}catch(_){}
}
function open(options={}){
 const ctx=g.p79OvertimeStatusContext;if(!ctx?.canOpen())return alert('沒有加班申報查看權限');
 const initialState=['all','attention','amended','revoked','review','unverified'].includes(options.state)?options.state:'attention';
 const preferredMonth=/^\d{4}-(0[1-9]|1[0-2])$/.test(String(options.month||''))?String(options.month):'';
 const preferredEmployee=uid(options.employee);
 const existing=document.getElementById('p79OvertimeStatus');
 if(existing){
  existing.focus();
  if(initialState){
   const select=existing.querySelector('#osState');
   if(select){select.value=initialState;select.dispatchEvent(new Event('change'));}
  }
  if(preferredEmployee){
   const target=(ctx.employees()||[]).find(e=>uid(e.empId)===preferredEmployee);
   if(target){
    const dept=existing.querySelector('#osDept'),job=existing.querySelector('#osJob'),employee=existing.querySelector('#osEmployee');
    if(dept){dept.value=String(target.dept||'').trim();dept.dispatchEvent(new Event('change'));}
    if(job){job.value=String(target.jobTitle||target.deptDetail||target.job||'').trim();job.dispatchEvent(new Event('change'));}
    if(employee&&[...employee.options].some(o=>o.value===preferredEmployee)){
     employee.value=preferredEmployee;employee.dispatchEvent(new Event('change'));
    }
   }
  }
  const month=existing.querySelector('#osMonth');
  if(month&&!month.disabled&&preferredMonth&&month.value!==preferredMonth){
   month.value=preferredMonth;month.dispatchEvent(new Event('change'));
   existing.querySelector('#osLoad')?.click();
  }
  return;
 }
 // The name selector is a stable list in Traditional Chinese stroke order; use employee ID rather than display name to disambiguate names.
 let staff=sortEmployeesByStroke(ctx.employees()||[]);
 const el=document.createElement('dialog');el.id='p79OvertimeStatus';el.style.cssText='width:min(1880px,calc(100vw - 20px));max-width:none;max-height:96vh;border:1px solid #d5dfeb;border-radius:14px;padding:14px;background:#fff;color:#18334e;';
 el.innerHTML=`<style>#p79OvertimeStatus *{box-sizing:border-box}#p79OvertimeStatus h2{font-size:20px;margin:0}#p79OvertimeStatus header,#p79OvertimeStatus footer{display:flex;justify-content:space-between;gap:12px;align-items:center}#p79OvertimeStatus button,#p79OvertimeStatus select,#p79OvertimeStatus input{font:inherit;padding:8px 10px;border:1px solid #c9d5e3;border-radius:7px;background:#fff;color:#17334f}#p79OvertimeStatus button{cursor:pointer;font-weight:bold}#p79OvertimeStatus button:disabled{opacity:.45;cursor:default}#p79OvertimeStatus .os-filters{display:grid;grid-template-columns:136px minmax(140px,1.1fr) minmax(125px,.85fr) minmax(188px,1.6fr) 108px minmax(162px,1.2fr) 90px 175px;gap:8px;align-items:end;min-width:0;overflow-x:auto;margin:10px 0;background:#f4f7fb;padding:10px;border-radius:10px}#p79OvertimeStatus .os-filters>label{min-width:0}#p79OvertimeStatus .os-filters>label>input,#p79OvertimeStatus .os-filters>label>select{min-width:0;width:100%;height:37px}#p79OvertimeStatus .os-filters>button{height:37px;white-space:nowrap;padding:6px 8px;font-size:12px}#p79OvertimeStatus .os-filters label{white-space:nowrap}#p79OvertimeStatus .os-filters::-webkit-scrollbar{height:6px}#p79OvertimeStatus label{display:grid;gap:5px;font-size:12px}#p79OvertimeStatus .os-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}#p79OvertimeStatus .os-tabs button[aria-pressed=true]{background:#e9f2fc;border-color:#658bb3}#p79OvertimeStatus .os-table{overflow:auto;max-height:64vh;border:1px solid #e2e8f0;border-radius:8px}#p79OvertimeStatus table{border-collapse:collapse;width:100%;white-space:nowrap;font-size:13px}#p79OvertimeStatus th{background:#edf3f9;position:sticky;top:0}#p79OvertimeStatus td,#p79OvertimeStatus th{padding:11px 10px;border-bottom:1px solid #e8eef5;text-align:center}#p79OvertimeStatus .badge{padding:5px 8px;border-radius:6px;font-size:12px;font-weight:bold;display:inline-block}#p79OvertimeStatus .reported{background:#e9f7ef;color:#19734c}#p79OvertimeStatus .amended{background:#e6f2ff;color:#185d9c}#p79OvertimeStatus .review{background:#ffedf0;color:#ad3040}#p79OvertimeStatus .revoked{background:#edf0f4;color:#637183}#p79OvertimeStatus .unverified{background:#fff2cf;color:#91620c}#p79OvertimeStatus .os-status{min-height:28px;white-space:pre-wrap;font-size:13px;margin:10px 0}#p79OvertimeStatus .os-hint{font-size:12px;color:#687d94;line-height:1.7;margin:10px 0}#p79OvertimeStatus .danger{background:#b83647;color:white;border-color:#b83647}</style><header><h2>加班明細／異動紀錄</h2><button data-close>關閉</button></header><div class="os-hint">選「全部申報紀錄」可查詢正常已申報、核對未完成、修改與取消的加班明細；選「僅顯示異常」則只看需核對及異動項目。若考勤暫時無法讀齊，僅以雲端已儲存申報提供唯讀查詢，不判定超額或允許撤銷；休假超額清單僅核對每月未休假加班；請假代班（含本人休息日代班）、其他加班不列入此清單或批次撤銷；實際休息日額度及原申報仍依原規則保留。會計匯出仍保留原始申報與異動歷史。</div><div class="os-filters"><label>月份<input id="osMonth" type="month" value="${esc(preferredMonth||ctx.month()||new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date()).slice(0,7))}"></label><label>部門<select id="osDept"><option value="">全部部門</option></select></label><label>職稱<select id="osJob"><option value="">全部職稱</option></select></label><label>姓名<select id="osEmployee" aria-label="按繁體中文筆畫排序選擇員工"><option value="">全部姓名</option>${staff.map(e=>'<option value="'+esc(e.empId)+'">'+esc(e.name)+'（'+esc(e.empId)+'）</option>').join('')}</select></label><label>假別<select id="osCat"><option value="">全部假別</option>${['例','休','國','延','代'].map(c=>'<option>'+c+'</option>').join('')}</select></label><label>申報狀態<select id="osState"><option value="all">全部申報紀錄</option><option value="attention">僅顯示異常</option>${Object.entries(labels).filter(([k])=>k!=='reported').map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')}</select></label><button id="osLoad">重新讀取</button><button id="osAccountingExport" type="button">匯出異動清單</button></div><div class="os-tabs">${[['all','全部申報'],['attention','異常'],['amended','已修改'],['review','🔴 休假超額・待核對'],['unverified','核對未完成'],['revoked','⚪ 已取消／撤銷']].map(([k,v])=>'<button data-state="'+k+'" aria-pressed="false">'+v+' <span></span></button>').join('')}</div><div id="osCount"></div><div class="os-table"><table><thead><tr><th><input id="osAll" type="checkbox" aria-label="勾選目前的待核對申報"></th><th>申報日期</th><th>姓名／工號</th><th>加班類型</th><th>申報時段</th><th>申報時數</th><th>備註／不計超額原因</th><th>休假核對</th><th>申報狀態</th><th>處理紀錄</th></tr></thead><tbody id="osRows"></tbody></table></div><div id="osMessage" class="os-status" role="status"></div><footer><span class="os-hint">失敗或逾時不會改成已撤銷；每筆處理前都會重新核對。</span><button id="osRevoke" class="danger" disabled>批次撤銷勾選超額加班（0）</button></footer>`;
 document.body.appendChild(el);el.showModal();const q=s=>el.querySelector(s),identity=()=>JSON.stringify([ctx.account(),ctx.session(),ctx.scope?.()]);let data=null,loaded=null,selected=new Set(),busy=false,reading=null,closed=false,visible=[],account=identity();
 q('#osState').value=initialState;
 const message=s=>q('#osMessage').textContent=s;
 const query=()=>({employee:uid(q('#osEmployee').value),category:q('#osCat').value,status:q('#osState').value,dept:q('#osDept').value,job:q('#osJob').value});
 function paint(){
  const criteria=query();
  const base=filter(data?.rows||[],{...criteria,status:''});
  visible=criteria.status==='all'?base:criteria.status==='attention'?base.filter(r=>status(r)!=='reported'):filter(data?.rows||[],criteria);
  el.querySelectorAll('[data-state]').forEach(b=>{
   b.setAttribute('aria-pressed',String(b.dataset.state===criteria.status));
   b.querySelector('span').textContent=b.dataset.state==='review'&&data?.limited===true?'待核':base.filter(r=>b.dataset.state==='all'||(b.dataset.state==='attention'?status(r)!=='reported':status(r)===b.dataset.state)).length;
  });
  const selectedStaff=staff.find(e=>e.empId===criteria.employee);
  q('#osCount').textContent=reading&&!loaded?'正在讀取，筆數待核對':(selectedStaff?'姓名：'+selectedStaff.name+'（'+selectedStaff.empId+'）｜':'')+(criteria.status==='review'&&data?.limited===true?'休假超額尚未核對（非 0 筆）':'符合條件 '+visible.length+' 筆');
  q('#osAccountingExport').disabled=busy||!!reading||!data?.rows?.length||data?.limited===true||!ctx.canExport?.();
  q('#osRows').innerHTML=visible.map((r,i)=>{
   const st=status(r);
   const code=String(r.report?.code||'').trim(),name=String(r.type||'');
   const specialStyle=/^選/.test(code)||/選舉|投票/.test(name)?' style="background:#ffebbf!important;color:#975600!important"':/^颱/.test(code)||/颱風|颱假/.test(name)?' style="background:#e9ddfa!important;color:#7040a0!important"':'';

   const reviewText=st==='review'?r.category+' 超額 '+r.excessDays+' 天'+(r.linked?'；仍有請假代班連結':r.report.planned?'（含預排）':'')+(r.manualCorrection?'｜可確認取消超額預排，保留原班及打卡':r.batchSafe?'｜可批次取消未出勤預排':r.manualRevocation?'｜可由管理員確認撤銷，保留出勤':r.quotaReview?'｜不可勾選：'+r.batchBlockReason:'')
    :st==='unverified'?r.issue:st==='revoked'?(r.revocationRoster?.residual?'已取消，但正式班別仍為 '+r.revocationRoster.actual+'；應還原 '+r.revocationRoster.original+'，需核對':'已取消；不計有效申報')
    :st==='amended'?(r.issue?'已修改；休假核對未完成：'+r.issue:
     !r.exempt&&r.excessDays>0?'已修改；'+r.category+' 超額 '+r.excessDays+' 天，仍需核對':
     '修改已核實；仍有效')
    :r.quotaExcluded||r.exempt?r.exemptionNote:'無超額提醒';
   const checkbox=!reading&&ctx.canRevoke()&&loaded?.saveContext?.cloud?.overtimeRevocationVersion===1&&selectableQuotaRow(r)
    ?'<input type="checkbox" data-pick="'+i+'" aria-label="勾選 '+esc(r.name)+' '+r.date+'" '+(selected.has(r.id)?'checked':'')+(busy?' disabled':'')+'>':'';
   return '<tr><td>'+checkbox+'</td><td>'+esc(r.date)+'</td><td>'+esc(r.name)+'<br><small>'+esc(r.empId)+'</small></td>'+
    '<td'+specialStyle+'>'+esc(r.type)+'</td><td'+specialStyle+'>'+esc(r.period)+'</td><td>'+esc(r.hours)+' 小時</td>'+
    '<td>'+esc(r.note)+'<br><small>'+esc(r.exemptionNote)+'</small></td>'+
    '<td>'+esc(reviewText)+'</td><td>'+
    '<span class="badge '+st+'">'+esc(filingLabel(r))+'</span>'+((st==='unverified'||r.issue)&&st!=='revoked'?'<br><small>'+esc(reading?'考勤核對中':'考勤待核對')+'</small>':st==='review'?'<br><small>休假超額・待核對</small>':'')+'</td>'+
    '<td><button data-detail="'+i+'">'+(st==='revoked'?'查看取消紀錄':st==='amended'?'查看修改紀錄':'查看申報')+'</button></td></tr>';
  }).join('')||'<tr><td colspan="10">'+(loaded?(criteria.status==='review'&&data?.limited===true?'雲端核對未完成，無法判定超額；請重新讀取，或選核對未完成查看原申報。':selectedStaff?'「'+esc(selectedStaff.name)+'」在目前月份及篩選條件下沒有符合的申報':'沒有符合條件的申報'):'請先讀取月份資料')+'</td></tr>';
  const eligible=visible.filter(r=>!reading&&ctx.canRevoke()&&loaded?.saveContext?.cloud?.overtimeRevocationVersion===1&&selectableQuotaRow(r));
  q('#osAll').disabled=busy||!!reading||!eligible.length;
  q('#osAll').checked=eligible.length>0&&eligible.every(r=>selected.has(r.id));
  q('#osRevoke').disabled=busy||!!reading||!selected.size||data?.limited===true||!ctx.canRevoke()||loaded?.saveContext?.cloud?.overtimeRevocationVersion!==1;
  q('#osRevoke').textContent='批次撤銷勾選超額加班（'+selected.size+'）';
 }
 function lock(on){busy=on;el.querySelectorAll('.os-filters input,.os-filters select,.os-filters button,.os-tabs button,[data-close]').forEach(n=>n.disabled=on);paint();}
 async function load(){const month=q('#osMonth').value;if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('請選有效月份');if(identity()!==account||!ctx.canOpen())throw Error('登入身分已變更，請關閉後重新開啟');const snapshot=await ctx.snapshot(month);if(identity()!==account)throw Error('登入身分已變更');const displaySnapshot=snapshot.readOnlyDueAttendance===true?{...snapshot,attendanceEvidence:{...snapshot.attendanceEvidence,complete:false}}:snapshot;
 const result=collect(displaySnapshot,ctx.employees(),month,ctx.balance,true);
 loaded=snapshot;data=result;staff=sortEmployeesByStroke(ctx.employees()||[]);options();selected.clear();paint();
 // Keep the prominent banner in sync after an authoritative full reload.
 updateBanner(auditSummary(snapshot.schedules,ctx.employees(),month),{ready:true});
 return result;}
 function options(reset=''){
  const dept=q('#osDept'),job=q('#osJob'),employee=q('#osEmployee');
  const priorDept=dept.value,priorJob=reset==='dept'?'':job.value;
  const priorEmployee=['dept','job'].includes(reset)?'':uid(employee.value);
  const depts=employeeFilterOptions(staff).departments;
  dept.innerHTML='<option value="">全部部門</option>'+depts.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join('');
  dept.value=depts.includes(priorDept)?priorDept:'';
  const jobs=employeeFilterOptions(staff,dept.value).jobs;
  job.innerHTML='<option value="">全部職稱</option>'+jobs.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join('');
  job.value=jobs.includes(priorJob)?priorJob:'';
  const names=employeeFilterOptions(staff,dept.value,job.value).employees;
  employee.innerHTML='<option value="">全部姓名</option>'+names.map(e=>'<option value="'+esc(e.empId)+'">'+esc(e.name)+'（'+esc(e.empId)+'）</option>').join('');
  employee.value=names.some(e=>e.empId===priorEmployee)?priorEmployee:'';
 }
 // Read-only work may be abandoned without releasing a mutation lock.
 function cancelRead(){const op=reading;reading=null;op?.abort();}
 function active(op,month){return !closed&&reading===op&&!op.signal.aborted&&identity()===account&&ctx.canOpen()&&q('#osMonth').value===month;}
 function preview(snapshot,op,month,source='local'){
  if(!active(op,month)||!Array.isArray(snapshot?.schedules))return;
  const limited={...snapshot,statusPreviewSource:source,attendanceEvidence:{complete:false},readOnlyDueAttendance:true,saveContext:null};
  data=collect(limited,ctx.employees(),month,ctx.balance,true);loaded=limited;
  staff=sortEmployeesByStroke(ctx.employees()||[]);options();paint();
  message('已顯示申報明細（唯讀），正在背景核對考勤與雲端版本…');
 }
 q('#osLoad').onclick=async()=>{
  if(busy||reading)return;
  const month=q('#osMonth').value;
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||identity()!==account||!ctx.canOpen()){message('月份或登入身分已變更，請重新開啟');return;}
  const op=new AbortController();reading=op;data=loaded=null;selected.clear();q('#osLoad').disabled=true;paint();
  message('正在核對完整月份班表、跨日考勤與既有申報…');
  let cloudPreview=false,localMeta=null,liveMeta=null;
  const sameScope=(a,b)=>!!a&&!!b&&['viewer','scope','employees'].every(k=>a.revisions?.[k]!=null&&String(a.revisions[k])===String(b.revisions?.[k]));
  // Local disk and network run independently. A slow disk cannot overwrite
  // an already received official roster, or a later month/window.
  Promise.resolve().then(()=>ctx.preview?.(month)).then(snapshot=>{localMeta=snapshot?.previewMeta;if(!cloudPreview&&(!liveMeta||sameScope(localMeta,liveMeta)))preview(snapshot,op,month);}).catch(()=>{});
  try{
   const snapshot=await ctx.snapshot(month,{signal:op.signal,onMeta:meta=>{liveMeta=meta;if(localMeta&&!sameScope(localMeta,meta)&&active(op,month)){data=loaded=null;paint();message('雲端資料範圍已變更，正在重新核對…');}},onProgress:stage=>{if(active(op,month))message((data?'已顯示申報明細（唯讀）｜':'')+stage);},onRoster:snapshot=>{cloudPreview=true;preview(snapshot,op,month,'cloud');},onInvalidate:()=>{cloudPreview=true;if(active(op,month)){data=loaded=null;paint();message('雲端資料範圍已變更，正在重新核對…');}}});
   if(!active(op,month))return;
   const displaySnapshot=snapshot.readOnlyDueAttendance===true?{...snapshot,attendanceEvidence:{...snapshot.attendanceEvidence,complete:false}}:snapshot;
   data=collect(displaySnapshot,ctx.employees(),month,ctx.balance,true);loaded=snapshot;
   staff=sortEmployeesByStroke(ctx.employees()||[]);options();selected.clear();
   if(!data.limited)updateBanner(auditSummary(snapshot.schedules,ctx.employees(),month),{ready:true});
   message(data.limited?'⚠ 已帶出申報明細，但考勤尚未完整核對；僅供查閱，不能匯出異動清單或撤銷。'+(loaded.detailWarning?'\n'+loaded.detailWarning:''):(data.issues||[]).join('\n')||(loaded.saveContext?.cloud?.overtimeRevocationVersion===1?'已從雲端核對完成。':'已讀取申報；雲端尚未開放保留紀錄的撤銷功能。'));
  }catch(e){if(active(op,month)){message('讀取未完成：'+e.message+(data?'。已保留唯讀明細。':''));}}
  finally{if(reading===op){reading=null;op.abort();if(!closed){if(identity()!==account||!ctx.canOpen())data=loaded=null;q('#osLoad').disabled=false;paint();}}}
 };
 q('#osMonth').onchange=()=>{if(busy)return;cancelRead();data=loaded=null;selected.clear();q('#osLoad').disabled=false;paint();q('#osLoad').click();};
 q('#osDept').onchange=()=>{options('dept');selected.clear();paint();};
 q('#osJob').onchange=()=>{options('job');selected.clear();paint();};
 for(const id of ['#osCat','#osState'])q(id).onchange=()=>{selected.clear();paint();};
 const employeeChanged=()=>{selected.clear();paint();};
 q('#osEmployee').onchange=employeeChanged;
 q('#osEmployee').oninput=employeeChanged;
 el.querySelectorAll('[data-state]').forEach(b=>b.onclick=()=>{q('#osState').value=b.dataset.state;selected.clear();paint();});q('[data-close]').onclick=()=>{if(!busy){closed=true;cancelRead();el.close();}};el.onclose=()=>{closed=true;cancelRead();el.remove();};el.addEventListener('cancel',e=>{if(busy)e.preventDefault();else{closed=true;cancelRead();}});
 q('#osRows').onchange=e=>{const value=e.target.dataset.pick;if(value===undefined||busy)return;const r=visible[Number(value)];e.target.checked?selected.add(r.id):selected.delete(r.id);paint();};q('#osAll').onchange=()=>{visible.filter(r=>ctx.canRevoke()&&loaded?.saveContext?.cloud?.overtimeRevocationVersion===1&&selectableQuotaRow(r)).forEach(r=>q('#osAll').checked?selected.add(r.id):selected.delete(r.id));paint();};
 q('#osRows').onclick=e=>{
  const v=e.target.closest('[data-detail]')?.dataset.detail;if(v===undefined)return;
  const r=visible[Number(v)],a=r.revocation;
  alert([r.name+' '+r.empId,r.date+' '+r.type+' '+r.period,
   '申報 '+r.hours+' 小時｜'+filingLabel(r)+(r.issue?'｜考勤待核對':''),'申報編號：'+r.id,
   '備註：'+r.note,r.exemptionNote||'',
   ...(r.amendment?.verified?['修改日期：'+(r.amendment.modifiedAt||'請看下方紀錄'),
     '取代原編號：'+(r.amendment.priorId||'未提供'),
     ...(r.amendment.history||[]).map(h=>'修改：'+h.at+'／'+h.actor+'／'+(h.reason||'申報異動'))]:[]),
   ...(a?['取消原因：'+(a.reason||'未填'),'取消人：'+a.actor,'取消時間：'+a.at,'原始申報已作廢，不得重複請款']:[])
  ].filter(Boolean).join('\n'));
 };

 q('#osAccountingExport').onclick=()=>{
  if(!data?.rows?.length||data.limited===true||!ctx.canExport?.()||busy||reading||identity()!==account)return;
  const content=accountingCsv(data.rows);
  const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;link.download='會計加班異動清單_'+q('#osMonth').value+'.csv';
  link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 q('#osRevoke').onclick=async()=>{if(busy||reading||!loaded||data?.limited===true||!ctx.canRevoke()||identity()!==account)return;const picked=data.rows.filter(r=>selected.has(r.id)&&selectableQuotaRow(r)).sort((a,b)=>b.date.localeCompare(a.date)||a.empId.localeCompare(b.empId)||a.id.localeCompare(b.id));if(!picked.length)return;if(picked.some(r=>r.manualRevocation)&&!confirm('勾選包含已出勤、已過日期或已正式申報的加班。撤銷將使原申報不再有效，可能影響加班費；請先確認是錯誤申報且依法應付工時已另行處理。保留原始打卡與撤銷歷程，不修改核准或已結算紀錄。確定撤銷所選項目？'))return;if(picked.some(r=>r.manualCorrection)&&!confirm('所勾選包含已開始的原排工作班。整月其他已休及正式申報已占滿額度；此操作只取消與原班相同的未正式申報預排，不刪除打卡。請先確認不應列為未休假加班。確定繼續？'))return;if(!confirm('確認撤銷以下 '+picked.length+' 筆候選申報？每筆會重新核對，超額解除後不再撤銷其他候選。\n'+picked.map(r=>r.name+' '+r.date+' '+r.type+' '+r.period).join('\n')+'\n原申報與撤銷紀錄會保留；不刪除打卡。'))return;
  lock(true);let done=0,skipped=0,checked=0,progress=null,reuseReadback=false,notifySource=null;const acknowledgedMonths=new Set();
  const updateProgress=text=>{message(text);progress?.update(text,checked,done,skipped);};
  try{
   progress=showBatchCancelProgress(el,picked.length);
   for(const [index,original] of picked.entries()){
    if(!ctx.canRevoke()||identity()!==account)throw Error('登入或撤銷權限已變更');
    const label='第 '+(index+1)+'／'+picked.length+' 筆：'+original.name+' '+original.date;
    // A successful previous item's fresh cloud readback is also the next
    // item's preflight snapshot. Consume it once, with no asynchronous gap.
    // The locked revoke route still checks the current cloud revision.
    if(reuseReadback){reuseReadback=false;updateProgress(label+'｜核對最新雲端考勤與額度');}
    else{updateProgress(label+'｜重新核對考勤與額度');await load();}
    let current,expectedOriginal;
    const receipt=await retryRevocationPreflight(async()=>{
     if(!ctx.canRevoke()||identity()!==account)throw Error('登入或撤銷權限已變更');
     if(data?.limited===true||loaded?.saveContext?.cloud?.overtimeRevocationVersion!==1)throw Error('雲端考勤或撤銷功能尚未確認');
     current=data.rows.find(r=>r.id===original.id&&r.empId===original.empId&&r.date===original.date&&!r.revocation);
     if(!current||!selectableQuotaRow(current))return null;
     if(current.linked)throw Error('仍有請假代班連結，未撤銷');
     if(current.manualRevocation&&!original.manualRevocation)throw Error(label+'｜已變更為須人工確認撤銷的申報，請重新勾選');
     if(current.manualCorrection&&!original.manualCorrection)throw Error(label+'｜已變更為需要另行確認的當日預排，請重新勾選');
     if(!sameReport(current.report,original.report))throw Error(label+'｜原申報內容已變更（'+changedReportFields(current.report,original.report)+'），請重新核對');
     const before=loaded.schedules?.find(r=>uid(r.empId)===uid(current.empId))?.schedule;
     const beforeMeta=before?.__meta?.[current.date]||{};
     expectedOriginal=String(beforeMeta.reportOriginalShift??beforeMeta.overtimeOriginalShift??'').trim();
     if(!expectedOriginal)throw Error(label+'｜缺少原班別，停止撤銷以避免班表無法還原');
     updateProgress(label+'｜送出雲端撤銷');
     current.onRevocationProgress=text=>updateProgress(label+'｜'+text);
     const receipt=await ctx.revoke(current,loaded);
     return receipt;
    },load,attempt=>updateProgress(label+'｜班表版本已更新，重新核對原申報及整月額度 '+attempt+'/2'));
    if(receipt===null){skipped++;checked++;updateProgress(label+'｜無須處理或不再符合安全取消條件');continue;}
    if(receipt?.revocationVerified!==true||receipt.revocation?.reportId!==current.id)throw Error('撤銷回條未確認');
    acknowledgedMonths.add(current.date.slice(0,7));
    updateProgress(label+'｜已取得回條，正在讀回核對');await load();
     let state=revocationRosterState(loaded,current,expectedOriginal);
     if(!state.cancelled||!data.rows.some(r=>r.id===current.id&&r.empId===current.empId&&r.date===current.date&&status(r)==='revoked'))throw Error('撤銷已確認，但畫面讀回未完成，請重新讀取核對');
     if(state.residual&&!state.superseded){
      const repair=g.P79MonthlyRest?.abnormalMonthlyRestPlans?.(loaded,ctx.employees(),q('#osMonth').value,current)?.repair?.find(r=>r.restoreRevoked===true&&uid(r.empId)===uid(current.empId)&&r.date===current.date&&String(r.id)===String(current.id)&&r.original===expectedOriginal&&sameReport(r.report,current.report));
      if(repair){
       if(!ctx.canRevoke()||identity()!==account)throw Error('登入或撤銷權限已變更');
       updateProgress(label+'｜申報已取消，補還原正式班別');
       let repairError=null;
       try{await ctx.revoke({...repair,repairPreplan:true},loaded)}catch(error){repairError=error}
       await load();state=revocationRosterState(loaded,current,expectedOriginal);
       if(!state.restored)throw Error(label+'｜原班別尚未還原'+(repairError?'：'+String(repairError.message||repairError):''));
      }
     }
     if(!state.restored)throw Error(label+'｜已撤銷但正式班別未確認還原（目前 '+(state.actual||'未取得')+'，原班 '+expectedOriginal+'）；不再重送撤銷');
     done++;checked++;updateProgress(label+'｜已確認撤銷且正式班別已還原');
     // Defer cross-tab invalidation until the batch stops; avoid competing reads between writes.
     notifySource=loaded;
     reuseReadback=data.limited!==true&&loaded?.saveContext?.cloud?.overtimeRevocationVersion===1;
   }
   message('已撤銷 '+done+' 筆；已解除超額或無須處理 '+skipped+' 筆。勾選已取消，可篩選「已取消／撤銷」查看紀錄。');ctx.refresh();
   progress.finish(checked,done,skipped);
  }catch(e){
   selected.clear();data=loaded=null;
   try{ctx.refresh()}catch(_){}
    message('已確認撤銷 '+done+' 筆；其餘未確認：'+e.message+'。請重新讀取核對，勿連續重送。');
   progress?.finish(checked,done,skipped,e.message||String(e));
  }finally{
   let notified=false;
   if(notifySource&&typeof g.p79MonthlyRestContext?.syncRepairRoster==='function'){try{await g.p79MonthlyRestContext?.syncRepairRoster?.(q('#osMonth').value,notifySource);notified=true;}catch(e){console.warn('批次撤銷後同步通知失敗',e);message('已確認撤銷 '+done+' 筆；其他頁面同步通知未完成，請重新整理。');}}
   // A verified receipt may exist even if the follow-up roster read failed.
   // The usual verified roster notification handles successful batches.
   if(!notified)notifyConfirmedRevocationReceipts(acknowledgedMonths);
   lock(false);
  }
 };
 options();
 if(preferredEmployee){
  const person=staff.find(e=>e.empId===preferredEmployee);
  if(person){
   q('#osDept').value=person.dept;options();
   q('#osJob').value=person.job;options();
   q('#osEmployee').value=person.empId;
  }
 }
 paint();q('#osLoad').click();
}
g.P79OvertimeStatus={labels,status,filingLabel,filter,revocationRosterState,sameReport,changedReportFields,sortEmployeesByStroke,employeeFilterOptions,collect,accountingCsv,auditSummary,updateBanner,open,createReadLane,freshRead,fetch:directFetch};
})(window);
