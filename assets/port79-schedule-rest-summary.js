(function(g){
'use strict';
const reports=new Map(),reportFlags=new Map(),ready=new Set(),id=x=>String(x||'').trim().toUpperCase();
function clear(){reports.clear();reportFlags.clear();ready.clear();}
function acceptRows(rows,month=null){
 if(!month)clear();else{for(const key of reports.keys())if(key.split('|')[1]?.startsWith(month+'-')){reports.delete(key);reportFlags.delete(key);}ready.add(month);}
 for(const row of rows){
  for(const date of Object.keys(row.schedule||{}))if(/^\d{4}-\d{2}-\d{2}$/.test(date)&&(!month||date.startsWith(month+'-')))ready.add(date.slice(0,7));
  for(const [date,meta] of Object.entries(row.schedule?.__meta||{})){
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||month&&!date.startsWith(month+'-'))continue;
   const report=meta?.overtimeReport;if(!String(report?.id??'').trim())continue;
   const key=id(row.empId)+'|'+date;
   reports.set(key,JSON.parse(JSON.stringify(report)));
   reportFlags.set(key,{
    excluded:meta?.overtimeExcluded===true,
    revoked:(meta?.overtimeRevocations||[]).some(x=>
      x?.confirmed===true&&String(x.reportId)===String(report.id))
   });
  }
 }
}
// A cloud-accepted report ID is authoritative for the monthly category count.
// A local draft or bare historical overtime flag must never inflate it.
function confirmedEntries(emp,month,category,snapshot=null,roster={}){
 if(!ready.has(month)||!['例','休','國'].includes(category))return [];
 const employee=id(emp?.id||emp?.empId||emp),dates=[];
 for(const [key,report] of reports){
  const split=key.indexOf('|'),owner=key.slice(0,split),date=key.slice(split+1);
  const flags=reportFlags.get(key);
  if(owner!==employee||!date.startsWith(month+'-')||report?.category!==category||
     flags?.excluded||flags?.revoked)continue;
  const meta={...(roster.__meta?.[date]||{}),overtimeReport:report};
  if(g.P79MonthlyRest?.leaveOverlapQuotaState?.(snapshot,employee,date,roster,meta,report)==='excluded')continue;
  dates.push({date,reportId:String(report.id),category,accountingDate:String(report.overtimeDate||date)});
 }
 return dates.sort((a,b)=>a.date.localeCompare(b.date));
}
function confirmedDates(emp,month,category,snapshot=null,roster={}){
 return [...new Set(confirmedEntries(emp,month,category,snapshot,roster).map(x=>x.date))].sort();
}
function summary(emp,schedule,allocated,month,snapshot,start=''){
 const roster={...schedule,__meta:JSON.parse(JSON.stringify(allocated||{}))};
 for(const meta of Object.values(roster.__meta))if(meta)delete meta.overtimeReport;
 for(const [key,report] of reports){
  const [employee,date]=key.split('|');if(employee!==id(emp.id||emp.empId)||!date.startsWith(month+'-'))continue;
  const flags=reportFlags.get(key);
  if(flags?.excluded||flags?.revoked)continue;
  roster.__meta[date]={...(roster.__meta[date]||{}),overtimeReport:report};
 }
 try{
  const result=g.P79MonthlyRest.balance({...emp,empId:emp.id},roster,month,snapshot,start);
  return ready.has(month)?result:{...result,remaining:null,error:'尚未完成雲端申報核對'};
 }catch(error){
  const quota={例:0,休:0,國:0},end=Object.keys(schedule).filter(d=>['離','離職'].includes(schedule[d])).sort()[0]||'';
  for(const slot of g.p79RestQuota(month).slots)if((!start||slot.sourceDate>=start)&&(!end||slot.sourceDate<end))quota[slot.category]++;
  return{quota,remaining:null,error:String(error.message||error)};
 }
}
// Official read-only display totals, not authorization to use overtime quota.
// Both roster and attendance call this with the same saved month and evidence.
// A date may only appear in one category, and a repeated report ID is counted once.
function employmentDate(value){
 const m=String(value||'').trim().match(/^(?:民國\s*)?(\d{2,4})[\/\.\-年](\d{1,2})[\/\.\-月](\d{1,2})(?:日)?(?=$|[T\s])/);
 if(!m)return '';
 let y=Number(m[1]);if(y<1911)y+=1911;
 const month=Number(m[2]),day=Number(m[3]),check=new Date(y,month-1,day);
 if(check.getFullYear()!==y||check.getMonth()!==month-1||check.getDate()!==day)return '';
 return String(y).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
}
function employmentBounds(emp){
 return {start:[emp?.startDate,emp?.reportingDate].map(employmentDate).filter(Boolean).sort().at(-1)||employmentDate(emp?.employmentStartDate)||employmentDate(emp?.hireDate),
 end:employmentDate(emp?.lastWorkDate)||employmentDate(emp?.terminationDate)||employmentDate(emp?.resignationDate)};
}
function needsEvidence(month){
 return month<=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit'}).format(new Date());
}
function readAttendanceSources(official,reference){
 if(official.status!=='fulfilled'&&reference.status!=='fulfilled')throw Error('正式考勤及原始打卡皆讀取失敗');
 const rawHealthy=reference.status==='fulfilled'&&reference.value.records.length>0;
 const mainEmpty=official.status==='fulfilled'&&official.value.records.length===0;
 if(official.status!=='fulfilled'||mainEmpty&&rawHealthy)return {...reference.value,absenceReferenceRecords:null,absenceReferenceError:'正式考勤來源未完整，採原始打卡逐日完整度核對'};
 return {...official.value,absenceReferenceRecords:reference.status==='fulfilled'?reference.value.records:null,absenceReferenceError:reference.status==='rejected'?String(reference.reason?.message||reference.reason):''};
}
function officialCounts(emp,roster,month,snapshot,start='',end=''){
 const kinds=['例','休','國'],employee=id(emp.empId||emp.id),quota=g.p79RestQuota(month);
 const days=Array.from({length:quota.days},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
 const resignation=days.find(d=>['離','離職'].includes(roster[d]))||'';
 const eligible=d=>d.startsWith(month+'-')&&days.includes(d)&&(!start||d>=start)&&(!end||d<=end)&&(!resignation||d<resignation);
 // Work with a private copy only; balance uses the first 離 date as an exclusive end.
 const input={...roster,__meta:roster.__meta||{}};
 if(end){const next=days.find(d=>d>end);if(next&&(!resignation||next<resignation))input[next]='離';}
 const ledger=g.P79MonthlyRest.balance({...emp,id:employee,empId:employee},input,month,snapshot,start);
 const metadata=input.__meta,byDay=new Map(),seen=new Map(),aliases=new Set();
 const rows=ledger.ledger||[],blocked=new Set(rows.filter(x=>['typhoon','election','specialDayPreplanConflict','leavePreplanConflict'].includes(x.kind)).map(x=>x.date));
 const noWork=new Map(rows.filter(x=>x.kind==='off'&&x.verifiedNoWorkRest).map(x=>[x.date,x.category]));
 const valid=(d,k)=>eligible(d)&&kinds.includes(k)&&!(k==='國'&&ledger.quota.國===0)&&!blocked.has(d)&&
   (noWork.has(d)?noWork.get(d)===k:!g.p79RestElectionQuotaExcluded?.(d,input,metadata[d]||{}));
 const put=(d,k,priority)=>{if(!valid(d,k))return;const old=byDay.get(d);if(!old||old.priority<priority)byDay.set(d,{category:k,priority});};
 const leaveSet=new Set((snapshot?.leaveDates||[]).map(x=>String(x).toUpperCase()));
 const reportBlocked=d=>g.P79MonthlyRest.leaveOverlapQuotaState?.(snapshot,employee,d,input)==='excluded';
 const checked=snapshot?.attendanceEvidence;
 const worked=d=>checked?.complete===true&&g.P79RestAttendance?.state?.(snapshot,employee,d)==='worked'&&!checked.nightSplitRestConfirmed?.[employee+'|'+d];
 const reportKinds=new Set(['reported','reportedPendingAttendance','coverReported','coverPendingAttendance']);
 function formal(d,k,reportId,credit){
  if(!valid(d,k)||reportBlocked(d)||!reportId)return;
  const key=String(reportId);if(seen.has(key)){aliases.add(k+'|'+d);return;}
  seen.set(key,d);if(credit&&credit!==d)aliases.add(k+'|'+credit);put(d,k,3);
 }
 // Ledger entries identify work-date category, not the accounting date alias.
 for(const row of rows){if(!reportKinds.has(row.kind))continue;const r=metadata[row.date]?.overtimeReport;
  formal(row.date,row.category,row.reportId,String(r?.id)===String(row.reportId)?r.overtimeDate:'');}
 for(const d of days){const m=metadata[d]||{},r=m.overtimeReport;
  if(String(r?.id||'').trim()&&m.overtimeExcluded!==true&&!(m.overtimeRevocations||[]).some(x=>x?.confirmed===true&&String(x.reportId)===String(r.id))&&!seen.has(String(r.id)))formal(d,r.category,r.id,r.overtimeDate);
 }
 for(const row of rows){
  if(row.kind==='inferredRest'&&row.verifiedNoWorkRest){put(row.date,'休',2);continue;}
  if(!['off','reserved'].includes(row.kind)||aliases.has(row.category+'|'+row.date))continue;
  if(worked(row.date)&&!row.reportId)continue;put(row.date,row.category,noWork.has(row.date)?4:2);
 }
 // Retain real roster dates outside the ledger quota, but do not turn a worked
 // rest day or approved leave into a day off. Timed roster labels stay visible.
 for(const d of days){if(!eligible(d)||byDay.has(d)||blocked.has(d)||leaveSet.has(employee+'|'+d)||worked(d))continue;
  const code=String(input[d]||'').trim(),m=metadata[d]||{};
  if(g.P79RestAttendance?.isLeaveDay?.(snapshot,employee,d,input))continue;
  if(rows.some(x=>x.date===d&&['exemptOvertime','workedRestUnreported','attendancePending'].includes(x.kind)))continue;
  let kind=/^20-24[＋+]([例休國])$/.exec(code)?.[1]||/^(例|休|國)(?=$|[0-9])/.exec(code)?.[1]||'';
  if(kind==='國'&&ledger.quota.國===0)kind=code==='國'?'休':'';
  if(kind&&!aliases.has(kind+'|'+d))put(d,kind,1);
 }
 const dates=Object.fromEntries(kinds.map(k=>[k,[...byDay].filter(([,v])=>v.category===k).map(([d])=>d).sort()]));
 const counts=Object.fromEntries(kinds.map(k=>[k,[dates[k].length,Math.max(0,ledger.quota[k]-dates[k].length)]]));
 return {counts,dates,quota:ledger.quota};
}
g.P79ScheduleRestSummary={clear,acceptRows,summary,confirmedDates,confirmedEntries,officialCounts,employmentBounds,needsEvidence,readAttendanceSources};
})(window);
