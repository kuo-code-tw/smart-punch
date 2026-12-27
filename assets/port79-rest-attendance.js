(function(g){
'use strict';
const DAY=86400000,HOUR=3600000,id=x=>String(x||'').trim().toUpperCase();
function shiftDate(date,n){return new Date(Date.parse(date+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);}
const leaveCodes=new Set(['颱','颱風假','停班','年','年假','特','特休','事','事假','病','病假','公','公假','喪','喪假','婚','婚假','產','產假','陪產','生理假','檢','陪','顧','經','安','傷','訂','假']);
function isLeaveDay(snapshot,emp,date,roster={}){
 const key=id(emp)+'|'+date;
 return snapshot?.attendanceEvidence?.days?.[key]?.leave===true||leaveCodes.has(String(roster[date]||'').trim())||(snapshot?.leaveDates||[]).some(k=>String(k).toUpperCase()===key)||(snapshot?.approvedLeaves||[]).some(l=>id(l.empId)===id(emp)&&date>=l.start&&date<=l.end);
}
function period(date,roster){
 const meta=roster.__meta?.[date]||{},report=meta.overtimeReport||{};
 // 班表已改班時以最新有效班別為主；休假日仍可使用原班別作加班區間依據。
 const current=String(roster[date]||'').trim();
 const shift=['早','中','晚'].includes(current)?current:(meta.reportOriginalShift??meta.overtimeOriginalShift??current);
 let hours=({早:[8,16],中:[16,24],晚:[24,32]})[shift];
 if(!hours&&report.overtimeStart!=null&&report.overtimeEnd!=null){
  const minute=x=>{const m=String(x).match(/^(\d{1,2})(?::(\d{2}))?$/);return m?Number(m[1])+Number(m[2]||0)/60:NaN};
  const a=minute(report.overtimeStart),b=minute(report.overtimeEnd);if(Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&a<=24&&b>=0&&b<=24)hours=[a,b<=a?b+24:b];
 }
 const base=Date.parse(date+'T00:00:00+08:00');
 return hours?{start:base+hours[0]*HOUR,end:base+hours[1]*HOUR,known:true}:{start:base,end:base+32*HOUR,known:false};
}
function build(input){
 if(input?.complete!==true)return{complete:false,days:{}};
 const now=Number(input.now??Date.now()),rosters=new Map((input.schedules||[]).map(r=>[id(r.empId),r.schedule||{}])),days={},marks=new Map(),sessionDates=[],workCalendarDays={};
 const mark=(emp,date,kind)=>{const key=id(emp)+'|'+date;if(!marks.has(key))marks.set(key,[]);marks.get(key).push(kind)};
 for(const [index,session] of (input.sessions||[]).entries()){
  const emp=id(session.empId),roster=rosters.get(emp);if(!roster)continue;
  const start=Number(session.start),end=Number(session.end),hasIn=session.start!=null&&Number.isFinite(start),hasOut=session.end!=null&&Number.isFinite(end);
  const at=hasIn?start:hasOut?end:Number(session.time);if(!Number.isFinite(at))continue;
  const date=new Date(at+8*HOUR).toISOString().slice(0,10),candidates=[],paired=hasIn&&hasOut&&end>start;
  // Calendar-date evidence for typhoon-day statistics. Roster attendance
  // accounting still belongs to the shift start date, but actual night-shift
  // hours after midnight must be attributed to the next calendar day too.
  if(paired){
   const first=new Date(start+8*HOUR).toISOString().slice(0,10);
   const last=new Date(end-1+8*HOUR).toISOString().slice(0,10);
   let day=first;
   for(let guard=0;day<=last&&guard<5;guard++){
    if(day.startsWith(input.month+'-'))workCalendarDays[emp+'|'+day]=true;
    day=shiftDate(day,1);
   }
  }
  for(const offset of [-1,0,1]){
   const d=shiftDate(date,offset);if(!roster[d])continue;const p=period(d,roster);if(!p.known)continue;
   const distance=Math.abs(at-(hasIn?p.start:p.end));
   const overlap=paired?Math.max(0,Math.min(end,p.end)-Math.max(start,p.start)):0;
   const inside=hasIn?at>=p.start&&at<p.end:at>p.start&&at<=p.end;
   // A late/partial shift still proves attendance: use actual overlap, not a
   // four-hour distance from the planned start. Keep single punches unresolved.
   if(paired?overlap>0:inside||distance<=4*HOUR)candidates.push({date:d,distance,overlap});
  }
  candidates.sort((a,b)=>b.overlap-a.overlap||a.distance-b.distance||a.date.localeCompare(b.date));
  // 只有明確落在跨日班別時段才可歸屬前一日；隔天清晨單卡不能憑時鐘推測前日有上班。
  // The paired attendance engine owns the accounting workday. Never assign
  // a complete shift back to the punch calendar date using roster heuristics.
  const officialDay=paired&&/^\d{4}-\d{2}-\d{2}$/.test(String(session.workDate||''))?session.workDate:'';
  const target=officialDay||(candidates[0]?.date||date);
  sessionDates[index]=target;
  mark(emp,target,paired?'worked':'missing');
  // One unpaired punch may fit adjacent shifts; neither is proven wholly absent.
  if(!paired)for(const candidate of candidates)if(candidate.date!==target)mark(emp,candidate.date,'missing');
  if(!candidates.length&&!hasIn&&hasOut&&target!==date&&roster[date])mark(emp,date,'missing');
  // 11/1 07:31 單筆上班簽到不能污染 10/31 已排休的班表。
  // 真正的跨日「晚」班有 period()，由 candidates 依班次時間辨識。
  // 不得只因隔天早於 08:00 就把「前一日休／例／國」改成單邊缺卡。
  const previous=shiftDate(date,-1);
  const previousShift=String(roster[previous]||'').trim();
  if(!candidates.length&&hasIn&&new Date(at+8*HOUR).getUTCHours()<8&&
     previousShift&&!['休','例','國','颱','待排班','年','特','事','病','公','喪','離','離職'].includes(previousShift)&&
     !period(previous,roster).known)mark(emp,previous,'missing');
 }
 for(const [emp,roster] of rosters)for(const date of Object.keys(roster)){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!date.startsWith(input.month+'-'))continue;
  const p=period(date,roster),events=marks.get(emp+'|'+date)||[];
  const state=events.length?(events.every(event=>event==='worked')?'worked':'missing'):(now>=p.end?'rest':'open');
  days[emp+'|'+date]={state,shiftEnd:p.end,leave:isLeaveDay(input,emp,date,roster)};
 }
 return{complete:true,month:input.month,checkedAt:now,days,sessionDates,workCalendarDays};
}
function state(snapshot,emp,date){return snapshot?.attendanceEvidence?.complete===true?snapshot.attendanceEvidence.days?.[id(emp)+'|'+date]?.state||'unknown':'unknown'}
// Stronger than "no punch found yet": month and cross-midnight audit must be
// complete, with the work-date absence confirmed by the formal source checks.
// Never cancel a night shift while its next-morning clock-out is still pending.
function verifiedNoWork(snapshot,emp,date){
 const evidence=snapshot?.attendanceEvidence,key=id(emp)+'|'+String(date||'');
 return evidence?.complete===true&&evidence.absenceAuditReady===true&&
  evidence.absenceConfirmedDays?.[key]===true&&state(snapshot,emp,date)==='rest';
}
function reportIssue(snapshot,emp,date){const s=state(snapshot,emp,date);return verifiedNoWork(snapshot,emp,date)?'已核實整班無上下班卡，當日不計加班；原正式申報待取消':s==='missing'?'只有單邊打卡或配對不明，保留原申報待補卡核對':s==='rest'?'整班無上下班卡的初步判斷，等待正式考勤核實後再判定':'';
}

 // Read-only inferred rest requires two independently read sources and elapsed
 // roster window. A coverage heuristic, missing card, approved leave, existing
 // assignment/report or unknown shift is never sufficient.
 function inferredRestCandidate(snapshot,emp,date,roster){
  const evidence=snapshot?.attendanceEvidence,key=id(emp)+'|'+date,meta=roster?.__meta?.[date]||{};
  if(!['早','中','晚'].includes(String(roster?.[date]||'').trim())||
     evidence?.month!==date.slice(0,7)||evidence.absenceConfirmationModes?.[key]!=='dual'||
     !verifiedNoWork(snapshot,emp,date)||isLeaveDay(snapshot,emp,date,roster)||
     meta.overtimeReport||meta.overtimeReports?.length||meta.overtime||meta.forEmpId||
     meta.coverAssignmentId||meta.type==='substitute'||meta.restQuotaOvertime||
     meta.restCategoryLocked||meta.restAllocationLocked)return false;
  const p=period(date,roster),day=evidence.days?.[key];
  return p.known===true&&Number.isFinite(p.end)&&Number(evidence.checkedAt)>=p.end&&
    Number(day?.shiftEnd)===p.end&&!evidence.actualShifts?.[key]&&!evidence.ambiguousShifts?.[key];
 }
g.P79RestAttendance={build,state,verifiedNoWork,inferredRestCandidate,reportIssue,period,isLeaveDay};
})(window);
