/* Read-only leave cover presentation. Reuse the formal attendance absence
 * proof; never cancel assignments or reports merely because a punch is absent. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.P79LeaveNoWork=api;})(typeof window==='undefined'?null:window,function(){
'use strict';
const id=v=>String(v||'').trim().toUpperCase();
const dayOffset=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
function verifiedDates(coverage,months,today,verify){
 const byDate=new Map(),result=[];
 if(!coverage?.complete)return result;
 for(const unit of coverage.units||[]){if(!byDate.has(unit.date))byDate.set(unit.date,[]);byDate.get(unit.date).push(unit);}
 for(const [date,units] of byDate){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>=today)continue;
  const evidence=months.get(date.slice(0,7))?.evidence;
  if(!evidence?.complete||!evidence.absenceAuditReady)continue;
  const safe=units.every(unit=>{
   const worker=id(unit.empId),key=worker+'|'+date,proof=evidence.days?.[key];
   if(!worker||!verify({attendanceEvidence:evidence},worker,date)||!Number.isFinite(proof?.shiftEnd)||evidence.checkedAt<proof.shiftEnd||
      evidence.calendarPairedDetails?.[key]?.length||evidence.pendingPunchDetails?.[key]?.length) return false;
   // All adjacent roster days must be available. An existing formal report,
   // ambiguous report, or linked report with another credit day must not be
   // hidden. A known planned report is preserved, not promoted or deleted.
   return [-1,0,1].every(n=>{
    const d=dayOffset(date,n),source=months.get(d.slice(0,7));
    const row=source?.schedules?.find(r=>id(r.empId)===worker);
    if(!row?.schedule||!Object.hasOwn(row.schedule,d))return false;
    const meta=row.schedule.__meta?.[d]||{};
    const revoked=new Set((meta.overtimeRevocations||[]).filter(r=>r?.confirmed).map(r=>String(r.reportId)));
    for(const r of [meta.overtimeReport,...(Array.isArray(meta.overtimeReports)?meta.overtimeReports:[])]){
     if(!r||r.deleted||r.revoked||revoked.has(String(r.id)))continue;
     const credit=String(r.coverDate||r.overtimeDate||d);
     if(d===date||credit===date||String(r.leaveHandoffId||r.leaveId||'')===String(unit.leaveId)){
      if(!r.id||r.planned!==true||r.approvedAt||r.approvedBy||r.reviewedAt||r.reviewedBy||r.approvalStatus||/已核准|已審核/.test(String(r.status||'')))return false;
     }
    }
    return true;
   });
  });
  if(safe)result.push(date);
 }
 return result;
}
function displayCoverage(coverage,dates){
 const restDates=[...new Set([...(coverage.restDates||[]),...(dates||[])])];
 return {...coverage,restDates,units:coverage.units.filter(u=>!restDates.includes(u.date))};
}
return{verifiedDates,displayCoverage};
});
