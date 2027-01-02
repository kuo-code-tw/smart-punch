// A manager can plan an indirect shift-support extension for an approved
// leave assignment. A plan does not claim direct coverage of the old slot.
// Formal conversion uses the SAME report ID and fresh official punch proof.
function p79FlexibleLeaveCoverV208_(rows,request,rule,cover,coverDate,review){
 const old=review?.old||{},r=old.overtimeReport,att=review?.attendance;
 const date=String(request.date||''),worker=normalizeEmpId_(request.empId),target=normalizeEmpId_(request.forEmpId);
 const oldFlex=r?.flexibleLeaveCoverPlanV208===true;
 const futurePlan=request.planned===true&&date>=Utilities.formatDate(new Date(),'Asia/Taipei','yyyy-MM-dd');
 if(!oldFlex&&!futurePlan)return null;
 // This candidate changes only approved ordinary two-worker four-hour
 // extended shifts on the same roster/credit date. Existing special and
 // adjacent-date rules still go through their original validators.
 if(cover?.mode!=='two'||rule[0]!=='延'||Number(rule[2])!==4||
    (typeof p79V145SpecialExtension_==='function'&&p79V145SpecialExtension_(rule))||
    date!==coverDate||String(request.overtimeDate||date)!==date){
  if(oldFlex)throw Error('調班支援預排須保留原日期及有效延時規則');
  return null;
 }
 if(request.actualPunchFormalEditV1||request.adjustedIndependentReview||request.manualAdjustedPeriod||request.adjustedRosterShift)return null;
 const workers=(cover.workerIds||[]).map(normalizeEmpId_);
 if(workers.length!==2||new Set(workers).size!==2||!workers.includes(worker)||workers.includes(target)||
    normalizeEmpId_(cover.leaveEmpId)!==target||!worker||!target||
    old.overtimeExcluded||old.overtimeReports?.length||
    (old.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(request.id)))
  throw Error('調班支援原代班安排或報單已變更');
 if(r&&(!r.id||r.planned!==true||String(r.id)!==String(request.id)||String(r.id)!==String(request.replaceReportId)||
    String(r.leaveId||'')!==String(request.leaveHandoffId)||normalizeEmpId_(old.forEmpId||r.forEmpId)!==target||
    String(r.coverDate||date)!==coverDate||String(r.workDate||date)!==date||String(r.overtimeDate||date)!==date||
    r.deleted||r.revoked||['approvalStatus','approvedBy','approvedAt','reviewedBy','reviewedAt'].some(k=>r[k]!=null&&r[k]!=='')))
  throw Error('調班支援須沿用未審核原預排ID');
 if(!r&&request.replaceReportId)throw Error('原預排不存在');
 const normal={早:[480,960],中:[960,0],晚:[0,480]};
 const shift=Object.keys(normal).find(k=>p79DirectMinute_(rule[4])%1440===normal[k][0]&&p79DirectMinute_(rule[5])%1440===normal[k][1]);
 const env=p79DirectRuleEnvelope_(date,rule);
 if(!shift||!['before','after'].includes(rule[8])||env.overtime[1]-env.overtime[0]!==4*3600000||env.end-env.start!==12*3600000)
  throw Error('調班支援請選擇已設定的正常8小時及延時4小時規則');
 // Do not turn a plan into a paid report just because a period was selected.
 if(request.planned!==true){
  if(!oldFlex||!att?.inId||!att?.outId||String(att.inId)!==String(request.attendanceInId)||String(att.outId)!==String(request.attendanceOutId)||
     !(att.end>att.start)||att.end-att.start>18*3600000||
     (Math.abs(att.start-env.start)>45*60000&&!p79DirectFloatingNormalStartV1_(date,rule,att))||
     Math.abs(att.end-env.end)>45*60000||p79DirectDeclarationEndV1_(att.end)<env.end)
   throw Error('調班支援須依唯一完整實際上下班打卡確認，原預排保留');
 }
 // Distinct workers may cover different slots; no overlapping claim for
 // the same leave, or reuse of an attendance pair from a different report.
 for(const row of rows){
  for(const [day,m] of Object.entries(row.schedule?.__meta||{})){
   if(m.overtimeExcluded)continue;
   for(const other of [m.overtimeReport,...(m.overtimeReports||[])]){
    if(!other?.id||other.deleted||other.revoked||(m.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(other.id)))continue;
    const sameWorker=normalizeEmpId_(row.empId)===worker;
    if(sameWorker&&day===date&&String(other.id)===String(request.id))continue;
    if(request.planned!==true&&sameWorker&&other.planned===false&&
       (String(other.attendanceInId||'')===String(att.inId)||String(other.attendanceOutId||'')===String(att.outId)))throw Error('原始打卡已有正式申報');
    if(sameWorker||other.planned!==false||String(other.leaveId||'')!==String(request.leaveHandoffId)||String(other.coverDate||day)!==coverDate)continue;
    const span=p79DirectRuleEnvelope_(String(other.workDate||day),[other.category,other.code,other.declaredHours,other.convertedHours,other.normalStart,other.normalEnd,other.overtimeStart,other.overtimeEnd,other.position]).overtime;
    if(env.overtime[0]<span[1]&&span[0]<env.overtime[1])throw Error('同一請假支援時段與另一人重疊');
   }
  }
 }
 // Never rewrite the original roster as a side effect of choosing a plan.
 return {overtimeDate:date,actualPunchReview:true,flexibleLeaveCoverPlanV208:true};
}
