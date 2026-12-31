/* V178: Server-authenticated durable leave/overtime verification receipts.
 * No original schedule, leave, overtime, attendance or access-control writes.
 * The ledger is derived only from active official records; never trust a
 * browser-supplied state, report ID, or employee scope. */
function p79LeaveReceiptKeyV1_(leaveId,entry){return JSON.stringify([String(leaveId),normalizeEmpId_(entry.empId),String(entry.coverDate||entry.date),normalizeEmpId_(entry.forEmpId)]);}
function p79LeaveReceiptVersionV1_(){return ['coverage-v4',getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),getSyncRevision_(),getAttendanceDeltaSeq_()].join(':');}
function p79LeaveReceiptHashV1_(value){
 const canonical=x=>x&&typeof x==='object'?(Array.isArray(x)?x.map(canonical):Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]))):x;
 return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(canonical(value)),Utilities.Charset.UTF_8));
}
// Only elapsed days with complete official and pending attendance sources.
// A missing punch is not proof of rest. Require an explicit rest roster
// or a full-day approved leave for the worker, not the person being covered.
function p79LeaveWorkerRestV2_(entry,cloud,approvedLeaves){
 const worker=normalizeEmpId_(entry.empId),day=entry.date;
 const schedule=cloud.get(day.slice(0,7))?.schedules?.find(r=>normalizeEmpId_(r.empId)===worker)?.schedule;
 if(!schedule||!Object.prototype.hasOwnProperty.call(schedule,day))return false;
 const shift=String(schedule[day]||'').trim();
 if(['休','休息','休息日','例','例假','例假日','國','國定假日','排休','休假'].includes(shift))return true;
 return (approvedLeaves||[]).some(l=>{
  if(normalizeEmpId_(l.empId)!==worker||String(l.status)!=='已核准')return false;
  const start=p79DateOnly_(l.startTime||l.startDate),end=p79DateOnly_(l.endTime||l.endDate||l.startTime||l.startDate);
  if(!start||!end||day<start||day>end)return false;
  const days=(Date.parse(end+'T12:00:00Z')-Date.parse(start+'T12:00:00Z'))/86400000+1;
  return Number.isFinite(days)&&days>0&&(Number(l.days)>=days||Number(l.hours)>=days*8);
 });
}
function p79LeaveNoCoverProofV1_(ss,group,entry,days,cloud,now){
 const worker=normalizeEmpId_(entry.empId),day=entry.date,base=Date.parse(day+'T00:00:00+08:00');
 // Include cross-midnight 24-08 and a conservative boundary. Never infer
 // rest merely from a missing pair or a planned overtime report.
 if(!Number.isFinite(base)||now<base+36*3600000)return false;
 for(const d of days){
  const row=cloud.get(d.slice(0,7))?.schedules?.find(r=>normalizeEmpId_(r.empId)===worker);
  if(!row?.schedule||!Object.prototype.hasOwnProperty.call(row.schedule,d))return false;
  const meta=row.schedule.__meta?.[d]||{},revoked=new Set((meta.overtimeRevocations||[]).filter(r=>r?.confirmed).map(r=>String(r.reportId)));
  for(const r of [meta.overtimeReport,...(meta.overtimeReports||[])]){
   if(!r||r.deleted||r.revoked||revoked.has(String(r.id)))continue;
   if(d!==day&&String(r.coverDate||r.overtimeDate||d)!==day&&String(r.leaveId||r.leaveHandoffId||'')!==entry.leaveId)continue;
   if(!r.id||r.planned!==true||r.approvedAt||r.approvedBy||r.reviewedAt||r.reviewedBy||r.approvalStatus||/已核准|已審核/.test(String(r.status||'')))return false;
  }
 }
 const end=base+36*3600000;
 const official=p79OfficialOvertimePunchesV1_(ss,worker,day,group);
 if(!Array.isArray(official))return false;
 // A previous night's verified sign-out is not work on this roster day.
 // Require the previous night roster, unique consecutive official IN/OUT,
 // and exact source identity. Any extra, unmatched or unknown punch blocks.
 const previous=new Date(base-86400000+8*3600000).toISOString().slice(0,10);
 const priorRoster=cloud.get(previous.slice(0,7))?.schedules?.find(r=>normalizeEmpId_(r.empId)===worker)?.schedule;
 const scoped=official.filter(r=>normalizeEmpId_(r.empId)===worker).map(r=>({r,t:p79OvertimePunchEpochV1_(r)})).sort((a,b)=>a.t-b.t);
 let previousEntry=null,previousExit=null;
 if(priorRoster?.[previous]==='晚'&&scoped.every(x=>Number.isFinite(x.t))){
  const near=scoped.filter(x=>x.t>=base-90*60000&&x.t<=base+8*3600000);
  if(near.length===2&&near[0].t<base&&near[1].t>=base&&near[0].r.id&&near[1].r.id&&String(near[0].r.id)!==String(near[1].r.id)&&
    attendanceRecordTypeCode_(near[0].r)==='IN'&&attendanceRecordTypeCode_(near[1].r)==='OUT'){previousEntry=near[0];previousExit=near[1];}
 }
 const hasPunch=rows=>rows.some(r=>{
  if(normalizeEmpId_(r.empId)!==worker)return false;
  const t=p79OvertimePunchEpochV1_(r);
  if(!Number.isFinite(t))return true;
  if(t<base){
   if(priorRoster?.[previous]!=='晚'||t<base-90*60000)return false;
   return !(previousEntry&&t===previousEntry.t&&String(r.id||'')===String(previousEntry.r.id)&&attendanceRecordTypeCode_(r)==='IN');
  }
  if(t>=end)return false;
  return !(previousExit&&t===previousExit.t&&String(r.id||'')===String(previousExit.r.id)&&attendanceRecordTypeCode_(r)==='OUT');
 });
 if(hasPunch(official))return false;
 for(const month of new Set([day.slice(0,7),days[2].slice(0,7)])){
  const data=p79GroupValue_(group,'noCoverAttendance:'+month,()=>getAttendanceMonthData_(month,{forceFresh:true,includePending:true}));
  if(data?.ok!==true||data.month!==month||!Array.isArray(data.records)||!Array.isArray(data.availableMonths)||!data.availableMonths.includes(month)||hasPunch(data.records))return false;
 }
 return true;
}
// Explicit manager acknowledgement closes only the exact leave workflow item.
 // It is NOT proof of absence or a cancellation of payroll or the plan.
function p79LeaveCoverWaiverEvidenceV1_(ss,group,entry,days,cloud,resolved,now){
 const worker=normalizeEmpId_(entry.empId),day=entry.date,base=Date.parse(day+'T00:00:00+08:00'),r=resolved.report;
 const pendingOnly=resolved.state==='pending'&&!r&&!resolved.other?.length;
 const exactPlan=resolved.state==='planned'&&r?.id&&r.planned===true&&!r.approvedAt&&!r.approvedBy&&!r.reviewedAt&&!r.reviewedBy&&!r.approvalStatus&&!/已核准|已審核/.test(String(r.status||''));
 if(now<base+36*3600000||(!pendingOnly&&!exactPlan)||resolved.other?.length)return '';
 for(const d of days){
  const roster=cloud.get(d.slice(0,7))?.schedules?.find(x=>normalizeEmpId_(x.empId)===worker)?.schedule;
  if(!roster||!Object.prototype.hasOwnProperty.call(roster,d))return '';
 }
 const extract=rows=>{
  if(!Array.isArray(rows))throw Error('出勤資料尚未讀齊');
  const items=new Map();
  for(const x of rows){
   if(normalizeEmpId_(x.empId)!==worker)continue;
   const t=p79OvertimePunchEpochV1_(x);
   if(!Number.isFinite(t))throw Error('出勤時間尚未核對');
   if(t<base-86400000||t>=base+36*3600000)continue;
   const id=String(x.id||''),type=attendanceRecordTypeCode_(x);
   if(!id||!['IN','OUT'].includes(type))throw Error('出勤紀錄尚未核對');
   const item=[id,t,type];if(items.has(id)&&JSON.stringify(items.get(id))!==JSON.stringify(item))throw Error('打卡資料不一致');
   items.set(id,item);
  }
  return [...items.values()].sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0]));
 };
 const official=extract(p79OfficialOvertimePunchesV1_(ss,worker,day,group)),pending=[];
 for(const month of new Set(days.map(d=>d.slice(0,7)))){
  const data=p79GroupValue_(group,'noCoverAttendance:'+month,()=>getAttendanceMonthData_(month,{forceFresh:true,includePending:true}));
  if(data?.ok!==true||data.month!==month||!Array.isArray(data.availableMonths)||!data.availableMonths.includes(month))throw Error('正式及待處理出勤尚未讀齊');
  pending.push(...extract(data.records));
 }
 // Actual punches are evidence for the manager, not an automatic no-overtime
 // decision. Refuse incomplete/changed or conflicting pending attendance.
 const relevant=official.filter(x=>x[1]>=base-90*60000&&x[1]<base+36*3600000);
 if(!relevant.some(x=>x[2]==='IN')||!relevant.some(x=>x[2]==='OUT'))return '';
 const officialById=new Map(official.map(x=>[x[0],JSON.stringify(x)]));
 if(pending.some(x=>officialById.get(x[0])!==JSON.stringify(x)))return '';
 return p79LeaveReceiptHashV1_([official,pending]);
}
function p79LeaveReceiptApiV1_(p){
 try{return jsonOutput(p79ReadLeaveReceiptsV1_(p));}catch(e){return jsonOutput({ok:false,retryable:true,error:String(e.message||e)});}
}
function p79ReadLeaveReceiptsV1_(p){
 const ss=getSpreadsheet_(true),token=p.gcToken||p.token||'',session=userRequireToken_(ss,token);
 const role=String(session.adminRole||'').toLowerCase();
 if(!['admin','superadmin'].includes(role)||!hasSystemPermission_(session,'leave','view'))throw Error('沒有請假查看權限');
 const canSchedule=hasSystemPermission_(session,'schedule','view'),canOvertime=hasFinePermission_(session,'workhours','overtime.report');
 if(!canSchedule&&!canOvertime)throw Error('沒有排班或加班核對權限');
 const raw=JSON.parse(String(p.leaveIds||'[]'));
 if(!Array.isArray(raw)||!raw.length||raw.length>20||raw.some(x=>typeof x!=='string'||!x||x.length>150))throw Error('核對清單格式無效');
 const requestedDate=String(p.confirmNoCoverDate||''),requestedWorker=normalizeEmpId_(p.confirmNoCoverWorker),requestedReport=String(p.confirmNoCoverReportId||''),requestedSignature=String(p.confirmNoCoverSignature||''),requestedRevision=String(p.confirmNoCoverRevision||'');
 const manual=!!(requestedWorker||requestedReport||requestedSignature||requestedRevision);
 if(manual&&(!requestedDate||!requestedWorker||!requestedReport||!requestedSignature||!requestedRevision||!canOvertime))throw Error('個別代班確認缺少原報單、正式版本或加班申報權限');
 if(requestedDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)||raw.length!==1||!hasSystemPermission_(session,'leave','manage')))throw Error('沒有變更代班權限或日期無效');
 const ids=new Set(raw),version=p79LeaveReceiptVersionV1_();
 if(manual&&requestedRevision!==version)throw Error('正式資料已更新，請重新整理核對後再確認');
 if(!requestedDate&&String(p.knownRevision||'')===version)return {ok:true,capability:'leaveOvertimeReceiptsV1',revision:version,notModified:true};
 const engine=p79LeaveReceiptProofEngineV1_();
 const people=p79GetEmployeeMasterCached_(ss),byId=new Map(people.map(e=>[normalizeEmpId_(e.empId),e]));
 const allowed=(sys,id)=>{const e=byId.get(normalizeEmpId_(id));return !!e&&p79CanReadScopedEmployee_(session,sys,e);};
 const allLeaves=readLeaveRecords_(getSheetFast_(ss,SHEET_LEAVE,LEAVE_HEADERS));
 const leaves=allLeaves.filter(l=>ids.has(String(l.id))&&String(l.status)==='已核准'&&allowed('leave',l.empId));
 const covers=p79ReadLeaveCoverAssignments_(ss)||[],cancellations=p79LinkedCancellationViewsV102_(ss)||[];
 const group={ss,session,cache:new Map()},months=new Map(),ledgers=new Map(),writes=new Map(),rows=[];
 const getMonth=month=>{
  if(!months.has(month))months.set(month,p79GroupValue_(group,'schedule:'+month,()=>readScheduleMonthOnly_(ss,month)));
  return months.get(month);
 };
 const getLedger=month=>{
  if(!ledgers.has(month)){
   const sheet=ss.getSheetByName('代班加班核對_'+month),map=new Map();
   if(sheet&&sheet.getLastRow()>1){
    for(const row of sheet.getRange(2,1,sheet.getLastRow()-1,1).getValues()){
     try{const event=JSON.parse(row[0]);if(event&&event.key)map.set(event.key,event);}catch(ignore){}
    }
   }
   ledgers.set(month,{sheet,map});
  }
  return ledgers.get(month);
 };
 for(const leave of leaves){
  const coverage=engine.coverage(leave,covers,cancellations),id=String(leave.id);
  const result={leaveId:id,signature:coverage.signature,states:{},receipts:{},noCoverDates:[],noCoverRosterGuardV2:true,confirmSignature:p79LeaveReceiptHashV1_(coverage.signature)};
  if(manual&&(!coverage.complete||result.confirmSignature!==requestedSignature||!coverage.units.some(u=>normalizeEmpId_(u.empId)===requestedWorker&&u.date===requestedDate)))throw Error('原代班安排已變更，請重新核對');
  for(const u of coverage.units){
   const worker=normalizeEmpId_(u.empId),key=p79LeaveReceiptKeyV1_(id,u),unit=worker+'|'+u.date;
   if(!allowed('leave',worker)||!(canSchedule&&allowed('schedule',worker)||canOvertime&&allowed('workhours',worker)))continue;
   // Bound the response and never infer pending from an incomplete read.
   const day=u.date,ledger=getLedger(day.slice(0,7)),before=ledger.map.get(key);
   const entry={...u,approvedLeave:{start:p79DateOnly_(leave.startTime||leave.startDate),end:p79DateOnly_(leave.endTime||leave.endDate||leave.startTime||leave.startDate)}};
   const days=engine.dates(entry),cloud=new Map();
   try{
    for(const d of days){const month=d.slice(0,7);if(!cloud.has(month))cloud.set(month,{schedules:getMonth(month)});}
    let resolved=engine.resolve(id,entry,cloud),legacy=false;
    // Verify exact report identity, coverage and current authoritative roster;
    // never let an old green receipt survive a changed/revoked source report.
    const fingerprint=p79LeaveReceiptHashV1_([coverage.signature,entry.approvedLeave,days.map(d=>{
     const rs=cloud.get(d.slice(0,7)).schedules;
     return [d,...[worker,normalizeEmpId_(u.forEmpId)].map(e=>{const r=rs.find(x=>normalizeEmpId_(x.empId)===e)?.schedule;return r?[r[d],r.__meta?.[d]]:null;})];
    }),covers.filter(c=>String(c.leaveId)===id),cancellations.filter(c=>String(c.leaveId)===id)]);
    const selected=manual&&worker===requestedWorker&&day===requestedDate;
    const waiverScope=canOvertime&&allowed('workhours',worker)&&allowed('workhours',u.forEmpId);
    if(selected&&(!canOvertime||!allowed('workhours',worker)||!allowed('workhours',u.forEmpId)))throw Error('沒有此人員的加班管理權限');
    if(coverage.complete&&waiverScope&&(selected||before?.state==='cover-waived')){
     // An uncreated report has no ID. Bind its receipt to the leave/worker/day
     // and an explicit no-report marker; never accept a newly appeared report.
     const reportKey=resolved.state==='pending'&&!resolved.report&&!resolved.other?.length?'__P79_NO_REPORT__':resolved.state==='planned'?String(resolved.report?.id||''):'';
     const exact=!!reportKey&&reportKey===(selected?requestedReport:before.reportId);
     if(exact){
      const evidence=p79LeaveCoverWaiverEvidenceV1_(ss,group,entry,days,cloud,resolved,Date.now());
      if(evidence){
       const proof=p79LeaveReceiptHashV1_([fingerprint,evidence]);
       if(selected||before.fingerprint===proof){
        if(before?.state!=='cover-waived'||before.fingerprint!==proof||before.reportId!==reportKey){
         const event={key,state:'cover-waived',fingerprint:proof,version,reportId:reportKey,date:day,at:new Date().toISOString(),confirmedBy:String(session.empId||session.username||session.adminRole)};
         const m=day.slice(0,7);if(!writes.has(m))writes.set(m,[]);writes.get(m).push(event);
        }
        result.states[unit]='cover-waived';continue;
       }
      }
     }
     if(selected)throw Error('原預排、正式報單或打卡尚未核對，不能保存個別確認');
    }
    // A no-cover receipt is a derived leave status; it never edits the
    // underlying leave assignment or any personal/linked overtime report.
    if(!['reported','independent'].includes(resolved.state)&&coverage.complete&&p79LeaveWorkerRestV2_(entry,cloud,allLeaves)){
     let noCover=before?.state==='no-cover'&&before.fingerprint===fingerprint&&before.version===version;
     if(!noCover)try{noCover=p79LeaveNoCoverProofV1_(ss,group,entry,days,cloud,Date.now());}catch(ignore){/* unavailable evidence is not absence */}
     if(noCover){
      const event={key,state:'no-cover',fingerprint,version,reportId:'',date:day,at:new Date().toISOString()};
      if(before?.state!=='no-cover'||before.fingerprint!==fingerprint||before.version!==version){
       const m=day.slice(0,7);if(!writes.has(m))writes.set(m,[]);writes.get(m).push(event);
      }
      result.states[unit]='no-cover';continue;
     }
    }
    if(resolved.state==='unverified'&&resolved.other?.length&&canOvertime&&allowed('workhours',worker)&&allowed('workhours',u.forEmpId)){
     if(before?.legacy===true&&before.fingerprint===fingerprint&&before.version===version&&['reported','independent','outside-cover'].includes(before.state)){
      const candidate=resolved.other.find(x=>String(x.report?.id)===String(before.reportId)&&x.date===before.date);
      if(candidate){resolved={...candidate,state:before.state,...(before.actualCoverShift?{actualCoverShift:before.actualCoverShift,expected:before.expected,actual:before.actual,reason:before.reason}:{})};legacy=true;}
     }
     if(!legacy){
      const contexts=new Map();
      for(const d of days){const context=p79GetOvertimeReportContext_({empId:worker,date:d,coverDate:day,leaveHandoffId:id},group);if(!context?.ok)throw Error('正式加班資料尚未讀齊');contexts.set(d,context);}
      const proof=engine.prove(id,entry,resolved,contexts);
      if(proof&&['reported','independent','outside-cover','cover-conflict'].includes(proof.state)){resolved=proof;legacy=true;}
     }
    }
    const state=resolved.state,confirmed=['reported','independent','outside-cover'].includes(state)&&!!resolved.report?.id;
    const event={key,state:confirmed?state:state==='pending'||state==='planned'?'pending':'unverified',fingerprint,legacy,version,reportId:confirmed?String(resolved.report.id):'',date:confirmed?resolved.date:'',at:new Date().toISOString(),...(confirmed&&resolved.actualCoverShift?{actualCoverShift:resolved.actualCoverShift,expected:resolved.expected,actual:resolved.actual,reason:resolved.reason}:{})};
    // A receipt is written only for verified formal results or a definitive
    // invalidation of a previously confirmed receipt. No transient failures.
    const shouldWrite=(confirmed||before&&((before.state==='no-cover'||before.state==='cover-waived'&&waiverScope)||['reported','independent','outside-cover'].includes(before.state)&&event.state==='pending'))&&(!before||before.state!==event.state||before.fingerprint!==fingerprint||before.reportId!==event.reportId||legacy&&before.version!==version);
    if(shouldWrite){const m=day.slice(0,7);if(!writes.has(m))writes.set(m,[]);writes.get(m).push(event);}
    result.states[unit]=confirmed?state:resolved.state;
    if(confirmed||state==='planned')result.receipts[unit]={state,report:resolved.report,date:resolved.date,...(resolved.actualCoverShift?{actualCoverShift:resolved.actualCoverShift,expected:resolved.expected,actual:resolved.actual,reason:resolved.reason}:{})};
    if(state==='cover-conflict')result.receipts[unit]={state,report:resolved.report,date:resolved.date,expected:resolved.expected,actual:resolved.actual,reason:resolved.reason};
   }catch(e){if(manual&&worker===requestedWorker&&day===requestedDate)throw e;result.states[unit]='unverified';}
  }
  result.noCoverDates=[...new Set(coverage.units.map(u=>u.date))].filter(day=>coverage.units.filter(u=>u.date===day).every(u=>result.states[normalizeEmpId_(u.empId)+'|'+day]==='no-cover'));
  rows.push(result);
 }
 if(manual&&!rows.some(r=>r.states[requestedWorker+'|'+requestedDate]==='cover-waived'))throw Error('未確認指定人員的原預排，未保存個別確認');
 if(p79LeaveReceiptVersionV1_()!==version)throw Error('正式資料版本已變更，請自動重新核對');
 if(writes.size){
  const lock=LockService.getScriptLock();if(!lock.tryLock(3000))throw Error('雲端核對儲存忙碌，請自動重試');
  try{
   if(p79LeaveReceiptVersionV1_()!==version)throw Error('正式資料已異動，尚未保存核對');
   for(const [month,events] of writes){
    const name='代班加班核對_'+month;let sheet=ss.getSheetByName(name);
    if(!sheet){sheet=ss.insertSheet(name);sheet.getRange(1,1).setValue('P79_LEAVE_OVERTIME_RECEIPT_V1');}
    else if(sheet.getRange(1,1).getValue()!=='P79_LEAVE_OVERTIME_RECEIPT_V1')throw Error('核對資料表名稱衝突');
    const values=events.map(e=>[JSON.stringify(e)]),first=sheet.getLastRow()+1;
    sheet.getRange(first,1,values.length,1).setValues(values);SpreadsheetApp.flush();
    const saved=sheet.getRange(first,1,values.length,1).getValues();if(JSON.stringify(saved)!==JSON.stringify(values))throw Error('核對結果雲端讀回不一致');
   }
  }finally{lock.releaseLock();}
 }
 if(p79LeaveReceiptVersionV1_()!==version)throw Error('核對期間正式資料已更新');
 return {ok:true,capability:'leaveOvertimeReceiptsV1',revision:version,rows,noCoverReceiptV1:true,coverWaiverV1:true,deletePendingCoverV1:true};
}

function p79LeaveReceiptProofEngineV1_(){
const window={};
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  if(root){ root.P79AttendanceV6=api; }
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const MAX_SHIFT_MS=24*60*60*1000;
  // V6.0.10: Preserve distinct shifts and unpaired punches.
  const NEAR_DUPLICATE_SIDE_MS=15*60*1000;

  function s(v){return String(v==null?'':v).trim();}
  function normAtt(v){const x=s(v).replace(/^0+/,'');return x||s(v);}
  function normEmp(v){return s(v).replace(/\s+/g,'').toUpperCase();}
  function normName(v){return s(v).replace(/\([^)]*\)\s*$/,'').replace(/\s+/g,'').toUpperCase();}
  function recordType(r){
    const x=s(r&&r.status||r&&r['出勤狀態']);
    if(x==='IN'||x.includes('上班簽到')||x==='簽到'||(x.includes('上班')&&!x.includes('未'))) return 'IN';
    if(x==='OUT'||x.includes('下班簽退')||x==='簽退'||(x.includes('下班')&&!x.includes('未'))) return 'OUT';
    return 'OTHER';
  }
  function normalizeTime(v){
    const original=s(v);
    // Convert an explicitly zoned ISO punch to Taiwan time before replacing
    // separators; the former path corrupted ISO into unpairable strings.
    if(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(original)){
      const t=Date.parse(original);if(Number.isFinite(t))return new Date(t+8*3600000).toISOString().slice(0,19).replace(/-/g,'/').replace('T',' ');
    }
    let x=original.replace(/-/g,'/').replace(/(\d)T(?=\d)/,'$1 ').replace(/\s+/g,' ');
    const m=x.match(/^(\d{2,4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if(!m){
      const date=x.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
      return date?`${date[1]}/${date[2].padStart(2,'0')}/${date[3].padStart(2,'0')}`:x;
    }
    let y=Number(m[1]); if(y<1911) y+=1911;
    const month=Number(m[2]),day=Number(m[3]),hour=Number(m[4]),minute=Number(m[5]),second=Number(m[6]||0);
    const date=new Date(y,month-1,day,hour,minute,second);
    if(date.getFullYear()!==y||date.getMonth()!==month-1||date.getDate()!==day||hour>23||minute>59||second>59)return x;
    return `${String(y).padStart(4,'0')}/${String(month).padStart(2,'0')}/${String(day).padStart(2,'0')} ${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:${String(second).padStart(2,'0')}`;
  }

  function ts(r){
    const n=normalizeTime(r&&r.timeStr||r&&r['出勤時間']);
    const m=n.match(/^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
    if(!m) return NaN;
    const d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]),Number(m[4]),Number(m[5]),Number(m[6]),0);
    return d.getFullYear()===Number(m[1])&&d.getMonth()===Number(m[2])-1&&d.getDate()===Number(m[3])&&d.getHours()===Number(m[4])&&d.getMinutes()===Number(m[5])&&d.getSeconds()===Number(m[6])?d.getTime():NaN;
  }
  function identity(r){
    // Display-only review identities keep conflicting worker IDs/attendance
    // numbers from being merged by the ordinary attendance-number priority.
    const isolated=s(r&&r.__p79PairIdentity);
    if(isolated)return 'REVIEW:'+isolated;
    const a=normAtt(r&&(r.attNo!=null?r.attNo:r['考勤號碼'])); if(a) return 'ATT:'+a;
    const e=normEmp(r&&(r.empId||r['自定義編號'])); if(e) return 'EMP:'+e;
    const n=normName(r&&(r.name||r['姓名'])); return n?'NAME:'+n:'';
  }
  function isManual(r){
    const source=s(r&&r.source).toLowerCase();
    const loc=s(r&&r.location);
    const note=s(r&&r.note);
    return r&&r.manuallyEdited===true || s(r&&r.manuallyEdited).toLowerCase()==='true' || source.includes('manual') || loc.includes('管理員手動') || note.includes('管理員手動');
  }
  function normalizedRecord(raw,index){
    const r={...raw};
    if(r.attNo==null) r.attNo=raw['考勤號碼'];
    if(!r.empId) r.empId=raw['自定義編號'];
    if(!r.name) r.name=raw['姓名'];
    if(!r.timeStr) r.timeStr=raw['出勤時間'];
    if(!r.status) r.status=raw['出勤狀態'];
    r.timeStr=normalizeTime(r.timeStr);
    r.__type=recordType(r); r.__ts=ts(r); r.__identity=identity(r); r.__index=index;
    return r;
  }
  function recency(r){
    const a=Date.parse(s(r&&r.manuallyEditedAt))||0;
    const b=Date.parse(s(r&&r.v5PairLinkedAt||r&&r.manualPairLinkedAt))||0;
    const idn=Number(r&&r.id)||0;
    return Math.max(a,b,idn);
  }
  function prefer(a,b){
    if(!b) return a;
    const am=isManual(a), bm=isManual(b); if(am!==bm) return am?a:b;
    const ar=recency(a), br=recency(b); if(ar!==br) return ar>br?a:b;
    return (a.__index||0)>(b.__index||0)?a:b;
  }
  function eventKey(r){
    const t=r.__type||recordType(r), i=r.__identity||identity(r), tm=normalizeTime(r.timeStr);
    return i&&t!=='OTHER'&&tm?`${i}|${t}|${tm}`:'';
  }
  function dedupe(records){
    const map=new Map(), loose=[];
    records.forEach(r=>{const k=eventKey(r); if(!k){loose.push(r);return;} map.set(k,prefer(r,map.get(k)));});
    return [...map.values(),...loose].sort((a,b)=>(a.__ts||0)-(b.__ts||0)||(a.__index||0)-(b.__index||0));
  }
  function accountingDateForSession(inRec,outRec){
    const base=inRec||outRec;
    const start=normalizeTime(base&&base.timeStr);
    const actualDate=start.slice(0,10).replace(/\//g,'-');
    // A completed ship-arrival shift entirely before 08:00 belongs to the
    // previous night-work date for ALL employees, regardless of department.
    // A lone early clock-in may instead be a normal day shift: never re-date
    // incomplete punches without their matching check-out.
    if(inRec&&outRec){
      const inTime=normalizeTime(inRec.timeStr),outTime=normalizeTime(outRec.timeStr);
      const inMatch=inTime.match(/^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
      const outMatch=outTime.match(/^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
      const inStamp=ts(inRec),outStamp=ts(outRec);
      if(inMatch&&outMatch&&inTime.slice(0,10)===outTime.slice(0,10)&&
         Number.isFinite(inStamp)&&Number.isFinite(outStamp)&&
         outStamp>inStamp&&outStamp-inStamp<=MAX_SHIFT_MS&&
         Number(inMatch[4])<8&&Number(outMatch[4])<8){
        const previous=new Date(Date.UTC(Number(inMatch[1]),Number(inMatch[2])-1,Number(inMatch[3])-1));
        return previous.getUTCFullYear()+'-'+String(previous.getUTCMonth()+1).padStart(2,'0')+'-'+String(previous.getUTCDate()).padStart(2,'0');
      }
    }
    // Overnight work that starts on the prior evening already has the correct
    // work date; normal daytime shifts keep their actual clock-in date.
    return actualDate;
  }
  function pairSession(inRec,outRec,reason,allRecords){
    const rawList=Array.isArray(allRecords)?allRecords:[inRec,outRec];
    const seen=new Set();
    const list=rawList.filter(Boolean).filter(r=>{if(seen.has(r))return false;seen.add(r);return true;});
    const base=inRec||outRec||list[0]||{};
    const baseTime=(inRec&&inRec.timeStr)||(outRec&&outRec.timeStr)||'';
    const actualDateKey=baseTime.slice(0,10).replace(/\//g,'-');
    const date=accountingDateForSession(inRec,outRec);
    const month=date.slice(0,7);
    const selectedCount=(inRec?1:0)+(outRec?1:0);
    const duplicateCount=Math.max(0,list.length-selectedCount);
    // V6.0.7：讓管理介面可直接讀取系統判斷標籤，不更動原有狀態及配對結果。
    // 缺少簽到/簽退、跨日、人工補卡與重複刷卡可同時顯示。
    const overnight=!!(inRec&&outRec&&normalizeTime(inRec.timeStr).slice(0,10)!==normalizeTime(outRec.timeStr).slice(0,10));
    // 僅以此班次實際採用的簽到／簽退判定補卡；鄰近重複刷卡與舊配對資料不可污染標籤。
    // 一般員工打卡即使曾由管理員修正時間，也不是「人工補卡」。
    const manual=[inRec,outRec].filter(Boolean).some(r=>{
      const source=s(r.source).toLowerCase();
      const loc=s(r.location);
      const note=s(r.note);
      return source==='manual-admin' || source==='manual-pair-recovery' ||
        source==='manual-punch' || loc.includes('管理員手動補卡') || note.includes('管理員手動補刷');
    });
    const attendanceCheckLabels=[];
    if(!inRec) attendanceCheckLabels.push('缺少簽到');
    else if(!outRec) attendanceCheckLabels.push('缺少簽退');
    else attendanceCheckLabels.push('正常配對');
    if(overnight) attendanceCheckLabels.push('跨日班次');
    if(manual) attendanceCheckLabels.push('人工補卡');
    if(duplicateCount>0) attendanceCheckLabels.push('重複刷卡已整合');
    return {
      attNo:base.attNo,empId:base.empId,name:base.name,dept:base.dept||'一般',unit:base.unit||'',jobTitle:base.jobTitle||'',
      clockIn:inRec||null,clockOut:outRec||null,records:list,
      key:`${identity(base)}|${inRec?inRec.timeStr:''}|${outRec?outRec.timeStr:''}`,
      dateKey:date,accountingDateKey:date,accountingMonthKey:month,actualDateKey,workDateAdjusted:date!==actualDateKey,
      attendanceStatus:inRec&&outRec
        ? (duplicateCount>0?'已整合｜同班次重複刷卡':'正常')
        : (inRec?'缺少簽退':'缺少簽到'),
      duplicateRecordCount:duplicateCount,
      attendanceCheckLabels,attendanceChecks:{overnight,manual,duplicateMerged:duplicateCount>0,missingIn:!inRec,missingOut:!outRec},
      noteText:[...new Set(list.map(x=>s(x.note)).filter(Boolean))].join(' / '),
      locationText:s((list.slice().sort((a,b)=>(b.__ts||0)-(a.__ts||0)).find(x=>s(x.location))||{}).location),
      sortTime:inRec?inRec.__ts:(outRec?outRec.__ts:0),v6PairReason:reason||''
    };
  }
  // Read-only explanation for a shift whose physical punch day differs from its
  // accounting day, or whose check-in/check-out straddle midnight.
  // Both attendance and work-hours pages use this same text.
  function shiftWorkdayNote(row){
    if(!row?.clockIn||!row?.clockOut)return null;
    const input=normalizeTime(row.clockIn.timeStr),output=normalizeTime(row.clockOut.timeStr);
    const inDay=input.slice(0,10).replace(/\//g,'-');
    const outDay=output.slice(0,10).replace(/\//g,'-');
    const workday=s(row.accountingDateKey||row.dateKey).replace(/\//g,'-');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(inDay)||
       !/^\d{4}-\d{2}-\d{2}$/.test(outDay)||
       !/^\d{4}-\d{2}-\d{2}$/.test(workday))return null;
    const overnight=inDay!==outDay;
    const reassigned=workday!==inDay;
    if(!overnight&&!reassigned)return null;
    const shortDate=workday.slice(5).replace('-','/');
    const label=reassigned?'凌晨歸前日':'跨日班次';
    const reason=reassigned
      ? '同日凌晨開始且在 08:00 前下班，依夜間工作日歸前一天'
      : '上下班跨越午夜，依上班開始日歸屬工作日';
    const displayTime=value=>s(value).replace(/-/g,'/').replace('T',' ');
    const tooltip=[
      label,
      '工作日：'+workday.replace(/-/g,'/'),
      '實際上班：'+displayTime(row.clockIn.timeStr),
      '實際下班：'+displayTime(row.clockOut.timeStr),
      '歸屬說明：'+reason
    ].join('\n');
    return {kind:reassigned?'PREVIOUS_DAY':'OVERNIGHT',
      label,workday,shortDate,reason,tooltip,summary:label+'・計入 '+shortDate};
  }

  function explicitTargetId(r){return s(r.v5PairTargetId);}
  function legacyTargetId(r){return r.__type==='OUT'?s(r.manualPairClockInId):r.__type==='IN'?s(r.manualPairClockOutId):'';}
  function explicitTargetTime(r){
    return r.__type==='OUT'
      ? normalizeTime(r.manualPairClockInTimeStr)
      : (r.__type==='IN' ? normalizeTime(r.manualPairClockOutTimeStr) : '');
  }
  function validPair(a,b){
    const i=a.__type==='IN'?a:b.__type==='IN'?b:null;
    const o=a.__type==='OUT'?a:b.__type==='OUT'?b:null;
    if(!i||!o) return false;
    // V6.0.3：明確禁止跨員工配對。舊資料可能有重複 record.id，
    // 只看 ID 會把 A 員工的人工 OUT 掛到 B 員工的 IN。
    if(i.__identity!==o.__identity) return false;
    const d=o.__ts-i.__ts; return Number.isFinite(d)&&d>=0&&d<=MAX_SHIFT_MS;
  }
  function sessionIdentity(session){
    const r=session&&((session.clockIn)||(session.clockOut)||(Array.isArray(session.records)?session.records[0]:null));
    return r?(r.__identity||identity(r)):'';
  }
  function uniqueSessionRecords(memberSessions){
    const out=[],seen=new Set();
    (Array.isArray(memberSessions)?memberSessions:[]).forEach(session=>{
      const rows=Array.isArray(session&&session.records)&&session.records.length
        ? session.records
        : [session&&session.clockIn,session&&session.clockOut];
      rows.filter(Boolean).forEach(r=>{if(!seen.has(r)){seen.add(r);out.push(r);}});
    });
    return out;
  }
  function mergedSession(memberSessions,reason){
    const records=uniqueSessionRecords(memberSessions);
    const ins=records.filter(r=>r.__type==='IN').sort((a,b)=>a.__ts-b.__ts||a.__index-b.__index);
    const outs=records.filter(r=>r.__type==='OUT').sort((a,b)=>a.__ts-b.__ts||a.__index-b.__index);
    let inRec=ins[0]||null, outRec=outs.length?outs[outs.length-1]:null;
    // Close duplicate pairs were previously widened to earliest IN/latest
    // OUT. Apply the same nearest-boundary rule to these 15-minute versions:
    // otherwise 07:31 wins over 07:35 against an 08:00 shift start.
    if((ins.length>1||outs.length>1)&&inRec&&outRec){
      const shift=nearestEightHourWindow(inRec.__ts);
      if(shift){
        const nearIn=ins.slice().sort((a,b)=>Math.abs(a.__ts-shift.anchor)-Math.abs(b.__ts-shift.anchor))[0];
        const nearOut=outs.slice().sort((a,b)=>Math.abs(a.__ts-shift.end)-Math.abs(b.__ts-shift.end))[0];
        if(Math.abs(nearOut.__ts-shift.end)<=SHIFT_ALIGN_TOLERANCE_MS&&validPair(nearIn,nearOut)){
          inRec=nearIn;outRec=nearOut;
        }
      }
    }
    if(inRec&&outRec&&!validPair(inRec,outRec)){
      // 理論上近重複合併不會跨過 24 小時；若舊髒資料真的發生，退回原班次避免誤合。
      return memberSessions[0];
    }
    return pairSession(inRec,outRec,reason,records);
  }
  function consolidateNearDuplicateSessions(inputSessions){
    const groups=new Map();
    (Array.isArray(inputSessions)?inputSessions:[]).forEach(session=>{
      const id=sessionIdentity(session);
      if(!id){groups.set('NOID:'+(groups.size+1),[session]);return;}
      if(!groups.has(id))groups.set(id,[]);
      groups.get(id).push(session);
    });

    const result=[];
    groups.forEach(list=>{
      const completeClusters=[];
      const orphans=[];

      // ① 完整班次只有 IN 與 OUT 都在 15 分鐘內才可彼此合併。
      list.forEach(session=>{
        if(!(session.clockIn&&session.clockOut)){orphans.push(session);return;}
        let bestIndex=-1,bestScore=Infinity;
        completeClusters.forEach((cluster,index)=>{
          const base=mergedSession(cluster,'near-duplicate-complete');
          if(!base.clockIn||!base.clockOut)return;
          const inDiff=Math.abs(base.clockIn.__ts-session.clockIn.__ts);
          const outDiff=Math.abs(base.clockOut.__ts-session.clockOut.__ts);
          // Two completed, non-overlapping shifts are separate work, even minutes apart.
          if(Math.max(base.clockIn.__ts,session.clockIn.__ts)>=Math.min(base.clockOut.__ts,session.clockOut.__ts))return;
          if(inDiff<=NEAR_DUPLICATE_SIDE_MS&&outDiff<=NEAR_DUPLICATE_SIDE_MS){
            const score=inDiff+outDiff;
            if(score<bestScore){bestScore=score;bestIndex=index;}
          }
        });
        if(bestIndex>=0)completeClusters[bestIndex].push(session);
        else completeClusters.push([session]);
      });

      // ② 孤立 IN/OUT 若靠近完整班次同側，吸收到該班。
      const remainingOrphans=[];
      orphans.forEach(session=>{
        const side=session.clockIn?'IN':(session.clockOut?'OUT':'');
        const sideRec=side==='IN'?session.clockIn:session.clockOut;
        if(!sideRec){remainingOrphans.push(session);return;}

        let bestIndex=-1,bestDiff=Infinity;
        completeClusters.forEach((cluster,index)=>{
          const base=mergedSession(cluster,'near-duplicate-side');
          const target=side==='IN'?base.clockIn:base.clockOut;
          if(!target)return;
          if(side==='IN'&&sideRec.__ts>=base.clockOut.__ts)return;
          if(side==='OUT'&&sideRec.__ts<=base.clockIn.__ts)return;
          const anchored=[explicitTargetId(sideRec),legacyTargetId(sideRec)].filter(Boolean);
          const opposite=side==='IN'?base.clockOut:base.clockIn;
          if(!anchored.length||!anchored.includes(s(opposite?.id)))return;
          const diff=Math.abs(target.__ts-sideRec.__ts);
          if(diff<=NEAR_DUPLICATE_SIDE_MS&&diff<bestDiff){bestDiff=diff;bestIndex=index;}
        });
        if(bestIndex>=0)completeClusters[bestIndex].push(session);
        else remainingOrphans.push(session);
      });

      completeClusters.forEach(cluster=>{
        result.push(mergedSession(
          cluster,
          cluster.length>1?'near-duplicate-merged':(cluster[0].v6PairReason||'paired')
        ));
      });

      // ③ Without a confirmed counterpart, different timestamps remain distinct.
      const bySide={IN:[],OUT:[]};
      remainingOrphans.forEach(session=>{
        const side=session.clockIn?'IN':(session.clockOut?'OUT':'');
        if(side)bySide[side].push(session);
        else result.push(session);
      });
      ['IN','OUT'].forEach(side=>{
        const sorted=bySide[side].sort((a,b)=>{
          const ar=(side==='IN'?a.clockIn:a.clockOut),br=(side==='IN'?b.clockIn:b.clockOut);
          return (ar&&ar.__ts||0)-(br&&br.__ts||0);
        });
        result.push(...sorted);
      });
    });

    return result;
  }

  // General eight-hour shift rule: use the completed pairing nearest to the
  // scheduled 00-08, 08-16 or 16-24 window. This affects the DISPLAY/derived
  // work-hours model only; never delete or rewrite cloud punch events.
  //
  // Require a completed shift close to BOTH anchors. Otherwise the conflicting
  // rows remain visible as "overlap pending", not a fabricated full shift.
  const SHIFT_ANCHORS=[0,8,16];
  const SHIFT_ALIGN_TOLERANCE_MS=90*60*1000;
  function nearestEightHourWindow(start){
    if(!Number.isFinite(start))return null;
    const date=new Date(start);let best=null;
    for(let offset=-1;offset<=1;offset++){
      for(const hour of SHIFT_ANCHORS){
        const anchor=new Date(date.getFullYear(),date.getMonth(),date.getDate()+offset,hour).getTime();
        const diff=Math.abs(start-anchor);
        if(!best||diff<best.diff)best={anchor,end:anchor+8*3600000,diff};
      }
    }
    return best&&best.diff<=SHIFT_ALIGN_TOLERANCE_MS?best:null;
  }
  function selectNearestShiftOverlaps(rows){
    const groups=new Map(),hidden=new Set(),chosen=new Map();
    (Array.isArray(rows)?rows:[]).forEach(row=>{
      if(!row?.clockIn||!row?.clockOut)return;
      const who=sessionIdentity(row),start=ts(row.clockIn),end=ts(row.clockOut);
      if(!who||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return;
      const shift=nearestEightHourWindow(start);
      if(!shift)return;
      const groupKey=who+'|'+shift.anchor;
      if(!groups.has(groupKey))groups.set(groupKey,[]);
      groups.get(groupKey).push({row,start,end,shift});
    });
    groups.forEach(items=>{
      items.sort((a,b)=>a.start-b.start||a.end-b.end);
      const clusters=[];
      items.forEach(item=>{
        // A legitimate back-to-back second shift never joins the first.
        let match=clusters.find(cluster=>
          cluster.every(x=>Math.abs(x.start-item.start)<=SHIFT_ALIGN_TOLERANCE_MS) &&
          cluster.some(x=>Math.max(x.start,item.start)<Math.min(x.end,item.end)));
        if(match)match.push(item);
        else clusters.push([item]);
      });
      clusters.forEach(cluster=>{
        if(cluster.length<2)return;
        const eligible=cluster.filter(x=>Math.abs(x.end-x.shift.end)<=SHIFT_ALIGN_TOLERANCE_MS);
        // A short/early-out conflicting pair must not be presented as an
        // eight-hour confirmed shift when no valid clock-out is near its end.
        if(!eligible.length)return;
        eligible.sort((a,b)=>{
          const ea=Math.abs(a.start-a.shift.anchor)+Math.abs(a.end-a.shift.end);
          const eb=Math.abs(b.start-b.shift.anchor)+Math.abs(b.end-b.shift.end);
          if(ea!==eb)return ea-eb;
          const ma=isManual(a.row.clockIn)||isManual(a.row.clockOut)?1:0;
          const mb=isManual(b.row.clockIn)||isManual(b.row.clockOut)?1:0;
          if(ma!==mb)return ma-mb;
          return s(a.row.key).localeCompare(s(b.row.key));
        });
        const primary=eligible[0],alternates=cluster.filter(x=>x!==primary);
        // An exact-score tie with different underlying punches is ambiguous;
        // keep both visible for review rather than silently choose.
        if(eligible.length>1){
          const next=eligible[1];
          const aScore=Math.abs(primary.start-primary.shift.anchor)+Math.abs(primary.end-primary.shift.end);
          const bScore=Math.abs(next.start-next.shift.anchor)+Math.abs(next.end-next.shift.end);
          if(aScore===bScore) return;
        }
        alternates.forEach(x=>hidden.add(x.row));
        chosen.set(primary.row,{
          ...primary.row,
          attendanceStatus:'正常｜已依班別時間擇近',
          attendanceCheckLabels:[...new Set([...(primary.row.attendanceCheckLabels||[]),'依班別時間選用最接近之上下班','其他同班重疊配對保留備查'])],
          shiftAligned:true,shiftAlignedAlternateCount:alternates.length,
          shiftAlignedAnchorStart:primary.shift.anchor,
          shiftAlignedAnchorEnd:primary.shift.end,
          // Keep original pairs available for audit; do not promote them to
          // duplicateRecordCount or the existing automatic cloud delete list.
          shiftAlignedAlternates:alternates.map(x=>x.row)
        });
      });
    });
    return rows.filter(row=>!hidden.has(row)).map(row=>chosen.get(row)||row);
  }

  // Read-only all-employee audit of COMPLETED sessions, after explicit pairing
  // and safe near-duplicate consolidation. Do not discard either record or
  // treat two overlapping intervals as two confirmed work/overtime periods.
  function markOverlappingCompletedSessions(rows){
    const byEmployee=new Map(),flags=new Map();
    (Array.isArray(rows)?rows:[]).forEach(row=>{
      if(!row?.clockIn||!row?.clockOut)return;
      const identityKey=sessionIdentity(row);
      const start=ts(row.clockIn),end=ts(row.clockOut);
      if(!identityKey||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return;
      if(!byEmployee.has(identityKey))byEmployee.set(identityKey,[]);
      byEmployee.get(identityKey).push({row,start,end});
    });
    byEmployee.forEach(sessions=>{
      sessions.sort((a,b)=>a.start-b.start||a.end-b.end);
      let active=[];
      sessions.forEach(current=>{
        active=active.filter(previous=>previous.end>current.start);
        active.forEach(previous=>{
          // Strictly positive physical overlap. Touching end/start is allowed;
          // 2 genuine non-overlapping shifts must never be collapsed.
          const minutes=Math.ceil((Math.min(previous.end,current.end)-Math.max(previous.start,current.start))/60000);
          if(minutes<=0)return;
          for(const [a,b] of [[previous,current],[current,previous]]){
            if(!flags.has(a.row))flags.set(a.row,{peers:new Set(),minutes:0});
            const info=flags.get(a.row);
            info.peers.add(b.row.key);
            info.minutes=Math.max(info.minutes,minutes);
          }
        });
        active.push(current);
      });
    });
    return rows.map(row=>{
      const hit=flags.get(row);
      if(!hit)return row;
      return {...row,overlapIssue:true,overlapPeerCount:hit.peers.size,
        overlapMinutes:hit.minutes,attendanceStatus:'同人班次重疊待核',
        attendanceCheckLabels:[...new Set([...(row.attendanceCheckLabels||[]),'同人班次時段重疊待核'])]};
    });
  }

  function isSyntheticManualPairRecovery(r){
    const source=s(r&&r.source).toLowerCase();
    const id=s(r&&r.id);
    const note=s(r&&r.note);
    const location=s(r&&r.location);
    return source==='manual-pair-recovery' ||
      /^PAIRREC_(IN|OUT)_/i.test(id) ||
      note.includes('由人工補卡配對資料自動還原') ||
      location.includes('系統自動修復');
  }
  function calendarDateKey(r){
    const t=normalizeTime(r&&r.timeStr);
    return t ? t.slice(0,10) : '';
  }
  function suppressReplacedSyntheticRecoveries(records){
    const list=Array.isArray(records)?records:[],realKeys=new Set(),byId=new Map(),manualReal=[];
    list.forEach(r=>{
      const id=s(r.id);if(id){if(!byId.has(id))byId.set(id,[]);byId.get(id).push(r);}
      if(isSyntheticManualPairRecovery(r))return;
      if(Number.isFinite(r.__ts))realKeys.add([r.__identity,r.__type,calendarDateKey(r)].join('|'));
      if(isManual(r))manualReal.push(r);
    });
    return list.filter(r=>{
      if(!isSyntheticManualPairRecovery(r))return true;
      const key=[r.__identity,r.__type,calendarDateKey(r)].join('|');
      if(realKeys.has(key))return false;
      // Only retire a stale synthetic side when its exact old counterpart and
      // a genuine manual correction both explicitly select the same replacement.
      // A same-day alternative alone is not evidence that a real punch is obsolete.
      const oldTargets=[explicitTargetId(r),legacyTargetId(r)].filter(Boolean);
      for(const real of manualReal){
        if(real.__identity!==r.__identity||real.__type===r.__type)continue;
        const targets=[explicitTargetId(real),legacyTargetId(real)].filter(Boolean);
        // An impossible old synthetic side is superseded when its exact real
        // counterpart explicitly selects a valid replacement, even across dates.
        // Never apply this to a genuine punch or an unlinked same-day alternative.
        if(oldTargets.includes(s(real.id))&&!validPair(r,real)){
          const replacements=targets.flatMap(id=>byId.get(id)||[]).filter(t=>
            t!==r&&!isSyntheticManualPairRecovery(t)&&t.__identity===r.__identity&&
            t.__type===r.__type&&validPair(t,real));
          if(new Set(replacements.map(t=>s(t.id))).size===1)return false;
        }
        if(!validPair(r,real))continue;
        for(const targetId of targets){
          if(targetId===s(r.id))continue;
          const replacements=(byId.get(targetId)||[]).filter(t=>t.__identity===r.__identity&&t.__type===r.__type&&calendarDateKey(t)===calendarDateKey(r)&&validPair(t,real));
          if(!replacements.length)continue;
          for(const oldId of oldTargets){
            const chained=(byId.get(oldId)||[]).some(old=>old.__identity===r.__identity&&old.__type===real.__type&&calendarDateKey(old)===calendarDateKey(real)&&validPair(r,old)&&[explicitTargetId(old),legacyTargetId(old)].includes(targetId));
            if(chained)return false;
          }
        }
      }
      return true;
    });
  }
  // All consumers resolve the same correction lineage, including intermediate
  // edited snapshots. Never merge unrelated records just because an imported ID
  // was reused on another date, or because two separate punches look similar.
  function correctionVersions(snapshots){
    const groups=new Map();
    const editStamp=r=>{const flag=r.manuallyEdited===true||s(r.manuallyEdited).toLowerCase()==='true';return flag?(Date.parse(s(r.manuallyEditedAt))||0):0;};
    const origin=r=>{
      const key=s(r.sourceEventKey);if(!key||key.includes('PAIRGRP')||key.includes('TYPE:'))return '';
      const match=key.match(/(\d{3,4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?)\|/);
      return match?normalizeTime(match[1]):'';
    };
    snapshots.forEach(r=>{
      if(!s(r.id)||!r.__identity||r.__type==='OTHER')return;
      const key=JSON.stringify([r.__identity,r.__type,s(r.id)]);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(r);
    });
    const superseded=new Set();
    // An explicit original event key also identifies copies reimported under
    // a different record ID. Scope by normalized employee and punch direction.
    const originIndex=new Map(),timeIndex=new Map();
    const put=(map,k,r)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(r);};
    const eventIdentity=(r,t)=>JSON.stringify([r.__identity,r.__type,t]);
    for(const r of snapshots){
      if(!r.__identity||r.__type==='OTHER'||r.__identity.startsWith('REVIEW:'))continue;
      if(r.timeStr)put(timeIndex,eventIdentity(r,r.timeStr),r);
      const root=origin(r);if(root)put(originIndex,eventIdentity(r,root),r);
    }
    for(const newer of snapshots){
      const root=origin(newer);
      if(!root||!editStamp(newer)||!Number.isFinite(newer.__ts)||!newer.__identity||newer.__identity.startsWith('REVIEW:'))continue;
      const k=eventIdentity(newer,root);
      const candidates=new Set([...(timeIndex.get(k)||[]),...(originIndex.get(k)||[])]);
      for(const older of candidates){
        if(older===newer||editStamp(older)>=editStamp(newer))continue;
        // Never treat a different explicitly identified original event as the
        // same punch just because its corrected time happens to equal the root.
        if(origin(older)&&origin(older)!==root)continue;
        superseded.add(older);
      }
    }
    groups.forEach(list=>{
      // A saved edit carries the original event key, even after a second edit.
      // Compare versions sharing that same origin, not just the first raw time.
      for(const newer of list){
        if(!editStamp(newer)||!Number.isFinite(newer.__ts))continue;
        const root=origin(newer);
        if(root)for(const older of list){
          if(older===newer||editStamp(older)>=editStamp(newer))continue;
          const oldRoot=origin(older);
          if((oldRoot&&oldRoot===root)||older.timeStr===root)superseded.add(older);
        }
      }
      // Older archived snapshots occasionally omit the original-event key.
      // Allow a narrowly scoped legacy correction only when one distinct older
      // timestamp and one latest edited timestamp exist on the same calendar
      // date for this employee, ID and direction. Ambiguous IDs stay visible.
      const byDay=new Map();
      for(const rec of list){
        if(superseded.has(rec)||!Number.isFinite(rec.__ts))continue;
        const day=rec.timeStr.slice(0,10);
        if(!byDay.has(day))byDay.set(day,[]);
        byDay.get(day).push(rec);
      }
      byDay.forEach(dayRows=>{
        const latest=Math.max(0,...dayRows.map(editStamp));if(!latest)return;
        const edited=dayRows.filter(r=>editStamp(r)===latest);
        const latestTimes=new Set(edited.map(r=>r.timeStr));
        if(latestTimes.size!==1)return;
        const winner=edited[0];
        const other=dayRows.filter(r=>r.timeStr!==winner.timeStr);
        if(new Set(other.map(r=>r.timeStr)).size!==1||other.some(r=>editStamp(r)>=latest))return;
        if(other.some(r=>Math.abs(r.__ts-winner.__ts)>90*60000))return;
        // If both sides identify different original physical events, do not
        // infer that they are versions of the same event.
        const root=origin(winner);
        if(other.some(r=>{const oldRoot=origin(r);return oldRoot&&root&&oldRoot!==root&&r.timeStr!==root;}))return;
        if(root&&other.some(r=>origin(r)||r.timeStr!==root))return;
        other.forEach(r=>superseded.add(r));
      });
    });
    return snapshots.filter(r=>!superseded.has(r));
  }
  function buildShifts(rawRecords){
    const snapshots=(Array.isArray(rawRecords)?rawRecords:[]).map(normalizedRecord);
    // Legacy imports reuse IDs across dates and even across shifts. IDs alone
    // must never collapse timed events. Remove only a date-only version whose
    // same employee/direction/ID/calendar date has exactly one precise time.
    const precisionKey=r=>s(r.id)&&/^\d{4}\/\d{2}\/\d{2}/.test(r.timeStr)
      ? [r.__identity,r.__type,s(r.id),r.timeStr.slice(0,10)].join('|') : '';
    const preciseTimes=new Map();
    snapshots.forEach(r=>{
      const key=precisionKey(r);if(!key||!Number.isFinite(r.__ts))return;
      if(!preciseTimes.has(key))preciseTimes.set(key,new Set());
      preciseTimes.get(key).add(r.__ts);
    });
    const currentVersions=correctionVersions(snapshots);
    const prepared=currentVersions.filter(r=>r.__type!=='OTHER'&&r.__identity).filter(r=>{
      if(Number.isFinite(r.__ts)||!/^\d{4}\/\d{2}\/\d{2}$/.test(r.timeStr))return true;
      return preciseTimes.get(precisionKey(r))?.size!==1;
    });
    const effective=suppressReplacedSyntheticRecoveries(prepared);
    const incomplete=effective.filter(r=>!Number.isFinite(r.__ts));
    const timed=effective.filter(r=>Number.isFinite(r.__ts));
    // V6.0.7：舊 manual-pair-recovery 若同人同日同側已有真正事件，先丟掉 synthetic recovery。
    // 例如 23:40 IN 曾被舊 recovery 01:02 OUT 綁住，但同日另有真正 07:51 OUT，
    // 必須讓 07:51 參與正式班次配對，不能讓舊 recovery 永久搶走上班。
    const normalized=dedupe(timed);
    // V6.0.3：同一個舊 record.id 可能不只一筆，不能 Map(id -> 單筆)。
    // 改成 Map(id -> 候選陣列)，再用員工身份、方向、目標時間挑真正 target。
    const byId=new Map();
    normalized.forEach(r=>{
      const id=s(r.id);
      if(!id) return;
      if(!byId.has(id)) byId.set(id,[]);
      byId.get(id).push(r);
    });

    const used=new Set(),sessions=[];
    const use=(a,b,reason)=>{if(!a||!b||used.has(a)||used.has(b)||!validPair(a,b)) return false;const i=a.__type==='IN'?a:b,o=a.__type==='OUT'?a:b;used.add(i);used.add(o);sessions.push(pairSession(i,o,reason));return true;};

    const pickExplicitTarget=(r,id)=>{
      const wantedType=r.__type==='OUT'?'IN':(r.__type==='IN'?'OUT':'');
      if(!wantedType) return null;
      const wantedTime=explicitTargetTime(r);
      const candidates=(byId.get(id)||[])
        .filter(t=>
          t!==r &&
          !used.has(t) &&
          t.__type===wantedType &&
          t.__identity===r.__identity &&
          validPair(r,t)
        )
        .sort((a,b)=>{
          const ae=wantedTime&&normalizeTime(a.timeStr)===wantedTime?0:1;
          const be=wantedTime&&normalizeTime(b.timeStr)===wantedTime?0:1;
          if(ae!==be) return ae-be;
          return Math.abs(a.__ts-r.__ts)-Math.abs(b.__ts-r.__ts);
        });
      return candidates[0]||null;
    };

    normalized.forEach(r=>{
      if(used.has(r)) return;
      const ids=[explicitTargetId(r),legacyTargetId(r)].filter(Boolean);
      for(const id of ids){
        const t=pickExplicitTarget(r,id);
        if(t&&use(r,t,'explicit-id')) return;
      }
    });
    // V6.0.7：反向人工配對由每筆全表掃描，改為一次建立目標 ID 索引。
    // 同一目標可有多筆候選；仍保留原排序與 used/身份/24 小時驗證。
    const reverseTargetIndex=new Map();
    normalized.forEach(x=>{
      const targetIds=new Set([explicitTargetId(x),legacyTargetId(x)].filter(Boolean));
      targetIds.forEach(targetId=>{
        if(!reverseTargetIndex.has(targetId)) reverseTargetIndex.set(targetId,[]);
        reverseTargetIndex.get(targetId).push(x);
      });
    });
    normalized.forEach(r=>{
      if(used.has(r)||!s(r.id)) return;
      const rt=normalizeTime(r.timeStr);
      const candidates=(reverseTargetIndex.get(s(r.id))||[])
        .filter(x=>
          !used.has(x) &&
          x!==r &&
          x.__identity===r.__identity &&
          validPair(r,x)
        )
        .sort((a,b)=>{
          const at=explicitTargetTime(a), bt=explicitTargetTime(b);
          const ae=at&&at===rt?0:1, be=bt&&bt===rt?0:1;
          if(ae!==be) return ae-be;
          return Math.abs(a.__ts-r.__ts)-Math.abs(b.__ts-r.__ts);
        });
      const t=candidates[0]||null;
      if(t) use(r,t,'reverse-explicit-id');
    });
    normalized.forEach(r=>{
      if(used.has(r)||!isManual(r)) return;
      const want=r.__type==='OUT'?'IN':'OUT';let best=null,bestDiff=Infinity;
      normalized.forEach(c=>{
        if(c===r||used.has(c)||c.__type!==want||c.__identity!==r.__identity) return;
        if(!validPair(r,c)) return;
        const d=Math.abs(c.__ts-r.__ts);if(d<bestDiff){best=c;bestDiff=d;}
      });
      if(best) use(r,best,'manual-rescue');
    });

    const groups=new Map();
    normalized.forEach(r=>{if(used.has(r))return;if(!groups.has(r.__identity))groups.set(r.__identity,[]);groups.get(r.__identity).push(r);});
    groups.forEach(list=>{
      list.sort((a,b)=>a.__ts-b.__ts||a.__index-b.__index);
      const open=[];
      for(const r of list){
        if(r.__type==='IN'){open.push(r);continue;}
        if(r.__type==='OUT'){
          while(open.length&&r.__ts-open[0].__ts>MAX_SHIFT_MS){const old=open.shift();used.add(old);sessions.push(pairSession(old,null,'expired-in'));}
          if(open.length){const i=open.shift();use(i,r,'fifo');}
          else{used.add(r);sessions.push(pairSession(null,r,'orphan-out'));}
        }
      }
      open.forEach(i=>{if(!used.has(i)){used.add(i);sessions.push(pairSession(i,null,'open-in'));}});
    });
    const consolidated=consolidateNearDuplicateSessions(sessions);
    // Keep damaged source rows visible for review; never fabricate midnight or
    // discard the row because its source lost the time component.
    incomplete.forEach(r=>{
      const row=pairSession(r.__type==='IN'?r:null,r.__type==='OUT'?r:null,'incomplete-time');
      row.timePrecisionIssue=true;
      row.attendanceStatus='原始打卡時間不完整';
      row.attendanceCheckLabels=['原始打卡時間不完整'];
      consolidated.push(row);
    });
    const audited=markOverlappingCompletedSessions(selectNearestShiftOverlaps(consolidated));
    audited.sort((a,b)=>(b.sortTime||0)-(a.sortTime||0));
    return audited;
  }
  function install(){
    if(typeof window==='undefined') return false;
    window.p79V6BuildDailyAttendanceRows=buildShifts;
    window.buildDailyAttendanceRows=function(sourceRecords){return buildShifts(sourceRecords);};
    window.p79AttendanceEngineVersion='V6.0.18-CORRECTION-LINEAGE';
    console.info('[PORT79] Attendance V6.0.18 shared corrected-event lineage installed');
    return true;
  }
  return {MAX_SHIFT_MS,NEAR_DUPLICATE_SIDE_MS,normalizeTime,recordType,identity,isManual,dedupe,accountingDateForSession,shiftWorkdayNote,markOverlappingCompletedSessions,selectNearestShiftOverlaps,buildShifts,install};
});



(function(global){
 'use strict';
 const KEY='port79_overtime_report_draft_v1',CONFIG='overtimeConversionRowsV1';
 const types=['休','國','例','代','延'];
 const TYPECONFIG='overtimeReportTypesV1',DELETED_CONFIG='overtimeDeletedBuiltinTypesV1',ARCHIVED_CONFIG='overtimeArchivedRuleKeysV1',ROLE_DEFAULTS_CONFIG='overtimeRoleTypeDefaultsV1',HIDDEN_MANAGER_RULES='overtimeManagerHiddenRuleKeysV1';
 // Category labels provide internal day classifications, not installed types.
 // Keep archived conversion rows in cloud storage for historical audit/edit,
 // while only administrator-created types are offered in NEW filing forms.
 // Keep the previous wording as a read-only alias. New reports, menus, and
 // labels must use ONE official type: 平日延時加班 (category 延).
 const typeLabel={休:'休息日加班',國:'國定假日加班',例:'例假加班',代:'休假代班加班',延:'平日延時加班'};
 const canonicalType=value=>{
  const name=String(value??'').trim();
  return name==='代班加班'?'休假代班加班':
   name==='平日延長加班'?'平日延時加班':name;
 };
 function deletedBuiltins(config={}){
  const raw=config?.[DELETED_CONFIG]||[];
  if(!Array.isArray(raw))throw Error('已刪除加班類型設定格式錯誤');
  // A previously deleted OLD builtin must not accidentally suppress a
  // separate, explicitly configured newer-name type during consolidation.
  const newName=typeLabel.延;
  const newConfigured=(Array.isArray(config?.[TYPECONFIG])&&
   config[TYPECONFIG].some(row=>Array.isArray(row)&&String(row[0]).trim()===newName&&row[1]==='延'))||
   (Array.isArray(config?.[CONFIG])&&
   config[CONFIG].some(row=>Array.isArray(row)&&row[0]==='延'&&String(row[9]||'').trim()===newName));
  const oldDeleted=raw.includes('平日延長加班');
  const newDeleted=raw.includes(newName);
  return new Set(raw.map(canonicalType).filter(name=>
   Object.values(typeLabel).includes(name)&&
   !(name===newName&&oldDeleted&&!newDeleted&&newConfigured)));
 }
 const isBuiltinType=name=>Object.values(typeLabel).includes(canonicalType(name));
 // 舊表格切換假別後可能保留原來的預設名稱；預設類型一律依假別辨識。
 const ruleType=r=>r[9]&&!isBuiltinType(r[9])?r[9]:typeLabel[r[0]];
 // Recover ONLY previously cloud-saved legacy types; do not install any
 // default type. New-format saves write ARCHIVED_CONFIG to distinguish
 // intentional permanent deletion from a legacy configuration.
 function legacySavedTypes(config={}){
  if(Object.prototype.hasOwnProperty.call(config,ARCHIVED_CONFIG))return [];
  if(!Object.prototype.hasOwnProperty.call(config,CONFIG)||!Array.isArray(config[CONFIG]))return [];
  const removed=deletedBuiltins(config),found=new Map();
  for(const row of validate(config[CONFIG])){
   const name=canonicalType(ruleType(row));
   // Never resurrect a legacy custom type removed from TYPECONFIG.
   if(!isBuiltinType(name)||removed.has(name))continue;
   found.set(name,row[0]);
  }
  return [...found].map(([name,category])=>({name,category}));
 }
 // Category labels are internal accounting groups, not installed defaults.
 function typeOptions(config={},rows=[]){
  const configured=config?.[TYPECONFIG]||[];
  if(!Array.isArray(configured))throw Error('加班類型設定無效');
  const map=new Map(legacySavedTypes(config).map(t=>[t.name,t.category]));
  for(const row of configured){
   if(!Array.isArray(row)||!types.includes(row[1])||!String(row[0]||'').trim())throw Error('加班類型設定無效');
   map.set(canonicalType(row[0]),row[1]);
  }
  return [...map].map(([name,category])=>({name,category}));
 }
 const ruleKey=row=>(row[9]?'named:'+row[9]:'builtin:'+typeLabel[row[0]])+'|'+row[1];
 function activeReportRows(rows,config={}){
  const allowed=new Map(typeOptions(config).map(t=>[t.name,t.category])),archived=new Set(config?.[ARCHIVED_CONFIG]||[]);
  const hidden=new Set(config?.[HIDDEN_MANAGER_RULES]||[]);
  return validate(rows).filter(row=>allowed.get(ruleType(row))===row[0]&&!archived.has(ruleKey(row))&&!hidden.has(ruleKey(row)));
 }
 // Diagnose stored-but-disabled rules without reviving archived or deleted periods.
 function reportPeriodDiagnostic(rows,config={},selectedType=''){
  const name=canonicalType(selectedType),configured=typeOptions(config).find(t=>t.name===name);
  const saved=validate(rows),archived=new Set(config?.[ARCHIVED_CONFIG]||[]),
   hidden=new Set(config?.[HIDDEN_MANAGER_RULES]||[]);
  const matching=saved.filter(row=>ruleType(row)===name);
  const visible=matching.filter(row=>!hidden.has(ruleKey(row)));
  return {name,configured:!!configured,
   active:configured?visible.filter(row=>!archived.has(ruleKey(row))).length:0,
   archived:visible.filter(row=>archived.has(ruleKey(row))).length,
   deleted:matching.length-visible.length,
   otherNamed:configured?saved.filter(row=>row[0]===configured.category&&
    ruleType(row)!==name&&!hidden.has(ruleKey(row))).length:0,
   total:matching.length};
 }
 // Explicitly saved draft rows may reopen a previously hidden period.
 // Keep every other hidden identity and all withdrawn historical rules.
 function savedManagerHiddenKeys(previous,archiveKeys,draftKeys){
  return [...new Set([...(previous||[]).filter(key=>!draftKeys.has(key)),...archiveKeys])];
 }
 function managerVisibleRules(rows,config={}){
  const hidden=config?.[HIDDEN_MANAGER_RULES]||[];
  if(!Array.isArray(hidden))throw Error('加班管理刪除清單格式錯誤');
  const keys=new Set(hidden);
  return validate(rows).filter(row=>!keys.has(ruleKey(row)));
 }
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const hour=x=>{const m=String(x).match(/^(\d{2})(?::(\d{2}))?$/);if(!m)return NaN;const h=Number(m[1]),n=Number(m[2]||0);return h<=24&&n<60&&(h!==24||n===0)?h*60+n:NaN};
 const span=(a,b)=>{const x=hour(a),y=hour(b);return Number.isFinite(x)&&Number.isFinite(y)&&x%1440!==y%1440?(y-x+1440)%1440:NaN};
 const time=x=>/^24(?::00)?$/.test(String(x))?'00:00':String(x).includes(':')?x:String(x)+':00';
 // Compact cloud rows: category, code, declared hours, converted hours, normal start/end, overtime start/end, position.
 function defaults(){
  const rest=[['08-16',8,12.7],['10-18',8,12.7],['12-20',8,12.7],['16-24',8,12.7],['24-08',8,12.7],['08-14',6,9.36],['14-20',6,9.36],['08-20',12,23.36],['24-04',4,6.02],['04-08',4,6.02],['08-18',10,18.02],['16-20',4,6.02],['20-22',2,2.68],['20-24',4,6.02],['20-01',5,7.67],['20-02',6,9.36],['20-03',7,11.03],['20-04',8,12.7],['20-05',9,15.35],['20-06',10,18.02],['20-07',11,20.69],['20-08',12,23.36],['14-24',10,18.02],['04-07',3,4.35]];
  const national=[['08-14',8,8],['14-20',8,8],['20-24',8,8],['24-04',8,8],['08-16',8,8],['04-08',8,8],['20-05',9,9.33],['20-06',10,10.68],['20-07',11,12.03],['16-24',8,8],['24-08',8,8],['10-18',8,8],['20-04',8,8]];
  const out=[...rest.map(r=>['休','休'+r[0],r[1],r[2],'','',...r[0].split('-'),'full']),...national.map(r=>['國','國'+r[0],r[1],r[2],'','',...r[0].split('-'),'full'])];
  out.push(['代','代08-16',8,'','','','08','16','full'],['代','代16-24',8,'','','','16','24','full'],['代','代24-08',8,'','','','24','08','full'],['延','代16-20',4,6.02,'08','16','16','20','after'],['延','代20-08',4,'','24','08','20','24','before']);
  return out;
 }
 function specialExtensionKind(row){
  if(row?.[0]!=='延')return '';
  return /^選延/.test(row[1])?'election':/^颱延/.test(row[1])?'typhoon':'';
 }
 function specialDateKind(date){
  const kinds=global.P79SpecialOvertime?.kindsForDate?.(date)||[];
  return kinds.some(k=>k.kind==='typhoon')?'typhoon':kinds.some(k=>k.kind==='election')?'election':'';
 }
 function specialSplit(start,end,date,rows,kind=specialDateKind(date)){
  if(!kind||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return [];
  const day=Date.parse(date+'T00:00:00+08:00');
  const holidays=rows.filter(r=>kind==='election'?isElectionRule(r):r[0]!=='延'&&(/颱/.test(r[1])||/颱/.test(ruleType(r))));
  const pairs=[];
  for(const extension of rows.filter(r=>specialExtensionKind(r)===kind)){
   const normal=interval(date,extension[4],extension[5]);
   const overtime=interval(date,extension[6],extension[7]);
   const offset=extension[8]==='after'?normal[1]-overtime[0]:normal[0]-overtime[1];
   const extra=overtime.map(n=>n+offset);
   if(Math.min(normal[0],extra[0])<day||Math.max(normal[1],extra[1])>day+86400000)continue;
   if(end<=normal[0]||start>=normal[1])continue;
   for(const holiday of holidays){
    const span=interval(date,holiday[6],holiday[7]);
    if(span[0]!==normal[0]||span[1]!==normal[1])continue;
    const split=[[holiday,span],[extension,extra]].map(([row,[a,b]])=>{
     const minutes=Math.max(0,Math.floor((Math.min(end,b)-Math.max(start,a))/60000));
     return {row,minutes,convertedHours:minutes===Number(row[2])*60&&row[3]!==''?Number(row[3]):null};
    });
    pairs.push(split.filter(part=>part.minutes));
   }
  }
  return pairs.length===1?pairs[0]:[];
 }
 function specialSplitIssue(start,end,date,row){
  const r=report(row);
  const minutes=overtimeMinutes(start,end,date,{overtimeReport:r});
  return minutes===Number(row[2])*60?'':'實際打卡未涵蓋所選時段，請選擇符合實際時數的已設定規則';
 }
 function validate(rows){
  if(!Array.isArray(rows)||rows.length>150)throw Error('換算表必須為表格，最多150筆');
  const seen=new Set();
  return rows.map((r,i)=>{
   if(!Array.isArray(r)||![9,10].includes(r.length))throw Error('第'+(i+1)+'列格式錯誤');
   const v=r.map(x=>String(x??'').trim()),code=v[1];
   if(!types.includes(v[0])||!/^(?:[^0-9]{1,12})?\d{2}(?::\d{2})?-\d{2}(?::\d{2})?$/.test(code))throw Error('第'+(i+1)+'列類型或代碼有誤');
   // Legacy 延長 and 延時 periods may share a code in the cloud but have
   // different historical conversions. Preserve their raw identities for
   // existing reports rather than destroying one while merging menus.
   const legacyIdentity=v[9]?'named:'+v[9]:'builtin:'+typeLabel[v[0]];
   const key=legacyIdentity+'|'+code;
   if(seen.has(key))throw Error('同一加班類型的出勤時段重複：'+code);
   seen.add(key);
   if(!(Number(v[2])>0&&Number(v[2])<=24)||v[3]!==''&&!(Number.isFinite(Number(v[3]))&&Number(v[3])>=0&&Number(v[3])<=100))throw Error(code+' 時數無效');
   if(!Number.isFinite(span(v[6],v[7])))throw Error(code+' 加班起迄時間無效');
   if(v[0]==='延'){
    if(!['before','after'].includes(v[8])||!Number.isFinite(span(v[4],v[5]))||(!specialExtensionKind(v)&&span(v[4],v[5])!==480))throw Error(code+' 正常班須為8小時，並選擇班前或班後');
    if(v[8]==='before'&&hour(v[7])%1440!==hour(v[4])%1440||v[8]==='after'&&hour(v[5])%1440!==hour(v[6])%1440)throw Error(code+' 正常班與加班必須相接');
   }else{v[4]='';v[5]='';v[8]='full';}
   const label=code.match(/(\d{2}(?::\d{2})?)-(\d{2}(?::\d{2})?)$/);
   if(v[0]!=='延'&&(hour(label[1])%1440!==hour(v[6])%1440||hour(label[2])%1440!==hour(v[7])%1440))throw Error(code+' 代碼時段與加班時段不一致');
   // Accept overtime-only codes and legacy full-attendance codes without changing saved identities.
   if(v[0]==='延'&&v[8]==='before'){
    const startMatches=hour(label[1])%1440===hour(v[6])%1440;
    const endMatches=hour(label[2])%1440===hour(v[7])%1440||
      hour(label[2])%1440===hour(v[5])%1440;
    if(!startMatches||!endMatches)throw Error(code+' 班前加班代碼須符合加班時段或完整出勤時段');
   }
   // Retain the original legacy label INSIDE the cloud rule record.
   // The display is unified by ruleType(), not by overwriting history.
   if(v.length===10&&(!v[9]||isBuiltinType(v[9])&&
      !['平日延長加班','平日延時加班'].includes(v[9])))v.pop();
   return v;
  });
 }
 const excelHeaders=['假別','出勤時段','實際加班時數','換算時數','正常起','正常迄','加班起','加班迄','位置','加班類型名稱'];
 const positionLabels={full:'全段',after:'班後',before:'班前'};
 function excelRows(rows){return [excelHeaders,...validate(rows).map(r=>[typeLabel[r[0]],...r.slice(1,8),positionLabels[r[8]],ruleType(r)])];}
 function parseExcelRows(rows){
  if(!Array.isArray(rows)||!rows.length||excelHeaders.some((h,i)=>String(rows[0][i]||'').trim()!==h))throw Error('匯入欄位不符，請先匯出試算表範本');
  const categories={...Object.fromEntries(types.map(c=>[typeLabel[c],c])),'平日延長加班':'延'},positions=Object.fromEntries(Object.entries(positionLabels).map(([a,b])=>[b,a]));
  return validate(rows.slice(1).filter(r=>r.some(v=>String(v??'').trim())).map(r=>[categories[String(r[0]).trim()]||r[0],...Array.from({length:7},(_,i)=>r[i+1]??''),positions[String(r[8]).trim()]||r[8],r[9]||'']));
 }
 async function ensureExcel(){
  if(global.XLSX)return global.XLSX;
  const loader=global.p79EnsureXlsx||global.p79LoadXlsxLibrary;
  if(!loader)throw Error('試算表元件尚未就緒，請重新整理');
  await loader();if(!global.XLSX)throw Error('試算表元件載入失敗');return global.XLSX;
 }
 function normalizeStored(value){return value===undefined?[]:validate(value);}
 function resolvedRule(row){
  const r=row.slice();
  if(r[3]===null||r[3]===undefined||String(r[3]).trim()==='')r[3]='';
  return r;
 }

 function report(row){
  const r=resolvedRule(validate([row])[0]);return {version:1,category:r[0],typeName:ruleType(r),code:r[1],declaredHours:Number(r[2]),convertedHours:r[3]===''?null:Number(r[3]),normalStart:r[4],normalEnd:r[5],overtimeStart:r[6],overtimeEnd:r[7],position:r[8]};
 }
 // Match the raw cloud row using the same selector as the deployed GAS.
 // UI labels intentionally consolidate historical names; the wire selector
 // must still identify exactly one active row with the same complete rule.
 function directRuleTypeName(config,expected,previous=null){
  const raw=config?.[CONFIG];
  if(!Array.isArray(raw))throw Error('尚未取得正式加班設定，請重新整理');
  const identity=row=>JSON.stringify(report(row)),wanted=JSON.stringify(expected);
  const selected=raw.filter(row=>Array.isArray(row)&&row[0]===expected.category&&row[1]===expected.code&&
   activeReportRows([row],config).some(active=>identity(active)===wanted));
  if(!selected.length)throw Error('正式加班選項已變更，請重新核對');
  // Preserve the original stored name when editing the same official period.
  const preferred=previous?.category===expected.category&&previous?.code===expected.code?previous.typeName:null;
  const labels=[...(preferred!=null?[preferred]:[]),expected.typeName,...selected.map(row=>row[9]||'')];
  // Unnamed legacy rows accept a matching built-in alias in GAS; this can
  // distinguish an unnamed row from a duplicate named canonical row.
  if(selected.some(row=>!row[9])){
   if(expected.typeName==='平日延時加班')labels.push('平日延長加班');
   if(expected.typeName==='休假代班加班')labels.push('代班加班');
  }
  for(const typeName of new Set(labels)){
   const hits=raw.filter(row=>Array.isArray(row)&&row[0]===expected.category&&row[1]===expected.code&&(!typeName||!row[9]||row[9]===typeName));
   if(hits.length===1&&selected.includes(hits[0]))return typeName;
  }
  throw Error('加班設定有重複時段，請核對系統設定；原報單未變更');
 }
 // Recover only a fully matching, current official cross-date report. Never replace or create a report here.
 function findConfirmedCrossDateReport(draft,cloud){
  if(!draft?.leaveHandoffId||!draft.forEmpId||draft.rule?.category!=='延'||draft.rule.position!=='before'||
     draft.date===draft.overtimeDate||draft.preventReplace||draft.manualPlan||draft.plannedReview||
     draft.editPlannedOnly||cloud?.ok!==true||cloud.revision==null||
     cloud.capabilities?.nightCoverOvertimeAccountingV1!==true||
     String(cloud.empId||'').trim().toUpperCase()!==String(draft.empId||'').trim().toUpperCase()||
     String(cloud.date||'')!==draft.date||!Array.isArray(cloud.schedules)||!Array.isArray(cloud.records))return null;
  const roster=cloud.schedules.find(r=>String(r.empId||'').trim().toUpperCase()===String(draft.empId).trim().toUpperCase())?.schedule;
  const meta=roster?.__meta?.[draft.date];
  if(!meta||meta.overtimeExcluded===true)return null;
  const revoked=new Set((meta.overtimeRevocations||[]).filter(r=>r?.confirmed).map(r=>String(r.reportId)));
  const rows=[meta.overtimeReport,...(Array.isArray(meta.overtimeReports)?meta.overtimeReports:[])].filter(Boolean);
  const same=rows.filter(r=>r.id&&!revoked.has(String(r.id))&&r.planned===false&&
    r.workDate===draft.date&&r.overtimeDate===draft.overtimeDate&&r.coverDate===draft.coverDate&&
    String(r.leaveId||'')===String(draft.leaveHandoffId)&&
    String(r.forEmpId||(r===meta.overtimeReport?meta.forEmpId:'')||'').trim().toUpperCase()===String(draft.forEmpId).trim().toUpperCase()&&
    String(r.note||'').trim()===String(draft.note||'').trim()&&
    String(r.typeName||'')===String(draft.rule.typeName||'')&&r.attendanceInId&&r.attendanceOutId);
  if(same.length!==1||rows.filter(r=>r.id===same[0].id).length!==1||same[0].revoked||same[0].deleted)return null;
  const r=same[0];
  try{
    // Old before-shift codes encode the full attendance interval (04-16);
    // new codes encode only the overtime (04-08). Recognize only these two
    // legal spellings of the same rule, not arbitrary different codes.
    const minute=value=>{
      const m=String(value??'').match(/^(\d{2})(?::(\d{2}))?$/);
      if(!m||Number(m[1])>24||Number(m[2]||0)>59||(m[1]==='24'&&Number(m[2]||0)!==0))return NaN;
      return Number(m[1])*60+Number(m[2]||0);
    };
    const codeWindow=code=>{
      const m=String(code||'').match(/^延(\d{2}(?::\d{2})?)-(\d{2}(?::\d{2})?)$/);
      return m?[minute(m[1]),minute(m[2])]:null;
    };
    if(r.code!==draft.rule.code){
      const a=codeWindow(r.code),b=codeWindow(draft.rule.code),start=minute(draft.rule.overtimeStart),
        end=minute(draft.rule.overtimeEnd),normalEnd=minute(draft.rule.normalEnd);
      if(!a||!b||!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(normalEnd)||end===normalEnd||
         a[0]!==start||b[0]!==start||!((a[1]===end&&b[1]===normalEnd)||(a[1]===normalEnd&&b[1]===end)))return null;
    }
    // Keep the saved identity; still compare category, both actual periods,
    // position, declared and converted hours with the original strict receipt check.
    verifySavedReport({...draft,id:r.id,rule:{...draft.rule,code:r.code}},{report:r});
    const pairs=reportAttendancePairs(cloud.records,draft.empId,draft.date,draft.rule);
    if(pairs.length!==1||String(pairs[0].row.clockIn.id)!==String(r.attendanceInId)||String(pairs[0].row.clockOut.id)!==String(r.attendanceOutId))return null;
    const rule=[draft.rule.category,draft.rule.code,draft.rule.declaredHours,draft.rule.convertedHours??'',draft.rule.normalStart||'',draft.rule.normalEnd||'',draft.rule.overtimeStart,draft.rule.overtimeEnd,draft.rule.position,draft.rule.typeName||''];
    if(ruleAttendanceIssue(pairs[0].start,pairs[0].end,draft.date,rule,roster))return null;
    return r;
  }catch(_){return null;}
}
 // A formal correction may settle the actual paid work without claiming leave coverage.
 function formalIndependentReceipt(draft,actual){
  const norm=v=>String(v||'').trim().toUpperCase(),a=actual?.adjustedIndependentFrom;
  return !!(draft?.preventReplace===true&&draft.leaveHandoffId&&draft.forEmpId&&actual?.id===draft.id&&
   actual.actualPunchFormalEditV1===true&&actual.actualPunchFormalIndependentV1===true&&actual.planned===false&&
   !actual.leaveId&&!actual.leaveHandoffId&&!actual.forEmpId&&!actual.coverDate&&
   String(actual.workDate)===String(draft.date)&&String(actual.overtimeDate)===String(draft.date)&&
   ['actual-punch-outside-cover','legacy-independent-reconciliation'].includes(a?.reason)&&String(a.leaveId)===String(draft.leaveHandoffId)&&
   norm(a.forEmpId)===norm(draft.forEmpId)&&String(a.coverDate)===String(draft.coverDate||draft.date)&&
   String(a.overtimeDate)===String(draft.overtimeDate||draft.date));
 }
 function verifySavedReport(draft,result){
  const actual=result?.report,expected=draft.rule;
  if(!actual||actual.id!==draft.id||actual.category!==expected.category||actual.code!==expected.code||Number(actual.declaredHours)!==Number(expected.declaredHours))throw Error('雲端回覆的申報身分或時數與修改內容不一致，已保留編輯內容');
  if(draft.leaveHandoffId&&!formalIndependentReceipt(draft,actual)&&(String(actual.leaveId||actual.leaveHandoffId||'')!==String(draft.leaveHandoffId)||
     String(actual.coverDate||'')!==String(draft.coverDate||draft.date)||
     (actual.forEmpId&&String(actual.forEmpId).trim().toUpperCase()!==String(draft.forEmpId||'').trim().toUpperCase())))
   throw Error('雲端回覆未保留原請假代班關聯，請保留原報單核對');
  const absent=v=>v===null||v===undefined||String(v).trim()==='';
  if(absent(actual.convertedHours)!==absent(expected.convertedHours)||!absent(expected.convertedHours)&&Number(actual.convertedHours)!==Number(expected.convertedHours))throw Error('雲端沒有保留換算時數（預期 '+(absent(expected.convertedHours)?'空白':expected.convertedHours)+'，實際 '+(absent(actual.convertedHours)?'空白':actual.convertedHours)+'）；GAS 儲存規則尚未一致，已保留修改內容');
  const time=v=>String(v??'').trim().replace(/:00$/,'').padStart(2,'0');
  if(['normalStart','normalEnd','overtimeStart','overtimeEnd'].some(k=>time(actual[k])!==time(expected[k]))||String(actual.position||'full')!==String(expected.position||'full'))throw Error('雲端沒有保留所選出勤時段，已保留修改內容');
  return true;
 }
 function interval(date,start,end,offset=0){
  const base=Date.parse(date+'T00:00:00+08:00'),a=hour(start),duration=span(start,end);
  if(!Number.isFinite(base)||!Number.isFinite(duration))throw Error('日期或時段無效');
  const x=base+(a+offset*1440)*60000;return [x,x+duration*60000];
 }
 // Declaration hours use the scheduled start and the clock-out minute; minute 45 is inclusive for hour advance.
 function declarationEnd(end){
  if(end===null||end===undefined||end===''||!Number.isFinite(Number(end)))return NaN;
  const value=Number(end),hour=Math.floor(value/3600000)*3600000;
  return hour+(new Date(value).getUTCMinutes()>=45?3600000:0);
 }
 function declarationWindow(start,end,date,roster){
  if(!(Number.isFinite(start)&&end>start))return null;
  const period=global.P79RestAttendance?.period(date,roster||{});
  if(!period?.known)return null;
  const cutoff=declarationEnd(end);
  return {start:period.start,end:Math.max(period.start,cutoff),minutes:Math.max(0,(cutoff-period.start)/60000)};
 }
 // Explicit manual review only: a complete punch pair may cover the actual
 // overtime even when the remainder of the normal roster was changed.
 function manualPlannedReviewCovers(start,end,date,row,rounded=true){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||row?.[0]!=='延')return false;
  try{
   const r=validate([row])[0],normal=interval(date,r[4],r[5]),ot=interval(date,r[6],r[7]);
   const offset=r[8]==='after'?normal[1]-ot[0]:normal[0]-ot[1];
   const a=ot[0]+offset,b=ot[1]+offset;
   return b-a===Number(r[2])*3600000&&start<=a&&end>a&&(rounded?declarationEnd(end):end)>=b;
  }catch(_){return false;}
 }
 // Explicit adjusted-shift review: the operator selects the declared period.
 // Do not round or require exact punch endpoints; retain the raw overlap and
 // require a real complete pair overlapping both normal duty and overtime.
 function manualAdjustedPeriodOverlaps(start,end,date,row){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>24*3600000||row?.[0]!=='延'||!['before','after'].includes(row[8]))return false;
  try{
   const r=validate([row])[0],n=interval(date,r[4],r[5]),o=interval(date,r[6],r[7]);
   const offset=r[8]==='after'?n[1]-o[0]:n[0]-o[1];
   return n[1]-n[0]===8*3600000&&offset%86400000===0&&o[1]-o[0]===Number(r[2])*3600000&&
    Math.min(end,n[1])>Math.max(start,n[0])&&Math.min(end,o[1]+offset)-Math.max(start,o[0]+offset)>=60000;
  }catch(_){return false;}
 }
 function canonicalReportPunchEpoch(record){
  const raw=String(record?.timeStr??record?.['出勤時間']??'').trim();
  // Explicit timezone means an absolute instant. Never strip the date suffix
  // or reinterpret UTC as Taiwan wall-clock time.
  const iso=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})$/i.exec(raw);
  const local=/^(\d{2,4})[/-](\d{1,2})[/-](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(raw);
  const m=iso||local;if(!m)return NaN;
  let y=Number(m[1]);if(!iso&&y<1911)y+=1911;
  const month=Number(m[2]),day=Number(m[3]),h=Number(m[4]),n=Number(m[5]),sec=Number(m[6]||0),ms=Number(String(m[7]||'').padEnd(3,'0'));
  const wall=Date.UTC(y,month-1,day,h,n,sec,ms),check=new Date(wall);
  if(check.getUTCFullYear()!==y||check.getUTCMonth()!==month-1||check.getUTCDate()!==day||h>23||n>59||sec>59)return NaN;
  if(!iso)return wall-8*3600000;
  const z=m[8].toUpperCase();
  if(z==='Z')return wall;
  const digits=z.slice(1).replace(':',''),oh=Number(digits.slice(0,2)),om=Number(digits.slice(2));
  if(oh>23||om>59)return NaN;
  return wall-(z[0]==='-'?-1:1)*(oh*60+om)*60000;
 }
 function reportPunchText(epoch){
  return Number.isFinite(epoch)?new Date(epoch+8*3600000).toISOString().slice(0,19).replace(/-/g,'/').replace('T',' '):'無法解析';
 }
 function reportAttendancePairs(records,empId,date,rule,buildRows){
  const employee=String(empId||'').trim().toUpperCase(),byId=new Map(),normalized=[];
  for(const source of Array.isArray(records)?records:[]){
   if(String(source.empId||'').trim().toUpperCase()!==employee)continue;
   const id=String(source.id||'').trim(),epoch=canonicalReportPunchEpoch(source);
   if(!id||!Number.isFinite(epoch))continue;
   if(byId.has(id)){
    const old=byId.get(id);
    if(old.epoch!==epoch||String(old.source.status||'')!==String(source.status||''))throw Error('同一打卡識別碼有不同時間或狀態，請先核對正式出勤');
    continue;
   }
   byId.set(id,{source,epoch});
   // The report is scoped by employee ID, even when historical punches use different badge numbers.
   normalized.push({...source,__p79PairIdentity:employee,timeStr:reportPunchText(epoch)});
  }
  const builder=buildRows||global.P79AttendanceV6?.buildShifts;
  if(typeof builder!=='function')throw Error('正式出勤配對元件尚未就緒，未送出申報');
  const result=[],seen=new Set();
  for(const row of builder(normalized)||[]){
   if(!row.clockIn||!row.clockOut)continue;
   const inId=String(row.clockIn.id||'').trim(),outId=String(row.clockOut.id||'').trim(),a=byId.get(inId),b=byId.get(outId);
   if(!a||!b||inId===outId||!(b.epoch>a.epoch)||b.epoch-a.epoch>24*3600000)continue;
   // Read back the exact original IDs/instants, not a display-time conversion.
   if(overtimeMinutes(a.epoch,b.epoch,date,{overtimeReport:rule})<=0)continue;
   const key=JSON.stringify([inId,outId]);if(seen.has(key))continue;seen.add(key);
   result.push({row:{...row,clockIn:{...row.clockIn,id:a.source.id,timeStr:reportPunchText(a.epoch)},clockOut:{...row.clockOut,id:b.source.id,timeStr:reportPunchText(b.epoch)}},start:a.epoch,end:b.epoch});
  }
  return result;
 }
 function reportAttendanceIssueDetail(issue,start,end,date,rule){
  if(!issue)return '';
  let expected='';
  try{
   let ot=interval(date,rule.overtimeStart,rule.overtimeEnd);
   if(rule.category==='延'){
    const normal=interval(date,rule.normalStart,rule.normalEnd),offset=rule.position==='after'?normal[1]-ot[0]:normal[0]-ot[1];
    ot=ot.map(t=>t+offset);
   }
   expected='；選定加班 '+reportPunchText(ot[0])+' ～ '+reportPunchText(ot[1]);
  }catch(_){}
  return issue+'（正式配對 '+reportPunchText(start)+' ～ '+reportPunchText(end)+expected+'；出勤日 '+date+'）';
 }
 // V142: special election pay uses actual paired punches + enabled configured periods,
 // never the ordinary scheduled start. Existing 45-minute clock tolerance is retained.
 function isElectionRule(row){
  return Array.isArray(row)?(!specialExtensionKind(row)&&(/^選/.test(String(row[1]||''))||/選舉|投票/.test(String(ruleType(row)||'')))):
   !/^選延/.test(String(row?.code||''))&&(/^選/.test(String(row?.code||''))||/選舉|投票/.test(String(row?.typeName||'')));
 }
 function electionWorkParts(start,end,date,roster=null){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return [];
  const parts=(global.P79SpecialOvertime?.overlap(start,end)||[]).filter(p=>p.minutes>0&&p.kinds.some(k=>k.kind==='election'));
  const period=roster?global.P79RestAttendance?.period(date,roster):null;
  const nightStart=Date.parse(date+'T00:00:00+08:00')+86400000;
  const current=String(roster?.[date]||'').trim();
  const reportMeta=roster?.__meta?.[date]||{};
  // A normal next-day 24-08 shift with only an early punch on election day
  // is not an extra election shift. Do not hide explicit early-work reports.
  const ordinaryNight=current==='晚'&&!reportMeta.overtimeReport&&!reportMeta.overtime&&
   !reportMeta.forEmpId&&!reportMeta.coverAssignmentId;
  const knownNight=ordinaryNight&&(!period?.known||period.start===nightStart)&&
   start>=nightStart-45*60000&&start<nightStart&&end>=nightStart+8*3600000-45*60000&&
   end<=nightStart+8*3600000+45*60000;
  return parts.filter(p=>!(knownNight&&p.date===date));
 }
 function electionRuleIssue(start,end,date,row,roster=null){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return '尚未完成上下班打卡，請核對';
  const r=validate([row])[0],rule=report(r);
  const credit=global.P79SpecialOvertime?.electionDateForRule?.(date,rule);
  if(!credit)return '選舉日申報時段須完整落在選舉日';
  const [a,b]=interval(date,r[6],r[7]);
  if(Math.abs((b-a)/3600000-Number(r[2]))>1e-7)return '選舉日設定時數與時段長度不一致，請核對已設定規則';
  const base=Date.parse(credit+'T00:00:00+08:00');
  // Clip actual punches to election midnight boundaries, not the scheduled shift.
  const left=Math.max(start,base),right=Math.min(end,base+86400000);
  if(!electionWorkParts(start,end,date,roster).some(p=>p.date===credit)||right<=left)
   return '該時段未有可核對的選舉日出勤';
  if(Math.abs(left-a)>45*60000||Math.abs(right-b)>45*60000||b>declarationEnd(right))
   return '選舉日加班時段與實際上下班打卡不符，請選擇符合實際出勤的時段';
  // Prevent a configured 8h span from swallowing a short attendance pair.
  if((right-left)<(b-a)-45*60000)return '實際選舉日出勤不足所選時段，請改選較短規則';
  return '';
 }
 function matchElectionRule(start,end,date,roster,rows){
  const candidates=[];
  for(const row of validate(rows||[])){
   if(!isElectionRule(row)||electionRuleIssue(start,end,date,row,roster))continue;
   const credit=global.P79SpecialOvertime.electionDateForRule(date,report(row));
   const base=Date.parse(credit+'T00:00:00+08:00'),[a,b]=interval(date,row[6],row[7]);
   candidates.push({row,score:Math.abs(Math.max(start,base)-a)+Math.abs(Math.min(end,base+86400000)-b)});
  }
  candidates.sort((a,b)=>a.score-b.score);
  // Equal-strength alternatives require explicit selection.
  return candidates.length&&(!candidates[1]||candidates[0].score!==candidates[1].score)?candidates[0].row:null;
 }
 // Planned review must consult actual election-date overlap before the
 // original report category. Never automatically confirm a partial cross-day
 // claim or invent a period missing from the current conversion table.
 function mixedRestExtensionPreview({date,start,end,report,rules,api=global.P79Overtime,matcher=null,rosters=[],special=false,reviewExisting=false}){
    // One 8-hour rest segment and one adjacent 4-hour extension, before or after.
    // Review proposal only; never create or pay a report.
    if(special||!report?.id||report.category!=='休'||report.leaveId||report.forEmpId||
        Number(report.declaredHours)!==8||!Number.isFinite(start)||!Number.isFinite(end)||
        end<=start||end-start>18*3600000||!/^\d{4}-\d{2}-\d{2}$/.test(date)||
        !Array.isArray(rules)||!api)return null;
    const sameReport=(saved,row)=>matcher?.sameReport?matcher.sameReport(saved,row):
        saved.category===row[0]&&hour(saved.overtimeStart)===hour(row[6])&&hour(saved.overtimeEnd)===hour(row[7]);
    const H=3600000,T=45*60000,base=Date.parse(date+'T00:00:00+08:00');
    const restRules=rules.filter(r=>r[0]==='休'&&api.ruleType(r)==='休息日加班'&&Number(r[2])===8);
    const originals=restRules.filter(r=>r[1]===report.code&&sameReport(report,r));
    if(!originals.length)return null;
    const choices=[];
    for(const restRule of restRules){
        const normal=api.interval(date,restRule[6],restRule[7]);
        if(normal[1]-normal[0]!==8*H)continue;
        for(const rule of rules){
            if(rule[0]!=='延'||api.ruleType(rule)!=='平日延時加班'||!['before','after'].includes(rule[8])||
                Number(rule[2])!==4||api.specialExtensionKind(rule))continue;
            const ns=api.interval(date,rule[4],rule[5]),raw=api.interval(date,rule[6],rule[7]);
            if(ns[0]!==normal[0]||ns[1]!==normal[1])continue;
            const offset=rule[8]==='before'?ns[0]-raw[1]:ns[1]-raw[0];
            const a=raw[0]+offset,b=raw[1]+offset;
            if(offset%(24*H)!==0||b-a!==4*H||
                (rule[8]==='before'?b!==normal[0]:a!==normal[1]))continue;
            const left=Math.min(a,normal[0]),right=Math.max(b,normal[1]);
            if(left<base||right-left!==12*H||Math.abs(start-left)>T||Math.abs(end-right)>T||
                api.declarationEnd(end)<right)continue;
            // A legacy 12-hour attendance code declaring 8 hours can anchor
            // a split only if two enabled rules independently cover it.
            const anchored=originals.some(r=>{
                const [x,y]=api.interval(date,r[6],r[7]);
                return (x===normal[0]&&y===normal[1])||(x===left&&y===right);
            });
            // A stale unapproved rest plan can point to another standard shift.
            // Use the unique actual envelope as a display proposal, retaining
            // the original report ID and never changing a confirmed report.
            const stalePlan=report.planned===true&&
                !['approvalStatus','approvedBy','approvedAt','reviewedBy','reviewedAt'].some(k=>report[k]!=null&&report[k]!=='')&&
                String(report.workDate||date)===date&&String(report.coverDate||date)===date&&
                String(report.overtimeDate||date)===date&&originals.some(r=>{
                    const [x,y]=api.interval(date,r[6],r[7]);return y-x===8*H;
                });
            if(!anchored&&!stalePlan)continue;
            choices.push({rule,restRule,span:[left,right],extensionSpan:[a,b],restSpan:normal,anchored});
        }
    }
    const preferred=choices.some(x=>x.anchored)?choices.filter(x=>x.anchored):choices;
    const distinct=[...new Map(preferred.map(x=>[JSON.stringify([api.report(x.rule),api.report(x.restRule),x.span]),x])).values()];
    if(distinct.length!==1)return null;
    const chosen=distinct[0];
    for(const [index,meta] of rosters.entries()){
        if(index===0&&(meta?.overtimeExcluded||meta?.forEmpId||meta?.coverAssignmentId))return null;
        const reports=[meta?.overtimeReport,...(Array.isArray(meta?.overtimeReports)?meta.overtimeReports:[])].filter(Boolean);
        if(!reviewExisting&&reports.some(r=>r.id&&String(r.id)!==String(report.id)&&!r.revoked&&!r.deleted&&
            !(meta?.overtimeRevocations||[]).some(v=>v.confirmed&&String(v.reportId)===String(r.id))&&
            (()=>{
                try{
                    const day=new Date(base+(index*24+8)*H).toISOString().slice(0,10);
                    let [a,b]=api.interval(day,r.overtimeStart,r.overtimeEnd);
                    if(r.category==='延'){
                        const [ns,ne]=api.interval(day,r.normalStart,r.normalEnd);
                        const offset=r.position==='before'?ns-b:r.position==='after'?ne-a:NaN;
                        if(!Number.isFinite(offset))return true;
                        a+=offset;b+=offset;
                    }
                    return a<chosen.span[1]&&b>chosen.span[0];
                }catch(_){return true;}
            })()))return null;
    }
    const {rule,restRule}=chosen,rest=api.report(restRule),extension=api.report(rule);
    // The attendance label describes the complete envelope, not a paid rule.
    // Keep the original two rule identities for conversion and review.
    const periodTime=epoch=>{
        const minutes=Math.round((epoch-base)/60000),m=((minutes%1440)+1440)%1440;
        const hh=m===0?'24':String(Math.floor(m/60)).padStart(2,'0');
        return hh+(m%60?':'+String(m%60).padStart(2,'0'):'');
    };
    const attendanceCode='休'+periodTime(chosen.span[0])+'-'+periodTime(chosen.span[1]);
    return {attendanceCode,code:api.displayPeriodCode(rule).split('｜')[0],ruleCode:rule[1],restCode:restRule[1],hours:4,restHours:8,total:12,
        position:rule[8],restChanged:report.code!==restRule[1],
        restConverted:rest.convertedHours,extensionConverted:extension.convertedHours,
        convertedTotal:rest.convertedHours==null||extension.convertedHours==null?null:
            Math.round((rest.convertedHours+extension.convertedHours)*100)/100,
        restRule,extensionRule:rule,span:chosen.span,restSpan:chosen.restSpan,extensionSpan:chosen.extensionSpan};
}
 function plannedElectionReview(start,end,date,roster,rows,config=global.p79OvertimeContext?.config?.()||{}){
  const parts=electionWorkParts(start,end,date,roster);
  if(!parts.length)return null;
  const priority=specialPriorityPart(start,end,date,roster,rows,config);
  const exact=matchElectionRule(start,end,date,roster,rows);
  let chosen=null;
  if(priority&&(priority.row[0]==='延'||isElectionRule(priority.row)&&!electionRuleIssue(start,end,date,priority.row,roster)))chosen=priority.row;
  else if(exact)chosen=exact;
  const credit=chosen&&isElectionRule(chosen)?global.P79SpecialOvertime?.electionDateForRule?.(date,report(chosen)):null;
  const base=Date.parse(date+'T00:00:00+08:00'),tol=45*60000;
  const crossDay=parts.length!==1||parts[0].date!==date||start<base-tol||end>base+86400000+tol;
  return {parts,rule:chosen,credit:credit||null,crossDay,
   canBulk:!!chosen&&!crossDay&&isElectionRule(chosen)&&credit===date};
 }
 function rowsForSpecialCheck(){
  const config=global.p79OvertimeContext?.config?.();
  try{return activeReportRows(config?.[CONFIG]||[],config);}catch(_){return [];}
 }
 function ruleAttendanceIssue(start,end,date,row,roster=null){
  const prioritized=roster&&specialPriorityPart(start,end,date,roster,rowsForSpecialCheck());
  if(prioritized&&prioritized.row[0]===row[0]&&prioritized.row[1]===row[1]&&ruleType(prioritized.row)===ruleType(row))return '';
  const extension=specialExtensionKind(row);
  if(extension)return specialDateKind(date)===extension?specialSplitIssue(start,end,date,row):'此延時時段僅適用指定特殊日';
  const split=specialSplit(start,end,date,rowsForSpecialCheck());
  if(split.some(part=>part.row[1]===row[1]&&ruleType(part.row)===ruleType(row)))return specialSplitIssue(start,end,date,row);
  if(isElectionRule(row))return electionRuleIssue(start,end,date,row,roster);
  if(!(Number.isFinite(start)&&Number.isFinite(end)&&end>start))return '尚未完成上下班打卡，請核對';
  const r=validate([row])[0];let ot=interval(date,r[6],r[7]);
  if(r[0]==='延'){
   const normal=interval(date,r[4],r[5]),offset=r[8]==='after'?normal[1]-ot[0]:normal[0]-ot[1];
   ot=ot.map(t=>t+offset);
  }
  const scheduled=roster?declarationWindow(start,end,date,roster):null;
  // A moved shift may leave reportOriginalShift pointing at the older slot.
  // Respect the latest paired punch only when it starts near the selected rule;
  // a single punch or an unrelated early timestamp can never override a roster.
  const startAgrees=Math.abs(start-ot[0])<=45*60000;
  const endAgrees=Math.abs(end-ot[1])<=45*60000;
  // A roster that was *actually changed* to a different shift can supersede
  // stale reportOriginalShift; arbitrary earlier periods cannot.
  const activeShift=String(roster?.[date]||'');
  const currentStart=({早:'08',中:'16',晚:'24'})[activeShift];
  const adjustedShiftStart=currentStart!=null&&hour(currentStart)===hour(r[6]);
  // 完整上下班打卡均與新時段吻合時，即使舊休班 meta 尚未改班，也允許原申報改時段。
  // 僅上班一筆或任意較早打卡不得單獨推翻原班表。
  const movedFullShift=endAgrees&&Number(r[2])===8&&ot[1]-ot[0]===8*3600000&&scheduled&&scheduled.start-ot[0]>=4*3600000;
  if(r[0]!=='延'&&scheduled&&ot[0]<scheduled.start&&!(startAgrees&&(adjustedShiftStart||movedFullShift)))
   return '申報起點早於排定班別，請依班別起算';
  if(ot[1]>declarationEnd(end))return '下班分鐘達45分（含）即進位；此申報時段超過可計算的下班整點，請選較短時段';
  if(r[0]!=='延'&&!startAgrees)return '打卡上班時間與申報起點不符，請核對排定班別';
  if(r[0]==='延'&&start>ot[0]+45*60000)return '打卡上班時間與申報起點不符，請核對排定班別';
  return '';
 }
 function overtimeMinutes(start,end,date,meta){
  const r=meta?.overtimeReport;if(!r||!(end>start))return null;
  let [a,b]=interval(date,r.overtimeStart,r.overtimeEnd);
  if(r.position==='after'||r.position==='before'){
   const normal=interval(date,r.normalStart,r.normalEnd);
   // A 24:00 overtime start is already on the next calendar day. Align the
   // actual overtime interval to the adjacent normal shift instead of adding
   // the normal end's day count (which previously skipped one extra day).
   const shift=r.position==='after'?normal[1]-a:normal[0]-b;
   if(shift%86400000!==0)return null;
   a+=shift;b+=shift;
  }
  return Math.max(0,Math.floor((Math.min(end,b)-Math.max(start,a))/60000));
 }
 function inferRule(start,end,date,rows,category){
  const candidates=[];
  validate(rows).forEach((row,index)=>{
   if(specialExtensionKind(row)||category&&row[0]!==category)return;
   try{
    let ot=interval(date,row[6],row[7]),a=ot[0],b=ot[1];
    if(row[0]==='延'){
     const normal=interval(date,row[4],row[5]);
     const offset=row[8]==='after'?normal[1]-ot[0]:normal[0]-ot[1];
     if(offset%86400000)return;ot=ot.map(t=>t+offset);
     a=row[8]==='after'?normal[0]:ot[0];b=row[8]==='after'?ot[1]:normal[1];
    }
    if(Math.abs(start-a)>45*60000||Math.abs(end-b)>45*60000||b>declarationEnd(end))return;
    const minutes=Math.max(0,Math.floor((Math.min(end,ot[1])-Math.max(start,ot[0]))/60000));
    if(minutes)candidates.push({row,index,minutes,distance:Math.abs(start-a)+Math.abs(end-b)});
   }catch(ignore){}
  });
  candidates.sort((a,b)=>a.distance-b.distance||a.index-b.index);return candidates[0]?.row||null;
 }
 // Match the normal shift plus its extension as one attendance session.
 // Only the overtime interval, not the normal shift, must be within the special date.
 function specialRegularExtensions(start,end,date,roster,rows){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return [];
  const day=Date.parse(date+'T00:00:00+08:00'),next=day+86400000,tolerance=45*60000;
  const expected=({早:['08','16'],中:['16','24'],晚:['24','08']});
  const out=[];
  for(const row of rows){
   if(row[0]!=='延'||specialExtensionKind(row)||row[4]==='')continue;
   for(const offset of [-1,0,1]){
    const [ns,ne]=interval(date,row[4],row[5],offset),raw=interval(date,row[6],row[7],offset);
    const normalDay=new Date(ns+8*3600000-(hour(row[4])%1440===0?86400000:0)).toISOString().slice(0,10);
    const meta=roster?.__meta?.[normalDay]||{};
    const current=String(roster?.[normalDay]||'');
    const shift=['早','中','晚'].includes(current)?current:String(meta.reportOriginalShift||meta.overtimeOriginalShift||'');
    const slot=expected[shift];
    const matchesNormal=slot&&hour(row[4])%1440===hour(slot[0])%1440&&hour(row[5])%1440===hour(slot[1])%1440;
    // A saved regular shift can be stale. A complete punch pair that matches
    // an enabled regular-shift-plus-extension window may correct the display
    // and suggestion, never the stored roster or paid declaration.
    // Do not infer a regular extension on leave/rest/cover assignments or
    // override an independent active non-extension report.
    const report=meta.overtimeReport;
    const activeReport=!!report?.id&&!meta.overtimeExcluded&&!report.revoked&&!report.deleted&&
      !meta.overtimeRevocations?.some(v=>v.confirmed&&String(v.reportId)===String(report.id));
    const actualStandard=Object.values(expected).some(s=>
      hour(row[4])%1440===hour(s[0])%1440&&hour(row[5])%1440===hour(s[1])%1440);
    const allowPairedCorrection=actualStandard&&['早','中','晚'].includes(current)&&
      !['休','例','國'].includes(String(meta.overtimeOriginalShift||''))&&
      !meta.forEmpId&&!meta.coverAssignmentId&&
      (!activeReport||report.category==='延');
    if(!matchesNormal&&!allowPairedCorrection)continue;
    const delta=row[8]==='before'?ns-raw[1]:ne-raw[0],a=raw[0]+delta,b=raw[1]+delta;
    const left=Math.min(a,ns),right=Math.max(b,ne);
    if(a<day||b>next||b-a!==Number(row[2])*3600000||
       Math.abs(start-left)>tolerance||Math.abs(end-right)>tolerance||right>declarationEnd(end))continue;
    out.push({row,span:[a,b],normalSpan:[ns,ne],score:Math.abs(start-left)+Math.abs(end-right)});
   }
  }
  return out;
 }
 // Shared read-only report status for schedule, work-hours and attendance.
 function activeSavedOvertimeReport(report,meta={}){
  return !!String(report?.id??'').trim()&&meta?.overtimeExcluded!==true&&report.deleted!==true&&report.revoked!==true&&
   !/取消|撤銷|刪除|作廢|cancel|revok/i.test(String(report.status||''))&&
   !(meta?.overtimeRevocations||[]).some(v=>v?.confirmed===true&&String(v.reportId)===String(report.id));
 }
 function formalSavedOvertimeReport(report,meta={}){
  return activeSavedOvertimeReport(report,meta)&&report.planned!==true&&report.planned!=='true'&&report.status!=='預排待出勤';
 }
 function specialPartReportState(part,metaByDate,workDate,creditDate,punch={}){
  if(!part?.row||!workDate||!creditDate)return 'pending';
  let hasExisting=false;
  for(const date of new Set([workDate,creditDate])){
   const meta=metaByDate?.[date]||{};
   for(const saved of [meta.overtimeReport,...(Array.isArray(meta.overtimeReports)?meta.overtimeReports:[])]){
    if(!activeSavedOvertimeReport(saved,meta))continue;
    hasExisting=true;
    if(!formalSavedOvertimeReport(saved,meta)||saved.attendanceReview||
       saved.category!==part.row[0]||saved.code!==part.row[1]||
       String(saved.overtimeDate||date)!==creditDate||
       (saved.workDate&&String(saved.workDate)!==workDate)||
       (punch.inId&&saved.attendanceInId&&String(punch.inId)!==String(saved.attendanceInId))||
       (punch.outId&&saved.attendanceOutId&&String(punch.outId)!==String(saved.attendanceOutId)))continue;
    return 'reported';
   }
  }
  return hasExisting?'review':'pending';
 }
 function specialPriorityPart(start,end,date,roster,rows,config=global.p79OvertimeContext?.config?.()||{}){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return null;
  const kind=specialDateKind(date);
  if(!kind)return null;
  const mode=config.p79SystemSettingsV1?.specialOvertimePriority?.[kind]||'higher';
  const day=Date.parse(date+'T00:00:00+08:00'),next=day+86400000,tolerance=45*60000;
  const holiday=r=>r[0]!=='延'&&(kind==='election'?isElectionRule(r):/颱/.test(r[1]+ruleType(r)));
  const national=r=>r[0]==='國'&&ruleType(r)==='國定假日加班';
  const eligible=validate(rows||[]);
  const fixed=[];
  for(const row of eligible.filter(r=>holiday(r)||national(r))){
   for(const offset of [-1,0]){
    const [a,b]=interval(date,row[6],row[7],offset);
    if(a>=day&&b<=next&&(national(row)||b-a===Number(row[2])*3600000)&&start<=a+tolerance&&b<=declarationEnd(end))
     fixed.push({row,span:[a,b]});
   }
  }
  const extensions=specialRegularExtensions(start,end,date,roster,eligible);
  const exactFixed=fixed.filter(({span:[a,b]})=>Math.abs(start-a)<=tolerance&&Math.abs(Math.min(end,next)-b)<=tolerance&&
   Math.min(end,next)-Math.max(start,a)>=b-a-tolerance);
  // If a regular extension is identified, compare ONLY the same overtime
  // interval. Never compare its 4h with a holiday period containing normal work.
  let candidates=[];
  if(extensions.length){
   const bestScore=Math.min(...extensions.map(x=>x.score));
   const best=extensions.filter(x=>x.score===bestScore);
   const windows=new Set(best.map(x=>x.span.join('|')));
   if(windows.size!==1)return null;
   const extension=best[0];
   // A holiday row with a legacy paid-hours value (e.g. 8h for 20-24)
   // cannot compete with a verified 4h regular extension. Compare only the
   // same actual interval AND declared hours; never manufacture a period.
   candidates=[...best,...fixed.filter(f=>f.span.every((v,i)=>v===extension.span[i])&&
     Number(f.row[2])*3600000===extension.span[1]-extension.span[0]).map(f=>({...f,normalSpan:extension.normalSpan}))];
  }else{
   if(!exactFixed.length)return null;
   const scored=exactFixed.map(x=>({...x,score:Math.abs(start-x.span[0])+Math.abs(Math.min(end,next)-x.span[1])}));
   const score=Math.min(...scored.map(x=>x.score));
   candidates=scored.filter(x=>x.score===score);
   if(new Set(candidates.map(x=>x.span.join('|'))).size!==1)return null;
  }
  const conversion=x=>x.row[3]===''?-Infinity:Number(x.row[3]);
  const rank=x=>mode==='holiday'?Number(x.row[0]==='延'):mode==='extension'?Number(x.row[0]!=='延'):0;
  candidates.sort((a,b)=>rank(a)-rank(b)||(conversion(b)-conversion(a)||0)||
   Number(a.row[0]==='延')-Number(b.row[0]==='延')||Number(!holiday(a.row))-Number(!holiday(b.row))||
   String(a.row[1]).localeCompare(String(b.row[1])));
  const chosen=candidates[0],row=chosen.row;
  return {row,minutes:Number(row[2])*60,convertedHours:row[3]===''?null:Number(row[3]),span:chosen.span,normalSpan:chosen.normalSpan||null};
 }
 function suggestRule(start,end,date,roster,rows,kinds=[]){
  const prioritized=specialPriorityPart(start,end,date,roster,rows);
  if(prioritized)return prioritized.row;
  const split=specialSplit(start,end,date,rows);
  if(split.length)return split.find(part=>part.minutes===Number(part.row[2])*60)?.row||null;
  if(kinds.some(k=>k.code==='選'||k.kind==='election'))return matchElectionRule(start,end,date,roster,rows);
  const window=declarationWindow(start,end,date,roster);if(!window||!window.minutes)return null;
  const typhoon=kinds.some(k=>k.code==='颱'),election=kinds.some(k=>k.code==='選');
  const ranked=validate(rows).map((row,index)=>({row,index,priority:typhoon&&/颱/.test(ruleType(row))?0:election&&/選舉|投票/.test(ruleType(row))?0:(typhoon||election)&&row[0]==='國'?1:2}));
  const candidates=ranked.filter(({row})=>{
   if(typhoon||election){const named=typhoon&&/颱/.test(ruleType(row))||election&&/選舉|投票/.test(ruleType(row));if(!named&&ruleType(row)!=='國定假日加班')return false;}else if(row[0]!=='延')return false;
   try{const r=inferRule(window.start,end,date,[row]);if(!r)return false;const span=interval(date,row[6],row[7]);return row[0]==='延'||span[0]===window.start&&span[1]===window.end;}catch(_){return false;}
  }).sort((a,b)=>a.priority-b.priority||a.index-b.index);
  return candidates[0]?.row||null;
 }
 // Generated choices are available immediately; only the selected new rule is persisted.
 const specialTypes=[['颱風日加班','颱'],['選舉日加班','選']];
 function specialRows(rows,config={},extra=[]){
  // Only saved, enabled periods can be offered, including special days.
  return activeReportRows(rows,config);
 }

 async function ensureSpecialRule(row){
  const fresh=await loadRules();
  const found=activeReportRows(fresh.rows,fresh.config).find(r=>ruleType(r)===ruleType(row)&&r[1]===row[1]);
  if(!found||JSON.stringify(report(found))!==JSON.stringify(report(row)))
   throw Error('此時段未啟用或已更新，請至加班選項管理設定並儲存後再申報');
 }

 function matchReport(start,end,date,map){
  const direct=map?.[date]||null,base=Date.parse(date+'T00:00:00+08:00');
  if(!Number.isFinite(base))return {meta:direct,date,minutes:null};
  let best=null;
  for(const offset of [-1,0,1]){
   // toISOString is UTC; restore Taipei date for the logical roster day.
   const key=new Date(base+offset*86400000+8*3600000).toISOString().slice(0,10);
   const meta=map?.[key];if(!meta?.overtimeReport)continue;
   const minutes=overtimeMinutes(start,end,key,meta);
   if(minutes>0&&(!best||minutes>best.minutes))best={meta,date:key,minutes};
  }
  return best||{meta:direct,date,minutes:direct?.overtimeReport?overtimeMinutes(start,end,date,direct):null};
 }
 function auth(){
  const token=global.p79OvertimeContext?.token?.()||sessionStorage.getItem('port79_user_token')||sessionStorage.getItem('port79_admin_token')||sessionStorage.getItem('port79_gc_superadmin_token')||sessionStorage.getItem('port79_gc_token')||'';
  const url=global.p79OvertimeContext?.gasUrl?.();if(!url||!token)throw Error('請先登入管理員');return {url,token};
 }
 // Read-only cloud queries can safely retry a transient busy response.
 // Never apply this helper to a POST: unknown write results must not replay.
 function retryableCloudRead(error){
  return error?.retryable===true||error?.name==='AbortError'||error?.name==='TimeoutError'||
   /雲端目前正在處理其他資料|正在處理其他資料|雲端忙碌|稍後自動重試|班表正在編輯|HTTP 429|HTTP 5\d\d|Failed to fetch|NetworkError|Load failed|AbortError|signal is aborted|operation was aborted|逾時|timeout|timed out|網路連線失敗/i.test(String(error?.message||error||''));
 }
 function cloudError(data,fallback){
  const error=Error(String(data?.error||fallback));
  error.retryable=data?.retryable===true;
  error.retryAfterMs=Number(data?.retryAfterMs)||0;
  error.rejectedBeforeWrite=data?.rejectedBeforeWrite===true;
  return error;
 }
 async function retryCloudRead(task,onRetry,policy={}){
  for(let attempt=0;attempt<5;attempt++){
   try{return await task();}
   catch(error){
    const transient=retryableCloudRead(error),busy=/雲端目前正在處理其他資料|正在處理其他資料|雲端忙碌|班表正在編輯|稍後自動重試/i.test(String(error?.message||''));
    const maxAttempts=policy.maxAttempts|| (busy?5:3);
    if(!transient||attempt+1>=maxAttempts)throw error;
    const delay=Math.min(policy.maxDelay||5500,Math.max(900,Number(error.retryAfterMs)||900)*Math.pow(1.6,attempt));
    onRetry?.(attempt+1,maxAttempts-1,Math.ceil(delay/1000));
    await new Promise(resolve=>setTimeout(resolve,delay));
   }
  }
 }
 function saveOvertimeConfig(config,base){
  const fields=[CONFIG,TYPECONFIG,DELETED_CONFIG,ARCHIVED_CONFIG,ROLE_DEFAULTS_CONFIG,HIDDEN_MANAGER_RULES];
  return rpc('saveConfig',{
   config:Object.fromEntries(fields.filter(key=>Object.prototype.hasOwnProperty.call(config,key)).map(key=>[key,config[key]])),
   overtimeConfigBase:fields.map(key=>base[key]??null)
  });
 }
 async function rpc(action,payload,onRetry,policy={}){
  const {url,token}=auth();
  const execute=async()=>{
   const ctl=new AbortController(),timeoutMs=payload?45000:(policy.rulesTimeout||12000);let timer;
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{
    ctl.abort();reject(Error(payload?'雲端儲存逾時，尚未確認成功；請保留修改':'雲端讀取逾時，將在安全範圍內自動重試'));
   },timeoutMs);});
   try{return await Promise.race([(async()=>{
    const endpoint=payload?url:url+'?action='+encodeURIComponent(action)+'&token='+encodeURIComponent(token)+'&gcToken='+encodeURIComponent(token)+'&t='+Date.now();
    const options=payload?{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},
     body:JSON.stringify({...payload,action,token,gcToken:token,userToken:token})}:{cache:'no-store'};
    const res=await fetch(endpoint,{...options,signal:ctl.signal});
    if(!res.ok)throw Error('雲端HTTP '+res.status);
    const data=await res.json();
    if(data?.ok!==true)throw cloudError(data,'雲端未確認成功');
    return data;
   })(),deadline]);}finally{clearTimeout(timer);}
  };
  return payload?execute():retryCloudRead(execute,onRetry,policy);
 }
 // A preflight belongs to one button press, never to persisted browser drafts.
 const saveValidationContexts=new WeakMap();
 async function prepareSaveValidation(request,checkRules=true,onRetry,policy={}){
  const credentials=auth(),{url,token}=credentials;
  const scope={empId:String(request.empId).trim().toUpperCase(),date:request.date,
   overtimeDate:String(request.overtimeDate||request.date),coverDate:String(request.coverDate||request.date),
   leaveHandoffId:String(request.leaveHandoffId||'')};
  const read=()=>retryCloudRead(async()=>{
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),policy.contextTimeout||25000);
   try{
    const query='?action=getOvertimeReportContext&gcToken='+encodeURIComponent(token)+'&token='+encodeURIComponent(token)+
     '&empId='+encodeURIComponent(scope.empId)+'&date='+encodeURIComponent(scope.date)+
     '&leaveHandoffId='+encodeURIComponent(scope.leaveHandoffId)+'&coverDate='+encodeURIComponent(scope.coverDate)+
     '&overtimeDate='+encodeURIComponent(scope.overtimeDate)+'&_='+Date.now();
    const response=await fetch(url+query,{cache:'no-store',signal:controller.signal});
    const cloud=await response.json();
    if(!response.ok||cloud?.ok!==true)throw cloudError(cloud,'出勤與班表核對失敗');
    if(cloud.revision==null||!Array.isArray(cloud.records)||!Array.isArray(cloud.schedules)||
       !cloud.schedules.some(row=>String(row.empId).trim().toUpperCase()===scope.empId))
     throw Error('雲端出勤或正式班表資料不完整，尚未送出申報');
    return {cloud,checkedAt:Date.now()};
   }finally{clearTimeout(timer);}
  },onRetry,policy);
  // Two simultaneous GETs can compete with the GAS data lock. Sequence
  // them so one filing does not generate its own cloud contention.
  policy.onStage?.('核對換算');
  const group=request.otChannel;
  if(group){
   const [employee,date,cover,overtime,leave]=group.scope,c=group.cloud;
   if(group.url!==url||group.token!==token||employee!==scope.empId||date!==scope.date||cover!==scope.coverDate||overtime!==scope.overtimeDate||leave!==scope.leaveHandoffId||
      !c?.ok||c.empId!==employee||c.date!==date||c.revision==null||!Array.isArray(c.records)||!c.schedules?.some(row=>String(row.empId).trim().toUpperCase()===employee))
    throw Error(c?.error||'批次出勤或身分核對失敗');
   saveValidationContexts.set(request,{cloud:c,checkedAt:Date.now(),...credentials,...scope});
   return {rules:group.rules,cloud:c};
  }
  const rules=checkRules?await loadRules(onRetry,policy):null;
  policy.onStage?.('核對出勤');
  const context=await read();
  const current=auth();
  if(current.url!==url||current.token!==token)throw Error('登入或資料來源已變更，請重新核對申報');
  saveValidationContexts.set(request,{...context,...credentials,...scope});
  return {rules,cloud:context.cloud};
 }
 // Background queue is intentionally limited to existing, independent planned
 // reviews. All cloud checks and the original report ID remain mandatory.
 async function runQueuedReview(draft,stage,guard){
  const current=()=>{if(!guard()||!global.p79OvertimeContext?.canReport?.())throw Error('登入或申報權限已變更，停止背景申報');};
  current();
  if(!draft?.id||draft.preventReplace!==true||draft.plannedReview!==true||draft.manualPlan===true||draft.leaveHandoffId||draft.forEmpId||draft.overtimeDate!==draft.date||draft.coverDate!==draft.date||!['休','例','國','延'].includes(draft.rule?.category))throw Error('此申報不符合背景上傳條件');
  const validation=await prepareSaveValidation(draft,true,()=>{current();stage('checking','雲端忙碌，重試核對');},{onStage:label=>{current();stage('checking',label);}});
  current();
  const latest=validation.rules,active=activeReportRows(latest.rows,latest.config);
  if(!typeOptions(latest.config,active).some(option=>option.name===draft.rule.typeName)||!active.some(row=>JSON.stringify(report(row))===JSON.stringify(draft.rule)))throw Error('所選加班類型、時段或換算已變更，請重新開啟原申報');
  const actual=validation.cloud.schedules.find(row=>String(row.empId).trim().toUpperCase()===String(draft.empId).trim().toUpperCase())?.schedule?.__meta?.[draft.date]?.overtimeReport;
  if(!actual||String(actual.id)!==String(draft.id))throw Error('原申報已變更或不存在，未送出');
  // Do not overwrite a report already formally completed in another tab.
  if(actual.planned!==true){
   verifySavedReport(draft,{report:actual});
   if(actual.planned!==false||String(actual.overtimeDate||draft.date)!==draft.overtimeDate||String(actual.forEmpId||'')!==String(draft.forEmpId||'')||String(actual.note||'').trim()!==String(draft.note||'').trim())throw Error('原申報已非預排，請核對正式紀錄');
   return {ok:true,directOvertimeSaved:true,id:draft.id,report:actual,cloudReadbackConfirmed:true};
  }
  const operation={stopped:false,guard,controller:new AbortController()};
  draft.directOperation=operation;
  draft.onProgress=label=>{current();stage(label==='正式寫入'?'writing':'checking',label);};
  current();
  const result=await global.p79OvertimeContext.saveReport(draft);
  current();stage('confirming','核對正式儲存結果');
  verifySavedReport(draft,result);
  if(result?.ok!==true||result.directOvertimeSaved!==true||result.id!==draft.id||result.report?.planned!==false||String(result.report.overtimeDate||draft.date)!==draft.overtimeDate)throw Error('正式申報結果尚未確認');
  return result;
 }
 // An interrupted POST is never automatically replayed. Only a read can
 // establish that the exact original report was already converted.
 async function checkQueuedReview(draft,guard){
  if(!guard())throw Error('登入已變更');
  const {cloud}=await prepareSaveValidation(draft,false);
  if(!guard())throw Error('登入已變更');
  const actual=cloud.schedules.find(row=>String(row.empId).trim().toUpperCase()===String(draft.empId).trim().toUpperCase())?.schedule?.__meta?.[draft.date]?.overtimeReport;
  if(!actual||actual.planned!==false)throw Error('尚未確認正式申報；請開啟原紀錄核對，不會自動重送');
  verifySavedReport(draft,{report:actual});
  if(String(actual.overtimeDate||draft.date)!==draft.overtimeDate||String(actual.forEmpId||'')!==String(draft.forEmpId||'')||String(actual.note||'').trim()!==String(draft.note||'').trim())throw Error('雲端原紀錄內容不同，請人工核對');
  return {ok:true,directOvertimeSaved:true,id:draft.id,report:actual,cloudReadbackConfirmed:true};
 }
 function takeSaveContext(draft){
  const saved=saveValidationContexts.get(draft);saveValidationContexts.delete(draft);
  if(!saved)return null;
  const current=auth(),age=Date.now()-saved.checkedAt;
  if(age<0||age>15000||saved.url!==current.url||saved.token!==current.token||
     saved.empId!==String(draft.empId).trim().toUpperCase()||saved.date!==draft.date||
     saved.coverDate!==String(draft.coverDate||draft.date)||saved.overtimeDate!==String(draft.overtimeDate||draft.date)||
     saved.leaveHandoffId!==String(draft.leaveHandoffId||''))return null;
  return saved.cloud;
 }
 // Show each rule only under its named overtime type; sharing a quota category
 // (e.g. 颱風日加班 and 國定假日加班 both may use 國) is NOT the same type.
 function matchesReportType(row,type){return ruleType(row)===canonicalType(type);}
 // Human-readable labels are display-only. Persist the original rule code and category
 // for backend verification, existing declarations, conversion rates, and audits.
 function displayPeriodCode(row){
  const original=String(row?.[1]||'');
  const name=ruleType(row);
  const match=original.match(/(\d{2}(?::\d{2})?-\d{2}(?::\d{2})?)$/);
  const suffix=match?.[1]||'';
  const code=name==='颱風日加班'&&suffix?'颱'+suffix:
   name==='選舉日加班'&&suffix?'選'+suffix:
   row[0]==='延'&&suffix?'延'+row[6]+'-'+row[7]:
   original;
  return code+'｜'+name;
 }
 // Four 4-hour extension periods for night- and early-shift leave coverage.
 // Existing configured categories, rates and periods are never overwritten.
 // New cloud settings are saved only through the normal explicit Save action.
 function p79AddLeaveSupportPeriods(source){
  return {rows:validate(source),added:0};
 }
 function reportRules(){
  const config=global.p79OvertimeContext?.config?.();
  if(config&&Object.prototype.hasOwnProperty.call(config,CONFIG))return normalizeStored(config[CONFIG]);
  return [];
 }
 function activeSupportPeriods(rows,config={}){
  return {rows:activeReportRows(rows,config),added:0};
 }

 function activeReportRules(){
  return activeReportRows(reportRules(),global.p79OvertimeContext?.config?.()||{});
 }
 function reportEmployeeRole(e){
  return String(e?.jobTitle||e?.deptDetail||e?.role||e?.position||'未設定職稱').trim()||'未設定職稱';
 }
 function normalizeRoleTypeDefaults(config={}){
  const pairs=config?.[ROLE_DEFAULTS_CONFIG]||[];
  if(!Array.isArray(pairs)||pairs.length>100)throw Error('職稱預設加班類型格式錯誤（最多100筆）');
  const seen=new Set();
  return pairs.map((pair,index)=>{
   if(!Array.isArray(pair)||pair.length!==2)throw Error('第'+(index+1)+'筆職稱加班類型格式有誤');
   const role=String(pair[0]||'').trim(),type=canonicalType(pair[1]);
   if(!role||role.length>70||!['平日延時加班','休息日加班'].includes(type)||seen.has(role))
    throw Error('第'+(index+1)+'筆職稱加班類型無效或重複');
   seen.add(role);return [role,type];
  });
 }
 // A job title supplies a suggestion, never a legally authoritative day type.
 // Reject deleted categories; verified roster and punch evidence still prevail.
 function preferredOvertimeTypeForRole(config={},role='',rows=null){
  const found=normalizeRoleTypeDefaults(config).find(pair=>pair[0]===String(role||'').trim());
  if(!found)return '';
  const effectiveRows=rows||normalizeStored(config[CONFIG]);
  return typeOptions(config,activeReportRows(effectiveRows,config))
   .some(option=>option.name===found[1])?found[1]:'';
 }
 function prefillReportRole(select,people,empId){
  const worker=people.find(e=>String(e.empId)===String(empId));
  if(!worker)return false;
  const value=reportEmployeeRole(worker);
  if(!Array.from(select.options||[]).some(option=>option.value===value))return false;
  select.value=value;
  return true;
 }
 function filterReportEmployees(people,department='',jobTitle=''){
  const dept=e=>String(e.dept||'一般'),title=e=>String(e.jobTitle||e.deptDetail||'未設定');
  const unique=xs=>[...new Set(xs)].sort((a,b)=>a.localeCompare(b,'zh-Hant',{numeric:true}));
  const scoped=people.filter(e=>!department||dept(e)===department);
  return {departments:unique(people.map(dept)),jobTitles:unique(scoped.map(title)),employees:scoped.filter(e=>!jobTitle||title(e)===jobTitle)};
 }
 // Preserve a last known-good, same-endpoint snapshot of real cloud-saved
 // overtime options before an empty/partial response can erase browser config.
 // This is a local recovery candidate only; it NEVER creates or saves rules.
 const RECOVERY_STORAGE='p79_overtime_options_last_good_v1';
 const RECOVERY_FIELDS=[CONFIG,TYPECONFIG,DELETED_CONFIG,ARCHIVED_CONFIG,ROLE_DEFAULTS_CONFIG,HIDDEN_MANAGER_RULES];
 function overtimeRecoverySnapshot(config){
  if(!config||typeof config!=='object'||!Array.isArray(config[CONFIG]))return null;
  const rows=validate(config[CONFIG]);
  if(!rows.length||!typeOptions(config,rows).length||!activeReportRows(rows,config).length)return null;
  const result={};
  for(const key of RECOVERY_FIELDS)if(Object.prototype.hasOwnProperty.call(config,key))
   result[key]=JSON.parse(JSON.stringify(config[key]));
  return result;
 }
 function rememberOvertimeOptions(config,source='cloud'){
  try{
   const snapshot=overtimeRecoverySnapshot(config);
   const url=String(global.p79OvertimeContext?.gasUrl?.()||'').trim();
   if(!snapshot||!url||!global.localStorage)return false;
   const previous=JSON.parse(global.localStorage.getItem(RECOVERY_STORAGE)||'null');
   // Do not replace a richer previous snapshot merely because this read has
   // fewer rows: this recovery record is not an authoritative live setting.
   if(previous?.url===url&&
      Array.isArray(previous?.config?.[CONFIG])&&
      previous.config[CONFIG].length>snapshot[CONFIG].length)return true;
   global.localStorage.setItem(RECOVERY_STORAGE,JSON.stringify({
    url,at:Date.now(),source,config:snapshot
   }));
   return true;
  }catch(error){return false;}
 }

 // Older browser builds stored the actual cloud configuration in sp_config_v5.
 // Read-only migration is allowed ONLY for the exact same GAS Web App URL.
 function findLegacyLocalOvertimeBackup(){
  try{
   const url=String(global.p79OvertimeContext?.gasUrl?.()||'').trim();
   if(!url||!global.localStorage)return false;
   let found=false;
   for(const key of ['sp_config_v5','sp_config_v4','sp_config_v3']){
    const candidate=JSON.parse(global.localStorage.getItem(key)||'null');
    if(!candidate||String(candidate.gasUrl||'').trim()!==url)continue;
    if(rememberOvertimeOptions(candidate,'legacy-'+key))found=true;
   }
   return found;
  }catch(error){return false;}
 }
 function recoverableOvertimeOptions(cloudConfig){
  try{
   const url=String(global.p79OvertimeContext?.gasUrl?.()||'').trim();
   if(!url||!global.localStorage||!cloudConfig||typeof cloudConfig!=='object')return null;
   findLegacyLocalOvertimeBackup();
   // Never override a current active rule, an intentional archive/deletion, or
   // a source mismatch. Recovery requires an administrator confirmation and
   // the existing guarded Save + cloud readback.
   if(normalizeStored(cloudConfig[CONFIG]).length||typeOptions(cloudConfig).length||
      [DELETED_CONFIG,ARCHIVED_CONFIG,HIDDEN_MANAGER_RULES].some(key=>
       Array.isArray(cloudConfig[key])&&cloudConfig[key].length))return null;
   const saved=JSON.parse(global.localStorage.getItem(RECOVERY_STORAGE)||'null');
   if(saved?.url!==url)return null;
   const snapshot=overtimeRecoverySnapshot(saved.config);
   if(!snapshot)return null;
   const allowed=new Set(activeReportRows(snapshot[CONFIG],snapshot).map(ruleKey));
   const rows=validate(snapshot[CONFIG]).filter(row=>allowed.has(ruleKey(row)));
   const types=typeOptions(snapshot,rows).map(({name,category})=>[name,category]);
   if(!rows.length||!types.length)return null;
   return {rows,types,at:saved.at,source:saved.source,
    roleDefaults:normalizeRoleTypeDefaults(snapshot)};
  }catch(error){return null;}
 }
 async function loadRules(onRetry,policy={}){const d=await rpc('getOvertimeConfig',null,onRetry,policy);if(!d.config||typeof d.config!=='object')throw Error('雲端設定不完整，未使用預設值覆蓋');const rows=validate(normalizeStored(d.config[CONFIG]));rememberOvertimeOptions(d.config,'getOvertimeConfig');return {config:d.config,rows};}
 // Replace ONLY the cloud-owned overtime fields. Shallow Object.assign leaves
 // old archive flags behind when the authoritative cloud no longer has them.
 // Other context settings, such as permissions or local page data, stay intact.
 function syncCloudOvertimeConfig(cloudConfig){
  const current=global.p79OvertimeContext?.config?.();
  if(!current)return null;
  rememberOvertimeOptions(current,'before-cloud-overwrite');
  for(const key of [CONFIG,TYPECONFIG,DELETED_CONFIG,ARCHIVED_CONFIG,ROLE_DEFAULTS_CONFIG,HIDDEN_MANAGER_RULES]){
   if(!Object.prototype.hasOwnProperty.call(cloudConfig,key))delete current[key];
  }
  Object.assign(current,cloudConfig);
  return current;
 }
 // Convert legacy leave-handoff queue items to the worker's actual work date.
 // The original leave date is retained for leave-link verification; this is
 // read-only and never creates a scheduled shift or an overtime report.
 function normalizeLeaveCoverHandoffEntry(data,handoff,entry){
  const key=v=>String(v||'').trim().toUpperCase(),leaveDate=String(entry?.coverDate||entry?.date||'');
  const cover=(data?.leaveCoverAssignments||[]).find(c=>String(c.leaveId)===String(entry?.leaveId||handoff?.id)&&
   key(c.leaveEmpId)===key(entry?.forEmpId)&&(c.workerIds||[]).some(id=>key(id)===key(entry?.empId))&&
   String(c.startDate)<=leaveDate&&String(c.endDate)>=leaveDate);
  if(!cover)throw Error('原請假代班資料未能通過正式雲端核對，保留待申報資料');
  const roster=new Map((data.schedules||[]).map(r=>[key(r.empId),r.schedule||{}]));
  const target=roster.get(key(cover.leaveEmpId))||{};
  const originalShift=[target[leaveDate],target.__meta?.[leaveDate]?.leaveOriginalShift,
   target.__meta?.[leaveDate]?.reportOriginalShift,entry.coverShift]
   .map(v=>String(v||'').trim()).find(v=>['早','中','晚'].includes(v))||'';
  const workerIndex=(cover.workerIds||[]).findIndex(id=>key(id)===key(entry.empId));
  const plan=global.P79LeaveCoverSuggest?.coverWorkday?.(leaveDate,originalShift,cover.mode,workerIndex,entry.periodMode==='same-day'?'same-day':'legacy');
  if(!plan)return {...entry,coverDate:leaveDate};
  if(entry.date!==leaveDate&&entry.date!==plan.workDate)
   throw Error('原請假日期與代班工作日期不符，不能猜測或重複建立加班');
  return {...entry,date:plan.workDate,workDate:plan.workDate, overtimeDate:plan.overtimeDate,
   coverDate:leaveDate,coverShift:originalShift,code:plan.code,periodMode:plan.periodMode||'legacy',preferredType:plan.sameDayCover?'':'平日延時加班'};
 }
 function resolveLeaveCoverReport(data,handoff,entry){
  const key=v=>String(v||'').trim().toUpperCase(),date=entry.date;
  const leaveDate=String(entry.coverDate||date);
  const cover=(data.leaveCoverAssignments||[]).find(c=>String(c.leaveId)===String(handoff.id)&&key(c.leaveEmpId)===key(entry.forEmpId)&&(c.workerIds||[]).some(id=>key(id)===key(entry.empId))&&String(c.startDate)<=leaveDate&&String(c.endDate)>=leaveDate);
  if(!cover)throw Error('此筆請假在原代班日期的安排已取消或更換人員，請重新整理請假管理核對');
  const roster=new Map((data.schedules||[]).map(r=>[key(r.empId),r.schedule||{}])),own=roster.get(key(entry.empId))||{},target=roster.get(key(cover.leaveEmpId))||{};
  const originalShift=[target[leaveDate],target.__meta?.[leaveDate]?.leaveOriginalShift,
   target.__meta?.[leaveDate]?.reportOriginalShift,entry.coverShift]
   .map(v=>String(v||'').trim()).find(v=>['早','中','晚'].includes(v))||'';
  const workerIndex=(cover.workerIds||[]).findIndex(id=>key(id)===key(entry.empId));
  const split=global.P79LeaveCoverSuggest?.coverWorkday?.(leaveDate,originalShift,cover.mode,workerIndex,entry.periodMode==='same-day'?'same-day':'legacy');
  if(split){
   if(split.sameDayCover){
    if(date!==leaveDate||entry.overtimeDate&&entry.overtimeDate!==leaveDate)
     throw Error('兩位代班加班都必須申報於原請假日 '+leaveDate+'，不可帶入隔日');
    // The saved same-day plan stays unchanged. Also expose an actual-shift
    // candidate derived only from the official leave roster, not a stale entry.
    const verifiedShift=[target[leaveDate],target.__meta?.[leaveDate]?.leaveOriginalShift,target.__meta?.[leaveDate]?.reportOriginalShift]
     .map(v=>String(v||'').trim()).find(v=>['早','中','晚'].includes(v))||'';
    const actualCoverCandidate=verifiedShift?global.P79LeaveCoverSuggest?.coverWorkday?.(leaveDate,verifiedShift,cover.mode,workerIndex,'legacy'):null;
    return {code:'',category:'代',sameDayCover:true,periodMode:'same-day',requirePeriodSelection:true,actualCoverCandidate,
     expectedSplitRule:{overtimeStart:split.overtimeStart,overtimeEnd:split.overtimeEnd,declaredHours:4,sameDayCover:true},
     overtimeDate:leaveDate,workDate:leaveDate,
     periodHint:'代班 '+split.overtimeStart+':00–'+split.overtimeEnd+':00（4 小時）'};
   }
   if(date!==split.workDate)throw Error('本筆實際出勤日期應為 '+split.workDate+'（原請假日 '+leaveDate+'）；請重新核對代班預排，尚未正式申報');
   if(entry.overtimeDate&&entry.overtimeDate!==split.overtimeDate)
    throw Error('加班歸屬日應為 '+split.overtimeDate+'，不能依畫面日期自行變更');
   const ownShift=[own[date],own.__meta?.[date]?.reportOriginalShift,own.__meta?.[date]?.overtimeOriginalShift]
    .map(v=>String(v||'').trim()).find(v=>['早','中','晚'].includes(v))||'';
   const expectedSplitRule={normalStart:split.normalStart,normalEnd:split.normalEnd,
    overtimeStart:split.overtimeStart,overtimeEnd:split.overtimeEnd,declaredHours:split.declaredHours};
   if(ownShift!==split.normalShift)return {code:'',requirePeriodSelection:true,
    workdayShiftMismatch:true,actualNormalShift:ownShift,expectedNormalShift:split.normalShift,expectedSplitRule,
    overtimeDate:split.overtimeDate,workDate:split.workDate,
    periodHint:'正常班 '+split.normalStart+'-'+split.normalEnd+'｜加班 '+split.overtimeStart+'-'+split.overtimeEnd+'。原預排與正式班別不符，請核對。'};
   return {code:split.code,requirePeriodSelection:false,expectedSplitRule,overtimeDate:split.overtimeDate,workDate:split.workDate,
    periodHint:'正常班 '+split.normalStart+'-'+split.normalEnd+'｜平日延時加班 '+split.overtimeStart+'-'+split.overtimeEnd+'｜加班歸屬日 '+split.overtimeDate};
  }
  const meta=own.__meta?.[date]||{};

  const shift=map=>{const value=map[date]??map[date.slice(-2)]??map[String(Number(date.slice(-2)))];if(['早','中','晚'].includes(value))return value;const m=map.__meta?.[date]||{};return [m.reportOriginalShift,m.overtimeOriginalShift,m.leaveOriginalShift].find(v=>['早','中','晚'].includes(v));};
  const name=shift(target)||shift(own),ranges={早:['08','16'],中:['16','24'],晚:['24','08']};let times=ranges[name];
  if(times&&cover.mode==='two'){
   const halves={早:[['08','12'],['12','16']],中:[['16','20'],['20','24']],晚:[['24','04'],['04','08']]},ownTimes=ranges[shift(own)];
   if(ownTimes){
    const adjacent=halves[name].filter(t=>hour(t[1])%1440===hour(ownTimes[0])%1440||hour(t[0])%1440===hour(ownTimes[1])%1440);
    if(adjacent.length!==1)return {code:'',requirePeriodSelection:true,periodHint:'請假班為'+name+'班 '+ranges[name].join('-')+'；此員正常班為'+shift(own)+'班 '+ownTimes.join('-')+'，沒有可直接相接的半班，請核對代班安排。'};
    times=adjacent[0];
   }else times=halves[name][cover.workerIds.findIndex(id=>key(id)===key(entry.empId))===1?1:0];
  }
  return {code:'',requirePeriodSelection:true,periodHint:times?'請假班為'+name+'班 '+ranges[name].join('-')+'；本筆代班時段 '+times.join('-')+'，請選擇符合的已設定規則。':''};
 }
 // An employee's actual-shift extension is NOT proof of the original split
 // leave-cover overtime. Check it independently against the cloud roster.
 function overtimeDialogErrorText(message,prefill={},rule=null){
  const text=String(message||'');
  if(text!=='代班工作日期或本人正常班已變更，請重新核對'&&text!=='代班加班時段與原請假班別不符，請重新核對')return text;
  const expected=prefill.expectedSplitRule;
  const original=expected?.overtimeStart!=null&&expected?.overtimeEnd!=null?String(expected.overtimeStart)+'-'+String(expected.overtimeEnd):'';
  const selected=Array.isArray(rule)&&rule[6]!=null&&rule[7]!=null?String(rule[6])+'-'+String(rule[7]):'';
  return '加班時段與代班安排不符。'+(original&&selected?'原代班 '+original+'｜所選 '+selected+'。':'')+'請確認班別及打卡。';
 }
 function chosenMatchesLeaveSplit(rule,expected){
  if(!expected||!Array.isArray(rule))return false;
  const eq=(a,b)=>Number.isFinite(hour(a))&&Number.isFinite(hour(b))&&hour(a)%1440===hour(b)%1440;
  if(expected.sameDayCover)return ['代','延'].includes(rule[0])&&Number(rule[2])===4&&
   eq(rule[6],expected.overtimeStart)&&eq(rule[7],expected.overtimeEnd);
  if(rule[0]!=='延')return false;
  return Number(rule[2])===Number(expected.declaredHours)&&
   eq(rule[4],expected.normalStart)&&eq(rule[5],expected.normalEnd)&&
   eq(rule[6],expected.overtimeStart)&&eq(rule[7],expected.overtimeEnd);
 }
 // A different real extension may belong to an adjacent roster date.
 // Only an exact match to the verified leave-shift candidate moves the
 // date; never search for any convenient punch or modify a saved report.
 // Only the exact verified night/early cover split can use its original
 // leave credit. Unrelated overtime remains independent.
 function matchesActualLeaveCover(prefill,rule,empId,editingOriginal=false){
  const candidate=prefill.actualCoverCandidate;
  return !!(!editingOriginal&&!prefill.editPlannedOnly&&!prefill.savedReport&&!prefill.reportId&&
   prefill.leaveHandoffId&&prefill.sameDayCover&&candidate&&
   String(empId||'').trim().toUpperCase()===String(prefill.empId||'').trim().toUpperCase()&&
   rule?.[0]==='延'&&rule[8]===candidate.position&&
   candidate.overtimeDate===String(prefill.coverDate||prefill.date||'')&&
   chosenMatchesLeaveSplit(rule,candidate)&&
   !chosenMatchesLeaveSplit(rule,prefill.expectedSplitRule));
 }
 function selectedLeaveWorkDate(prefill,rule,empId,editingOriginal=false){
  const base=String(prefill.workDate||prefill.date||'');
  const candidate=prefill.actualCoverCandidate;
  if(editingOriginal||prefill.editPlannedOnly===true||prefill.savedReport||prefill.reportId||
     !prefill.leaveHandoffId||!prefill.sameDayCover||!candidate||
     String(empId||'').trim().toUpperCase()!==String(prefill.empId||'').trim().toUpperCase()||
     !rule||rule[0]!=='延'||chosenMatchesLeaveSplit(rule,prefill.expectedSplitRule)||
     !chosenMatchesLeaveSplit(rule,candidate))return base;
  const day=String(candidate.workDate||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||Math.abs(Date.parse(day+'T00:00:00Z')-Date.parse(base+'T00:00:00Z'))>86400000)return base;
  return day;
 }
 function independentShiftOvertimeIssue(shift,rule){
  const name=String(shift||''),normal={早:['08','16'],中:['16','24'],晚:['24','08']}[name];
  if(!normal)return '正式班表為「'+(name||'未排班')+'」，無法依本人班別申報平日延時加班；請先核對排班。';
  if(!Array.isArray(rule)||rule[0]!=='延'||!['before','after'].includes(rule[8]))
   return '依本人正式班別申報只能選「平日延時加班」，其他類型須另行申報。';
  if(hour(rule[4])%1440!==hour(normal[0])%1440||hour(rule[5])%1440!==hour(normal[1])%1440)
   return '正式班表為「'+name+'」班（'+normal.join('-')+'），目前選擇的正常班時間不一致；請選擇符合本人正式班別的加班時段。';
  return '';
 }
 function dialog(title,content,id='p79OvertimeDialog'){
  const previous=document.getElementById(id);previous?.p79Cleanup?.();previous?.remove();
  const el=document.createElement('dialog');el.id=id;el.className='p79-overtime-dialog';el.style.cssText='box-sizing:border-box;width:min('+(id==='p79OvertimeOptionsDialog'?'1100':'680')+'px,calc(100vw - 32px));max-width:calc(100vw - 32px);max-height:calc(100dvh - 32px);padding:20px;border:1px solid #cbd5e1;border-radius:16px;color:#0f172a;background:white;overflow:auto;text-align:center;';
  el.innerHTML=`<style>
   .p79-overtime-dialog,.p79-overtime-dialog *{box-sizing:border-box!important}
   .p79-overtime-dialog[open]{display:flex;flex-direction:column;gap:10px}
   .p79-overtime-dialog>div,.p79-overtime-dialog>p{min-width:0;max-width:100%;flex-shrink:0}
   .p79-overtime-dialog p,.p79-overtime-dialog h2,.p79-overtime-dialog label,.p79-overtime-dialog th,.p79-overtime-dialog td{text-align:center!important}
   .p79-overtime-dialog input,.p79-overtime-dialog select{min-width:0!important;max-width:100%!important;text-align:center!important}
   .p79-overtime-dialog label{min-width:0}
   #p79OvertimeDialog{width:min(680px,calc(100vw - 32px))!important;padding:14px!important;height:fit-content!important;min-height:0!important;max-height:calc(100dvh - 28px)!important;margin:auto!important;gap:6px!important}
   #p79OvertimeDialog .p79-report-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:8px 0}
   #p79OvertimeDialog .p79-report-grid label{display:flex;flex-direction:column;gap:5px;font-size:14px;font-weight:700}
   #p79OvertimeDialog select,#p79OvertimeDialog input{font-size:14px!important;padding:8px!important}
   #p79OvertimeDialog [data-ot-category="休"],#p79OvertimeDialog #p79OtCode[data-ot-category="休"]{background:#dbeafe!important;color:#1e40af!important}
   #p79OvertimeDialog [data-ot-category="國"],#p79OvertimeDialog #p79OtCode[data-ot-category="國"]{background:#dcfce7!important;color:#166534!important}
   #p79OvertimeDialog [data-ot-category="例"],#p79OvertimeDialog #p79OtCode[data-ot-category="例"]{background:#ede9fe!important;color:#5b21b6!important}
   #p79OvertimeDialog [data-ot-category="代"],#p79OvertimeDialog #p79OtCode[data-ot-category="代"]{background:#cffafe!important;color:#155e75!important}
   #p79OvertimeDialog [data-ot-category="延"],#p79OvertimeDialog #p79OtCode[data-ot-category="延"]{background:#ffe4e6!important;color:#9f1239!important}
   #p79OvertimeDialog [data-ot-special="election"],#p79OvertimeDialog #p79OtCode[data-ot-special="election"]{background:#ffebbf!important;color:#975600!important}
   #p79OvertimeDialog [data-ot-special="typhoon"],#p79OvertimeDialog #p79OtCode[data-ot-special="typhoon"]{background:#e9ddfa!important;color:#7040a0!important}
   #p79OvertimeDialog #p79OtForEmp{background:#fff1f2!important;color:#9f1239!important}
   #p79OvertimeDialog #p79OtEmp{background:#ecfeff!important;color:#155e75!important}
   #p79OvertimeDialog #p79OtDate{background:#f0fdf4!important;color:#166534!important}
   #p79OvertimeDialog #p79OtDate:not([readonly]):not(:disabled){
    cursor:pointer!important;min-height:44px!important
   }
   #p79OvertimeDialog input[type="date"]::-webkit-calendar-picker-indicator{
    cursor:pointer!important;opacity:1!important;min-width:19px;min-height:19px
   }
   .p79-ot-dialog-header{position:relative;display:flex;align-items:center;justify-content:center;min-height:36px;padding:0 90px}
   .p79-ot-dialog-header h2{margin:0;font-size:20px;font-weight:900}
   .p79-ot-dialog-header button{position:absolute;right:0;top:50%;transform:translateY(-50%)}
   .p79-overtime-dialog button{max-width:100%;white-space:normal;text-align:center}
   .p79-ot-new-type-controls,.p79-ot-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px}
   .p79-ot-actions{position:sticky;bottom:0;z-index:4;margin-top:6px;padding:10px 0;background:white}
   #p79OvertimeOptionsDialog .p79-ot-table-wrap{flex:1 1 auto;min-height:120px;max-height:55vh;width:100%;overflow:auto;overscroll-behavior:contain;border:1px solid #e2e8f0;border-radius:8px}
   #p79OvertimeOptionsDialog table{width:100%!important;min-width:1000px!important;max-width:none!important;table-layout:fixed;border-collapse:collapse}
   #p79OvertimeOptionsDialog th{position:sticky;top:0;z-index:2;white-space:normal!important;overflow-wrap:anywhere;vertical-align:middle;padding:8px 4px!important}
   #p79OvertimeOptionsDialog td{padding:6px 4px!important;vertical-align:middle;overflow:hidden}
   #p79OvertimeOptionsDialog [data-ot-category="休"]{--ot-row:#dbeafe;--ot-field:#eff6ff;--ot-ink:#1e40af}
   #p79OvertimeOptionsDialog [data-ot-category="國"]{--ot-row:#dcfce7;--ot-field:#f0fdf4;--ot-ink:#166534}
   #p79OvertimeOptionsDialog [data-ot-category="例"]{--ot-row:#ede9fe;--ot-field:#f5f3ff;--ot-ink:#5b21b6}
   #p79OvertimeOptionsDialog [data-ot-category="代"]{--ot-row:#cffafe;--ot-field:#ecfeff;--ot-ink:#155e75}
   #p79OvertimeOptionsDialog [data-ot-category="延"]{--ot-row:#ffe4e6;--ot-field:#fff1f2;--ot-ink:#9f1239}
   #p79OvertimeOptionsDialog tr[data-ot-category] td{background:var(--ot-row)!important;color:var(--ot-ink)!important}
   #p79OvertimeOptionsDialog tr[data-ot-category] td:first-child{border-left:4px solid var(--ot-ink)}
   #p79OvertimeOptionsDialog tr[data-ot-category] input,#p79OvertimeOptionsDialog tr[data-ot-category] select{background:var(--ot-field)!important;color:var(--ot-ink)!important}
   #p79OvertimeOptionsDialog .p79-ot-color-legend{display:flex;justify-content:center;flex-wrap:wrap;gap:8px}
   #p79OvertimeOptionsDialog .p79-ot-color-legend span{background:var(--ot-row);color:var(--ot-ink);border:1px solid var(--ot-ink);border-radius:20px;padding:4px 12px;font-size:12px;font-weight:700}
   #p79OvertimeOptionsDialog th:first-child{width:6%}
   #p79OvertimeOptionsDialog th:nth-child(2){width:11%}
   #p79OvertimeOptionsDialog th:nth-child(9){width:7%}
   #p79OvertimeOptionsDialog th:nth-child(10){width:13%}
   #p79OvertimeOptionsDialog th:last-child{width:6%}
   #p79OvertimeOptionsDialog td input,#p79OvertimeOptionsDialog td select{width:100%!important;padding:7px 3px!important}
   /* Compact overtime options manager; maximize space for actual period rows. */
   #p79OvertimeOptionsDialog{height:min(90dvh,840px)!important;max-height:calc(100dvh - 20px)!important;padding:10px 14px!important;gap:5px!important}
   #p79OvertimeOptionsDialog .p79-ot-dialog-header{min-height:28px}
   #p79OvertimeOptionsDialog .p79-ot-dialog-header h2{font-size:16px}
   #p79OvertimeOptionsDialog #p79OtStatus{margin:0!important;min-height:17px;font-size:12px;line-height:1.35}
   #p79OvertimeOptionsDialog .p79-ot-type-manager{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:6px 12px;align-items:start;background:#f0f9ff;border:1px solid #dbeafe;border-radius:8px;padding:8px 10px;margin:0;flex-shrink:0}
   #p79OvertimeOptionsDialog .p79-ot-section-title{display:block;font-size:12px;font-weight:700;margin:0;text-align:left}
   #p79OvertimeOptionsDialog .p79-ot-new-type-controls{display:flex;flex-wrap:nowrap;gap:5px;margin-top:6px!important;justify-content:flex-start}
   #p79OvertimeOptionsDialog #p79NewTypeName{flex:1 1 155px;width:0!important;min-width:75px!important;height:32px;padding:5px 6px!important}
   #p79OvertimeOptionsDialog #p79NewTypeCategory{flex:0 1 155px;width:155px!important;min-width:106px!important;height:32px;padding:5px 4px!important}
   #p79OvertimeOptionsDialog #p79AddType{flex:0 0 auto;white-space:nowrap!important;height:32px;padding:5px 10px!important;font-size:12px}
   #p79OvertimeOptionsDialog .p79-ot-type-list-wrap{min-width:0}
   #p79OvertimeOptionsDialog #p79OvertimeTypeList{max-height:72px;min-height:37px;overflow:auto;margin-top:6px;background:#fff;border:1px solid #cbd5e1;border-radius:6px;padding:4px}
   #p79OvertimeOptionsDialog #p79AddedTypeList{display:flex;flex-wrap:wrap;align-content:flex-start;gap:5px}
   #p79OvertimeOptionsDialog #p79AddedTypeList>div[role="listitem"]{min-height:28px!important;padding:2px 5px!important}
   #p79OvertimeOptionsDialog #p79AddedTypeList .p79OtDeleteType{padding:3px 6px!important;font-size:11px}
   #p79OvertimeOptionsDialog #p79AddedTypeMessage{grid-column:1/-1;margin:0!important;text-align:left!important;font-size:11px;line-height:1.35;min-height:0}
   #p79OvertimeOptionsDialog .p79-ot-table-help{margin:0!important;font-size:12px;font-weight:700;text-align:left!important;color:#334155}
   #p79OvertimeOptionsDialog #p79RoleTypeDefaultsPanel{margin:0!important;padding:0!important;border:1px solid #e2e8f0;border-radius:7px;background:#f8fafc;flex-shrink:0}
   #p79OvertimeOptionsDialog .p79-ot-role-heading{text-align:left;font-size:12px;font-weight:700;padding:6px 10px}
   #p79OvertimeOptionsDialog #p79RoleTypeDefaultsPanel{padding-bottom:4px!important}
   #p79OvertimeOptionsDialog #p79RoleTypeDefaultsRows{display:grid;gap:4px;grid-template-columns:repeat(2,minmax(0,1fr));max-height:190px;overflow:auto;margin:5px 10px}
   #p79OvertimeOptionsDialog .p79-ot-table-wrap{flex:1 1 200px!important;min-height:180px!important;max-height:none!important;overflow:auto}
   #p79OvertimeOptionsDialog table{min-width:930px!important}
   #p79OvertimeOptionsDialog th{padding:6px 4px!important;font-size:12px}
   #p79OvertimeOptionsDialog td{padding:3px!important;font-size:12px}
   #p79OvertimeOptionsDialog td input,#p79OvertimeOptionsDialog td select{padding:5px 3px!important;font-size:12px!important}
   #p79OvertimeOptionsDialog .p79-ot-actions{flex-shrink:0;margin:0!important;padding:5px 0!important;gap:5px!important;border-top:1px solid #e2e8f0}
   #p79OvertimeOptionsDialog .p79-ot-actions button{padding:7px 9px!important;font-size:12px;white-space:nowrap!important}
   /* One table for current rules and historical conversion rates. */
   #p79OvertimeOptionsDialog .p79-ot-table-wrap{min-height:250px!important}
   #p79OvertimeOptionsDialog table{min-width:880px!important;table-layout:auto!important}
   #p79OvertimeOptionsDialog table th{position:sticky;top:0;background:#eaf3fa!important;z-index:2;white-space:nowrap!important}
   #p79OvertimeOptionsDialog table td{padding:6px 5px!important;overflow:visible}
   #p79OvertimeOptionsDialog .p79-ot-times{display:flex;gap:4px;align-items:center;white-space:nowrap}
   #p79OvertimeOptionsDialog .p79-ot-times input{width:43px!important;min-width:43px!important;text-align:center!important}
   #p79OvertimeOptionsDialog .p79-ot-status-active{font-size:11px;color:#166534;font-weight:700}
   #p79OvertimeOptionsDialog .p79-ot-historical td{background:#f8fafc!important;color:#475569!important;border-bottom:1px solid #e2e8f0}
   #p79OvertimeOptionsDialog .p79-ot-historical-label{font-weight:700;color:#8b5cf6!important}
   #p79OvertimeOptionsDialog .p79-ot-muted{color:#94a3b8}
   #p79OvertimeOptionsDialog .p79OtDelete{font-size:11px;color:#991b1b;background:#fff1f2;border:1px solid #fecaca;border-radius:5px;padding:5px 6px}

   /* Production overtime type manager, matched to approved editable design. */
   #p79OvertimeOptionsDialog{width:min(1450px,calc(100vw - 22px))!important;max-width:calc(100vw - 22px)!important;height:min(93dvh,990px)!important;padding:14px 18px!important;gap:9px!important}
   #p79OvertimeOptionsDialog .p79-ot-dialog-header h2{font-size:21px!important;color:#0f2950}
   #p79OvertimeOptionsDialog .p79-ot-type-manager{display:flex!important;flex-direction:column;align-items:stretch;background:transparent;border:0;padding:0;gap:8px!important}
   #p79OvertimeOptionsDialog .p79-ot-type-list-wrap{order:-1;text-align:center!important}
   #p79OvertimeOptionsDialog .p79-ot-type-list-wrap>.p79-ot-section-title{display:none!important}
   #p79OvertimeOptionsDialog #p79OvertimeTypeList{max-height:86px!important;min-height:34px!important;border:0;background:transparent;padding:0;overflow:auto;margin:0!important}
   #p79OvertimeOptionsDialog #p79AddedTypeList{justify-content:center;align-items:center;flex-wrap:wrap;gap:8px}
   #p79OvertimeOptionsDialog #p79AddedTypeList>div[role="listitem"]{min-height:33px!important;border-radius:22px!important;padding:3px 7px 3px 12px!important;background:var(--ot-field)!important;color:var(--ot-ink)!important;border:1px solid var(--ot-ink)!important}
   #p79OvertimeOptionsDialog #p79AddedTypeList .p79OtDeleteType{padding:1px 6px!important;font-size:14px!important;border-radius:50%!important;border:0!important;background:transparent!important;color:var(--ot-ink)!important;line-height:1.25}
   #p79OvertimeOptionsDialog .p79-ot-add-type-wrap{background:#eaf6fd;border-radius:12px;padding:12px 16px;text-align:center!important}
   #p79OvertimeOptionsDialog .p79-ot-add-type-wrap .p79-ot-section-title{text-align:center!important;font-size:15px}
   #p79OvertimeOptionsDialog .p79-ot-new-type-controls{justify-content:center!important;flex-wrap:wrap;gap:10px;margin-top:8px!important}
   #p79OvertimeOptionsDialog #p79NewTypeName{flex:0 1 270px;width:270px!important;min-width:180px!important;height:37px!important}
   #p79OvertimeOptionsDialog #p79NewTypeCategory{flex:0 1 175px;width:175px!important;min-width:145px!important;height:37px!important}
   #p79OvertimeOptionsDialog #p79AddType{height:37px!important;padding:6px 17px!important}
   #p79OvertimeOptionsDialog #p79AddedTypeMessage{text-align:center!important;font-size:12px!important;color:#276381;min-height:16px;margin-top:-3px!important}
   #p79OvertimeOptionsDialog #p79RoleTypeDefaultsPanel{display:none!important}
   #p79OvertimeOptionsDialog .p79-ot-table-wrap{flex:1 1 380px!important;min-height:255px!important;overflow:auto;border-radius:9px;border:1px solid #dbe5f3}
   #p79OvertimeOptionsDialog table{min-width:1220px!important;table-layout:fixed!important;width:100%!important}
   #p79OvertimeOptionsDialog th{padding:9px 4px!important;white-space:nowrap!important;font-size:12px!important;background:#e8f1fa!important}
   #p79OvertimeOptionsDialog td{padding:4px!important;overflow:hidden!important}
   #p79OvertimeOptionsDialog td input,#p79OvertimeOptionsDialog td select{width:100%!important;min-width:0!important;height:32px!important;padding:4px 3px!important;border-radius:7px!important;font-size:12px!important}
   #p79OvertimeOptionsDialog th:nth-child(1){width:13%}
   #p79OvertimeOptionsDialog th:nth-child(2){width:10%}
   #p79OvertimeOptionsDialog th:nth-child(3){width:10%}
   #p79OvertimeOptionsDialog th:nth-child(4){width:9%}
   #p79OvertimeOptionsDialog th:nth-child(5),#p79OvertimeOptionsDialog th:nth-child(6),#p79OvertimeOptionsDialog th:nth-child(7),#p79OvertimeOptionsDialog th:nth-child(8){width:7%}
   #p79OvertimeOptionsDialog th:nth-child(9){width:8%}
   #p79OvertimeOptionsDialog th:nth-child(10){width:13%}
   #p79OvertimeOptionsDialog th:nth-child(11){width:7%}
   #p79OvertimeOptionsDialog [data-ot-category="休"]{--ot-row:#e0edff;--ot-field:#f4f8ff;--ot-ink:#1d4d92}
   #p79OvertimeOptionsDialog [data-ot-category="國"]{--ot-row:#d8f8e5;--ot-field:#f1fcf6;--ot-ink:#17653d}
   #p79OvertimeOptionsDialog [data-ot-category="例"]{--ot-row:#f0e9ff;--ot-field:#f8f5ff;--ot-ink:#63379b}
   #p79OvertimeOptionsDialog [data-ot-category="代"]{--ot-row:#d9f6fa;--ot-field:#f0fcfe;--ot-ink:#11677b}
   #p79OvertimeOptionsDialog [data-ot-category="延"]{--ot-row:#ffdee5;--ot-field:#fff2f4;--ot-ink:#9e2746}
   #p79OvertimeOptionsDialog [data-ot-special="election"]{--ot-row:#ffebbf;--ot-field:#fff7e5;--ot-ink:#975600}
   #p79OvertimeOptionsDialog [data-ot-special="typhoon"]{--ot-row:#e9ddfa;--ot-field:#f7f1ff;--ot-ink:#7040a0}
   #p79OvertimeOptionsDialog [role="listitem"][data-ot-special="election"],#p79OvertimeOptionsDialog [role="listitem"][data-ot-special="typhoon"]{background:var(--ot-row)!important;color:var(--ot-ink)!important;border-color:var(--ot-ink)!important}
   #p79OvertimeOptionsDialog .p79OtDelete{color:#1e293b!important;background:#f8fafc!important;border:1px solid #94a3b8!important;padding:4px 6px!important;white-space:nowrap}
   #p79OvertimeOptionsDialog .p79-ot-actions{justify-content:center;flex-wrap:wrap;gap:9px;padding:10px 0!important}
   #p79OvertimeOptionsDialog #p79OtSave{font-weight:700}
   @media(max-width:760px){
    #p79OvertimeOptionsDialog{width:calc(100vw - 16px)!important;max-width:calc(100vw - 16px)!important;padding:8px!important;height:calc(100dvh - 16px)!important}
    #p79OvertimeOptionsDialog .p79-ot-type-manager{grid-template-columns:minmax(0,1fr);gap:5px;padding:7px}
    #p79OvertimeOptionsDialog #p79NewTypeName{flex-basis:110px}
    #p79OvertimeOptionsDialog #p79NewTypeCategory{flex-basis:110px;width:110px!important}
    #p79OvertimeOptionsDialog #p79AddType{padding:4px 7px!important}
    #p79OvertimeOptionsDialog #p79OvertimeTypeList{max-height:45px}
    #p79OvertimeOptionsDialog #p79RoleTypeDefaultsRows{grid-template-columns:minmax(0,1fr)}
    #p79OvertimeOptionsDialog .p79-ot-actions{flex-wrap:wrap;gap:4px!important}
    #p79OvertimeOptionsDialog .p79-ot-actions button{font-size:11px;padding:5px 6px!important}
    #p79OvertimeOptionsDialog .p79-ot-table-wrap{min-height:140px!important}
   }
   @media(max-width:600px){.p79-overtime-dialog{padding:12px!important;width:calc(100vw - 20px)!important;max-width:calc(100vw - 20px)!important;max-height:calc(100dvh - 20px)!important}.p79-ot-dialog-header{padding:0 65px}.p79-ot-dialog-header h2{font-size:17px}.p79-ot-new-type-controls input,.p79-ot-new-type-controls select{width:100%!important}.p79-ot-actions button{padding:8px!important}}
  /* Report form: aligned fields and neutral, readable evidence. */
  #p79OvertimeDialog[open]{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));align-content:start;align-items:start;gap:8px 12px!important;width:min(800px,calc(100vw - 24px))!important;max-width:calc(100vw - 24px)!important;padding:20px!important}
  #p79OvertimeDialog>div,#p79OvertimeDialog>p{grid-column:1/-1}
  #p79OvertimeDialog .p79-ot-dialog-header{min-height:36px;padding:0 85px 8px 0;border-bottom:1px solid #e2e8f0;justify-content:flex-start}
  #p79OvertimeDialog .p79-ot-dialog-header h2{font-size:20px;line-height:1.4}
  #p79OvertimeDialog .p79-report-grid{gap:12px 16px!important;margin:4px 0!important;align-items:start}
  #p79OvertimeDialog .p79-report-grid label{display:flex;flex-direction:column;align-items:stretch;gap:5px!important;font-size:13px!important;line-height:1.4;text-align:left!important;color:#475569}
  #p79OvertimeDialog .p79-report-grid label>input,#p79OvertimeDialog .p79-report-grid label>select{width:100%!important;min-height:38px!important;height:38px!important;padding:7px 10px!important;font-size:14px!important;font-weight:500!important;text-align:left!important;line-height:1.4!important;border:1px solid #cbd5e1!important;border-radius:7px!important;background:#fff!important;color:#0f172a!important}
  #p79OvertimeDialog .p79-report-grid label>input[readonly],#p79OvertimeDialog .p79-report-grid label>select:disabled{background:#f1f5f9!important;color:#475569!important;opacity:1}
  #p79OvertimeDialog .p79-report-grid label>span,#p79OvertimeDialog .p79-report-grid label>small{margin:0!important;font-size:12px!important;line-height:1.4!important;overflow-wrap:anywhere;text-align:left!important}
  #p79OvertimeDialog .p79-report-grid label:has(#p79OtNote){grid-column:1/-1}
  #p79OvertimeDialog .p79-report-grid label:has(#p79OtLeaveDates),#p79OvertimeDialog .p79-report-grid label:has(#p79OtForEmp){background:#f8fafc;border-radius:8px;padding:8px}
  #p79OvertimeDialog>p{margin:0!important;padding:2px 0!important;font-size:13px!important;line-height:1.5!important;text-align:left!important;overflow-wrap:anywhere}
  #p79OvertimeDialog>p:empty{display:none!important}
  #p79OvertimeDialog #p79OtPreview,#p79OvertimeDialog #p79OtCoverPlanPreview,#p79OvertimeDialog #p79OtIndependentNotice,#p79OvertimeDialog .p79-planned-review-evidence{margin:0!important;padding:8px 12px!important;font-size:13px!important;line-height:1.5!important;text-align:left!important;overflow-wrap:anywhere}
  #p79OvertimeDialog #p79OtPreview[data-ot-category]{background:#f1f5f9!important;color:#334155!important;border:1px solid #e2e8f0}
  #p79OvertimeDialog button{font-size:13px!important;line-height:1.4!important;min-height:38px!important;padding:8px 12px!important;border-radius:7px!important}
  #p79OvertimeDialog>button{width:100%!important;margin:0!important}
  #p79OvertimeDialog>#p79OtStage{grid-column:1/-1;order:10;font-weight:700;background:#0369a1!important;color:white!important}
  #p79OvertimeDialog>#p79OtManageOptions,#p79OvertimeDialog>#p79OtReloadOptions{order:11;background:#fff!important;color:#334155!important;border:1px solid #cbd5e1!important}
  #p79OvertimeDialog button:disabled{opacity:.55;cursor:not-allowed}
  @media(max-width:620px){
   #p79OvertimeDialog[open]{padding:12px!important;gap:8px!important;grid-template-columns:minmax(0,1fr)}
   #p79OvertimeDialog .p79-report-grid{grid-template-columns:minmax(0,1fr);gap:9px!important}
   #p79OvertimeDialog .p79-report-grid label>input,#p79OvertimeDialog .p79-report-grid label>select{min-height:40px!important;height:40px!important}
  }
  /* Compact leave-linked formal review is the same authenticated form; only presentation changes. */
  #p79OvertimeDialog[data-compact-leave-review="1"][open]{width:min(460px,calc(100vw - 24px))!important;max-width:calc(100vw - 24px)!important;padding:16px!important;gap:8px!important;max-height:calc(100dvh - 24px)!important}
  #p79OvertimeDialog[data-compact-leave-review="1"] .p79-report-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important;margin:0!important}
  #p79OvertimeDialog[data-compact-leave-review="1"] .p79-report-grid label:has(#p79OtDate),
  #p79OvertimeDialog[data-compact-leave-review="1"] .p79-report-grid label:has(#p79OtEmp),
  #p79OvertimeDialog[data-compact-leave-review="1"] .p79-report-grid label:has(#p79OtRole),
  #p79OvertimeDialog[data-compact-leave-review="1"] .p79-report-grid label:has(#p79OtNote),
  #p79OvertimeDialog[data-compact-leave-review="1"] #p79OtForWrap,
  #p79OvertimeDialog[data-compact-leave-review="1"] #p79OtLeaveDatesWrap,
  #p79OvertimeDialog[data-compact-leave-review="1"] #p79OtRoleTypeHint,
  #p79OvertimeDialog[data-compact-leave-review="1"] #p79OtRosterHint,
  #p79OvertimeDialog[data-compact-leave-review="1"] #p79OtManageOptions,
  #p79OvertimeDialog[data-compact-leave-review="1"] #p79OtReloadOptions,
  #p79OvertimeDialog[data-compact-leave-review="1"] [data-p79-review-generic]{display:none!important}
  #p79OvertimeDialog[data-compact-leave-review="1"] .p79-compact-review-summary{border:1px solid #dbe4ee;border-radius:8px;background:var(--card,#fff);padding:9px 11px;display:grid;gap:4px;font-size:13px;line-height:1.5}
  #p79OvertimeDialog[data-compact-leave-review="1"] .p79-compact-review-summary strong{font-size:15px}
  #p79OvertimeDialog[data-compact-leave-review="1"] .p79-compact-review-punch{color:#166534;background:#dcfce7;border-radius:5px;padding:4px 7px;font-weight:700;font-variant-numeric:tabular-nums}
  #p79OvertimeDialog[data-compact-leave-review="1"] .p79-ot-dialog-header h2{font-size:18px}
  @media(max-width:400px){#p79OvertimeDialog[data-compact-leave-review="1"] .p79-report-grid{grid-template-columns:minmax(0,1fr)!important}}
  </style><div class="p79-ot-dialog-header"><h2>`+esc(title)+'</h2><button type="button" id="p79OtClose">✕ 關閉</button></div>'+content;
  // A manual preplan launched from the planned-review dialog must remain in
  // that dialog and must never navigate to the homepage or touch login state.
  // Use the SAME authenticated report form; only its DOM host changes.
  const planned=document.getElementById('p79OvertimePlannedDialog');
  const host=id==='p79OvertimeDialog'&&planned?.open?planned:document.body;
  host.appendChild(el);el.querySelector('#p79OtClose').onclick=()=>el.close();el.showModal();return el;
 }
 // Closing a verified report must not wait for optional navigation, notifications,
 // or a slow table refresh. Closing the exact instance also preserves any
 // underlying planned-review dialog and does not change cloud report data.
 function closeConfirmedReportDialog(el){
  if(!el)return;
  try{if(el.open)el.close();}catch(error){console.warn('已確認申報，關閉視窗時發生問題',error);}
  try{el.p79Cleanup?.();}catch(error){console.warn('加班視窗清理未完成',error);}
  try{el.remove?.();}catch(error){console.warn('加班視窗移除未完成',error);}
 }
 // A lost network acknowledgment is NOT a verified save. Keep the form and
 // original report ID available for a safe cloud reread/retry, not a duplicate.
 function awaitOvertimeSaveConfirmation(task,timeoutMs=90000){
  let timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>
   reject(Error('雲端儲存回覆超過等候時間，結果尚未確認；已保留原申報 ID。請到加班明細核對後再重試，不要新增重複申報。')),timeoutMs);});
  return Promise.race([Promise.resolve(task),deadline]).finally(()=>clearTimeout(timer));
 }
 const inputStyle='box-sizing:border-box;width:100%;min-width:0;max-width:100%;text-align:center;padding:7px;border:1px solid #cbd5e1;border-radius:5px;font-size:13px;background:white;color:#0f172a';
 // Presentation only: special-day code/name wins over the accounting category.
 function specialColorKind(code,name=''){
  const c=String(code||'').trim(),n=String(name||'').trim();
  return /^選/.test(c)?'election':/^颱/.test(c)?'typhoon':/選舉|投票/.test(n)?'election':/颱風|颱假/.test(n)?'typhoon':'';
 }
 // A new editable row is only a local draft until the existing guarded Save.
 function inlinePeriodDraft(choices){
  const chosen=choices.find(x=>x.category==='國'&&/^(固定|國定)假日加班$/.test(x.name))||choices[0];
  if(!chosen)return null;
  return [chosen.category,'','','','','','','',chosen.category==='延'?'after':'full',chosen.name];
 }
 function editorRow(row){
  const v=[...row.slice(0,9),ruleType(row)].map(x=>String(x??''));
  const field=(i,label,number=false)=>'<input data-col="'+i+'" aria-label="'+esc(label)+'" value="'+esc(v[i])+'" '+(number?'type="number" min="0" step="0.01"':'type="text"')+'>';
  const category='<select data-col="0" aria-label="加班假別">'+types.filter(t=>t!=='代'||v[0]==='代').map(t=>'<option value="'+t+'" '+(t===v[0]?'selected':'')+'>'+esc(typeLabel[t])+'</option>').join('')+'</select>';
  const position='<select data-col="8" aria-label="加班位置">'+[['full','全段'],['after','班後'],['before','班前']].map(([value,label])=>'<option value="'+value+'" '+(v[8]===value?'selected':'')+'>'+label+'</option>').join('')+'</select>';
  return '<tr data-ot-active="true" data-ot-key="'+esc(ruleKey(row))+'" data-ot-legacy-builtin="'+(row.length===9?'1':'0')+'" data-ot-original-category="'+esc(row[0])+'" data-ot-category="'+esc(v[0])+'" data-ot-special="'+specialColorKind(v[1],v[9])+'">'+
   '<td>'+category+'</td><td>'+field(1,'出勤時段')+'</td><td>'+field(2,'實際加班時數',true)+'</td><td>'+field(3,'換算時數',true)+'</td>'+
   '<td>'+field(4,'正常起')+'</td><td>'+field(5,'正常迄')+'</td><td>'+field(6,'加班起')+'</td><td>'+field(7,'加班迄')+'</td>'+
   '<td>'+position+'</td><td>'+field(9,'加班類型名稱')+'</td>'+
   '<td><button type="button" class="p79OtDelete" aria-label="刪除時段 '+esc(v[1])+'">刪除</button></td></tr>';
 }
 function ruleGuide(rows){
  const saved=validate(rows);
  const lines=saved.map(row=>{
   const r=report(row),normal=r.normalStart&&r.normalEnd?r.normalStart+'–'+r.normalEnd:'無正常班段';
   return '<tr><td>'+esc(r.typeName)+'</td><td>'+esc(normal)+'</td><td>'+esc(r.overtimeStart+'–'+r.overtimeEnd)+'</td><td>'+esc(r.declaredHours)+' 小時</td><td>'+esc(r.convertedHours===null?'未設定':r.convertedHours+' 小時')+'</td></tr>';
  }).join('');
  return '<p>加班類型、出勤時段、實際與換算時數，均以本管理表儲存到雲端的設定為準。刪除的類型或時段不供新增、推薦或重新申報；缺少設定時顯示待設定，不自動補回。</p>'+
   '<p>正常班與加班分開計算。晚班請假分由兩人支援時：中班出勤 16:00–翌日04:00，其中 16:00–24:00 為正常班、24:00–04:00 為加班；早班出勤翌日04:00–16:00，其中 08:00–16:00 為正常班、04:00–08:00 為加班。兩段加班歸屬原晚班請假日，實際出勤及打卡日期各自保留；只有管理表存在符合時段時才提供申報。</p>'+
   '<p>平日延時加班代碼可直接填加班時段（例如延20-24、延04-08）；既有完整出勤代碼（例如延20-08、延04-16）仍可使用。正常班、加班及班前／班後以各獨立欄位核對，不改動舊申報。</p>'+
   '<p>預排可先申報已設定時數，實際出勤須待正式打卡核對。代班安排只記錄支援關係，不會自行產生「代」加班。舊正式申報保留原始資料供核對，刪除選項不會刪除既有工時。</p>'+
   '<p>以下依目前表格內容顯示；編輯後須按「儲存加班類型與出勤時段」才生效。</p><table style="width:100%;border-collapse:collapse"><thead><tr><th>加班類型</th><th>正常班</th><th>加班時段</th><th>實際時數</th><th>換算時數</th></tr></thead><tbody>'+lines+'</tbody></table>';
 }
 async function openRules(){
  if(!global.p79OvertimeContext?.canEditRules?.()&&!global.p79OvertimeContext?.canReport?.())return alert('沒有管理加班選項的權限');
  const el=dialog('加班選項管理','<p id="p79OtStatus">正在讀取已儲存的選項…</p>','p79OvertimeOptionsDialog');
  try{
   const cached=global.p79OvertimeContext?.config?.();
   rememberOvertimeOptions(cached,'existing-browser-settings');
   let removedBuiltinNames=deletedBuiltins(cached||{});
   let rows=cached&&Object.prototype.hasOwnProperty.call(cached,CONFIG)?managerVisibleRules(normalizeStored(cached[CONFIG]),cached):[];
   let allCloudRows=reportRules();
   let loadedRows='',loadedVisibleRows='',customTypes=typeOptions(cached||{},allCloudRows).map(t=>[t.name,t.category]),loadedTypes='',loadedTypeDraft='',loadedDeleted='',loadedArchived='',loadedHidden='',cloudReady=false,reading=false,saving=false;
   let roleTypeDefaults=normalizeRoleTypeDefaults(cached||{}),loadedRoleDefaults='',rowDeletionConfirmed=false;
   el.insertAdjacentHTML('beforeend','<p class="p79-ot-table-help">加班出勤時段與換算表 <span id="p79OtRuleCount" style="font-size:11px;font-weight:400;color:#64748b">（雲端時段均可編輯與刪除；修改後按儲存）</span></p><div class="p79-ot-table-wrap"><table style="width:100%;border-collapse:collapse"><thead><tr>'+['假別','出勤時段','實際加班時數','換算時數','正常起','正常迄','加班起','加班迄','位置','加班類型名稱','操作'].map(t=>'<th style="padding:8px;white-space:nowrap;background:#e0f2fe">'+t+'</th>').join('')+'</tr></thead><tbody id="p79OtRuleRows">'+rows.map(row=>editorRow(row,[...removedBuiltinNames])).join('')+'</tbody></table></div><div class="p79-ot-actions"><button id="p79OtAdd" type="button">＋新增出勤時段</button><button id="p79OtExport" type="button">匯出加班設定</button><button id="p79OtImport" type="button">匯入加班設定</button><input id="p79OtImportFile" type="file" accept=".xlsx,.xls" hidden><button id="p79OtReload" type="button">重新讀取雲端</button><button id="p79OtSave" type="button" style="background:#0369a1;color:white;padding:8px 18px;border-radius:8px">儲存加班類型與出勤時段</button></div>');
   el.querySelector('#p79OtStatus').insertAdjacentHTML('afterend',
    '<div class="p79-ot-type-manager">'+
     '<div class="p79-ot-add-type-wrap"><span class="p79-ot-section-title">新增加班類型</span>'+
      '<div class="p79-ot-new-type-controls">'+
       '<input id="p79NewTypeName" aria-label="新加班類型名稱" placeholder="例如：吊櫃作業休息日" maxlength="40" style="'+inputStyle+'">'+
       '<select id="p79NewTypeCategory" aria-label="新類型的工時計算方式" title="計算分類不代表已存在的加班類型" style="'+inputStyle+'">'+types.filter(c=>c!=='代').map(c=>'<option value="'+c+'">'+esc(typeLabel[c])+'</option>').join('')+'</select>'+
       '<button type="button" id="p79AddType" style="background:#0369a1;color:#fff;border-radius:6px;font-weight:700">＋新增加班類型</button>'+
      '</div></div>'+
     '<div class="p79-ot-type-list-wrap"><span class="p79-ot-section-title">現有加班類型（可刪除）</span>'+
      '<div id="p79OvertimeTypeList" role="list" aria-label="加班類型清單"><div id="p79AddedTypeList"></div></div></div>'+
     '<p id="p79AddedTypeMessage" role="status" aria-live="polite">輸入自訂名稱並選擇實際適用的假別，儲存後才會變更雲端。</p>'+
    '</div>');
   // Show all cloud periods as real editable rows. Preserve raw legacy
   // builtin identity so a label does not create a duplicate new rule.
   el.querySelector('.p79-ot-table-help').insertAdjacentHTML('beforebegin','<details style="margin:12px 0;padding:12px;border:1px solid #bfdbfe;border-radius:8px"><summary style="cursor:pointer;font-weight:700">加班規則說明（依本表設定）</summary><div id="p79OtRuleGuide"></div></details>');
   // Keep diagnostics visible even when the browser has NO eligible backup:
   // hiding the button made a missing recovery source look like a broken UI.
   el.querySelector('#p79OtReload').insertAdjacentHTML('afterend',
    '<button id="p79OtRecoverLocal" type="button" style="background:#fff7ed;border:1px solid #fb923c;color:#9a3412;padding:8px;border-radius:8px">檢查／找回舊加班設定</button>');
   const recoverButton=el.querySelector('#p79OtRecoverLocal');
   let recoveryDraft=null;
   const body=el.querySelector('#p79OtRuleRows');
   const readEditorRow=tr=>{
    const row=Array.from({length:10},(_,i)=>tr.querySelector('[data-col="'+i+'"]')?.value??'');
    if(tr.dataset.otLegacyBuiltin==='1'&&row[0]===tr.dataset.otOriginalCategory&&row[9]===typeLabel[row[0]])row.pop();
    return row;
   };
   const getRows=()=>[...body.querySelectorAll('tr[data-ot-active="true"]')].map(readEditorRow);
   const refreshRuleCount=()=>{
    try{el.querySelector('#p79OtRuleGuide').innerHTML=ruleGuide(getRows());}catch(error){el.querySelector('#p79OtRuleGuide').textContent='表格內容待修正：'+error.message;}
    const count=body.querySelectorAll('tr[data-ot-active="true"]').length;
    el.querySelector('#p79OtRuleCount').textContent='目前表格 '+count+' 筆｜以最上方雲端讀回確認筆數為準，修改後按儲存';
   };
   body.addEventListener('input',refreshRuleCount);body.addEventListener('change',refreshRuleCount);
   const renderAddedTypeList=()=>{
    const list=el.querySelector('#p79AddedTypeList');if(!list)return;
    list.replaceChildren();
    if(!customTypes.length){
     const empty=document.createElement('div');empty.textContent='目前沒有啟用的加班類型';
     empty.style.cssText='padding:14px;text-align:center;color:#64748b';list.append(empty);return;
    }
    customTypes.forEach(([name,category],index)=>{
     const item=document.createElement('div');item.setAttribute('role','listitem');item.dataset.otCategory=category;item.dataset.otSpecial=specialColorKind('',name);
     item.style.cssText='display:inline-flex;align-items:center;justify-content:space-between;gap:5px;padding:2px 5px;border:1px solid #dbe4ee;border-radius:5px;background:#fff;min-height:28px;font-size:12px';
     const label=document.createElement('span');label.textContent=name;
     const button=document.createElement('button');button.type='button';button.className='p79OtDeleteType';
     button.textContent='×';button.setAttribute('aria-label','刪除加班類型 '+name);
     button.title='確認後直接儲存雲端，不提供恢復';
     button.style.cssText='padding:4px 9px;border:1px solid #fecaca;border-radius:6px;color:#b91c1c;background:#fff1f2;font-size:12px;font-weight:700';
     button.disabled=!cloudReady||reading||saving||!global.p79OvertimeContext?.canEditRules?.();
     button.onclick=()=>{
      if(!cloudReady||reading||saving||!global.p79OvertimeContext?.canEditRules?.()||customTypes[index]?.[0]!==name)return;
      const matching=[...body.querySelectorAll('tr[data-ot-active="true"]')].filter(tr=>
       ruleType(readEditorRow(tr))===canonicalType(name));
      if(!global.confirm('確定刪除加班類型「'+name+'」？'+
       (matching.length?'\\n同時停止提供 '+matching.length+' 個出勤時段。':'')+
       '\\n確認後直接同步雲端，不提供恢復；歷史加班紀錄保留。'))return;
      customTypes.splice(index,1);matching.forEach(tr=>tr.remove());
      renderAddedTypeList();renderRoleTypeDefaults();
      el.querySelector('#p79AddedTypeMessage').textContent='已移除「'+name+'」及其時段；請按最下方「儲存加班類型與出勤時段」。';
      refreshRuleCount();
     };
     item.append(label,button);list.append(item);
    });
   };
   renderAddedTypeList();
   el.querySelector('#p79AddType').onclick=()=>{
    if(!cloudReady||reading||saving||!global.p79OvertimeContext?.canEditRules?.())return;
    const name=canonicalType(el.querySelector('#p79NewTypeName').value.trim()),category=el.querySelector('#p79NewTypeCategory').value;
    if(!name){el.querySelector('#p79OtStatus').textContent='請輸入加班類型名稱';return;}
     if(name===typeLabel.代){el.querySelector('#p79OtStatus').textContent='「休假代班加班」已從新增選項移除';return;}
    if(category==='代'||!types.includes(category)){el.querySelector('#p79OtStatus').textContent='請選擇新類型使用的工時計算方式';return;}
    if(typeOptions({[TYPECONFIG]:customTypes}).some(t=>t.name===name)){
     el.querySelector('#p79OtStatus').textContent='此加班類型已存在';return;
    }
    const standard=types.find(code=>typeLabel[code]===name);
    if(standard&&standard!==category){
     el.querySelector('#p79OtStatus').textContent='此名稱應選擇「'+typeLabel[standard]+'」作為適用假別';return;
    }
    customTypes.push([name,category]);el.querySelector('#p79NewTypeName').value='';
    renderAddedTypeList();renderRoleTypeDefaults();
    el.querySelector('#p79AddedTypeMessage').textContent='已新增「'+name+'」；請按最下方儲存後才會寫入雲端。';
   };
   el.querySelector('#p79AddedTypeMessage').parentElement.insertAdjacentHTML('afterend',
    '<section id="p79RoleTypeDefaultsPanel">'+
     '<div class="p79-ot-role-heading">職稱預設加班類型 <span style="color:#64748b;font-weight:400">（直接顯示）</span></div>'+
     '<p style="font-size:11px;color:#64748b;margin:4px 10px">依職稱建議加班類型；仍以正式班表與考勤為準，不會自動增加時數。</p>'+
     '<div id="p79RoleTypeDefaultsRows"></div>'+
    '</section>');
   function renderRoleTypeDefaults(){
    const panel=el.querySelector('#p79RoleTypeDefaultsRows');if(!panel)return;
    panel.replaceChildren();
    const employeeRoles=(global.p79OvertimeContext?.employees?.()||[]).map(reportEmployeeRole);
    const titles=[...new Set([...employeeRoles,...roleTypeDefaults.map(pair=>pair[0])].filter(Boolean))]
     .sort((a,b)=>a.localeCompare(b,'zh-Hant',{numeric:true}));
    if(!titles.length){panel.textContent='尚無職稱資料，請先確認人資資料已載入。';return;}
    const activeNames=typeOptions({
     [TYPECONFIG]:customTypes,[DELETED_CONFIG]:[...removedBuiltinNames]
    },getRows()).map(row=>row.name);
    const enabled=['平日延時加班','休息日加班'].filter(name=>activeNames.includes(name));
    for(const title of titles){
     const line=document.createElement('div');
     line.style.cssText='display:grid;grid-template-columns:minmax(90px,1fr) minmax(150px,1fr);align-items:center;gap:8px';
     const name=document.createElement('span');name.textContent=title;name.style.cssText='font-size:13px;font-weight:700';
     const pick=document.createElement('select');pick.style.cssText=inputStyle+';width:100%';
     pick.setAttribute('aria-label',title+'的預設加班類型');
     const current=roleTypeDefaults.find(pair=>pair[0]===title)?.[1]||'';
     const choices=[['','依班表判斷'],...enabled.map(type=>[type,type])];
     if(current&&!enabled.includes(current))choices.push([current,current+'（已停用，暫不帶入）']);
     for(const [value,label] of choices){
      const option=document.createElement('option');option.value=value;option.textContent=label;pick.append(option);
     }
     pick.value=current;
     pick.disabled=!cloudReady||reading||!global.p79OvertimeContext?.canEditRules?.();
     pick.onchange=()=>{
      if(!cloudReady||reading||!global.p79OvertimeContext?.canEditRules?.())return;
      roleTypeDefaults=roleTypeDefaults.filter(pair=>pair[0]!==title);
      if(pick.value)roleTypeDefaults.push([title,pick.value]);
      roleTypeDefaults.sort((a,b)=>a[0].localeCompare(b[0],'zh-Hant',{numeric:true}));
      el.querySelector('#p79OtStatus').textContent='已暫存「'+title+'」職稱的加班建議，請按最下方儲存。';
     };
     line.append(name,pick);panel.append(line);
    }
   }
   renderRoleTypeDefaults();
   // Row type and accounting category are fixed; no dropdown selection required.
   const updateSpecialColor=tr=>{if(tr)tr.dataset.otSpecial=specialColorKind(tr.querySelector('[data-col="1"]')?.value,tr.querySelector('[data-col="9"]')?.value);};
   body.addEventListener('input',e=>{if(e.target.matches('[data-col="1"],[data-col="9"]'))updateSpecialColor(e.target.closest('tr'));});
   body.addEventListener('change',e=>{
     if(!e.target.matches('select[data-col="0"]'))return;
     const tr=e.target.closest('tr'),previous=tr.dataset.otCategory,next=e.target.value;
     tr.dataset.otCategory=next;
     const name=tr.querySelector('[data-col="9"]');
     if(name&&tr.dataset.otNew==='1'){
      const matching=customTypes.filter(pair=>pair[1]===next);
      name.value=(matching.find(pair=>pair[0]===typeLabel[next])||matching[0])?.[0]||'';
     }else if(name&&(!name.value.trim()||canonicalType(name.value)===typeLabel[previous]))name.value=typeLabel[next];
     updateSpecialColor(tr);
     if(previous!==next){
      if(next==='延'){
       tr.querySelector('[data-col="4"]').value='08';tr.querySelector('[data-col="5"]').value='16';
       tr.querySelector('[data-col="8"]').value='after';
      }else{
       tr.querySelector('[data-col="4"]').value='';tr.querySelector('[data-col="5"]').value='';
       tr.querySelector('[data-col="8"]').value='full';
      }
     }
    });
    body.addEventListener('click',e=>{
     if(!cloudReady||!global.p79OvertimeContext?.canEditRules?.())return;
     const button=e.target.closest('.p79OtDelete');if(!button)return;
     const tr=button.closest('tr'),period=tr.querySelector('[data-col="1"]')?.value||'';
     if(tr.dataset.otNew==='1'){tr.remove();refreshRuleCount();el.querySelector('#p79OtStatus').textContent='已移除未儲存的新列，雲端設定未變更。';return;}
     if(!global.confirm('確定刪除加班時段「'+period+'」？按下方儲存後將停止新申報使用，過去正式申報紀錄不受影響。'))return;
     tr.remove();rowDeletionConfirmed=true;refreshRuleCount();
     el.querySelector('#p79OtStatus').textContent='已移除時段「'+period+'」，請按最下方儲存以同步雲端。';
    });
   el.querySelector('#p79OtStatus').textContent=rows.length?'已顯示本機保存的選項（尚未核對雲端），正在確認…':'選項視窗已開啟，正在確認雲端資料…';
   el.querySelector('#p79OtAdd').onclick=()=>{
    if(!cloudReady||reading||saving||!global.p79OvertimeContext?.canEditRules?.())return;
    const choices=typeOptions({[TYPECONFIG]:customTypes,[DELETED_CONFIG]:[...removedBuiltinNames]});
    const row=inlinePeriodDraft(choices);
    if(!row){
     el.querySelector('#p79OtStatus').textContent='請先在上方新增至少一種加班類型，再建立出勤時段。';
     el.querySelector('#p79NewTypeName').focus();return;
    }
    if(getRows().length>=150){el.querySelector('#p79OtStatus').textContent='換算表最多150筆，未新增空白列。';return;}
    body.insertAdjacentHTML('afterbegin',editorRow(row));
    const tr=body.firstElementChild;tr.dataset.otNew='1';
    refreshRuleCount();
    el.querySelector('#p79OtStatus').textContent='已新增空白列（尚未儲存），請直接在表格輸入時段、時數及換算值，完成後按下方儲存。';
    tr.scrollIntoView?.({block:'nearest'});tr.querySelector('[data-col="1"]')?.focus();
   };
   el.querySelector('#p79OtExport').onclick=async()=>{try{
    const x=await ensureExcel(),wb=x.utils.book_new();x.utils.book_append_sheet(wb,x.utils.aoa_to_sheet(excelRows(getRows())),'加班選項');x.writeFile(wb,'加班換算表.xlsx');
   }catch(error){el.querySelector('#p79OtStatus').textContent='❌ '+error.message}};
   el.querySelector('#p79OtImport').onclick=()=>{if(cloudReady)el.querySelector('#p79OtImportFile').click()};
   el.querySelector('#p79OtImportFile').onchange=async event=>{try{
    if(!cloudReady)throw Error('請先確認雲端資料');const file=event.target.files?.[0];if(!file)return;
    const x=await ensureExcel(),wb=x.read(await file.arrayBuffer(),{type:'array'}),sheet=wb.Sheets['加班選項']||wb.Sheets[wb.SheetNames[0]];
    const imported=parseExcelRows(x.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false}));
    if(!imported.length)throw Error('試算表沒有加班選項，未覆蓋原表');
    rows=validate(imported);
     customTypes=[...new Map([...customTypes,...rows.map(row=>[ruleType(row),row[0]])].map(pair=>[pair[0],pair])).values()];
     renderAddedTypeList();body.innerHTML=rows.map(row=>editorRow(row)).join('');refreshRuleCount();renderRoleTypeDefaults();
    el.querySelector('#p79OtStatus').textContent='已匯入'+rows.length+'筆，請核對後按儲存。';
   }catch(error){el.querySelector('#p79OtStatus').textContent='❌ '+error.message}finally{event.target.value=''}};
   el.querySelector('#p79OtSave').onclick=async()=>{
    const b=el.querySelector('#p79OtSave');if(b.disabled||!cloudReady||saving)return;
    saving=true;setReady(false);
    try{
     for(const tr of body.querySelectorAll('tr[data-ot-new="1"]')){
      const row=readEditorRow(tr);
      if(!customTypes.some(pair=>canonicalType(pair[0])===canonicalType(ruleType(row))&&pair[1]===row[0]))
       throw Error('新列 '+(row[1]||'（未填出勤時段）')+' 的加班類型尚未啟用，請填寫上方已設定的類型名稱及對應假別。');
     }
     const draft=validate(getRows());
     // Old cloud rows may have both named/builtin identities for one visible
     // type/code. Preserve them until the admin chooses which one to keep;
     // never newly activate both in official filing by accident.
     const visiblePeriods=new Set();
     for(const row of draft){
      const key=canonicalType(ruleType(row))+'|'+row[1];
      if(visiblePeriods.has(key))throw Error('加班類型「'+ruleType(row)+'」的出勤時段「'+row[1]+'」重複；請核對實際與換算時數，刪除多餘的一列再儲存。');
      visiblePeriods.add(key);
     }
     const fresh=await loadRules();
     if(!draft.length&&!customTypes.length&&fresh.rows.length&&
        loadedVisibleRows==='[]'&&loadedTypes==='[]'&&!rowDeletionConfirmed)
      throw Error('雲端仍保留舊換算時段，不能以空白設定覆蓋。請直接核對表格中的「歷史保留」列。');
     const enabledNames=new Set(customTypes.map(pair=>canonicalType(pair[0])));
     const deleted=types.map(code=>typeLabel[code]).filter(name=>!enabledNames.has(name));
     const rolesDraft=normalizeRoleTypeDefaults({[ROLE_DEFAULTS_CONFIG]:roleTypeDefaults});
     // Never overwrite newer changes from another administrator.
     if(JSON.stringify(fresh.rows)!==loadedRows)throw Error('加班時段已由其他人修改，請重新載入核對');
     if(JSON.stringify(fresh.config[TYPECONFIG]||[])!==loadedTypes)throw Error('加班類型已由其他人修改，請重新載入核對');
     if(JSON.stringify([...deletedBuiltins(fresh.config)])!==loadedDeleted)throw Error('加班類型刪除狀態已變更，請重新載入核對');
     if(JSON.stringify(fresh.config[ARCHIVED_CONFIG]||[])!==loadedArchived)throw Error('歷史加班規則已由其他人修改，請重新載入核對');
     if(JSON.stringify(fresh.config[HIDDEN_MANAGER_RULES]||[])!==loadedHidden)throw Error('可刪除時段清單已由其他管理員變更，請重新讀取雲端');
     if(JSON.stringify(normalizeRoleTypeDefaults(fresh.config))!==loadedRoleDefaults)
      throw Error('職稱預設加班類型已由其他管理員變更，請重新讀取雲端核對');
     // Keep original cloud conversion rules for historical report validation;
     // withdrawn categories and periods are archived, never new filing choices.
     const draftKeys=new Set(draft.map(ruleKey));
     const archived=fresh.rows.filter(row=>!draftKeys.has(ruleKey(row)));
     const archiveKeys=[...new Set(archived.map(ruleKey))];
     const hiddenManagerKeys=savedManagerHiddenKeys(fresh.config[HIDDEN_MANAGER_RULES],archiveKeys,draftKeys);
     const nextRows=validate([...draft,...archived]);
     const config={...fresh.config,[CONFIG]:nextRows,[TYPECONFIG]:customTypes,[DELETED_CONFIG]:deleted,
      [ARCHIVED_CONFIG]:archiveKeys,[ROLE_DEFAULTS_CONFIG]:rolesDraft,[HIDDEN_MANAGER_RULES]:hiddenManagerKeys};
     if(new TextEncoder().encode(JSON.stringify(config)).length>8800)
      throw Error('雲端設定已達安全容量上限，尚未變更；請先保留原設定並聯絡管理員');
     if(!Object.prototype.hasOwnProperty.call(fresh.config,CONFIG)||
        !Object.prototype.hasOwnProperty.call(fresh.config,TYPECONFIG)||
        !Object.prototype.hasOwnProperty.call(fresh.config,DELETED_CONFIG)||
        JSON.stringify(fresh.rows)!==JSON.stringify(nextRows)||
        JSON.stringify(fresh.config[TYPECONFIG]||[])!==JSON.stringify(customTypes)||
        JSON.stringify([...deletedBuiltins(fresh.config)])!==JSON.stringify(deleted)||
        JSON.stringify(fresh.config[ARCHIVED_CONFIG]||[])!==JSON.stringify(archiveKeys)||
        JSON.stringify(fresh.config[HIDDEN_MANAGER_RULES]||[])!==JSON.stringify(hiddenManagerKeys)||
        JSON.stringify(normalizeRoleTypeDefaults(fresh.config))!==JSON.stringify(rolesDraft))
      await saveOvertimeConfig(config,fresh.config);
     const check=await loadRules();
     if(JSON.stringify(check.rows)!==JSON.stringify(nextRows)||
        JSON.stringify(check.config[TYPECONFIG]||[])!==JSON.stringify(customTypes)||
        JSON.stringify([...deletedBuiltins(check.config)])!==JSON.stringify(deleted)||
        JSON.stringify(check.config[ARCHIVED_CONFIG]||[])!==JSON.stringify(archiveKeys)||
        JSON.stringify(check.config[HIDDEN_MANAGER_RULES]||[])!==JSON.stringify(hiddenManagerKeys)||
        JSON.stringify(normalizeRoleTypeDefaults(check.config))!==JSON.stringify(rolesDraft))
      throw Error('加班選項及職稱對應雲端讀回不一致，請保留畫面供核對');
     const visibleCheck=managerVisibleRules(check.rows,check.config);
     const activeCheck=activeReportRows(check.rows,check.config);
     const activeKeysCheck=new Set(activeCheck.map(ruleKey));
     if(JSON.stringify(visibleCheck)!==JSON.stringify(draft)||
        draft.some(row=>enabledNames.has(ruleType(row))&&!activeKeysCheck.has(ruleKey(row))))
      throw Error('雲端雖保留資料，但有本次儲存時段仍未顯示或未開放申報；未確認成功，請保留設定核對。');
     loadedRows=JSON.stringify(check.rows);
     loadedTypes=JSON.stringify(check.config[TYPECONFIG]||[]);
     loadedTypeDraft=JSON.stringify(customTypes);
     loadedDeleted=JSON.stringify([...deletedBuiltins(check.config)]);
     loadedArchived=JSON.stringify(check.config[ARCHIVED_CONFIG]||[]);
     loadedHidden=JSON.stringify(check.config[HIDDEN_MANAGER_RULES]||[]);
     removedBuiltinNames=new Set(deleted);
     roleTypeDefaults=normalizeRoleTypeDefaults(check.config);
     loadedRoleDefaults=JSON.stringify(roleTypeDefaults);
     loadedVisibleRows=JSON.stringify(draft);
     allCloudRows=check.rows;
     const current=global.p79OvertimeContext?.config?.();if(current)Object.assign(current,check.config);
     try{global.p79OvertimeContext?.persistConfig?.();}catch(error){console.warn('雲端已保存，本機快取更新失敗',error);}
     global.dispatchEvent?.(new CustomEvent('p79-overtime-options-saved'));
     rows=managerVisibleRules(check.rows,check.config);
     body.innerHTML=rows.map(row=>editorRow(row)).join('');
     rowDeletionConfirmed=false;refreshRuleCount();renderAddedTypeList();renderRoleTypeDefaults();
     const activeCount=activeReportRows(check.rows,check.config).length;
     el.querySelector('#p79OtStatus').textContent='✅ 已寫入並重新讀取雲端 '+rows.length+' 筆加班時段｜可供新申報 '+activeCount+' 筆。未重新加入的已刪除時段保持隱藏，原申報歷史保留。';
    }catch(e){el.querySelector('#p79OtStatus').textContent='❌ '+e.message;}finally{saving=false;setReady(true);renderAddedTypeList();}
   };
   const setReady=ready=>{
    cloudReady=ready;
    ['p79OtAdd','p79AddType','p79OtSave','p79OtImport'].forEach(id=>el.querySelector('#'+id).disabled=!ready);
    body.querySelectorAll('input,select,button').forEach(input=>input.disabled=!ready);
    el.querySelectorAll('.p79OtDeleteType').forEach(button=>button.disabled=!ready||!global.p79OvertimeContext?.canEditRules?.());
    el.querySelectorAll('#p79RoleTypeDefaultsRows select').forEach(select=>
     select.disabled=!ready||!global.p79OvertimeContext?.canEditRules?.());
    
   };
   recoverButton.onclick=()=>{
    if(reading||saving){el.querySelector('#p79OtStatus').textContent='目前正在核對雲端設定，請先完成本次讀取後再檢查。';return;}
    if(!cloudReady){el.querySelector('#p79OtStatus').textContent='❌ 尚未成功讀取正式雲端設定，不能安全還原。請先按「重新讀取雲端」，確認資料來源及登入狀態。';return;}
    if(!global.p79OvertimeContext?.canEditRules?.()){el.querySelector('#p79OtStatus').textContent='目前帳號僅能查看。修改加班規則需具備授權管理權限；不會擅自變更雲端。';return;}
    if(!recoveryDraft){
     const cloudRules=allCloudRows.length;
     const enabledTypes=customTypes.length;
     const archives=JSON.parse(loadedArchived||'[]').length;
     const hidden=JSON.parse(loadedHidden||'[]').length;
     const removed=JSON.parse(loadedDeleted||'[]').length;
     el.querySelector('#p79OtStatus').textContent=cloudRules?
      '已核對雲端有 '+cloudRules+' 筆歷史加班時段，但目前啟用類型 '+enabledTypes+' 個、封存標記 '+archives+' 筆、隱藏標記 '+hidden+' 筆。'+
      (hidden?'目前隱藏的時段：'+allCloudRows.filter(row=>JSON.parse(loadedHidden||'[]').includes(ruleKey(row))).map(row=>row[1]).join('、')+'。':'')+
      '可明確重新新增需要的時段並儲存；未經核對不能自動啟用其他時段或用預設表覆蓋。':
      '已核對正式雲端目前回傳 0 筆加班時段；此瀏覽器也找不到可驗證的同來源舊設定快照。仍有歷史加班異動資料可供比對，但不能直接當作正式啟用設定。請保留現狀，不要儲存空白表；已刪除類型標記 '+removed+' 個。';
     return;
    }
    if(!global.confirm('找到這台電腦先前已儲存的加班規則 '+recoveryDraft.rows.length+' 筆。\\n要先載入畫面供核對嗎？\\n此操作不會寫入雲端，確認規則與換算時數後，仍須按下方「儲存加班類型與出勤時段」。'))return;
    rows=validate(recoveryDraft.rows);customTypes=recoveryDraft.types.map(pair=>pair.slice());
    roleTypeDefaults=recoveryDraft.roleDefaults.map(pair=>pair.slice());
    body.innerHTML=rows.map(row=>editorRow(row)).join('');
    refreshRuleCount();renderAddedTypeList();renderRoleTypeDefaults();
    recoveryDraft=null;
    el.querySelector('#p79OtStatus').textContent='已從這台電腦載入 '+rows.length+' 筆舊加班時段（尚未寫入雲端）。請逐筆核對換算時數，再按下方原有「儲存加班類型與出勤時段」。';
   };
   const reload=async()=>{
    if(reading)return;
    let dirty=false;try{dirty=cloudReady&&(
     JSON.stringify(validate(getRows()))!==loadedVisibleRows||
     JSON.stringify(customTypes)!==loadedTypeDraft||
     JSON.stringify(roleTypeDefaults)!==loadedRoleDefaults);}catch(error){el.querySelector('#p79OtStatus').textContent='修改內容尚未通過驗證：'+error.message+'；請先修正或匯出，未重新載入。';return;}
    if(dirty){
     el.querySelector('#p79OtStatus').textContent='有尚未儲存的修改，請先儲存或匯出；未重新載入覆蓋你的內容。';return;
    }
    reading=true;setReady(false);el.querySelector('#p79OtReload').disabled=true;
    try{
     const loaded=await loadRules();if(!el.isConnected)return;
     loadedRows=JSON.stringify(validate(loaded.rows));
     removedBuiltinNames=new Set(types.map(code=>typeLabel[code]).filter(name=>!typeOptions(loaded.config).some(t=>t.name===name)));
     loadedDeleted=JSON.stringify([...deletedBuiltins(loaded.config)]);
     loadedArchived=JSON.stringify(loaded.config[ARCHIVED_CONFIG]||[]);
     loadedHidden=JSON.stringify(loaded.config[HIDDEN_MANAGER_RULES]||[]);
     roleTypeDefaults=normalizeRoleTypeDefaults(loaded.config);
     loadedRoleDefaults=JSON.stringify(roleTypeDefaults);
     allCloudRows=loaded.rows;
     rows=managerVisibleRules(Object.prototype.hasOwnProperty.call(loaded.config,CONFIG)?loaded.rows:[],loaded.config);
     customTypes=typeOptions(loaded.config,loaded.rows).map(t=>[t.name,t.category]);
     loadedTypes=JSON.stringify(loaded.config[TYPECONFIG]||[]);
     loadedTypeDraft=JSON.stringify(customTypes);
     loadedVisibleRows=JSON.stringify(validate(rows));
     recoveryDraft=recoverableOvertimeOptions(loaded.config);
     // Never hide the recovery/diagnostic control just because no snapshot exists.
     recoverButton.disabled=false;
     body.innerHTML=rows.map(row=>editorRow(row)).join('');
     refreshRuleCount();
     renderAddedTypeList();renderRoleTypeDefaults();
     if(cached){for(const key of [CONFIG,TYPECONFIG,DELETED_CONFIG,ARCHIVED_CONFIG,ROLE_DEFAULTS_CONFIG,HIDDEN_MANAGER_RULES])if(!Object.prototype.hasOwnProperty.call(loaded.config,key))delete cached[key];Object.assign(cached,loaded.config);}
     try{global.p79OvertimeContext?.persistConfig?.();}catch(error){console.warn('加班選項本機快取未更新',error);}
     global.dispatchEvent?.(new CustomEvent('p79-overtime-options-saved'));
     const activeRows=activeReportRows(loaded.rows,loaded.config);
     const activeKeys=new Set(activeRows.map(ruleKey));
     const enabledNames=new Set(typeOptions(loaded.config).map(t=>t.name));
     const archivedVisible=rows.filter(row=>enabledNames.has(ruleType(row))&&!activeKeys.has(ruleKey(row))).length;
     setReady(true);el.querySelector('#p79OtStatus').textContent=rows.length?
      '已讀取雲端 '+rows.length+' 筆加班時段｜可供新申報 '+activeRows.length+' 筆'+
      (archivedVisible?'｜其中 '+archivedVisible+' 筆仍封存。若要重新開放，請核對表格內容並按最下方「儲存加班類型與出勤時段」。':'')+
      '；原換算時數會保留。':
      recoveryDraft?'⚠ 雲端目前回傳零筆加班類型與時段，但這台電腦找到 '+recoveryDraft.rows.length+' 筆先前已儲存的時段。可按「檢查／找回舊加班設定」核對後再儲存；不會自行覆蓋雲端。':
      '⚠ 雲端沒有回傳可編輯的加班時段，且此瀏覽器尚無可核對的舊設定備份。請勿用空白表格覆蓋；需檢查 Apps Script 正式設定來源。';
    }catch(error){el.querySelector('#p79OtStatus').textContent='❌ '+error.message+'。目前內容尚未核對，不會用它覆蓋雲端。';}
    finally{reading=false;el.querySelector('#p79OtReload').disabled=false;}
   };
   el.querySelector('#p79OtReload').onclick=reload;
   await reload();
  }catch(e){el.querySelector('#p79OtStatus').textContent='❌ '+e.message}
 }
 function approvedLeaveDateChoices(records,employeeId){
  const id=String(employeeId||'').trim().toUpperCase();
  if(!id)return [];
  const dates=new Set();
  const normalize=value=>{
   const match=String(value||'').trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
   if(!match)return '';
   const iso=match[1]+'-'+match[2].padStart(2,'0')+'-'+match[3].padStart(2,'0');
   const dt=new Date(iso+'T12:00:00Z');
   return Number.isFinite(dt.getTime())&&dt.toISOString().slice(0,10)===iso?iso:'';
  };
  for(const leave of Array.isArray(records)?records:[]){
   if(String(leave?.empId||'').trim().toUpperCase()!==id||!['已核准','已核準'].includes(leave?.status))continue;
   const first=normalize(leave.startTime||leave.startDate),last=normalize(leave.endTime||leave.endDate||leave.startTime||leave.startDate);
   if(!first||!last||last<first)continue;
   const span=(Date.parse(last+'T12:00:00Z')-Date.parse(first+'T12:00:00Z'))/86400000;
   if(span>366)continue;
   for(let d=new Date(first+'T12:00:00Z'),end=last;d.toISOString().slice(0,10)<=end;d.setUTCDate(d.getUTCDate()+1))dates.add(d.toISOString().slice(0,10));
  }
  return [...dates].sort();
 }
 // Never detach an active leave, a residual cover, an original report edit,
 // or an incomplete/unauthorized month response.
 function deletedLeaveExtensionEligible(data,prefill,empId,date,chosen,editingOriginal){
  const id=String(prefill.leaveHandoffId||''),norm=v=>String(v||'').trim().toUpperCase();
  const target=norm(prefill.forEmpId),worker=norm(empId);
  if(!id||!target||!worker||target===worker||editingOriginal||prefill.savedReport||prefill.reportId||
     prefill.editPlannedOnly||prefill.plannedReview||prefill.manualPlan||chosen?.[0]!=='延'||
     String(prefill.date||'')!==date||norm(prefill.empId)!==worker||
     String(prefill.coverDate||date)!==date||String(prefill.overtimeDate||date)!==date||
     data?.ok!==true||String(data.month||'')!==date.slice(0,7)||
     !Array.isArray(data.leaveRecords)||!Array.isArray(data.leaveCoverAssignments)||!Array.isArray(data.schedules))return false;
  const roster=data.schedules.find(r=>norm(r.empId)===worker)?.schedule;
  if(!roster||!data.schedules.some(r=>norm(r.empId)===target))return false;
  if(data.leaveRecords.some(r=>String(r.id)===id)||data.leaveCoverAssignments.some(r=>String(r.leaveId)===id))return false;
  if(roster.__meta?.[date]?.overtimeReport?.id)return false;
  return !independentShiftOvertimeIssue(roster[date],chosen);
 }
 function validateLeaveLinkedOvertimeDate(date,forEmpId,allowedDates,handoffDate='',coverDate=''){
  if(handoffDate){
   // A two-person night cover credits the original approved leave date, while
   // roster and punch checks must use the worker's actual (possibly next) day.
   if(date!==handoffDate)throw Error('代班實際出勤日應為 '+handoffDate+
    '；原請假／加班歸屬日為 '+(coverDate||handoffDate)+
    '。兩者不可混用，請重新從請假紀錄開啟。');
   if(coverDate&&allowedDates.length&&!allowedDates.includes(coverDate))
    throw Error('請假人員的核准請假日期不包含 '+coverDate+'；請回請假紀錄重新核對，不可改成代班出勤日。');
   return;
  }
  if(!forEmpId)return;
  if(!allowedDates.length)throw Error('無法核對這位請假人員的已核准請假日期，請先從請假系統選擇正確日期，不可用今天直接申報。');
  if(!allowedDates.includes(date))throw Error('加班日期 '+date+' 與請假人員的已核准請假日不符。請從「請假日期」選擇：'+allowedDates.join('、'));
 }
 function reportPair(category,empId,forEmpId,people){
  if(category!=='代'&&category!=='延')return {forEmpId:'',forName:''};
  if(category==='延'&&!String(forEmpId||'').trim())return {forEmpId:'',forName:''};
  const target=people.find(e=>String(e.empId)===String(forEmpId));
  if(!target||String(forEmpId)===String(empId))throw Error('請選擇另一位有效的請假人員');
  return {forEmpId:String(target.empId),forName:String(target.name||'')};
 }
 // Confirmed independent overtime is NOT proof the original night-cover
 // split was worked. Keep that cover pending for later review, but defer it
 // for this filing round so the next assigned worker opens automatically.
 function advanceLeaveHandoff(draft,sourcePrefill={}){
  const leaveId=String(sourcePrefill.leaveHandoffId||draft.leaveHandoffId||'');
  if(!leaveId)return null;
  const key='port79_leave_overtime_handoff_v1';
  const handoff=JSON.parse(sessionStorage.getItem(key)||'null');
  if(!handoff||!Array.isArray(handoff.entries))return null;
  const sourceDate=String(sourcePrefill.workDate||sourcePrefill.date||draft.date||'');
  const sourceForEmp=String(sourcePrefill.forEmpId||draft.forEmpId||'');
  const index=handoff.entries.findIndex(e=>
   String(e.leaveId||handoff.id)===leaveId&&
   String(e.empId)===String(draft.empId)&&
   String(e.date)===sourceDate&&
   String(e.forEmpId||'')===sourceForEmp);
  if(index<0)return null;
  const [entry]=handoff.entries.splice(index,1);
  const independent=String(draft.leaveHandoffId||'')!==leaveId||
   String(draft.forEmpId||'')!==sourceForEmp;
  if(independent){
   // This is only a per-round UI deferral; the original leave-cover entry
   // stays stored and cannot be marked completed by unrelated overtime.
   handoff.entries.push({...entry,deferredAfterOwnOvertime:true});
   handoff.entries=[
    ...handoff.entries.filter(e=>e.deferredAfterOwnOvertime!==true&&e.deferredAfterCloudBusy!==true),
    ...handoff.entries.filter(e=>e.deferredAfterOwnOvertime===true||e.deferredAfterCloudBusy===true)
   ];
  }
  if(handoff.entries.length)sessionStorage.setItem(key,JSON.stringify(handoff));
  else sessionStorage.removeItem(key);
  return {remaining:handoff.entries.length,
   nextAuto:handoff.entries.some(e=>e.deferredAfterOwnOvertime!==true&&e.deferredAfterCloudBusy!==true),
   independent};
 }
 // Match the currently selected overtime TYPE to complete official punches.
 // Never substitute the first period (often 08-16) for a 24-08 employee.
 // A complete punch pair must uniquely match an enabled ordinary extension.
 // Never choose a rule merely because it is first or matches a stale roster.
 function actualPunchExtensionRule(start,end,date,rows,selectedRule=null){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>18*3600000)return null;
  const anchors=[[480,960],[960,0],[0,480]],unique=new Map();
  for(const row of rows||[]){
   if(row?.[0]!=='延'||specialExtensionKind(row)||Number(row[2])!==4||
      !anchors.some(v=>hour(row[4])%1440===v[0]&&hour(row[5])%1440===v[1]))continue;
   if(!inferRule(start,end,date,[row],'延')||ruleAttendanceIssue(start,end,date,row,null))continue;
   unique.set(JSON.stringify(report(row)),row);
  }
  if(!selectedRule)return unique.size===1?[...unique.values()][0]:null;
  // The original formal editor has already selected an exact enabled cloud
  // rule. Legacy full-attendance codes and overtime-only codes may describe
  // the same physical intervals and conversion. They are not competing shifts.
  // Never substitute another code or guess a different conversion/type.
  const chosen=unique.get(JSON.stringify(selectedRule));
  if(!chosen)return null;
  const identity=row=>{
   const r=report(row);
   return JSON.stringify([r.category,r.typeName,r.declaredHours,r.convertedHours,
    hour(r.normalStart),hour(r.normalEnd),hour(r.overtimeStart),hour(r.overtimeEnd),r.position]);
  };
  const expected=identity(chosen);
  return [...unique.values()].every(row=>identity(row)===expected)?chosen:null;
 }
 // Shared save-time proof for both existing formal report editors.
 function formalActualCoverEditRequest(draft,cloud,pairs,previous,roster){
  if(!draft.preventReplace||previous?.planned!==false||String(previous.id)!==String(draft.id)||
     !draft.leaveHandoffId||!draft.forEmpId||draft.rule?.category!=='延'||Number(draft.rule.declaredHours)!==4||
     draft.editPlannedOnly||draft.plannedReview||draft.adjustedIndependentReview)return null;
  const norm=v=>String(v||'').trim().toUpperCase(),date=String(draft.date),credit=String(draft.coverDate||date);
  const worker=norm(draft.empId),target=norm(draft.forEmpId);
  const assignments=cloud?.leaveCoverAssignments;
  if(!Array.isArray(assignments))throw Error('正式代班安排未讀齊，未修改原申報');
  const covers=assignments.flatMap(c=>Array.isArray(c.dailyAssignments)&&c.dailyAssignments.length?
   c.dailyAssignments.filter(a=>String(a.date)===credit).map(a=>({...c,...a})):
   String(c.startDate)<=credit&&credit<=String(c.endDate)?[c]:[])
   .filter(c=>(c.workerIds||[]).map(norm).includes(worker));
  if(covers.length!==1||String(covers[0].leaveId)!==String(draft.leaveHandoffId)||norm(covers[0].leaveEmpId)!==target)
   throw Error('原代班安排已變更或不唯一，未修改原申報');
  if(covers[0].mode!=='two')return null;
  if(cloud.capabilities?.actualPunchFormalEditV1!==true)
   throw Error('正式 GAS 尚未支援已正式申報依出勤修正班別（actualPunchFormalEditV1），須先更新 GAS；原報單保留');
  if(!Array.isArray(pairs)||pairs.length!==1||!previous.attendanceInId||!previous.attendanceOutId||
     String(pairs[0].row?.clockIn?.id)!==String(previous.attendanceInId)||
     String(pairs[0].row?.clockOut?.id)!==String(previous.attendanceOutId))
   throw Error('原申報上下班打卡未能唯一核對，未修改原申報');
  if(Number.isFinite(draft.expectedPunchStart)&&draft.expectedPunchStart!==pairs[0].start||
     Number.isFinite(draft.expectedPunchEnd)&&draft.expectedPunchEnd!==pairs[0].end)
   throw Error('實際打卡在修改期間已變更，請重新核對');
  if(!Array.isArray(cloud.config?.[CONFIG]))throw Error('正式雲端加班規則未讀齊，未修改原申報');
  const actual=actualPunchExtensionRule(pairs[0].start,pairs[0].end,date,activeReportRows(cloud.config[CONFIG],cloud.config),draft.rule);
  if(!actual||JSON.stringify(report(actual))!==JSON.stringify(draft.rule))
   throw Error('完整打卡未能唯一證實所選正常班及加班時段，請依實際上下班核對');
  const anchors={早:[480,960],中:[960,0],晚:[0,480]};
  const shift=Object.keys(anchors).find(k=>hour(actual[4])%1440===anchors[k][0]&&hour(actual[5])%1440===anchors[k][1]);
  const original=String(roster?.[date]||'').trim();
  if(!shift||!anchors[original])throw Error('原正式班別非可直接調整的早中晚班，保留原排班待核對');
  return {actualPunchCoverV1:true,actualPunchFormalEditV1:true,...(cloud.capabilities?.actualPunchFormalIndependentV1===true?{actualPunchFormalIndependentV1:true}:{}),...(original!==shift?{adjustedRosterShift:{from:original,to:shift}}:{})};
 }
 function matchingReportPeriod(date,roster,attendance,rows,type){
  const start=Number(attendance?.start),end=Number(attendance?.end);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date||''))||
     !attendance||!Number.isFinite(start)||!Number.isFinite(end)||
     start<=0||end<=start||end-start>18*3600000||!type||!Array.isArray(rows))return null;
  const candidates=specialSplit(start,end,date,rows).filter(part=>matchesReportType(part.row,type)&&part.minutes===Number(part.row[2])*60);
  if(candidates.length===1)return candidates[0].row;
  const eligible=rows.filter(r=>matchesReportType(r,type));
  if(!eligible.length)return null;
  const matched=eligible.some(isElectionRule)?matchElectionRule(start,end,date,roster,eligible):inferRule(start,end,date,eligible);
  if(!matched||ruleAttendanceIssue(start,end,date,matched,roster||null))return null;
  return matched;
 }
 // An official roster shift establishes the NORMAL shift, not overtime.
 // Never create overtime hours or cloud rules merely from a future schedule.
 function officialOvertimeTypeHint(shift,category,hasRules){
  const shiftHours={早:'08-16',中:'16-24',晚:'24-08'};
  const work=Object.prototype.hasOwnProperty.call(shiftHours,shift);
  const rest=['休','例','國'].includes(shift);
  const categoryName=typeLabel[category]||'目前加班類型';
  const prefix=work?'正式班表：'+shift+'班（'+shiftHours[shift]+'）。':
    rest?'正式班表：'+shift+'。':shift?'正式班表：'+shift+'。':'正式班表沒有可核對的班別。';
  if(work&&['休','例','國'].includes(category))
    return prefix+' 當天不是'+categoryName+'，不能自動帶入休息日出勤時段；如有班前／班後加班，請核對實際時段與申報類型。';
  if(rest&&category==='延')
    return prefix+' 當天不是一般工作班，無法由正常班推算平日延時加班。';
  if(!hasRules)return prefix+' 雲端目前沒有這個加班類型的出勤時段規則，請由授權管理員核對設定。';
  if(work&&category==='延')
    return prefix+' 正常班不是加班時數；班前或班後延長時段須另行確認，不能自動當成已出勤。';
  if(rest&&['休','例','國'].includes(category))
    return prefix+' 已有可選的加班規則；實際加班起迄時間仍需確認，不能只靠排休自動產生。';
  return prefix+' 請依已核准代班、預排或完成的上下班打卡核對加班時段。';
 }
 function showReportLoading(){const el=dialog('申報加班','<p id="p79OtStatus">正在同時核對代班安排與加班選項…</p>');el.onclose=()=>el.remove();return el;}
 // New monthly manual plans may browse any date in the selected month.
 // Past dates are read-only for planning purposes, not for calendar navigation.
 function manualPlanCalendar(prefill,asOf,editingOriginal=false){
  if(prefill.manualPlan!==true||prefill.editPlannedOnly===true||editingOriginal||prefill.leaveHandoffId||prefill.independentOvertime===true)return null;
  const monthly=!!(prefill.manualDateMonth||prefill.monthlyRestPlanMonth||prefill.monthlyRestEightHour===true||/每月未休假加班預排/.test(String(prefill.note||'')));
  const month=String(prefill.manualDateMonth||prefill.monthlyRestPlanMonth||(monthly?String(prefill.date||asOf).slice(0,7):''));
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return null;
  const [y,m]=month.split('-').map(Number);
  return {min:month+'-01',max:month+'-'+String(new Date(y,m,0).getDate()).padStart(2,'0'),asOf};
 }
 function manualPlanDateIssue(date,range,asOf){
  if(!range)return '';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<range.min||date>range.max)return '請選擇本次核對月份內的日期。';
  // Past dates are eligible for manual formal filing, not retroactive plans.
  return '';
 }
 // Monthly preplans use the original roster period, not generic extension
 // suggestions or a job-title default. Only one exact active 8h rule is safe.
 function monthlyPreplanPeriodChoice(roster,date,rows,category,preferredType,api){
  const shift=String(roster?.[date]||'').trim(),meta=roster?.__meta?.[date]||{};
  if(!shift)return {issue:'未讀到當日正式班別'};
  if(!api?.rosterRestPeriod||!api?.restPeriodMatches||!api?.fullDayRule)return {issue:'未休假班別核對模組尚未載入'};
  if(api.monthlyRestElectionPeriod?.(date,null,roster))return {issue:'選舉日須使用特殊加班申報'};
  if(meta.overtimeReport||meta.overtimeReports?.length||meta.overtime||meta.forEmpId||meta.coverAssignmentId||meta.overtimeExcluded)return {issue:'當日已有加班、代班或排除紀錄，請核對原紀錄'};
  const designated=api.automaticRestCategory?.(roster,date,date.slice(0,7))||api.originalRestDesignation?.(roster,date)||'';
  if(designated==='例')return {issue:'例假須另循例外程序'};
  const wanted=['休','國'].includes(designated)?designated:category;
  if(!['休','國'].includes(wanted))return {issue:'請先選擇休息日或國定假日加班'};
  if(!designated&&!['早','中','晚'].includes(shift))return {issue:'原班表假別或班別尚未確認'};
  if(!designated&&wanted!=='休')return {issue:'普通工作班只能核對休息日配休，不可自動當成國定假日'};
  const resolved=api.rosterRestPeriod(roster,date,true);
  if(!resolved?.period)return {issue:'當日未保存明確班別，且前後班別不一致或不足，不能任意帶入時段'};
  const choices=rows.map((row,index)=>({row,index})).filter(({row})=>row[0]===wanted&&api.fullDayRule(row)&&
   !/^[選颱]/.test(String(row[1]||''))&&!/選舉|投票|颱風/.test(ruleType(row))&&
   !api.monthlyRestElectionPeriod?.(date,row,roster)&&api.restPeriodMatches(resolved.period,[row[6],row[7]]));
  const preferred=choices.filter(({row})=>ruleType(row)===preferredType);
  const matches=preferred.length?preferred:choices;
  if(matches.length!==1)return {issue:matches.length?'有多筆相同時段的正式規則，無法唯一判定':'雲端沒有相符的正式8小時加班規則',resolved,wanted};
  return {...matches[0],resolved,wanted};
 }
 // A normal manual filing has no automatic attendance, existing report,
 // leave handoff or monthly quota context. Its selected rule is authoritative.
 function directManualFiling(prefill={},editingOriginal=false){
  return !editingOriginal&&!prefill.savedReport&&!prefill.reportId&&!prefill.lockOriginal&&
   !prefill.plannedReview&&!prefill.editPlannedOnly&&!prefill.manualPlan&&!prefill.monthlyRestPlanMonth&&
   !prefill.monthlyRestEightHour&&!prefill.leaveHandoffId&&!prefill.forEmpId&&
   !prefill.independentOvertime&&!prefill.attendance&&!prefill.specialSplitSelection;
 }
 // Only a fresh filing can detach from a suggested leave handoff.
 // A saved report is always edited under its original identity.
 // Manual period selection is not consent to unlink an approved leave.
 function overtimeFilingRelation(prefill,chosen,actualLinked,deletedLeaveIndependent=false){
  const linkedOriginal=!!(prefill.leaveHandoffId&&(prefill.savedReport||prefill.reportId));
  const independent=!linkedOriginal&&(deletedLeaveIndependent||prefill.independentOvertime===true);
  const linkedPeriodDiffers=!independent&&!actualLinked&&!!(prefill.leaveHandoffId&&
   (prefill.workdayShiftMismatch===true||prefill.expectedSplitRule&&!chosenMatchesLeaveSplit(chosen,prefill.expectedSplitRule)));
  return {independent,linkedPeriodDiffers};
 }
 // Preserve the exact selected rule after a cloud refresh.
 function manualOvertimeRuleIndex(rows,type,previous){
  if(!previous||!type)return -1;
  const fingerprint=JSON.stringify(report(previous));
  return rows.findIndex(row=>matchesReportType(row,type)&&JSON.stringify(report(row))===fingerprint);
 }
 function canChooseManualOvertime(prefill={},editingOriginal=false){
  return !!(prefill.leaveHandoffId&&!editingOriginal&&!prefill.savedReport&&!prefill.reportId&&
   !prefill.editPlannedOnly&&!prefill.plannedReview&&!prefill.manualPlan);
 }
 function manualOvertimePrefill({date,empId,rule,type,note}){
  return {manualSelection:true,date:String(date||''),empId:String(empId||''),
   category:rule?.[0]||'',code:rule?.[1]||'',preferredType:String(type||''),note:String(note||'')};
 }
 async function openReport(prefill={}){
  const editingOriginal=Boolean(prefill.lockOriginal&&prefill.savedReport&&prefill.reportId);
  const compactLeaveReview=!!(prefill.compactLeaveReview===true&&editingOriginal&&prefill.plannedReview===true&&(prefill.leaveHandoffId||prefill.leaveIndependentPlanReview===true&&prefill.independentOvertime===true)&&prefill.editPlannedOnly!==true);
  const title=compactLeaveReview?'確認正式申報':prefill.editPlannedOnly===true?'修改加班預排':editingOriginal?'修改加班申報':prefill.manualPlan===true?'新增預排（未正式申報）':'申報加班';
  const loading=dialog(title,'<p id="p79OtStatus">正在核對權限及加班選項…</p>');
  if(compactLeaveReview)loading.dataset.compactLeaveReview='1';
  loading.onclose=()=>loading.remove();
  try{
   if((!global.p79OvertimeContext?.canReport?.()||!global.p79OvertimeContext?.employees?.().length)&&global.p79OvertimeContext?.refreshAccess)await global.p79OvertimeContext.refreshAccess();
   if(loading.isConnected===false||!loading.open)return;
   if(!global.p79OvertimeContext?.canReport?.()){loading.querySelector('#p79OtStatus').textContent='❌ 沒有申報加班權限';return loading;}
  }catch(error){if(loading.isConnected&&loading.open)loading.querySelector('#p79OtStatus').textContent='❌ 人員載入失敗：'+error.message;return loading;}
  const manualOption='__p79_manual_filing__',canChooseManual=canChooseManualOvertime(prefill,editingOriginal),manualSelection=prefill.manualSelection===true&&!editingOriginal;
  const el=loading;
  el.querySelector('#p79OtStatus').textContent='正在讀取加班換算表…';
  try{
   // Leave-handoff snapshots can lack authoritative archive flags. Reuse
   // only a recent getOvertimeConfig read; the final save rereads current data.
   const preverified=prefill.verifiedOvertimeRules,credentials=auth();
   const verifiedFresh=!!(preverified?.source==='getOvertimeConfig'&&
    Number(preverified.checkedAt)>0&&Date.now()-Number(preverified.checkedAt)>=0&&
    Date.now()-Number(preverified.checkedAt)<10000&&
    preverified.token===credentials.token&&preverified.url===credentials.url&&
    preverified.config&&typeof preverified.config==='object'&&Array.isArray(preverified.rows));
   const latestRules=verifiedFresh?
    {config:preverified.config,rows:validate(preverified.rows)}:await loadRules((attempt,total,seconds)=>{
     if(el.isConnected&&el.open)el.querySelector('#p79OtStatus').textContent='雲端忙碌，正在重試加班選項 '+attempt+'/'+total+'（'+seconds+' 秒）…';
    },editingOriginal?{maxAttempts:2}:{});
   if(!el.isConnected||!el.open)return;
   if(auth().token!==credentials.token||auth().url!==credentials.url)throw Error('登入或雲端來源已變更，請重新開啟。');
   syncCloudOvertimeConfig(latestRules.config);
   const extra=[],window=prefill.attendance&&declarationWindow(prefill.attendance.start,prefill.attendance.end,prefill.date,prefill.roster);
   if(window&&window.minutes>0){const hour=new Date(window.start+8*3600000).getUTCHours();extra.push([hour||24,window.minutes/60]);}
   // Open new filings with ACTIVE rules only; historical rules stay in the
   // cloud for audit and are not automatically offered as new submissions.
   const historicalRule=prefill.savedReport?latestRules.rows.find(row=>
    String(row[0])===String(prefill.category||'')&&String(row[1])===String(prefill.code||'')):null;
   const dialogRuleConfig=()=>global.p79OvertimeContext.config();
   const reportRowsForDialog=source=>activeReportRows(source,dialogRuleConfig());
   let rows=specialRows(reportRowsForDialog(latestRules.rows),dialogRuleConfig(),extra);
   let cloudRuleSource=latestRules.rows;
   if(prefill.attendance&&prefill.roster&&!prefill.savedReport&&!prefill.specialSplitSelection){
    const kinds=global.P79SpecialOvertime?.forShift(prefill.attendance.start,prefill.attendance.end)||[];
    const special=kinds.flatMap(p=>p.kinds).filter(k=>['颱','選'].includes(k.code));
    if(special.length){const inferred=suggestRule(prefill.attendance.start,prefill.attendance.end,prefill.date,prefill.roster,rows,special);if(inferred)prefill={...prefill,code:inferred[1],category:inferred[0],preferredType:ruleType(inferred),requirePeriodSelection:false};}
   }
   // Preserve existing formal reports and explicit future plans. New reports
   // use the verified IN/OUT period within the requested overtime type.
   if(!prefill.savedReport&&!prefill.manualPlan&&prefill.attendance&&prefill.date){
    const requestedType=canonicalType(prefill.preferredType)||typeLabel[prefill.category]||'';
    const matched=matchingReportPeriod(prefill.date,prefill.roster,prefill.attendance,rows,requestedType);
    if(matched)prefill={...prefill,code:matched[1],category:matched[0],
      preferredType:ruleType(matched),requirePeriodSelection:false};
   }
   const people=global.p79OvertimeContext.employees();
   el.insertAdjacentHTML('beforeend','<div class="p79-report-grid"><label>加班類型<select id="p79OtKind" style="'+inputStyle+'"></select></label><label>加班日期<input id="p79OtDate" type="date" style="'+inputStyle+'"></label><label id="p79OtLeaveDatesWrap" style="display:none">請假日期（依核准紀錄）<select id="p79OtLeaveDates" style="'+inputStyle+'"></select></label><label id="p79OtForWrap">請假人員<select id="p79OtForEmp" style="'+inputStyle+'"></select></label><label>職稱<select id="p79OtRole" style="'+inputStyle+'"></select></label><label>代班／加班人員<select id="p79OtEmp" style="'+inputStyle+'"></select></label><label>出勤時段<select id="p79OtCode" style="'+inputStyle+'"></select></label><label>備註<input id="p79OtNote" maxlength="200" style="'+inputStyle+'"></label></div><div id="p79OtPreview" style="padding:8px;border-radius:8px"></div><p data-p79-review-generic style="font-size:12px;color:#64748b;margin:4px 0">每位人員分別儲存一筆；儲存後可切換下一位人員繼續申報。</p><button id="p79OtStage" type="button" style="background:#0369a1;color:white;padding:9px 16px;border-radius:8px">儲存加班申報</button>');
   el.querySelector('#p79OtDate').value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
    // Explicit hand-picked monthly plans require the operator to enter a date.
    // Never silently use today for an employee whose future day is undecided.
    if(prefill.manualPlan===true&&prefill.pickDateExplicitly===true)el.querySelector('#p79OtDate').value='';
   const forSelect=el.querySelector('#p79OtForEmp'),empSelect=el.querySelector('#p79OtEmp');
   const dateInput=el.querySelector('#p79OtDate'),leaveDateSelect=el.querySelector('#p79OtLeaveDates'),leaveDateWrap=el.querySelector('#p79OtLeaveDatesWrap');
   const planToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
   const calendarRange=manualPlanCalendar(prefill,planToday(),editingOriginal)||(()=>{
    // Monthly rest preplans must browse the entire selected month, including
    // dates before today. Keep fixed-date leave handoffs and independent
    // overtime declarations locked to their original work date.
    if(prefill.manualPlan!==true||editingOriginal||prefill.editPlannedOnly===true||
       prefill.leaveHandoffId||prefill.independentOvertime===true)return null;
    const month=String(prefill.manualDateMonth||prefill.monthlyRestPlanMonth||
      (prefill.monthlyRestEightHour===true?String(prefill.date||planToday()).slice(0,7):''));
    if(!/^\\d{4}-(0[1-9]|1[0-2])$/.test(month))return null;
    const [y,m]=month.split('-').map(Number);
    return {min:month+'-01',max:month+'-'+String(new Date(y,m,0).getDate()).padStart(2,'0'),asOf:planToday()};
   })();
   let calendarHint=null;
   if(calendarRange){
    dateInput.min=calendarRange.min;dateInput.max=calendarRange.max;
    dateInput.readOnly=false;dateInput.disabled=false;
    dateInput.title='可選擇本月份所有日期；過去日期僅供查詢及正式補報核對';
    // Explicit calendar button opens the native date picker from a direct user gesture.
    const calendarButton=document.createElement('button');
    calendarButton.type='button';
    calendarButton.textContent='📅 選擇日期';
    calendarButton.style.cssText='display:block;margin-top:5px;padding:6px 10px;border:1px solid #94a3b8;border-radius:6px;background:#f8fafc;color:#0f172a;font-weight:700;cursor:pointer';
    calendarButton.addEventListener('click',()=>{
     if(dateInput.disabled||dateInput.readOnly)return;
     dateInput.focus();
     if(typeof dateInput.showPicker==='function'){
      try{dateInput.showPicker();return;}catch(error){}
     }
     dateInput.click();
    });
    dateInput.insertAdjacentElement('afterend',calendarButton);
    calendarHint=document.createElement('small');
    calendarHint.style.cssText='display:block;margin-top:5px;line-height:1.4;font-size:12px';
    calendarHint.setAttribute('aria-live','polite');
    dateInput.closest('label')?.appendChild(calendarHint);
   }
   function updateManualCalendarHint(){
    if(!calendarHint)return;
    const issue=dateInput.value?manualPlanDateIssue(dateInput.value,calendarRange,planToday()):'';
    const formal=!!dateInput.value&&!issue&&dateInput.value<planToday();
    calendarHint.textContent=issue||(formal?'已選原出勤日期：可直接正式補報，儲存時核對完整實際出勤及未休額度。':('日期已開放：'+calendarRange.min+' ～ '+calendarRange.max+'；已有完整打卡可直接正式補報，尚未出勤則依原預排流程。'));
    calendarHint.style.color=issue?'#b91c1c':'#166534';
    const stage=el.querySelector('#p79OtStage');
    if(stage)stage.textContent=formal?'確認正式補報':dateInput.value===planToday()?'確認儲存（有完整打卡直接補報）':'儲存預排';
   }
   updateManualCalendarHint();
   // All authorized admins get the same native calendar picker for editable
   // dates. A linked approved-cover date remains intentionally locked for
   // both admin roles; changing it would misfile an overtime declaration.
   dateInput.addEventListener('click',()=>{
    if(dateInput.readOnly||dateInput.disabled)return;
    if(typeof dateInput.showPicker==='function'){
     try{dateInput.showPicker();}catch(ignore){}
    }
   });
   dateInput.addEventListener('keydown',event=>{
    if(dateInput.readOnly||dateInput.disabled)return;
    if((event.key==='Enter'||event.key===' ')&&typeof dateInput.showPicker==='function'){
     event.preventDefault();try{dateInput.showPicker();}catch(ignore){}
    }
   });

   // Leave day is the accounting date. The actual workDate is independently
   // fixed for official roster and IN/OUT verification; no wrong-day filing.
   if(prefill.independentOvertime===true){
    const fixedDate=String(prefill.date||'');
    if(/^\d{4}-\d{2}-\d{2}$/.test(fixedDate)){
     dateInput.value=fixedDate;dateInput.min=fixedDate;dateInput.max=fixedDate;
     dateInput.readOnly=true;
    }
    const dateLabel=dateInput.closest?.('label');
    if(dateLabel?.firstChild?.nodeType===3)dateLabel.firstChild.textContent='本人實際出勤日';
   }
   if(prefill.leaveHandoffId){
    const workDate=String(prefill.workDate||prefill.date||'');
    const leaveDate=String(prefill.coverDate||prefill.overtimeDate||workDate);
    const creditDate=String(prefill.overtimeDate||leaveDate);
    if(/^\d{4}-\d{2}-\d{2}$/.test(workDate)){
     dateInput.value=workDate;dateInput.min=workDate;dateInput.max=workDate;
     dateInput.readOnly=true;
     dateInput.title='實際出勤日期 '+workDate+' 已固定；加班歸屬日依原請假日計算';
    }
    const dateLabel=dateInput.closest?.('label');
    if(dateLabel?.firstChild?.nodeType===3)dateLabel.firstChild.textContent='實際出勤日期';
    dateLabel?.insertAdjacentHTML?.('beforeend',
     '<span id="p79OtLeaveDateSummary" class="block text-xs font-bold text-blue-800" style="margin-top:5px">'+
     '請假日 '+esc(leaveDate.replaceAll('-','/'))+
     '｜加班歸屬日 '+esc(creditDate.replaceAll('-','/'))+
     (creditDate!==workDate?'（實際出勤為隔日）':'')+'</span>');
   }
   function syncSelectedLeaveWorkDate(rule){
    if(!prefill.leaveHandoffId||editingOriginal)return;
    const day=selectedLeaveWorkDate(prefill,rule,empSelect.value,editingOriginal);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return;
    const actualLinked=matchesActualLeaveCover(prefill,rule,empSelect.value,editingOriginal);
    const independent=prefill.independentOvertime===true;
    const leaveDate=String(prefill.coverDate||prefill.date||day),credit=actualLinked?prefill.actualCoverCandidate.overtimeDate:independent?day:String(prefill.overtimeDate||leaveDate);
    dateInput.min=day;dateInput.max=day;dateInput.value=day;
    dateInput.title='依所選時段核對正式出勤日期 '+day;
    const summary=el.querySelector('#p79OtLeaveDateSummary');
    if(summary)summary.textContent='請假日 '+leaveDate.replaceAll('-','/')+'｜加班歸屬日 '+credit.replaceAll('-','/')+
     (independent?'（本人加班；原代班待核）':credit!==day?'（跨日出勤）':'');
   }
   let leaveRecords=global.p79OvertimeContext?.approvedLeaves?.()||[];
   let leaveCandidateEpoch=0,leaveVerifiedDate='',leaveVerified=false,leaveSelectionExplicit=false;
   let approvedDates=[];
   const stroke=new Intl.Collator('zh-TW-u-co-stroke',{numeric:true});
   const sortedPeople=[...people].sort((a,b)=>stroke.compare(String(a.name||''),String(b.name||''))||String(a.empId).localeCompare(String(b.empId)));
   const sorted=()=>sortedPeople;
   const roleSelect=el.querySelector('#p79OtRole');
   const roleOf=reportEmployeeRole;
   const roles=[...new Set(sortedPeople.map(roleOf))].sort((a,b)=>stroke.compare(a,b));
   roleSelect.innerHTML='<option value="">全部職稱</option>'+roles.map(role=>'<option value="'+esc(role)+'">'+esc(role)+'</option>').join('');
   forSelect.innerHTML='<option value="">無請假人員（自行延時加班）</option>'+(canChooseManual?'<option value="'+manualOption+'">不沿用原代班｜自行選擇加班條件</option>':'');
   if(prefill.forEmpId){
    const linked=sorted().find(person=>String(person.empId).trim().toUpperCase()===String(prefill.forEmpId).trim().toUpperCase());
    if(linked){forSelect.innerHTML+='<option value="'+esc(linked.empId)+'">'+esc(linked.name+'（'+linked.empId+'）｜原申報關聯待核對')+'</option>';forSelect.value=linked.empId;}
   }
   el.querySelector('.p79-report-grid').insertAdjacentHTML('afterend','<p id="p79OtLeaveSource" role="status" style="margin:5px 0;font-size:12px;color:#475569">核對當日已核准請假人員中…</p>');
   function refreshPairPeople(){
    const rule=selectedRow(),target=people.find(e=>String(e.empId)===String(forSelect.value)),previous=empSelect.value;
    const allowed=prefill.allowedEmpIds?.length?prefill.allowedEmpIds:prefill.leaveHandoffId?[prefill.empId]:null;
    const matches=sorted().filter(e=>(!roleSelect.value||roleOf(e)===roleSelect.value)&&(!allowed||allowed.some(id=>String(id)===String(e.empId)))&&(rule?.[0]!=='代'||target&&String(target.dept||'').trim()&&String(e.dept||'').trim()===String(target.dept||'').trim()&&String(e.empId)!==String(target.empId)));
    empSelect.innerHTML='<option value="">'+(rule?.[0]==='代'&&!target?'先選左邊請假人員':matches.length?'請選擇代班人員':'同部門沒有可代班人員')+'</option>'+matches.map(e=>'<option value="'+esc(e.empId)+'">'+esc(e.name+'（'+e.empId+'）')+'</option>').join('');
    if(matches.some(e=>String(e.empId)===previous))empSelect.value=previous;
   }
   const kind=el.querySelector('#p79OtKind'),select=el.querySelector('#p79OtCode');
   const matches=r=>matchesReportType(r,kind.value);
    // Empty placeholder is not row 0. Require an actual matching period.
    const selectedRow=()=>{
     const row=select.value!==''&&select.selectedIndex>=0?rows[Number(select.value)]:null;
     return row&&matches(row)?row:null;
    };
   // Read-only, short-lived monthly roster lookup. Changing employees/dates must
   // never reuse the last employee's inferred overtime selection.
   el.querySelector('#p79OtPreview').insertAdjacentHTML('afterend',
    '<p id="p79OtRosterHint" style="margin:4px 0;padding:9px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;color:#334155;background:#f8fafc"></p>');
   const rosterHint=el.querySelector('#p79OtRosterHint');
   rosterHint.insertAdjacentHTML('beforebegin',
    '<p id="p79OtRoleTypeHint" style="margin:4px 0;font-size:12px;color:#0369a1"></p>'+
    '<p id="p79OtPeriodAvailabilityHint" role="status" style="margin:4px 0;font-size:12px;color:#a16207"></p>');
   const roleTypeHint=el.querySelector('#p79OtRoleTypeHint');
   const officialMonthReads=new Map();
   let rosterHintEpoch=0,lastOfficialShift='',lastRosterDate='',lastRosterEmployee='',manuallySelectedType=manualSelection,manuallySelectedPeriod=manualSelection;
   const isExplicitPeriod=()=>editingOriginal||!!(prefill.savedReport||prefill.code||
     prefill.leaveHandoffId||prefill.attendance||prefill.lockOriginal);
   function matchesOfficialRosterPeriod(row){
    if(specialExtensionKind(row))return specialExtensionKind(row)===specialDateKind(dateInput.value);
    if(lastRosterDate!==dateInput.value||lastRosterEmployee!==empSelect.value||
       !lastOfficialShift||isExplicitPeriod())return true;
    const normal={早:['08','16'],中:['16','24'],晚:['24','08']}[lastOfficialShift];
    if(normal){
     if(['休','國','例'].includes(row[0]))return false;
     if(row[0]==='延')return hour(row[4])%1440===hour(normal[0])%1440&&
       hour(row[5])%1440===hour(normal[1])%1440;
    }
    if(['休','國','例'].includes(lastOfficialShift)&&row[0]==='延')return false;
    return true;
   }
   // A future plan is never evidence of attendance. For completed dates,
   // securely re-read this employee's actual cloud IN/OUT records; no new
   // report is created and neither stored roster nor punches are modified.
   async function officialPunchPeriodChoice(empId,date,shift){
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
    if(date>today)return null;
    const {url,token}=auth(),endpoint=new URL(url);
    for(const [key,value] of Object.entries({
     action:'getOvertimeReportContext',month:date.slice(0,7),empId,date,
     token,gcToken:token,_:String(Date.now())
    }))endpoint.searchParams.set(key,value);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    let data;
    try{
     const response=await fetch(endpoint.toString(),{cache:'no-store',signal:controller.signal});
     data=await response.json();
     if(!response.ok||data?.ok!==true||!Array.isArray(data.records))return null;
    }finally{clearTimeout(timer);}
    const dateStart=Date.parse(date+'T00:00:00+08:00');
    const canonTime=value=>{
     let raw=String(value||'').trim().split('/').join('-').replace(' ','T');
     if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{1,2}:[0-9]{2}/.test(raw))return NaN;
     if(!/[zZ]$|[+-][0-9]{2}:?[0-9]{2}$/.test(raw))raw+='+08:00';
     return Date.parse(raw);
    };
    const records=data.records.filter(row=>
     String(row.empId||'').trim().toUpperCase()===String(empId).trim().toUpperCase())
     .map(row=>({
      time:canonTime(row.timeStr),
      type:String(row.recordType||row.type||row.status||'').trim().toUpperCase()
     })).filter(row=>Number.isFinite(row.time));
    const isIn=row=>['IN','CLOCK_IN','上班','簽到'].includes(row.type);
    const isOut=row=>['OUT','CLOCK_OUT','下班','簽退'].includes(row.type);
    const starts=records.filter(row=>isIn(row)&&row.time>=dateStart&&row.time<dateStart+86400000);
    if(starts.length!==1)return null;
    const start=starts[0].time;
    const ends=records.filter(row=>isOut(row)&&row.time>start&&row.time-start<=18*3600000);
    if(ends.length!==1)return null;
    const end=ends[0].time;
    const matched=matchingReportPeriod(date,{[date]:shift},{start,end},rows,kind.value);
    if(!matched)return null;
    const candidates=rows.map((row,index)=>({row,index})).filter(({row})=>
     matches(row)&&matchesOfficialRosterPeriod(row)&&
     row[0]===matched[0]&&row[1]===matched[1]&&
     row[6]===matched[6]&&row[7]===matched[7]);
    return candidates.length===1?candidates[0]:null;
   }
   async function officialOvertimeMonthData(date,forceFresh=false){
    const {url,token}=auth(),month=date.slice(0,7),current=officialMonthReads.get(month);
    let entry=current;
    if(forceFresh||!entry||Date.now()-entry.at>15000){
     const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),16000);
     const promise=(async()=>{
      try{
       const endpoint=new URL(url);
       endpoint.searchParams.set('action','getScheduleDataSecure');
       endpoint.searchParams.set('gcToken',token);
       endpoint.searchParams.set('month',month);
       endpoint.searchParams.set('_',String(Date.now()));
       const response=await fetch(endpoint.toString(),{cache:'no-store',redirect:'follow',signal:controller.signal});
       if(!response.ok)throw Error('雲端班表讀取失敗');
       const data=await response.json();
       if(data?.ok!==true||!Array.isArray(data.schedules)||data.month&&String(data.month)!==month)
        throw Error('雲端班表資料尚未核對');
       return data;
      }finally{clearTimeout(timeout);}
     })();
     entry={at:Date.now(),promise};
     officialMonthReads.set(month,entry);
     promise.catch(()=>{if(officialMonthReads.get(month)===entry)officialMonthReads.delete(month);});
    }
    return entry.promise;
   }
   async function officialOvertimeRoster(empId,date){
    const data=await officialOvertimeMonthData(date);
    const person=data.schedules.find(row=>
     String(row.empId||'').trim().toUpperCase()===String(empId||'').trim().toUpperCase());
    return person?.schedule||{};
   }
   async function officialOvertimeRosterShift(empId,date){
    const roster=await officialOvertimeRoster(empId,date);
    return String(roster[date]??'').trim();
   }
   async function refreshOfficialLeaveCandidates(){
    const date=String(dateInput.value||''),epoch=++leaveCandidateEpoch;
    const source=el.querySelector('#p79OtLeaveSource');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){
     if(source)source.textContent='先選擇加班日期，再核對該日的請假人員。';
     if(!prefill.leaveHandoffId&&!editingOriginal)forSelect.innerHTML='<option value="">請先選擇日期</option>';
     return;
    }
    if(leaveVerified&&leaveVerifiedDate===date)return;
    // The signed-in leave workflow already reconciles an explicit handoff
    // against GAS before opening this dialog. Its optional list decoration
    // must not issue a second 16-second month read and fail with AbortError.
    // The Save button still rereads authoritative leave, roster and punches.
    if(prefill.independentOvertime===true){
     forSelect.innerHTML='<option value="">不關聯原請假單（本人延時加班）</option>';
     forSelect.value='';forSelect.disabled=true;
     if(source)source.textContent='目前依本人正式班別申報加班，原請假代班安排仍待核對；不會當成已完成代班。';
     leaveVerified=true;leaveVerifiedDate=date;
     return;
    }
    if(prefill.leaveHandoffId){
     const approvedDate=String(prefill.coverDate||prefill.overtimeDate||date);
     const found=approvedLeaveDateChoices(leaveRecords,prefill.forEmpId||'').includes(approvedDate);
     if(source)source.textContent=(found?
      (compactLeaveReview?'':editingOriginal?'原請假及代班已帶入；修改原申報須重新核對實際出勤。':'原請假及代班已核對，尚未申報。'):
      '原代班已帶入，請假名單尚待核對。');
     leaveVerified=found;leaveVerifiedDate=found?date:'';
     return;
    }
    if(source)source.textContent='正在核對 '+date+' 的正式已核准請假名單…';
    try{
     const data=await officialOvertimeMonthData(date);
     if(!el.isConnected||epoch!==leaveCandidateEpoch||date!==dateInput.value)return;
     if(!Array.isArray(data.leaveRecords))throw Error('正式班表服務未回傳請假紀錄');
     // Re-read the selection after the asynchronous request; do not restore
     // a leave link after the user explicitly chooses independent overtime.
     const before=String(forSelect.value||(leaveSelectionExplicit?'':prefill.forEmpId)||'');
     leaveRecords=data.leaveRecords;
     const matches=sorted().filter(person=>approvedLeaveDateChoices(leaveRecords,person.empId).includes(date));
     const ids=new Set(matches.map(person=>String(person.empId).trim().toUpperCase()));
     const linked=!!(prefill.leaveHandoffId||editingOriginal);
     const original=linked&&before&&!ids.has(before.trim().toUpperCase())?
      sorted().find(person=>String(person.empId).trim().toUpperCase()===before.trim().toUpperCase()):null;
     const options=original?[...matches,original]:matches;
     forSelect.innerHTML='<option value="">'+(selectedRow()?.[0]==='代'?'請選擇已核准請假人員':'無請假人員（自行延時加班）')+'</option>'+(canChooseManual?'<option value="'+manualOption+'">不沿用原代班｜自行選擇加班條件</option>':'')+
      options.map(person=>'<option value="'+esc(person.empId)+'">'+
      esc(person.name+'（'+person.empId+'）｜'+reportEmployeeRole(person)+(person===original?'｜原申報待核對':''))+'</option>').join('');
     // Never infer a substitute merely from a matching occupation.
     // Only a verified, unique server-side cover assignment may link automatically.
     let proposed='';
     if(!before&&!leaveSelectionExplicit&&!prefill.leaveHandoffId&&!editingOriginal&&!manualSelection&&selectedRow()?.[0]==='代'){
      const worker=String(empSelect.value||'').trim().toUpperCase();
      const covers=Array.isArray(data.leaveCoverAssignments)?data.leaveCoverAssignments:[];
      const unique=new Set(covers.filter(cover=>
       String(cover.startDate||'')<=date&&String(cover.endDate||'')>=date&&
       Array.isArray(cover.workerIds)&&cover.workerIds.some(id=>String(id).trim().toUpperCase()===worker)&&
       ids.has(String(cover.leaveEmpId||'').trim().toUpperCase()))
       .map(cover=>String(cover.leaveEmpId).trim().toUpperCase()));
      if(unique.size===1)proposed=[...unique][0];
     }
     if(options.some(p=>String(p.empId).trim().toUpperCase()===before.trim().toUpperCase()))
      forSelect.value=options.find(p=>String(p.empId).trim().toUpperCase()===before.trim().toUpperCase()).empId;
     else if(proposed)forSelect.value=matches.find(p=>String(p.empId).trim().toUpperCase()===proposed).empId;
     if(source)source.textContent=matches.length
      ?date+' 已核准請假 '+matches.length+' 人：'+matches.map(p=>p.name+'（'+reportEmployeeRole(p)+'）').join('、')+
       (proposed?'；已依正式代班安排帶入對應請假人員。':'；自行延時加班請選「無請假人員」，需要代班才選擇對應人員。')
      :date+' 未查到已核准請假人員；一般延時加班可直接申報，代班請先至請假管理核對。';
     leaveVerified=true;leaveVerifiedDate=date;
     if(forSelect.value||!editingOriginal)syncApprovedLeaveDate();
     refreshPairPeople();
    }catch(error){
     if(!el.isConnected||epoch!==leaveCandidateEpoch)return;
     leaveVerified=false;leaveVerifiedDate='';
     if(!prefill.leaveHandoffId&&!editingOriginal)
      forSelect.innerHTML='<option value="">'+(selectedRow()?.[0]==='代'?'請假資料尚未核對，請重新讀取':'無請假人員（自行延時加班）')+'</option>';
     const interrupted=error?.name==='AbortError'||/signal is aborted|aborted without reason|timed? out|逾時/i.test(String(error?.message||''));
     if(source)source.textContent=interrupted?
      '請假名單雲端讀取逾時；尚未送出加班，原選擇已保留。請重新核對正式請假名單。':
      '請假名單讀取失敗：'+String(error?.message||error)+'；尚未核對前不可建立新代班關聯。';
    }
   }
   async function refreshOfficialRosterHint(){
    const epoch=++rosterHintEpoch;
    if(!editingOriginal&&!prefill.leaveHandoffId&&!prefill.manualPlan&&(manuallySelectedType||manuallySelectedPeriod)){
     rosterHint.textContent='手動申報：可自行選擇日期、人員、加班類型與時段；正式儲存仍須核對出勤、班表及是否重複申報。';
     return;
    }
    // Original reports and verified leave handoffs already carry their context.
    // Actual save still checks the newest cloud attendance and official roster.
    if(editingOriginal||prefill.leaveHandoffId){
     rosterHint.textContent=editingOriginal?
      '儲存時核對最新打卡與班表。':
      '儲存時核對出勤及原代班。';
     return;
    }
    if(!typeOptions(dialogRuleConfig(),rows).length){
     rosterHint.textContent='雲端尚未建立加班類型；請先在「加班選項管理」自行新增類型與出勤時段，班表不會自動建立加班。';
     return;
    }
    const date=String(dateInput.value||''),empId=String(empSelect.value||'');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!empId){
     rosterHint.textContent='選擇人員及日期後，自動核對正式班別；排班不等於加班時數。';
     return;
    }
    rosterHint.textContent='正在核對 '+date+' 的正式班表…';
    try{
     const roster=await officialOvertimeRoster(empId,date);
     const shift=String(roster[date]??'').trim();
     if(!el.isConnected||epoch!==rosterHintEpoch||dateInput.value!==date||empSelect.value!==empId)return;
     if(calendarRange&&!isExplicitPeriod()){
      const chosenCategory=typeOptions(dialogRuleConfig(),rows).find(x=>x.name===kind.value)?.category;
      const currentCategory=manuallySelectedType?chosenCategory:([ '休','國' ].includes(chosenCategory)?chosenCategory:([ '休','國' ].includes(prefill.category)?prefill.category:'休'));
      const choice=monthlyPreplanPeriodChoice(roster,date,rows,currentCategory,kind.value,global.P79MonthlyRest);
      if(!manuallySelectedPeriod){
       if(choice.row&&(!manuallySelectedType||matchesReportType(choice.row,kind.value))){
        kind.value=ruleType(choice.row);refresh();select.value=String(choice.index);preview();
        rosterHint.textContent='已依 '+date+' '+choice.resolved.source+' 自動帶入 '+displayPeriodCode(choice.row)+'（8 小時預排）；正式儲存仍須核對出勤及額度。';
        el.querySelector('#p79OtStatus').textContent=date<planToday()?'已自動帶入原日期班別，請確認後正式補報。':'已自動帶入當日班別，請確認後儲存預排。';
        return;
       }
       select.value='';preview();
      }
      rosterHint.textContent='正式班表參考：'+(shift||'未確認')+'｜'+(manuallySelectedPeriod?'已保留手動選擇；儲存時以實際打卡核對':'請手動選擇加班類型與時段；原班別不阻擋手動補報');
      return;
     }
     lastOfficialShift=shift;lastRosterDate=date;lastRosterEmployee=empId;
     const allTypes=typeOptions(dialogRuleConfig(),rows);
     const employee=people.find(person=>String(person.empId)===String(empId));
     const rolePreset=preferredOvertimeTypeForRole(
      global.p79OvertimeContext?.config?.()||{},employee?reportEmployeeRole(employee):String(roleSelect.value||''),rows);
     // Never overwrite the configured job-title default with a roster guess.
     if(!isExplicitPeriod()&&!manuallySelectedType&&!prefill.preferredType&&!rolePreset){
      const suggested=['休','國','例'].includes(shift)?shift:
        ['早','中','晚'].includes(shift)?'延':'';
      const next=suggested?allTypes.find(option=>option.category===suggested):null;
      if(next)kind.value=next.name;
     }
     const category=allTypes.find(type=>type.name===kind.value)?.category||'';
     if(!isExplicitPeriod()){
      refresh();
      const choices=rows.map((row,index)=>({row,index}))
        .filter(({row})=>matches(row)&&matchesOfficialRosterPeriod(row));
      if(choices.length===1&&!manuallySelectedPeriod){
       select.value=String(choices[0].index);preview();
       rosterHint.textContent='正式班表 '+shift+'：已自動帶出唯一候選時段 '+displayPeriodCode(choices[0].row)+
         '；正式申報仍須符合完整實際打卡。';
      }else{
       // Do not reset a period manually selected during the async roster read.
       if(!manuallySelectedPeriod){select.value='';preview();}
       const available=rows.filter(matches).length;
       rosterHint.textContent=officialOvertimeTypeHint(shift,category,available>0)+
         (choices.length>1?' 已列出 '+choices.length+' 個正式班表相符的候選時段。':
          available&&!choices.length?' 已顯示雲端儲存的 '+available+' 個時段供核對，但無法由此班表自動選定。':'');
      }
     }else rosterHint.textContent=officialOvertimeTypeHint(shift,category,rows.some(matches));
     if(!isExplicitPeriod()&&!manuallySelectedPeriod){
      try{
       const attendanceMatch=await officialPunchPeriodChoice(empId,date,shift);
       if(el.isConnected&&epoch===rosterHintEpoch&&!manuallySelectedPeriod&&attendanceMatch){
        select.value=String(attendanceMatch.index);preview();
        rosterHint.textContent='已依正式上下班打卡自動帶入 '+displayPeriodCode(attendanceMatch.row)+
         '；請核對後再儲存，這不代表系統已自動核准加班。';
       }
      }catch(error){console.warn('正式打卡時段無法自動帶入，保留班表候選項目',error);}
     }
    }catch(error){
     if(!el.isConnected||epoch!==rosterHintEpoch)return;
     rosterHint.textContent='正式班表暫時無法即時核對，請勿把未確認的班別當作加班時數。';
    }
   }

   const findPrefill=(code,category)=>{const exact=rows.findIndex(r=>r[1]===code&&r[0]===category);if(exact>=0)return exact;if(category!=='延')return -1;const m=String(code||'').match(/(\d{2}(?::\d{2})?)-(\d{2}(?::\d{2})?)$/);if(!m)return -1;const candidates=rows.map((r,i)=>({r,i})).filter(({r})=>r[0]==='延'&&((hour(m[1])%1440===hour(r[6])%1440&&hour(m[2])%1440===hour(r[7])%1440)||(hour(m[1])%1440===hour(r[8]==='after'?r[4]:r[6])%1440&&hour(m[2])%1440===hour(r[8]==='after'?r[7]:r[5])%1440)));return candidates.length===1?candidates[0].i:-1;};
   const refresh=()=>{
    const previous=select.value;
    const choices=rows.map((row,index)=>({row,index}))
      .filter(({row})=>matches(row));
    const diagnostic=reportPeriodDiagnostic(cloudRuleSource,dialogRuleConfig(),kind.value);
    let reason='';
    if(!choices.length&&kind.value){
     if(diagnostic.archived)reason='雲端保留「'+kind.value+'」'+diagnostic.archived+
      ' 筆出勤時段，但目前是歷史封存，不開放新申報。管理員請至「加班選項管理」核對這些時段，按最下方「儲存加班類型與出勤時段」才會正式啟用；換算時數不變。';
     else if(diagnostic.deleted)reason='「'+kind.value+'」的 '+diagnostic.deleted+
      ' 筆時段已被管理員刪除／隱藏，系統不會自動恢復。';
     else if(diagnostic.otherNamed)reason='同一假別有 '+diagnostic.otherNamed+
      ' 筆其他加班類型名稱的時段，不能混用；請至加班選項管理核對類型名稱與時段。';
     else reason='雲端尚未儲存「'+kind.value+'」可供新申報的出勤時段，請至加班選項管理核對並儲存。';
    }
    const hintTarget=el.querySelector('#p79OtPeriodAvailabilityHint');
    if(hintTarget)hintTarget.textContent=reason;
    // Use the EXISTING refresh button for an explicit, scoped recovery when
    // all cloud periods for this active type are archived, not deleted.
    const refreshButton=el.querySelector('#p79OtReloadOptions');
    if(refreshButton){
     const canActivate=global.p79OvertimeContext?.canEditRules?.()&&
      diagnostic.configured&&diagnostic.archived>0&&diagnostic.active===0&&
      kind.value!==typeLabel.代;
     refreshButton.textContent=canActivate?
      '開放 '+diagnostic.archived+' 筆「'+kind.value+'」封存時段':'更新雲端時段選項';
    }
    // Display existing cloud periods even if roster cannot verify them.
    const hint=choices.length?'請選擇實際加班時段':diagnostic.archived?'此類型時段仍封存，尚未開放申報':!typeOptions(dialogRuleConfig(),rows).length?'請先新增加班類型及出勤時段':!kind.value?'請先選擇加班類型':'此類型尚未設定出勤時段';
    select.innerHTML='<option value="">'+hint+'</option>'+
      choices.map(({row,index})=>'<option data-ot-category="'+row[0]+'" data-ot-special="'+specialColorKind(row[1],ruleType(row))+'" value="'+index+'">'+
       esc(displayPeriodCode(row))+'</option>').join('');
    select.value=previous!==''&&choices.some(item=>String(item.index)===previous)?previous:'';
    preview();
   };
   function preview(){const r=selectedRow();const emptyLeave=forSelect.options?.[0];if(emptyLeave?.value===''&&!prefill.independentOvertime&&!prefill.leaveHandoffId&&!editingOriginal)emptyLeave.textContent=r?.[0]==='代'?'請選擇已核准請假人員':'無請假人員（自行延時加班）';syncSelectedLeaveWorkDate(r);const originalLocked=!!(prefill.lockOriginal&&prefill.savedReport&&prefill.reportId);for(const field of [kind,select,el.querySelector('#p79OtPreview')]){field.setAttribute?.('data-ot-category',r?.[0]||'');field.setAttribute?.('data-ot-special',r?specialColorKind(r[1],ruleType(r)):specialColorKind('',kind.value));}refreshPairPeople();forSelect.disabled=originalLocked||!!prefill.independentOvertime||(!canChooseManual&&(!!prefill.leaveHandoffId||!['代','延'].includes(r?.[0])));empSelect.disabled=originalLocked||!!prefill.leaveHandoffId&&r?.[0]==='代'&&!(prefill.allowedEmpIds?.length>1);if(empSelect.disabled)empSelect.value=String(prefill.empId||'');el.querySelector('#p79OtForWrap').style.display=prefill.independentOvertime?'none':canChooseManual||['代','延'].includes(r?.[0])?'flex':'none';if(prefill.independentOvertime)forSelect.value='';else if(prefill.leaveHandoffId||originalLocked)forSelect.value=String(prefill.forEmpId||'');else if(!['代','延'].includes(r?.[0]))forSelect.value='';el.querySelector('#p79OtPreview').textContent=r&&matches(r)?'出勤時段 '+displayPeriodCode(r)+(r[0]==='延'?'｜正常班 '+r[4]+'-'+r[5]:'')+'｜申報 '+r[2]+' 小時｜換算 '+(r[3]===''?'未設定':r[3]+' 小時'):(!typeOptions(dialogRuleConfig(),rows).length?'雲端尚未新增加班類型，請先按「＋新增／管理加班類型與時段」新增類型及時段':!kind.value?'請先選擇加班類型':rows.some(matches)?'尚未選定出勤時段，請核對班表或實際打卡':'此加班類型尚未建立出勤時段，請先到加班選項管理新增');if(r?.[0]==='代'){const worker=people.find(e=>String(e.empId)===String(empSelect.value)),target=people.find(e=>String(e.empId)===String(forSelect.value));el.querySelector('#p79OtPreview').textContent+='｜代班：'+(worker?.name||'未選擇')+'｜請假：'+(target?.name||'未選擇');}}
   const refreshTypes=()=>{const previous=kind.value,options=typeOptions(dialogRuleConfig(),rows);kind.innerHTML=(options.length?'':'<option value="">尚未新增任何加班類型</option>')+options.map(x=>'<option data-ot-category="'+x.category+'" data-ot-special="'+specialColorKind('',x.name)+'" value="'+esc(x.name)+'">'+esc(x.name)+'</option>').join('');if(options.some(x=>x.name===previous))kind.value=previous;refresh();};
   function syncApprovedLeaveDate(){
    const forId=String(forSelect.value||'');
    approvedDates=approvedLeaveDateChoices(leaveRecords,forId);
    const selectedRule=selectedRow();
    const originalExtensionReview=editingOriginal&&prefill.plannedReview===true&&!prefill.leaveHandoffId&&selectedRule?.[0]==='延';
    leaveDateWrap.style.display=forId&&['代','延'].includes(selectedRule?.[0])&&!originalExtensionReview?'flex':'none';
    leaveDateSelect.innerHTML='<option value="">'+(approvedDates.length?'請選核准請假日期':'沒有可核對的已核准請假日期')+'</option>'+approvedDates.map(d=>'<option value="'+d+'">'+d.replaceAll('-','/')+'</option>').join('');
    // 原申報的日期由已儲存申報鎖定；不得因另一人的核准請假資料未讀入而清空。
    // 不自動改選日期，也不改原先代班關聯。
    if(editingOriginal){
     dateInput.value=String(prefill.date||'');
     if(approvedDates.includes(dateInput.value))leaveDateSelect.value=dateInput.value;
     else leaveDateSelect.value='';
     return;
    }
    if(!forId)return;
    if(prefill.leaveHandoffId){
     syncSelectedLeaveWorkDate(selectedRule);
     const originalLeaveDate=String(prefill.coverDate||dateInput.value);
     if(approvedDates.includes(originalLeaveDate))leaveDateSelect.value=originalLeaveDate;
     leaveDateSelect.disabled=true;
     return;
    }
    if(approvedDates.includes(dateInput.value)){
     leaveDateSelect.value=dateInput.value;
     return;
    }
    if(approvedDates.length===1){
     dateInput.value=approvedDates[0];leaveDateSelect.value=approvedDates[0];
     el.querySelector('#p79OtStatus').textContent='已自動帶入 '+approvedDates[0]+' 的已核准請假日期，請核對代班與出勤時段。';
    }else{
     // 不能拿今天當作請假日期：多筆日期必須由使用者明確選擇。
     if(approvedDates.includes(prefill.date)&&String(prefill.forEmpId||'')===forId){
      dateInput.value=prefill.date;leaveDateSelect.value=prefill.date;
     }else{dateInput.value='';leaveDateSelect.value='';}
     el.querySelector('#p79OtStatus').textContent=approvedDates.length?'這位員工有 '+approvedDates.length+' 個核准請假日期，請先選擇正確日期，再儲存。':'目前無法核對這位員工的已核准請假紀錄，請先到請假系統查詢，不可沿用今天。';
    }
   }
   function autoSelectPeriodForCurrentType(){
    // An old employee or date cannot provide evidence for the newly chosen row.
    if(!prefill.attendance||!prefill.date||dateInput.value!==prefill.date||
       String(empSelect.value)!==String(prefill.empId||''))return;
    const matched=matchingReportPeriod(prefill.date,prefill.roster,prefill.attendance,rows,kind.value);
    const index=matched?rows.findIndex(r=>r[0]===matched[0]&&r[1]===matched[1]&&matchesReportType(r,kind.value)):-1;
    if(index>=0)select.value=String(index);
    else{
     select.selectedIndex=-1;select.value='';
     el.querySelector('#p79OtStatus').textContent='這個加班類型沒有與正式上下班打卡相符的時段，請核對考勤或更新雲端時段選項。';
    }
    preview();
   }
   function suggestBySelectedRole(){
    const person=people.find(e=>String(e.empId)===String(empSelect.value));
    const title=person?reportEmployeeRole(person):String(roleSelect.value||'');
    const recommended=preferredOvertimeTypeForRole(
     global.p79OvertimeContext?.config?.()||{},title,rows);
    roleTypeHint.textContent=recommended?
      '建議類型：'+recommended:'';
    const explicit=!!(prefill.savedReport||prefill.leaveHandoffId||
      prefill.preferredType||prefill.lockOriginal||(prefill.attendance&&prefill.code));
    // For a new report, an inferred category (休/延) is not an explicit choice.
    if(!recommended||explicit||editingOriginal||manuallySelectedType)return;
    if(!typeOptions(dialogRuleConfig(),rows).some(o=>o.name===recommended))return;
    // Change the suggested TYPE, never silently choose any period or
    // declare hours; the day-level formal roster check remains mandatory.
    if(kind.value!==recommended){
     kind.value=recommended;
     refresh();select.selectedIndex=-1;select.value='';preview();
     autoSelectPeriodForCurrentType();
    }
    el.querySelector('#p79OtStatus').textContent='已自動帶入職稱「'+title+'」設定的 '+recommended+'；請核對當日班表及實際出勤時段。';
   }
   roleSelect.onchange=()=>{if(calendarRange){select.value='';}manuallySelectedType=manualSelection||manuallySelectedType;manuallySelectedPeriod=manualSelection||manuallySelectedPeriod;refreshPairPeople();preview();suggestBySelectedRole();void refreshOfficialRosterHint();};
   kind.onchange=()=>{manuallySelectedType=true;manuallySelectedPeriod=false;prefill.preferredType='';select.value='';refresh();el.querySelector('#p79OtStatus').textContent='已選擇加班類型，請自行選擇實際出勤時段。';void refreshOfficialRosterHint();};
   select.onchange=()=>{manuallySelectedPeriod=true;preview();void refreshOfficialRosterHint();};
   forSelect.onchange=()=>{
    if(canChooseManual&&forSelect.value===manualOption){
     if(submissionBusy){forSelect.value=String(prefill.forEmpId||'');return;}
     const next=manualOvertimePrefill({date:dateInput.value,empId:empSelect.value,rule:selectedRow(),type:kind.value,note:el.querySelector('#p79OtNote').value});
     // Open an independent NEW draft. Do not save, cancel, advance or modify
     // the original pending handoff; no original report ID/date is reused.
     void openReport(next);return;
    }
    leaveSelectionExplicit=true;
    syncApprovedLeaveDate();preview();void refreshOfficialRosterHint();
   };
   leaveDateSelect.onchange=()=>{if(prefill.leaveHandoffId)return;dateInput.value=leaveDateSelect.value;refresh();void refreshOfficialRosterHint();};
   empSelect.onchange=()=>{if(calendarRange){select.value='';preview();}manuallySelectedType=manualSelection||manuallySelectedType;manuallySelectedPeriod=manualSelection||manuallySelectedPeriod;lastOfficialShift='';lastRosterEmployee='';refresh();suggestBySelectedRole();leaveVerified=false;void refreshOfficialLeaveCandidates();void refreshOfficialRosterHint();};
   dateInput.onchange=()=>{if(calendarRange){select.value='';preview();}if(prefill.leaveHandoffId){
     syncSelectedLeaveWorkDate(selectedRow());
     el.querySelector('#p79OtStatus').textContent='實際出勤日 '+dateInput.value+' 依所選時段核對；原請假日期不變。';
     return;
    }
    updateManualCalendarHint();manuallySelectedType=manualSelection||manuallySelectedType;manuallySelectedPeriod=manualSelection||manuallySelectedPeriod;lastOfficialShift='';lastRosterDate='';if(forSelect.value&&approvedDates.length)leaveDateSelect.value=approvedDates.includes(dateInput.value)?dateInput.value:'';refresh();leaveVerified=false;void refreshOfficialLeaveCandidates();void refreshOfficialRosterHint();};
   refreshTypes();el.querySelector('#p79OtStatus').textContent=typeOptions(dialogRuleConfig(),rows).length?'請選擇員工、日期與出勤時段。':'雲端目前沒有可用的加班類型。請按下方「＋新增／管理加班類型與時段」，先新增類型，再設定出勤時段。';
   if(prefill.empId||prefill.forEmpId){
    el.querySelector('#p79OtDate').value=prefill.date||el.querySelector('#p79OtDate').value;
    if(prefill.forEmpId)forSelect.value=String(prefill.forEmpId);
    const match=findPrefill(prefill.code,prefill.category);
    const categoryMatch=match>=0?match:rows.findIndex(r=>r[0]===prefill.category);
    if(categoryMatch>=0){kind.value=ruleType(rows[categoryMatch]);refresh();}
    if(match>=0){select.value=String(match);preview();}
    else if(prefill.code||prefill.requirePeriodSelection){select.selectedIndex=-1;select.value='';el.querySelector('#p79OtStatus').textContent=prefill.periodHint|| (prefill.code?'班表時段 '+prefill.code+' 尚無相符選項，請新增或選擇正確時段。':'代班已確認；班表無法推算時段，請自行選擇正確出勤時段。');}
    // 請假新增／代班安排已選過人員：依人資主檔自動帶入相同職稱，免再次手選。
    // 同時支援 jobTitle 與請假頁採用的 deptDetail，保留職稱下拉切換能力。
    prefillReportRole(roleSelect,people,prefill.empId);
    refreshPairPeople();empSelect.value=String(prefill.empId);syncApprovedLeaveDate();preview();
   }
   function applyPreferredType(){
    const requested=canonicalType(prefill.preferredType);if(!requested)return;
    if(!typeOptions(dialogRuleConfig(),rows).some(x=>x.name===requested)){select.selectedIndex=-1;select.value='';el.querySelector('#p79OtStatus').textContent='原選加班類型已變更，請重新選擇類型與出勤時段。';return;}
    kind.value=requested;refresh();
    const period=String(prefill.code||'').match(/(\d{2}(?::\d{2})?)-(\d{2}(?::\d{2})?)$/);
    const candidates=rows.map((r,i)=>({r,i})).filter(({r})=>matchesReportType(r,requested)&&(r[1]===prefill.code||period&&hour(period[1])%1440===hour(r[6])%1440&&hour(period[2])%1440===hour(r[7])%1440));
    if(candidates.length===1){select.value=String(candidates[0].i);preview();}
    else{select.selectedIndex=-1;select.value='';preview();el.querySelector('#p79OtStatus').textContent='已帶入「'+requested+'」，請選擇本位人員的出勤時段。';}
   }
   applyPreferredType();
   // Select only an active uniquely matching cloud rule; never invent overtime codes.
   if(prefill.sameDayCover&&prefill.expectedSplitRule){
    const wanted=prefill.expectedSplitRule;
    const candidates=rows.map((r,i)=>({r,i})).filter(({r})=>
     chosenMatchesLeaveSplit(r,wanted)&&typeOptions(dialogRuleConfig(),rows).some(x=>x.name===ruleType(r)));
    const byCover=candidates.filter(x=>x.r[0]==='代');
    const matches=byCover.length===1?byCover:candidates;
    if(matches.length===1){kind.value=ruleType(matches[0].r);refresh();select.value=String(matches[0].i);preview();}
    else{select.value='';select.selectedIndex=-1;preview();
     el.querySelector('#p79OtStatus').textContent=matches.length?'有多個符合的加班時段，請核對選擇。':'雲端沒有 '+wanted.overtimeStart+'–'+wanted.overtimeEnd+' 的有效 4 小時加班選項；不會寫入錯誤時段。';}
   }
   // Show the intended four-hour period even before the next day's first IN.
   // It is a plan only, never verified actual overtime or punch evidence.
   if(prefill.leaveHandoffId&&prefill.periodHint){
    const p=el.querySelector('#p79OtPreview');
    p?.insertAdjacentHTML('afterend','<div id="p79OtCoverPlanPreview" style="margin:7px 0;padding:9px;border:1px solid #93c5fd;border-radius:8px;background:#eff6ff;color:#1e40af;font-size:13px;font-weight:700">'+
     '原代班預排｜'+esc(prefill.periodHint)+'</div>');
   }
   if(prefill.leaveHandoffId&&!editingOriginal&&!canChooseManual){
    const previous=el.querySelector('#p79OtCoverPlanPreview')||el.querySelector('#p79OtPreview');
    previous?.insertAdjacentHTML('afterend',
     '<p id="p79OtChosenPeriodHelp" style="margin:5px 0;padding:6px;font-size:12px;color:#0f766e">'+
     '可選實際時段，保留原代班關聯。</p>');
   }
   if(canChooseManual){
    el.querySelector('#p79OtPreview').insertAdjacentHTML('afterend','<p style="font-size:12px;color:#0f766e">可選實際時段；本人加班才選「不沿用原代班」。</p>');
   }
   if(manualSelection){
    el.querySelector('#p79OtPreview').insertAdjacentHTML('afterend','<p style="font-size:12px;color:#0f766e">手動申報：自行選擇日期、人員及時段，不重複申報。</p>');
   }
   if(prefill.independentOvertime===true){
    el.querySelector('#p79OtPreview').insertAdjacentHTML('afterend',
     '<p id="p79OtIndependentNotice" style="padding:9px;border:1px solid #86efac;border-radius:8px;background:#f0fdf4;color:#166534;font-size:13px">'+
     '本人加班：不關聯原請假，原代班及班表保留。</p>');
   }
   suggestBySelectedRole();
   void refreshOfficialLeaveCandidates();
   void refreshOfficialRosterHint();
   if(!prefill.code&&prefill.requirePeriodSelection&&prefill.attendance)
    autoSelectPeriodForCurrentType();
   if(prefill.leaveHandoffId&&prefill.attendance&&!prefill.editPlannedOnly&&!prefill.manualPlan&&!manuallySelectedPeriod){
    const actual=actualPunchExtensionRule(Number(prefill.attendance.start),Number(prefill.attendance.end),String(dateInput.value),rows);
    if(actual){const index=rows.indexOf(actual);kind.value=ruleType(actual);refresh();select.value=String(index);preview();}
   }
   if(compactLeaveReview){
    const name=people.find(e=>String(e.empId)===String(prefill.empId))?.name||prefill.empId;
    const date=String(prefill.date||''),credit=String(prefill.overtimeDate||prefill.coverDate||date);
    const fmt=ms=>Number.isFinite(ms)?new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(ms)):'未確認';
    const summary=document.createElement('div');summary.className='p79-compact-review-summary';
    const person=document.createElement('strong');person.textContent=name+'（'+String(prefill.empId)+'）';
    const dates=document.createElement('div');dates.textContent='出勤日 '+date+(credit!==date?'｜加班歸屬日 '+credit:'');
    const punch=document.createElement('div');punch.className='p79-compact-review-punch';punch.textContent='上班 '+fmt(prefill.attendance?.start)+'　下班 '+fmt(prefill.attendance?.end);
    summary.append(person,dates,punch);el.querySelector('.p79-report-grid').before(summary);
   }
   if(editingOriginal&&prefill.plannedReview===true&&!compactLeaveReview){
    const time=ms=>Number.isFinite(ms)?new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(ms)):'不完整';
    const start=prefill.attendance?.start,end=prefill.attendance?.end;
    el.querySelector('#p79OtPreview').insertAdjacentHTML('afterend',
     '<div class="p79-planned-review-evidence" style="margin:8px 0;padding:10px;border:1px solid #a5b4fc;border-radius:8px;background:#eef2ff;color:#312e81;font-weight:700">'+
     '原預排 '+esc(prefill.originalReportCode||prefill.code||'')+'｜依完整打卡選擇 '+esc(prefill.code||'待選時段')+
     '｜打卡 '+time(start)+' ～ '+time(end)+'｜確認後沿用原 ID 正式儲存。'+
     '</div>');
   }
   if(editingOriginal){
    const evidence=prefill.originalReportEvidence;
    if(evidence&&!compactLeaveReview){
     const time=ms=>Number.isFinite(ms)?new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(ms)):'未確認';
     const originalText=['原申報 '+String(evidence.code||prefill.originalReportCode||''),evidence.declaredHours!=null?'申報 '+evidence.declaredHours+' 小時':'',evidence.convertedHours!=null&&evidence.convertedHours!==''?'換算 '+evidence.convertedHours+' 小時':'','實際打卡 '+time(prefill.attendance?.start)+' ～ '+time(prefill.attendance?.end)].filter(Boolean).join('｜');
     el.querySelector('#p79OtPreview').insertAdjacentHTML('afterend','<p style="font-size:13px;color:#334155">'+esc(originalText)+'</p>');
    }
    // A saved report can change its hours/note, but not its original employee or date.
    dateInput.readOnly=true;
    empSelect.disabled=true;
    roleSelect.disabled=true;
    el.querySelector('#p79OtStatus').textContent=compactLeaveReview?(prefill.leaveIndependentPlanReview?'確認後正式申報本人加班，原代班仍待核對。':'確認後沿用原申報編號正式儲存。'):prefill.editPlannedOnly===true?'修改原預排；儲存後仍未正式申報，不需要完整打卡。':prefill.plannedReview===true?'原預排已有打卡，請確認實際工作、休息時間及原申報時段；送出後沿用原申報 ID，不建立第二筆。':'修改原正式申報：保留員工與日期，請選擇正確時段或修改備註後儲存。';
   }
   el.insertAdjacentHTML('beforeend',' <button id="p79OtManageOptions" type="button" style="margin-left:10px;padding:10px;border:1px solid #0369a1;border-radius:8px">＋新增／管理加班類型與時段</button>');el.querySelector('#p79OtManageOptions').onclick=openRules;el.querySelector('#p79OtManageOptions').style.display=global.p79OvertimeContext?.canEditRules?.()?'inline-block':'none';
   function applyReportRows(nextRows){
    const previous=selectedRow(),previousType=kind.value;
    cloudRuleSource=nextRows;
    rows=specialRows(reportRowsForDialog(nextRows),dialogRuleConfig(),extra);refreshTypes();
    if(manuallySelectedType||manuallySelectedPeriod){
     kind.value=typeOptions(dialogRuleConfig(),rows).some(t=>t.name===previousType)?previousType:'';
     select.value='';refresh();
     const index=manualOvertimeRuleIndex(rows,kind.value,previous);
     select.value=index>=0?String(index):'';
     preview();
     if(previous&&index<0)el.querySelector('#p79OtStatus').textContent='原手動選擇的時段已變更，請重新點選；不會自動改成其他時段。';
     void refreshOfficialRosterHint();return;
    }
    suggestBySelectedRole();
    const code=previous?.[1]||prefill.code,category=previous?.[0]||prefill.category;
    const index=findPrefill(code,category);
    if(index>=0){if(!matches(rows[index])){kind.value=ruleType(rows[index]);refresh();}select.value=String(index);preview();}
    else if(code||prefill.requirePeriodSelection){select.selectedIndex=-1;select.value='';preview();}
    if(prefill.preferredType&&!previous)applyPreferredType();
    void refreshOfficialRosterHint();
   }
   const optionsSaved=()=>{if(el.isConnected)applyReportRows(reportRules());};
   el.insertAdjacentHTML('beforeend','<button id="p79OtReloadOptions" type="button">更新雲端時段選項</button>');
   // The selector was first rendered before this button existed; refresh its
   // label now without changing the selected overtime period.
   refresh();
   el.querySelector('#p79OtReloadOptions').onclick=async()=>{
    const button=el.querySelector('#p79OtReloadOptions');if(button.disabled)return;
    const selectedType=String(kind.value||'');
    button.disabled=true;
    try{
     const loaded=await loadRules();
     if(!el.isConnected)return;
     const diagnostic=reportPeriodDiagnostic(loaded.rows,loaded.config,selectedType);
     const mayReactivate=global.p79OvertimeContext?.canEditRules?.()&&
      diagnostic.configured&&diagnostic.archived>0&&diagnostic.active===0&&
      selectedType!==typeLabel.代;
     if(mayReactivate){
      const archivedKeys=new Set(loaded.config[ARCHIVED_CONFIG]||[]);
      const hiddenKeys=new Set(loaded.config[HIDDEN_MANAGER_RULES]||[]);
      const affected=loaded.rows.filter(row=>ruleType(row)===selectedType&&
       archivedKeys.has(ruleKey(row))&&!hiddenKeys.has(ruleKey(row)));
      if(affected.length){
       const approved=global.confirm('雲端目前保留「'+selectedType+'」'+affected.length+
        ' 筆歷史封存的出勤時段。\\n確定只將這些時段重新開放給新加班申報嗎？'+
        '\\n原換算時數不變，已刪除的時段不會恢復；正式儲存仍須核對打卡與班表。');
       if(approved){
        if(kind.value!==selectedType)throw Error('加班類型已切換，請重新核對後操作');
        // Confirm cloud settings have not been changed by another administrator.
        const current=await loadRules();
        if(JSON.stringify(current.config)!==JSON.stringify(loaded.config)||
           JSON.stringify(current.rows)!==JSON.stringify(loaded.rows))
         throw Error('加班選項已在其他地方更新，請重新讀取後核對');
        const recoveryKeys=new Set(affected.map(ruleKey));
        const nextConfig={...current.config,
         [ARCHIVED_CONFIG]:(current.config[ARCHIVED_CONFIG]||[]).filter(key=>!recoveryKeys.has(key))};
        if(new TextEncoder().encode(JSON.stringify(nextConfig)).length>8800)
         throw Error('雲端設定已達安全容量上限，尚未變更');
        await saveOvertimeConfig(nextConfig,current.config);
        const checked=await loadRules();
        const active=new Set(activeReportRows(checked.rows,checked.config).map(ruleKey));
        if(!affected.every(row=>active.has(ruleKey(row))))
         throw Error('雲端尚未確認這些時段全部啟用，請重新核對，不要重複新增');
        syncCloudOvertimeConfig(checked.config);
        try{global.p79OvertimeContext.persistConfig?.();}catch(error){console.warn('雲端已確認，畫面快取更新失敗',error);}
        applyReportRows(checked.rows);
        el.querySelector('#p79OtStatus').textContent='✅ 雲端已確認開放「'+selectedType+
         '」'+affected.length+' 筆出勤時段；請選擇實際加班時段後申報。';
        return;
       }
      }
     }
     syncCloudOvertimeConfig(loaded.config);
     try{global.p79OvertimeContext.persistConfig?.();}catch(error){console.warn('加班選項快取更新失敗',error);}
     applyReportRows(loaded.rows);
     el.querySelector('#p79OtStatus').textContent=!typeOptions(dialogRuleConfig(),rows).length?
      '雲端尚未新增加班類型，請至加班選項管理核對。':
      !rows.length?'雲端已有加班類型，但尚未有可申報的出勤時段。':
      '已更新 '+rows.length+' 筆可申報的出勤時段。';
    }catch(error){if(el.isConnected)el.querySelector('#p79OtStatus').textContent='選項更新失敗：'+error.message;}
    finally{button.disabled=false;}
   };
   // Initial options already come from authoritative config. A duplicate
   // background read previously overwrote rendered choices and caused flicker.
   // Only the explicit refresh button should refetch and redraw this dialog.
   if(prefill.code&&findPrefill(prefill.code,prefill.category)<0){
    const diagnostic=reportPeriodDiagnostic(cloudRuleSource,dialogRuleConfig(),
     canonicalType(prefill.preferredType)||typeLabel[prefill.category]||kind.value);
    if(diagnostic.archived)
     el.querySelector('#p79OtStatus').textContent='雲端核對：'+diagnostic.archived+
      ' 筆對應時段仍是歷史封存，須在加班選項管理核對並儲存啟用，才能申報。';
   }
   global.addEventListener?.('p79-overtime-options-saved',optionsSaved);
   el.p79Cleanup=()=>global.removeEventListener?.('p79-overtime-options-saved',optionsSaved);
   el.onclose=()=>{el.p79Cleanup();el.remove();};
   if(prefill.manualPlan===true){
    el.querySelector('#p79OtStage').textContent='儲存預排';
    if(calendarRange){dateInput.min=calendarRange.min;dateInput.max=calendarRange.max;updateManualCalendarHint();}
    else{
     if(prefill.editPlannedOnly!==true&&!prefill.manualDateMonth&&!prefill.monthlyRestPlanMonth)dateInput.min=planToday();
     const month=String(prefill.manualDateMonth||prefill.monthlyRestPlanMonth||'');
     if(/^\\d{4}-(0[1-9]|1[0-2])$/.test(month)){const [y,m]=month.split('-').map(Number);dateInput.min=month+'-01';dateInput.max=month+'-'+String(new Date(y,m,0).getDate()).padStart(2,'0');}
    }
   }
   if(prefill.readonlyWrongDate===true){
    const reason='原預排仍在 '+String(prefill.coverDate||'原請假日')+
     '，實際出勤日 '+String(prefill.date||'')+'、加班歸屬日 '+String(prefill.overtimeDate||prefill.coverDate||prefill.date||'')+
     '。已顯示加班候選時段，但原申報 ID 尚待授權更正；不可建立重複預排。';
    el.querySelector('#p79OtStatus').textContent=reason;
    const stage=el.querySelector('#p79OtStage');
    stage.textContent='原預排日期待更正（不可重複儲存）';
    stage.disabled=true;stage.title=reason;
   }
   if(prefill.savedReport&&prefill.reportId)el.querySelector('#p79OtStage').textContent=prefill.editPlannedOnly===true?'儲存預排修改':prefill.plannedReview===true?'確認正式申報':'儲存原申報修改';
   if(prefill.note)el.querySelector('#p79OtNote').value=String(prefill.note);
   // 正式核對只能用與完整上/下班打卡一致的規則；不接受預排快取的舊班別。
   function verifyPlannedReviewSelection(selected){
    if(prefill.plannedReview!==true)return;
    const start=Number(prefill.attendance?.start),end=Number(prefill.attendance?.end);
    if(isElectionRule(selected)){
     const issue=electionRuleIssue(start,end,prefill.date,selected,prefill.roster||{});
     if(issue)throw Error(issue);
     return false;
    }
    const match=global.P79OvertimeShiftMatch?.resolve?.({
     date:prefill.date,roster:prefill.roster||{},
     report:{category:selected?.[0]||'',typeName:ruleType(selected)},
     rules:[selected],start,end,attendanceIssue:false
    });
    if(match?.state==='completed'&&match?.confirmed===true&&
       match?.suggested?.code===selected?.[1]&&match?.suggested?.category===selected?.[0])return false;
    if(manualPlannedReviewCovers(start,end,prefill.date,selected))return true;
    throw Error('實際打卡未完整涵蓋所選加班時段，請核對。');
   }
   let submissionBusy=false;
   const leaveReviewClose=compactLeaveReview?el.querySelector('.p79-ot-dialog-header button'):null;
   if(compactLeaveReview)el.addEventListener('cancel',event=>{if(submissionBusy)event.preventDefault();});
   // A temporarily blocked worker should not prevent filing for everyone else.
   // This only rearranges the pending handoff queue; NO overtime is saved,
   // approved, or marked completed by the skip action.
   if(!editingOriginal&&prefill.editPlannedOnly!==true&&prefill.leaveHandoffId&&typeof global.p79OvertimeContext?.deferReport==='function'&&
      typeof global.p79OpenLeaveOvertimeHandoff==='function'){
    const saveButton=el.querySelector('#p79OtStage');
    saveButton.insertAdjacentHTML('afterend',
     ' <button id="p79OtDefer" type="button" style="margin-left:8px;padding:9px 12px;border:1px solid #64748b;background:#f1f5f9;color:#334155;border-radius:8px">暫存此筆，處理下一位</button>');
    const skip=el.querySelector('#p79OtDefer');
    skip.onclick=async()=>{
     if(submissionBusy){el.querySelector('#p79OtStatus').textContent='申報正在核對或寫入，請在本次結果確認後再切換，避免遺失回覆。';return;}
     skip.disabled=true;
     try{
      const outcome=global.p79OvertimeContext.deferReport({
       leaveId:prefill.leaveHandoffId,empId:prefill.empId,date:prefill.date,forEmpId:prefill.forEmpId
      });
      if(!outcome?.moved){el.querySelector('#p79OtStatus').textContent=outcome?.reason||'本筆已保留，沒有下一位待申報人員';return;}
      closeConfirmedReportDialog(el);
      try{await global.p79OpenLeaveOvertimeHandoff(true);}
      catch(error){console.warn('已暫存待申報；下一位開啟失敗',error);
       global.alert?.('本筆仍在待申報清單；下一位視窗未成功開啟，可按「集中核對加班」接續。');}
     }finally{skip.disabled=false;}
    };
   }
   el.querySelector('#p79OtStage').onclick=async()=>{
    if(prefill.readonlyWrongDate===true)return;
    if(submissionBusy)return;
    submissionBusy=true;let completed=false;
    if(leaveReviewClose)leaveReviewClose.disabled=true;
    const stageButton=el.querySelector('#p79OtStage');stageButton.disabled=true;
    el.querySelector('#p79OtStatus').textContent='正在核對最新出勤、班表與加班設定…';
    try{
     let date=el.querySelector('#p79OtDate').value;const empId=el.querySelector('#p79OtEmp').value;
     if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!empId)throw Error('請選擇員工與日期');
     const calendarIssue=manualPlanDateIssue(date,calendarRange,planToday());
     if(calendarIssue){updateManualCalendarHint();throw Error(calendarIssue);}
     let manualMonthlyFormal=!!calendarRange&&date<planToday();
     const chosen=selectedRow();if(!chosen)throw Error('請先選擇正確出勤時段；若沒有符合的選項，請新增加班規則');
     const sourceWorkDate=String(prefill.workDate||prefill.date||date);
     const selectedWorkDate=prefill.actualCoverCandidate?selectedLeaveWorkDate(prefill,chosen,empId,editingOriginal):sourceWorkDate;
     const shiftedCoverDate=!!prefill.leaveHandoffId&&selectedWorkDate!==sourceWorkDate;
     if(shiftedCoverDate){
      date=selectedWorkDate;dateInput.min=date;dateInput.max=date;dateInput.value=date;
     }
     if(prefill.monthlyRestEightHour===true||prefill.monthlyRestPlanMonth){
      const issue=global.P79MonthlyRest?.monthlyRestHoursIssue?.(chosen);
      if(issue){const message=(people.find(e=>String(e.empId)===String(empId))?.name||empId)+'｜'+date+'｜'+issue;global.alert?.('申報時段警示：\n'+message);throw Error(message);}
     }
     if(prefill.independentOvertime===true&&
        (date!==String(prefill.date||'')||empId!==String(prefill.empId||'')))
      throw Error('本人班別延時申報不可更換原選員工或日期，請重新開啟申報。');
     if(prefill.leaveHandoffId&&date!==selectedWorkDate)
      throw Error('原請假／加班歸屬日 '+String(prefill.overtimeDate||prefill.coverDate||prefill.date)+
       '，實際出勤日 '+String(prefill.workDate||prefill.date)+'；不能把上班日期改成請假日。');
     // Keep the approved leave association unless the operator explicitly chooses independent filing.
     const expected=prefill.leaveHandoffId?prefill.expectedSplitRule:null;
     let deletedLeaveIndependent=false;
     if(prefill.leaveHandoffId&&!editingOriginal&&chosen[0]==='延'&&!prefill.savedReport&&!prefill.reportId&&
        !approvedDates.includes(String(prefill.coverDate||prefill.overtimeDate||date))){
      const beforeSelection=JSON.stringify([dateInput.value,empSelect.value,kind.value,select.value,forSelect.value]);
      const freshLeave=await officialOvertimeMonthData(date,true);
      if(!el.isConnected||beforeSelection!==JSON.stringify([dateInput.value,empSelect.value,kind.value,select.value,forSelect.value]))throw Error('核對期間申報內容已變更，請重新儲存');
      if(Array.isArray(freshLeave.leaveRecords))approvedDates=approvedLeaveDateChoices(freshLeave.leaveRecords,prefill.forEmpId);
      if(deletedLeaveExtensionEligible(freshLeave,prefill,empId,date,chosen,editingOriginal)){
       if(!global.confirm('正式資料已無原請假及代班安排。是否依本人正式班別申報延時加班？不會重建原請假或代班。'))throw Error('已取消本人加班申報，未寫入');
       deletedLeaveIndependent=true;
      }
     }
     const actualLinked=!!prefill.actualCoverCandidate&&!deletedLeaveIndependent&&
      matchesActualLeaveCover(prefill,chosen,empId,editingOriginal);
     const filingRelation=overtimeFilingRelation(prefill,chosen,actualLinked,deletedLeaveIndependent);
     const independentFiling=filingRelation.independent,linkedPeriodDiffers=filingRelation.linkedPeriodDiffers;
     if(shiftedCoverDate&&!independentFiling&&!actualLinked)throw Error('跨日出勤須依原代班或本人加班關聯核對，未送出申報。');
     if(independentFiling&&chosen[0]==='代')
      throw Error('代班類型必須符合請假代班關聯；請選擇實際延時或休假日加班的時段。');
     // New manual selections are checked by the authoritative GAS.
     // Existing linked reports retain the authorized correction flow.
     if(!deletedLeaveIndependent&&prefill.sameDayCover&&expected&&!chosenMatchesLeaveSplit(chosen,expected)&&
        (editingOriginal||prefill.editPlannedOnly===true))
      throw Error('原代班申報須保留正確時段與關聯；請依原紀錄的正式修改程序核對，未覆蓋原申報。');
     const manualCoverage=verifyPlannedReviewSelection(chosen)===true;
     if(prefill.editPlannedOnly===true&&((prefill.leaveHandoffId&&!['延','代'].includes(chosen[0]))||(!prefill.leaveHandoffId&&chosen[0]==='代')))throw Error('請保留原代班關聯，另行核對申報類型');
     const selectionKey=()=>JSON.stringify([dateInput.value,empSelect.value,kind.value,select.value,forSelect.value,el.querySelector('#p79OtNote').value,selectedRow(),!!prefill.independentOvertime]);
     const selection=selectionKey();
     const validationRequest={empId,date,
      overtimeDate:actualLinked?prefill.actualCoverCandidate.overtimeDate:independentFiling?date:(prefill.overtimeDate||date),
      coverDate:independentFiling?date:(prefill.coverDate||date),
      leaveHandoffId:independentFiling?'':(prefill.leaveHandoffId||''),
      ...(prefill.sameDayCover&&!independentFiling&&!actualLinked?{coverPeriodMode:'same-day'}:{})};
     // Existing independent planned-review edits can be durably staged
     // BEFORE network validation. Leave-linked, cross-date and manual monthly
     // plans keep their original synchronous validation/handoff workflow.
     if(!prefill.leaveIndependentPlanReview&&!isElectionRule(chosen)&&!manualCoverage&&global.P79OvertimeUploadQueue?.available?.()&&prefill.savedReport&&prefill.reportId&&prefill.plannedReview===true&&
        !prefill.leaveHandoffId&&!prefill.forEmpId&&(chosen[0]!=='延'||!forSelect.value)&&!prefill.monthlyRestPlanMonth&&prefill.manualPlan!==true&&
        String(prefill.empId)===String(empId)&&String(prefill.date)===date&&
        validationRequest.overtimeDate===date&&validationRequest.coverDate===date&&['休','例','國','延'].includes(chosen[0])){
      const start=Number(prefill.attendance?.start),end=Number(prefill.attendance?.end);
      if(!(end>start))throw Error('原申報需完成上下班打卡才能確認修改時段');
      const issue=ruleAttendanceIssue(start,end,date,chosen);if(issue)throw Error(issue);
      const draft={...validationRequest,id:String(prefill.reportId),preventReplace:true,plannedReview:true,manualPlan:false,
       expectedOriginalCode:String(prefill.originalReportCode||''),expectedOriginalCategory:String(prefill.originalReportCategory||''),
       expectedPunchStart:start,expectedPunchEnd:end,rule:report(chosen),forEmpId:'',forName:'',
       note:el.querySelector('#p79OtNote').value,createdAt:Date.now(),gasUrl:auth().url,autoSave:true};
      await global.P79OvertimeUploadQueue.enqueue(draft);
      // Successful enqueue means LOCAL persistence only, never formal filing.
      completed=true;try{sessionStorage.removeItem(KEY);}catch(_){}
      closeConfirmedReportDialog(el);
      return;
     }
     // Always read the current official rule table during preflight, including
     // original planned-review edits. Reuse this already verified snapshot
     // instead of performing a second GET after the Save spinner appears.
     const validation=await prepareSaveValidation(validationRequest,true,(attempt,total,seconds)=>{
      if(!el.isConnected||selectionKey()!==selection)
       throw Error('申報視窗已關閉或內容已變更，取消重新核對。');
      el.querySelector('#p79OtStatus').textContent='雲端正在處理其他資料，未寫入加班；自動重試核對 '+attempt+'/'+total+'（約 '+seconds+' 秒後）…';
     });
     // A completed same-day IN/OUT pair can be filed just like an earlier day.
     if(calendarRange&&date===planToday()&&reportAttendancePairs(validation.cloud.records,empId,date,report(chosen)).length>0)manualMonthlyFormal=true;
     if(prefill.editPlannedOnly===true&&validation.cloud?.capabilities?.plannedOvertimeEditV1!==true)throw Error('正式後端尚未支援修改預排，原預排保留。');
     if(manualCoverage&&validation.cloud?.capabilities?.manualOvertimeCoverageV1!==true)throw Error('正式後端尚未支援實際加班時段核對，原預排保留。');
     // Older GAS stores only the punch/work date. Never silently credit 04-08 to 11/08.
     if(validationRequest.coverPeriodMode==='same-day'&&validation.cloud?.capabilities?.sameDayCoverFourHourV1!==true)
      throw Error('正式 GAS 尚未部署同日兩位各 4 小時代班申報驗證；保留申報資料，禁止寫入錯誤日期或時段。');
     if(validationRequest.overtimeDate!==date&&validation.cloud?.capabilities?.nightCoverOvertimeAccountingV1!==true)
      throw Error('正式 GAS 尚未支援跨日加班歸屬日 '+validationRequest.overtimeDate+'（出勤日 '+date+'）；保留代班安排，禁止錯日送出申報。');
     if(selectionKey()!==selection)throw Error('核對期間申報內容已變更，請確認內容後再次儲存');
     // Deleted builtin types remain in GAS only to preserve OLD reports.
     // Reject NEW submissions from stale browser tabs even before backend POST.
     {
      const latest=validation.rules,selected=chosen;
      const active=activeReportRows(latest.rows,latest.config);
      const stillActive=typeOptions(latest.config,active).some(option=>option.name===ruleType(selected));
      const known=active.some(row=>JSON.stringify(report(row))===JSON.stringify(report(selected)));
      const transientSpecial=specialTypes.some(([name])=>name===ruleType(selected));
      if(!stillActive||!known&&(editingOriginal||!transientSpecial))
       throw Error('所選加班類型或時段已從雲端刪除、停用或換算已更新，請重新讀取雲端選項後核對。');
     }
     const selectedCategoryNow=chosen?.[0];
     if((independentFiling||actualLinked||linkedPeriodDiffers)&&chosen[0]==='延'){
      const ownRoster=validation.cloud.schedules.find(row=>
       String(row.empId).trim().toUpperCase()===String(empId).trim().toUpperCase())?.schedule||{};
      const shiftIssue=independentShiftOvertimeIssue(ownRoster[date],chosen);
      if(shiftIssue){
       const freshPairs=reportAttendancePairs(validation.cloud.records,empId,date,report(chosen));
       const actual=validation.cloud?.capabilities?.actualPunchCoverV1===true&&prefill.leaveHandoffId&&!independentFiling&&freshPairs.length===1?
        actualPunchExtensionRule(freshPairs[0].start,freshPairs[0].end,date,activeReportRows(validation.rules.rows,validation.rules.config)):null;
       if(!actual||JSON.stringify(report(actual))!==JSON.stringify(report(chosen)))throw Error(shiftIssue);
      }
     }
     if(independentFiling&&validationRequest.leaveHandoffId)
      throw Error('本人加班不能錯誤關聯原請假單。');
     // Explicit dialog submissions honor the selected overtime category and period.
     // Do not reject them based on the normal roster category. Automatic
     // period suggestions and actual-punch/leave-link verification remain separate.
     // 已存在的平日延時加班預排，只核對同一張申報、同一員工、日期與原代班關聯；
     // 請假資料缺漏不可抹去原申報日期。新申報及真正請假代班仍須核對核准請假日。
     const originalExtensionReview=editingOriginal&&prefill.plannedReview===true&&!prefill.leaveHandoffId&&chosen?.[0]==='延'&&
       String(prefill.empId||'')===String(empId)&&String(prefill.date||'')===date&&
       String(prefill.forEmpId||'')===String(forSelect.value||'');
     if(prefill.editPlannedOnly!==true&&!independentFiling&&!originalExtensionReview&&['代','延'].includes(chosen?.[0]))validateLeaveLinkedOvertimeDate(
      date,forSelect.value,approvedDates,prefill.leaveHandoffId?selectedWorkDate:'',
      prefill.leaveHandoffId?String(prefill.coverDate||prefill.overtimeDate||''):'');
     // A moved date must be verified against fresh official punches; never reuse
     // the source-day pair or auto-convert a past day to a planned report.
     if(shiftedCoverDate&&global.P79AttendanceV6?.buildShifts){
      const rule=report(chosen),pairs=reportAttendancePairs(validation.cloud.records,empId,date,rule);
      if(pairs.length!==1)throw Error('實際出勤日 '+date+' 未有唯一完整打卡配對，未送出申報');
      const issue=ruleAttendanceIssue(pairs[0].start,pairs[0].end,date,chosen);
      if(issue)throw Error(reportAttendanceIssueDetail(issue,pairs[0].start,pairs[0].end,date,rule));
     }
     if(prefill.attendance&&String(prefill.empId)===String(empId)&&prefill.date===date){
      if(editingOriginal){const issue=ruleAttendanceIssue(prefill.attendance.start,prefill.attendance.end,date,chosen);if(issue)throw Error(issue);}
      else if(global.P79AttendanceV6?.buildShifts){
       const rule=report(chosen),freshPairs=reportAttendancePairs(validation.cloud.records,empId,date,rule);
       if(freshPairs.length>1)throw Error('所選時段有多組正式出勤配對，請先在出勤表核對');
       if(freshPairs.length===1){
        const pair=freshPairs[0],issue=ruleAttendanceIssue(pair.start,pair.end,date,chosen);
        if(issue)throw Error(reportAttendanceIssueDetail(issue,pair.start,pair.end,date,rule));
       }else if(date<new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date()))throw Error('正式雲端未讀到所選時段的完整打卡，未使用開窗時的舊資料');
      }else{const issue=ruleAttendanceIssue(prefill.attendance.start,prefill.attendance.end,date,chosen);if(issue)throw Error(issue);}
     }
     const editingExisting=Boolean(prefill.savedReport&&prefill.reportId&&String(prefill.empId)===String(empId)&&prefill.date===date);
     if(editingOriginal&&!editingExisting)throw Error('修改正式申報不可更換員工或日期，請重新開啟原紀錄。');
     if(editingExisting&&prefill.editPlannedOnly!==true&&!(prefill.attendance?.end>prefill.attendance?.start))throw Error('原申報需完成上下班打卡才能確認修改時段；目前只顯示暫估');
     let manualFormalSnapshot=null;
     if(prefill.monthlyRestPlanMonth){
      if(prefill.manualPlan!==true||typeof prefill.validateMonthlyRestPlan!=='function')throw Error('缺少未休預排核對程序');
      const fresh=await prefill.validateMonthlyRestPlan({empId,date,rule:chosen,formal:manualMonthlyFormal});
      if(manualMonthlyFormal)manualFormalSnapshot=fresh;
      if(!el.isConnected||selectionKey()!==selection)throw Error('申報內容已變更，請重新核對');
     }else if(manualMonthlyFormal){
      const ctx=global.p79MonthlyRestContext,api=global.P79MonthlyRest;
      if(!ctx?.snapshot||!api?.manualRestFormalIssue)throw Error('正式未休補報核對模組尚未載入，請重新整理');
      const employee=ctx.employees?.().find(e=>String(e.empId).trim().toUpperCase()===String(empId).trim().toUpperCase());
      manualFormalSnapshot=await ctx.snapshot(date.slice(0,7),false,false,true);
      const issue=api.manualRestFormalIssue(manualFormalSnapshot,employee,date.slice(0,7),date,chosen,planToday());
      if(issue)throw Error(issue);
      if(!el.isConnected||selectionKey()!==selection)throw Error('申報內容已變更，請重新核對');
     }
     if(manualMonthlyFormal&&!manualFormalSnapshot?.saveContext?.ready)throw Error('正式補報版本尚未確認，未送出');
     const selectedCategory=chosen[0];
     const pair=prefill.editPlannedOnly===true?{forEmpId:String(prefill.forEmpId||''),forName:''}:independentFiling?{forEmpId:'',forName:''}:editingOriginal&&!['代','延'].includes(selectedCategory)
      ?{forEmpId:String(prefill.forEmpId||''),forName:''}
      :reportPair(prefill.leaveHandoffId?'代':selectedCategory,empId,prefill.leaveHandoffId?prefill.forEmpId:forSelect.value,people);
     const formalNote=manualMonthlyFormal?global.P79MonthlyRest?.backfillContext?.(date.slice(0,7),planToday())?.note:'';
     if(manualMonthlyFormal&&!formalNote)throw Error('缺少正式補報歸屬月份，未送出');
     const enteredNote=el.querySelector('#p79OtNote').value;
     const draft=Object.assign(validationRequest,{monthlyRestEightHour:prefill.monthlyRestEightHour===true||!!prefill.monthlyRestPlanMonth||manualMonthlyFormal,id:editingExisting?String(prefill.reportId):crypto.randomUUID(),manualPlan:prefill.manualPlan===true&&!manualMonthlyFormal,manualMonthlyFormal,editPlannedOnly:prefill.editPlannedOnly===true,manualReviewCoverage:manualCoverage,preventReplace:editingExisting,plannedReview:editingExisting&&prefill.plannedReview===true,leaveIndependentPlanReview:prefill.leaveIndependentPlanReview===true,expectedOriginalCode:editingOriginal?String(prefill.originalReportCode||''):'',expectedOriginalCategory:editingOriginal?String(prefill.originalReportCategory||''):'',expectedPunchStart:editingOriginal?Number(prefill.attendance?.start):null,expectedPunchEnd:editingOriginal?Number(prefill.attendance?.end):null,empId,date,rule:report(chosen),...pair,note:manualMonthlyFormal?[formalNote,enteredNote&&enteredNote!==prefill.note?enteredNote:''].filter(Boolean).join('／'):enteredNote||(independentFiling&&prefill.leaveHandoffId?'本人加班（非代班）':''),createdAt:Date.now(),gasUrl:auth().url,autoSave:true,leaveHandoffId:validationRequest.leaveHandoffId});
     try{
      const pending=editingExisting?null:JSON.parse(sessionStorage.getItem(KEY)||'null');
      const matches=prior=>prior&&(!prior.gasUrl||prior.gasUrl===draft.gasUrl)&&
       String(prior.empId)===String(draft.empId)&&String(prior.date)===String(draft.date)&&
       String(prior.forEmpId||'')===String(draft.forEmpId||'')&&
       String(prior.note||'')===String(draft.note||'')&&
       String(prior.leaveHandoffId||'')===String(draft.leaveHandoffId||'')&&
       JSON.stringify(prior.rule)===JSON.stringify(draft.rule);
      // A deferred worker keeps their original ID even after subsequent
      // workers have used the single-form draft storage slot.
      const saved=matches(pending)?pending:matches(prefill.pendingDraft)?prefill.pendingDraft:null;
      if(saved?.id){draft.id=saved.id;draft.createdAt=saved.createdAt;}
     }catch(ignore){}
     sessionStorage.setItem(KEY,JSON.stringify(draft));
     if(typeof global.p79OvertimeContext?.saveReport==='function'){
      const button=stageButton;button.disabled=true;el.querySelector('#p79OtStatus').textContent='正在確認出勤時段並儲存加班…';
      try{
       // The up-to-date rule was checked above. Do not block confirmed
       // posting on a redundant network read with another timeout.
       // Retry only an authoritative, no-write edit-lock refusal. Never
       // replay a timeout or unknown POST result; preserve the original ID.
       let result,confirmedIndependent=false;
       const recovered=actualLinked?global.P79Overtime?.findConfirmedCrossDateReport?.(draft,validation.cloud):null;
       if(recovered){
        // This is a read-only confirmation: preserve the original stored code
        // and ID in the receipt; never post a second report or rewrite history.
        draft.id=recovered.id;
        draft.rule={...draft.rule,code:recovered.code};
        result={ok:true,directOvertimeSaved:true,id:recovered.id,report:recovered,cloudReadbackConfirmed:true,recoveredExisting:true};
       }
       for(let attempt=0;!recovered&&attempt<5;attempt++){
        try{
         // A formal supplement must use the same validated month snapshot and
         // existing revision-checked save handler; never silently become a plan.
         if(manualMonthlyFormal&&global.p79MonthlyRestContext?.saveReport===global.p79OvertimeContext.saveReport&&attempt===0){
          result=await awaitOvertimeSaveConfirmation(global.p79OvertimeContext.saveReport(draft,{...manualFormalSnapshot.saveContext,monthlyQuotaSnapshot:manualFormalSnapshot}));
         }else if(manualMonthlyFormal&&attempt>0)throw Error('原正式補報尚未寫入，請重新核對日期及最新出勤後儲存。');
         else result=await awaitOvertimeSaveConfirmation(global.p79OvertimeContext.saveReport(draft));
         break;
        }catch(error){
         const message=String(error?.message||'');
         if(!confirmedIndependent&&draft.plannedReview===true&&draft.rule.category==='延'&&draft.leaveHandoffId&&draft.forEmpId&&
            draft.coverDate===draft.date&&draft.overtimeDate===draft.date&&
            validation.cloud?.capabilities?.adjustedOvertimeReviewV1===true&&
            message==='調班後實際加班時段不屬於原請假班別，請改為本人加班核對'){
          if(!el.isConnected||selectionKey()!==selection)throw Error('原申報內容已變更，未送出。');
          if(!global.confirm('所選實際加班時段不屬於原請假代班時段。是否沿用原報單改為本人加班？原請假安排及稽核紀錄保留。'))throw error;
          confirmedIndependent=true;
          draft.adjustedIndependentReview=true;
          draft.sourceLeaveHandoffId=draft.leaveHandoffId;
          draft.sourceForEmpId=draft.forEmpId;
          draft.leaveHandoffId='';draft.forEmpId='';draft.forName='';
          sessionStorage.setItem(KEY,JSON.stringify(draft));
          if(attempt===4)throw Error('已保留本人加班選擇，請重新讀取原申報核對。');
          continue;
         }
         const rosterRefused=message==='班表正在編輯，請待儲存完成後再申報';
         const serverRefused=error?.retryable===true&&error?.rejectedBeforeWrite===true;
         // Only an explicit rejection BEFORE writing is safe to resend.
         // A timeout, transport error, or unverified POST is NOT retried.
         if(!rosterRefused&&!serverRefused)throw error;
         if(attempt===4)throw Error('雲端仍忙碌，本次尚未寫入加班；已保留原申報資料與 ID，請稍後核對再申報。');
         if(!el.isConnected||selectionKey()!==selection)
          throw Error('申報視窗已關閉或內容已更動，停止自動重試；原申報內容已保留。');
         const waitMs=Math.min(6500,Math.max(1000,Number(error.retryAfterMs)||1200)*(attempt+1));
         el.querySelector('#p79OtStatus').textContent='雲端忙碌，尚未寫入；自動重試 '+(attempt+1)+'/4…';
         await new Promise(resolve=>setTimeout(resolve,waitMs));
        }
       }
       verifySavedReport(draft,result);
       if(draft.overtimeDate!==draft.date&&!formalIndependentReceipt(draft,result?.report)&&String(result?.report?.overtimeDate||'')!==draft.overtimeDate)
        throw Error('雲端未確認加班歸屬日 '+draft.overtimeDate+'；保留待核對，不可當作已申報。');
       if(draft.editPlannedOnly===true&&result?.report?.planned!==true)throw Error('雲端尚未確認仍為預排，請重新核對。');
       if(manualMonthlyFormal&&result?.report?.planned!==false)throw Error('雲端未確認為正式補報，請核對原申報編號，勿重複送出');
       if(draft.plannedReview===true&&result?.report?.planned!==false)throw Error('雲端仍顯示預排，尚未確認轉為正式申報；請重新核對。');
       if(result?.ok!==true||result.directOvertimeSaved!==true||result.id!==draft.id)throw Error('尚未收到加班儲存確認，已保留申報內容');
       // The cloud explicitly confirmed success (and planned=false for a
       // formal review). Mark complete and close BEFORE any optional event
       // listener or leave-handoff navigation can throw, block or reopen UI.
       completed=true;
       try{sessionStorage.removeItem(KEY);}catch(error){console.warn('已儲存申報；暫存清理未完成',error);}
       // Advance BEFORE broadcast: the saved-event listener starts an
       // asynchronous cloud reconciliation. Otherwise it can race the queue
       // mutation and re-open the first worker instead of the second.
       let progress=null;
       if(!deletedLeaveIndependent&&prefill.leaveHandoffId&&prefill.editPlannedOnly!==true&&(!editingOriginal||prefill.plannedReview===true)&&draft.adjustedIndependentReview!==true){
        try{progress=advanceLeaveHandoff(draft,prefill);}
        catch(error){console.warn('加班已儲存，但代班佇列更新失敗；保留待核對清單',error);}
       }
       closeConfirmedReportDialog(el);
       const independentFormal=formalIndependentReceipt(draft,result?.report);
       const savedDraft=independentFormal?{...draft,leaveHandoffId:'',forEmpId:'',coverDate:draft.date,overtimeDate:draft.date}:draft;
       try{global.dispatchEvent?.(new CustomEvent('p79-overtime-report-saved',{detail:{draft:savedDraft,result}}));}
       catch(error){console.warn('申報已儲存；畫面通知未完成',error);}
       if(typeof prefill.onConfirmedSave==='function'){
        try{prefill.onConfirmedSave({draft,result});}
        catch(error){console.warn('申報已儲存；代班明細更新未完成',error);}
       }
       if(progress?.nextAuto&&typeof global.p79OpenLeaveOvertimeHandoff==='function'){
        try{await global.p79OpenLeaveOvertimeHandoff(true);}
        catch(error){
         console.warn('申報已儲存；下一位代班加班視窗未能開啟',error);
         try{global.p79LeaveHandoffOpenError?.(error);}catch(ignore){}
        }
       }

      }finally{button.disabled=completed}
     }else throw Error('申報儲存模組尚未載入；內容已保留，請重新整理後接續申報。');
    }catch(e){el.querySelector('#p79OtStatus').textContent='❌ '+overtimeDialogErrorText(e.message,prefill,selectedRow())}
    finally{submissionBusy=false;if(leaveReviewClose)leaveReviewClose.disabled=false;if(!completed)stageButton.disabled=false;}
   };
  }catch(e){
   if(el.isConnected&&el.open){
    const stage=el.querySelector('#p79OtStage');if(stage)stage.disabled=true;
    el.querySelector('#p79OtStatus').textContent='❌ '+String(e.message||e);
   }
  }
  return el.isConnected&&el.open?el:null;
 }
 global.P79Overtime={directRuleTypeName,actualPunchExtensionRule,formalActualCoverEditRequest,formalIndependentReceipt,overtimeFilingRelation,manualOvertimeRuleIndex,canChooseManualOvertime,manualOvertimePrefill,findConfirmedCrossDateReport,matchesActualLeaveCover,selectedLeaveWorkDate,directManualFiling,runQueuedReview,checkQueuedReview,chosenMatchesLeaveSplit,independentShiftOvertimeIssue,RECOVERY_STORAGE,overtimeRecoverySnapshot,rememberOvertimeOptions,recoverableOvertimeOptions,ruleGuide,prepareSaveValidation,takeSaveContext,ROLE_DEFAULTS_CONFIG,ARCHIVED_CONFIG,HIDDEN_MANAGER_RULES,reportPeriodDiagnostic,managerVisibleRules,normalizeRoleTypeDefaults,preferredOvertimeTypeForRole,DELETED_CONFIG,canonicalType,deletedBuiltins,activeReportRows,activeReportRules,activeSupportPeriods,officialOvertimeTypeHint,matchingReportPeriod,resolvedRule,verifySavedReport,specialRows,ensureSpecialRule,suggestRule,activeSavedOvertimeReport,formalSavedOvertimeReport,specialPartReportState,specialPriorityPart,specialRegularExtensions,specialSplit,specialExtensionKind,isElectionRule,electionWorkParts,electionRuleIssue,matchElectionRule,plannedElectionReview,mixedRestExtensionPreview,declarationEnd,declarationWindow,canonicalReportPunchEpoch,reportAttendancePairs,reportAttendanceIssueDetail,ruleAttendanceIssue,manualPlannedReviewCovers,manualAdjustedPeriodOverlaps,advanceLeaveHandoff,KEY,CONFIG,defaults,validate,excelRows,parseExcelRows,report,interval,overtimeMinutes,inferRule,matchReport,reportRules,showReportLoading,loadRules,resolveLeaveCoverReport,normalizeLeaveCoverHandoffEntry,matchesReportType,displayPeriodCode,filterReportEmployees,reportEmployeeRole,prefillReportRole,reportPair,approvedLeaveDateChoices,deletedLeaveExtensionEligible,validateLeaveLinkedOvertimeDate,typeOptions,ruleType,openRules,openReport,time};
})(typeof window==='undefined'?globalThis:window);




function normalizeLeaveFilterDate(v){const s=String(v||'').trim().replace(/\//g,'-');const m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);return m?`${m[1]}-${String(m[2]).padStart(2,'0')}-${String(m[3]).padStart(2,'0')}`:''}
function p79LeaveCoverage(leave,covers=window.p79LeaveCoverAssignments||[],cancellations=window.p79LeaveCoverCancellations||[]){
 const start=normalizeLeaveFilterDate(leave.startTime||leave.startDate);
 const end=normalizeLeaveFilterDate(leave.endTime||leave.endDate||leave.startTime||leave.startDate);
 const empty={complete:false,units:[],signature:'',days:0,restDates:[]};
 if(!start||!end||end<start)return empty;
 const days=Math.round((Date.parse(end+'T12:00:00Z')-Date.parse(start+'T12:00:00Z'))/86400000)+1;
 if(!Number.isFinite(days)||days<1||days>62)return empty;
 const records=(covers||[]).filter(c=>String(c.leaveId)===String(leave.id));
 const revoked=(cancellations||[]).filter(c=>String(c.leaveId)===String(leave.id));
 const units=[],parts=[],restDates=[],noCoverDates=[];let complete=true;
 for(let i=0;i<days;i++){
  const date=new Date(Date.parse(start+'T12:00:00Z')+i*86400000).toISOString().slice(0,10);
  const matches=records.flatMap(c=>{
   if(Array.isArray(c.dailyAssignments)&&c.dailyAssignments.length){
    return c.dailyAssignments.filter(a=>String(a.date)===date);
   }
   const first=normalizeLeaveFilterDate(c.startDate||c.date),last=normalizeLeaveFilterDate(c.endDate||c.startDate||c.date);
   return first&&last&&first<=date&&last>=date?[c]:[];
  });
  const cancelled=revoked.some(c=>{
   const a=normalizeLeaveFilterDate(c.startDate),b=normalizeLeaveFilterDate(c.endDate||c.startDate);
   return a&&b&&a<=date&&b>=date;
  });
  const record=matches.length===1?matches[0]:null;
  const ids=Array.isArray(record?.workerIds)?record.workerIds.map(x=>String(x||'').trim()).filter(Boolean):[];
  const mode=String(record?.mode||'one');
  const valid=!!record&&!cancelled&&['one','two','rest'].includes(mode)&&ids.length===(mode==='two'?2:1)&&
   new Set(ids.map(x=>x.toUpperCase())).size===ids.length&&
   ids.every(id=>id.toUpperCase()!==String(leave.empId||'').trim().toUpperCase());
  // Keep the original V178 signature and worker units for the cloud ledger.
  // A confirmed cancellation with no current assignment needs no overtime.
  const restConfirmed=!matches.length&&revoked.some(c=>p79LeaveConfirmedRestCancellation(c,leave,date));
  const explicitNoCover=!!record&&mode==='no-cover'&&String(leave.status)==='已核准'&&String(record.leaveEmpId||leave.empId).toUpperCase()===String(leave.empId).toUpperCase()&&Array.isArray(record.workerIds)&&record.workerIds.length===0;
  if(explicitNoCover){noCoverDates.push(date);restDates.push(date);}
  else if(restConfirmed)restDates.push(date);
  if(!valid&&!restConfirmed&&!explicitNoCover)complete=false;
  parts.push(date+':'+(explicitNoCover?'no-cover/':valid?mode+'/'+ids.join(','):'incomplete'));
  if(valid)ids.forEach(empId=>units.push({date,empId,forEmpId:leave.empId,leaveId:String(leave.id),mode}));
 }
 return {complete,units,signature:parts.join('|'),days,restDates,noCoverDates};
}
// V102 cloud cancellations are emitted only after the authoritative no-work
// review has read attendance and saved the cancelled cover; ordinary missing
// assignments and unverified attendance are not proof of rest.
function p79LeaveConfirmedRestCancellation(c,leave,date){
 const norm=v=>String(v||'').trim().toUpperCase();
 const start=normalizeLeaveFilterDate(c?.startDate),end=normalizeLeaveFilterDate(c?.endDate||c?.startDate);
 return String(leave?.status)==='已核准'&&String(c?.leaveId)===String(leave?.id)&&
  !!norm(leave?.empId)&&norm(c?.leaveEmpId)===norm(leave.empId)&&
  c?.reason==='原代班人員未出勤'&&!!String(c.at||'').trim()&&
  Array.isArray(c.cancelledWorkerIds)&&c.cancelledWorkerIds.length>0&&
  c.cancelledWorkerIds.every(id=>!!norm(id)&&norm(id)!==norm(leave.empId))&&
  !!start&&!!end&&start<=date&&date<=end;
}
function p79OvertimeIsLinked(leaveId,entry,meta){
 const report=meta?.overtimeReport;
 if(!report||report.adjustedIndependentFrom||!String(report.id||'').trim()||meta?.overtimeExcluded===true)return false;
 const norm=v=>String(v||'').trim().toUpperCase();
 const link=String(report.leaveHandoffId||report.leaveId||meta.leaveId||'').trim();
 const person=norm(report.forEmpId||meta.forEmpId);
 if(link&&link!==String(leaveId)||person&&person!==norm(entry.forEmpId))return false;
 // Historical reports without a leave-ID association must be checked by a person
 // and explicit overtime period code; never infer from a same-day report alone.
 return link===String(leaveId)||!!person&&person===norm(entry.forEmpId)&&
  !!String(entry.code||'').trim()&&String(entry.code)===String(report.code||'');
}
// Read-only completion resolver: the leave/credit day is not necessarily the
// workday. Check adjacent roster dates and every active report, never infer
// a leave association from an unrelated personal overtime report.
function p79LeaveReportDates(entry){
 const day=String(entry.coverDate||entry.overtimeDate||entry.date||'');
 const t=Date.parse(day+'T12:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(t))return [];
 return [-1,0,1].map(n=>new Date(t+n*86400000).toISOString().slice(0,10));
}
// An independently paid, original-ID correction is a completed PERSONAL
// report, not proof that the approved leave cover itself was completed.
function p79VerifiedIndependentLeaveReceipt(leaveId,entry,report,date){
 const a=report?.adjustedIndependentFrom,norm=v=>String(v||'').trim().toUpperCase();
 return !!(report?.id&&report.planned===false&&!report.deleted&&!report.revoked&&
  report.actualPunchFormalEditV1===true&&report.actualPunchFormalIndependentV1===true&&
  // V173 and V174 both produce a verified formal personal receipt.
  ['actual-punch-outside-cover','legacy-independent-reconciliation'].includes(a?.reason)&&String(a.leaveId)===String(leaveId)&&
  norm(a.forEmpId)===norm(entry.forEmpId)&&String(a.coverDate)===String(entry.coverDate||entry.overtimeDate||entry.date)&&
  !report.leaveId&&!report.leaveHandoffId&&!report.forEmpId&&!report.coverDate&&
  String(report.workDate)===date&&String(report.overtimeDate)===date&&
  report.attendanceInId&&report.attendanceOutId);
}
function p79ResolveLeaveOvertime(leaveId,entry,cloudMonths){
 const norm=v=>String(v||'').trim().toUpperCase();
 const credit=String(entry.coverDate||entry.overtimeDate||entry.date||'');
 const dates=p79LeaveReportDates(entry),matches=[],other=[],seen=new Set();
 let incomplete=!dates.length,conflict=false;
 for(const date of dates){
  const data=cloudMonths.get(date.slice(0,7));
  const row=data?.schedules?.find(r=>norm(r.empId)===norm(entry.empId));
  if(!row){incomplete=true;continue;}
  const meta=row.schedule?.__meta?.[date]||{};
  if(meta.overtimeExcluded===true)continue;
  const revoked=new Set((meta.overtimeRevocations||[]).filter(x=>x?.confirmed).map(x=>String(x.reportId)));
  for(const report of [meta.overtimeReport,...(Array.isArray(meta.overtimeReports)?meta.overtimeReports:[])]){
   if(!report?.id||report.deleted||report.revoked||revoked.has(String(report.id)))continue;
   const primary=report===meta.overtimeReport;
   const reportCredit=String(report.overtimeDate||(primary?meta.overtimeDate:'')||date);
   if(reportCredit!==credit){const a=report.adjustedIndependentFrom;if(a&&String(a.leaveId)===String(leaveId)&&norm(a.forEmpId)===norm(entry.forEmpId)&&String(a.coverDate)===credit)other.push({report,date,primary});continue;}
   if(String(report.workDate||date)!==date){conflict=true;continue;}
   const link=String(report.leaveHandoffId||report.leaveId||(primary?meta.leaveId:'')||'');
   const person=norm(report.forEmpId||(primary?meta.forEmpId:''));
   if(report.adjustedIndependentFrom||report.independentOvertime===true){other.push({report,date,primary});continue;}
   const explicit=link===String(leaveId)&&person===norm(entry.forEmpId)&&!!person;
   const legacy=!link&&date===credit&&person===norm(entry.forEmpId)&&!!person&&!!entry.code&&String(entry.code)===String(report.code);
   if((explicit||legacy)&&String(report.coverDate||credit)===credit){
    if(seen.has(String(report.id)))conflict=true;
    seen.add(String(report.id));matches.push({report,date});
   }else other.push({report,date,primary});
  }
 }
 if(conflict||matches.length>1)return {state:'unverified',reason:'同一代班有多筆或日期不一致，須核對原報單',other};
 if(matches.length===1){
  const match=matches[0];
  if(incomplete)return {...match,state:'unverified',reason:'相鄰月份班表尚未完整核對',other};
  return {...match,state:match.report.planned===false?'reported':match.report.planned===true?'planned':'unverified',other};
 }
 if(incomplete)return {state:'unverified',reason:'相鄰日期班表尚未完整核對',other};
 const independent=other.filter(x=>p79VerifiedIndependentLeaveReceipt(leaveId,entry,x.report,x.date));
 const unique=p79IdenticalIndependentCandidate(other);
 if(unique&&independent.length===other.length)return {...unique,state:'independent',other};
 if(other.some(x=>x.report.adjustedIndependentFrom||x.report.independentOvertime===true))return {state:'unverified',reason:'異動紀錄顯示此報單已轉為本人加班，原代班尚未由此報單完成。',other};
 if(other.length)return {state:'unverified',reason:other.some(x=>!x.report.leaveId&&!x.report.leaveHandoffId&&/本人加班/.test(String(x.report.note||'')))?'已有正式本人加班（非代班），未關聯本請假單；請核對原申報，不要重複新增。':'已有加班紀錄，但尚未證實屬於本筆請假代班；請核對原報單。',other};
 return {state:'pending',other};
}
// Some saved formal reports retain their punch pair and period but predate
// the leave-ID receipt. Attribute these only with independent official evidence.
// Read-only historical attribution: require official assignment, exact
// leave shift coverage, saved rule and original punch IDs, not date alone.
// Display distinct original records, even when more than one exists. Only
// a specific primary report can be edited by the original-ID save pathway.
function p79LeaveReviewCandidates(resolved){
 const items=new Map();
 for(const candidate of resolved?.other||[]){
  const report=candidate?.report;
  if(!report?.id)continue;
  const key=String(candidate.date)+'|'+String(report.id);
  const prior=items.get(key);
  if(!prior||candidate.primary===true)items.set(key,candidate);
 }
 return [...items.values()];
}
// Only byte-equivalent receipt fields may be collapsed; a reused ID with
// different hours, punches or audit metadata is a real conflict.
function p79IdenticalIndependentCandidate(items){
 if(!items?.length)return null;
 const canonical=v=>v&&typeof v==='object'?(Array.isArray(v)?v.map(canonical):
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]))):v;
 const first=items[0],fingerprint=JSON.stringify(canonical(first.report));
 return items.every(x=>x.date===first.date&&JSON.stringify(canonical(x.report))===fingerprint)?
  items.find(x=>x.primary===true)||first:null;
}
// Older GAS persisted a confirmed personal conversion without the V173/V174
// flags. Verify its original source and saved actual punches, without writing
// or relinking the receipt (personal overtime is NOT proof of leave coverage).
function p79ProveLegacyIndependentLeaveOvertime(leaveId,entry,resolved,contexts){
 if(resolved.state!=='unverified'||resolved.reason!=='異動紀錄顯示此報單已轉為本人加班，原代班尚未由此報單完成。')return null;
 const candidate=p79IdenticalIndependentCandidate(resolved.other),r=candidate?.report,a=r?.adjustedIndependentFrom;
 const norm=v=>String(v||'').trim().toUpperCase(),day=String(entry.coverDate||entry.overtimeDate||entry.date||'');
 const worker=norm(entry.empId),target=norm(entry.forEmpId),cloud=contexts.get(day),api=typeof window!=='undefined'&&window.P79Overtime;
 if(!candidate||candidate.primary!==true||candidate.date!==day||!api||!worker||!target||worker===target||
    !a||a.reason||!a.leaveId||String(a.leaveId)!==String(leaveId)||norm(a.forEmpId)!==target||
    String(a.coverDate)!==day||String(a.overtimeDate)!==day||r.actualPunchFormalIndependentV1===true||r.actualPunchFormalEditV1===true||
    r.planned!==false||r.status!=='已核對出勤'||r.deleted||r.revoked||r.category!=='延'||
    [r.leaveId,r.leaveHandoffId].filter(Boolean).some(v=>String(v)!==String(leaveId))||
    r.forEmpId&&norm(r.forEmpId)!==target||r.coverDate&&String(r.coverDate)!==day||
    (r.leaveId||r.leaveHandoffId||r.forEmpId||r.coverDate)&&r.manualAdjustedPeriod!==true||
    r.workDate!==day||r.overtimeDate!==day||
    !r.attendanceInId||!r.attendanceOutId||!Number.isFinite(Number(r.actualMinutes))||Number(r.actualMinutes)<=0)return null;
 const roster=cloud?.schedules?.find(x=>norm(x.empId)===worker)?.schedule,meta=roster?.__meta?.[day];
 if(!meta||meta.overtimeExcluded||meta.overtimeReport?.id!==r.id||meta.forEmpId&&norm(meta.forEmpId)!==target||
    [meta.leaveId,meta.leaveHandoffId].filter(Boolean).some(v=>String(v)!==String(leaveId))||
    meta.coverDate&&String(meta.coverDate)!==day||
    (meta.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(r.id)))return null;
 const covers=(cloud.leaveCoverAssignments||[]).flatMap(c=>Array.isArray(c.dailyAssignments)&&c.dailyAssignments.length?
  c.dailyAssignments.filter(x=>x.date===day).map(x=>({...c,...x})):c.startDate<=day&&day<=c.endDate?[c]:[])
  .filter(c=>(c.workerIds||[]).map(norm).includes(worker));
 if(covers.length!==1||String(covers[0].leaveId)!==String(leaveId)||norm(covers[0].leaveEmpId)!==target||
    (cloud.leaveCoverCancellations||[]).some(c=>String(c.leaveId)===String(leaveId)&&c.startDate<=day&&day<=(c.endDate||c.startDate)))return null;
 const rule=[r.category,r.code,r.declaredHours,r.convertedHours,r.normalStart,r.normalEnd,r.overtimeStart,r.overtimeEnd,r.position,r.typeName];
 try{
  api.validate([rule]);
  const pairs=api.reportAttendancePairs(cloud.records,worker,day,r);
  if(pairs.length!==1)return null;
  const p=pairs[0];
  if(String(p.row?.clockIn?.id)!==String(r.attendanceInId)||String(p.row?.clockOut?.id)!==String(r.attendanceOutId)||
     !(p.end>p.start)||p.end-p.start>24*3600000)return null;
  const normal=api.interval(day,r.normalStart,r.normalEnd),raw=api.interval(day,r.overtimeStart,r.overtimeEnd);
  const offset=r.position==='after'?normal[1]-raw[0]:normal[0]-raw[1];
  if(offset%86400000!==0)return null;
  const ot=raw.map(t=>t+offset),minutes=Math.max(0,Math.floor((Math.min(p.end,ot[1])-Math.max(p.start,ot[0]))/60000));
  if(minutes!==Number(r.actualMinutes)||ot[1]-ot[0]!==Number(r.declaredHours)*3600000)return null;
  if(r.manualAdjustedPeriod===true){
   if(Math.min(p.end,normal[1])<=Math.max(p.start,normal[0])||minutes<1)return null;
  }else if(api.ruleAttendanceIssue(p.start,p.end,day,rule,roster))return null;
 }catch(_){return null;}
 return {...candidate,state:'independent',other:resolved.other};
}
// A formal personal report may be completely outside the assigned leave
// interval. Prove the original punch pair and both intervals, but do not
// mark the leave covered, change its assignment or mutate the paid report.
function p79ProveActualOutsideCover(leaveId,entry,resolved,contexts){
 const norm=v=>String(v||'').trim().toUpperCase(),str=v=>String(v??'').trim();
 const day=str(entry.coverDate||entry.overtimeDate||entry.date),worker=norm(entry.empId),target=norm(entry.forEmpId);
 const candidate=p79IdenticalIndependentCandidate(resolved?.other),r=candidate?.report,work=candidate?.date;
 const api=typeof window!=='undefined'&&window.P79Overtime,cloud=contexts.get(work),credit=contexts.get(day);
 if(resolved?.state!=='unverified'||!candidate||!api||!worker||!target||worker===target||
  !entry.approvedLeave||day<entry.approvedLeave.start||day>entry.approvedLeave.end||
  !r?.id||r.planned!==false||r.deleted||r.revoked||r.adjustedIndependentFrom||r.independentOvertime||
  r.workDate!==work||r.overtimeDate!==day||!r.attendanceInId||!r.attendanceOutId||
  !cloud?.ok||!credit?.ok||!Array.isArray(credit.leaveCoverAssignments))return null;
 const roster=cloud.schedules?.find(x=>norm(x.empId)===worker)?.schedule,meta=roster?.__meta?.[work];
 if(!meta||meta.overtimeExcluded||(meta.overtimeRevocations||[]).some(x=>x?.confirmed&&str(x.reportId)===str(r.id)))return null;
 const primary=meta.overtimeReport?.id===r.id;
 if(!primary||[r.leaveId,r.leaveHandoffId,r.forEmpId,r.coverDate,meta.leaveId,meta.leaveHandoffId,meta.forEmpId,meta.coverDate].some(str))return null;
 const covers=credit.leaveCoverAssignments.flatMap(c=>Array.isArray(c.dailyAssignments)&&c.dailyAssignments.length?
  c.dailyAssignments.filter(a=>a.date===day).map(a=>({...c,...a})):c.startDate<=day&&day<=c.endDate?[c]:[])
  .filter(c=>(c.workerIds||[]).map(norm).includes(worker));
 if(covers.length!==1||str(covers[0].leaveId)!==str(leaveId)||norm(covers[0].leaveEmpId)!==target)return null;
 const cover=covers[0],workers=(cover.workerIds||[]).map(norm),slot=workers.indexOf(worker);
 if(!['one','two'].includes(cover.mode)||workers.length!==(cover.mode==='two'?2:1)||new Set(workers).size!==workers.length||workers.includes(target)||
  (credit.leaveCoverCancellations||[]).some(c=>str(c.leaveId)===str(leaveId)&&str(c.startDate)<=day&&day<=str(c.endDate||c.startDate)))return null;
 const tr=credit.schedules?.find(x=>norm(x.empId)===target)?.schedule,tm=tr?.__meta?.[day]||{};
 const shifts=[tr?.[day],tm.leaveOriginalShift,tm.reportOriginalShift].filter(v=>['早','中','晚'].includes(v));
 const sameDay=cover.mode==='two'&&(cover.periodMode==='same-day'||cover.coverPeriodMode==='same-day');
 if(!sameDay&&new Set(shifts).size!==1)return null;
 const bounds=sameDay?['16','24']:{早:['08','16'],中:['16','24'],晚:['24','08']}[shifts[0]];
 if(!bounds)return null;
 const rule=[r.category,r.code,r.declaredHours,r.convertedHours,r.normalStart,r.normalEnd,r.overtimeStart,r.overtimeEnd,r.position,r.typeName];
 try{
  api.validate([rule]);
  const full=api.interval(day,...bounds),mid=(full[0]+full[1])/2,expected=cover.mode==='one'?full:slot===0?[full[0],mid]:[mid,full[1]];
  let actual=api.interval(work,r.overtimeStart,r.overtimeEnd);
  if(r.category==='延'){
   const normal=api.interval(work,r.normalStart,r.normalEnd),offset=r.position==='after'?normal[1]-actual[0]:normal[0]-actual[1];
   if(offset%86400000!==0)return null;
   actual=actual.map(t=>t+offset);
  }
  if(!(actual[1]<=expected[0]||actual[0]>=expected[1])||actual[1]-actual[0]!==Number(r.declaredHours)*3600000)return null;
  const pairs=api.reportAttendancePairs(cloud.records,worker,work,r);
  if(pairs.length!==1)return null;
  const pair=pairs[0];
  if(str(pair.row?.clockIn?.id)!==str(r.attendanceInId)||str(pair.row?.clockOut?.id)!==str(r.attendanceOutId)||
    pair.row?.overlapIssue||pair.row?.pairingIssue||pair.row?.timePrecisionIssue||
    !api.inferRule(pair.start,pair.end,work,[rule],r.category,false)||
    api.ruleAttendanceIssue(pair.start,pair.end,work,rule,null))return null;
  // If the worker actually attended any part of the expected interval,
  // the case is ambiguous (e.g. a separate uncovered shift), not outside.
  if(pair.start<expected[1]&&expected[0]<pair.end)return null;
  // An explicitly recorded leave-cover purpose is not evidence of personal
  // overtime. A different authoritative roster shift is a source conflict.
  // Keep the paid report and its punch IDs; do not infer a new leave link.
  const note=[r.note,meta.note].map(str).join(' ');
  if(/請假.{0,12}(代班|支援)|代班.{0,12}請假/.test(note)&&
     !/本人加班|自行加班|非代班|不沿用原代班|不關聯原請假|不關聯請假/.test(note)){
   // A historical full-shift cover can have a stale leave-person roster.
   // Only accept the worker's actual shift when the saved assignment shift,
   // effective worker roster, original formal report and unique punch pair
   // all agree, and the report explicitly records leave-cover purpose.
   // This confirms the paid cover only; it never edits the absent person's roster.
   const assigned=str(meta.overtimeAssignedShift),workerBounds={早:['08','16'],中:['16','24'],晚:['24','08']}[assigned];
   if(resolved.reason==='已有加班紀錄，但尚未證實屬於本筆請假代班；請核對原報單。'&&
      cover.mode==='one'&&work===day&&workerBounds&&str(roster[day])===assigned&&
      ['休','例','國','代'].includes(r.category)&&r.position==='full'&&Number(r.declaredHours)===8&&
      /請假.{0,12}(代班|支援)|代班.{0,12}請假/.test(str(r.note))){
    const actualBounds=api.interval(work,...workerBounds);
    if(actual[0]===actualBounds[0]&&actual[1]===actualBounds[1])
     return {...candidate,state:'reported',associationVerified:true,actualCoverShift:assigned,expected,actual,
      reason:'已依正式代班安排、原報單與完整出勤核對實際班別；請假人員原班表保留。'};
   }
   return {...candidate,state:'cover-conflict',expected,actual,reason:'原報單註明請假代班，實際出勤已核對，但正式請假班表與代班申報時段不一致；保留原報單，勿重複申報。'};
  }
  return {...candidate,state:'outside-cover',expected,actual,reason:'原本人加班已依正式出勤核對；與請假代班時段不重疊，保留原報單，不計入代班。'};
 }catch(_){return null;}
}
function p79ProveGeneralLeaveOvertime(leaveId,entry,resolved,contexts){
 const norm=v=>String(v||'').trim().toUpperCase(),str=v=>String(v??'').trim();
 const day=str(entry.coverDate||entry.overtimeDate||entry.date),id=norm(entry.empId),target=norm(entry.forEmpId);
 const candidate=resolved.other?.length===1?resolved.other[0]:null,report=candidate?.report,work=candidate?.date;
 const api=typeof window!=='undefined'&&window.P79Overtime,cloud=contexts.get(work),creditCloud=contexts.get(day);
 if(resolved.state!=='unverified'||resolved.reason!=='已有加班紀錄，但尚未證實屬於本筆請假代班；請核對原報單。'||
    !entry.approvedLeave||day<entry.approvedLeave.start||day>entry.approvedLeave.end||!api||!id||!target||id===target||
    !report?.id||report.planned!==false||report.deleted||report.revoked||report.adjustedIndependentFrom||report.independentOvertime===true||
    !report.attendanceInId||!report.attendanceOutId||report.workDate!==work||report.overtimeDate!==day)return null;
 const roster=cloud?.schedules?.find(x=>norm(x.empId)===id)?.schedule,meta=roster?.__meta?.[work];
 if(!meta||meta.overtimeExcluded||(meta.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(report.id)))return null;
 const primary=meta.overtimeReport?.id===report.id;
 const links=[report.leaveId,report.leaveHandoffId,...(primary?[meta.leaveId,meta.leaveHandoffId]:[])].map(str).filter(Boolean);
 const people=[report.forEmpId,...(primary?[meta.forEmpId]:[])].map(norm).filter(Boolean);
 if(links.some(v=>v!==String(leaveId))||people.some(v=>v!==target)||
    [report.coverDate,...(primary?[meta.coverDate]:[])].map(str).filter(Boolean).some(v=>v!==day))return null;
 const note=[report.note,primary?meta.note:''].map(str).join(' ');
 if(/本人加班|自行加班|非代班|不沿用原代班|不關聯原請假|不關聯請假/.test(note))return null;
 // Exact actual attendance plus a unique approved assignment can establish a read-only relation; explicit personal notes above still block association.
 const neutralFullShift=!links.length&&!people.length&&report.category==='休';
 if(!links.length&&!people.length&&report.category!=='代'&&!neutralFullShift&&!/請假.{0,12}(代班|支援)|代班.{0,12}請假/.test(note))return null;
 const assignments=creditCloud?.leaveCoverAssignments;
 if(!Array.isArray(assignments))return null;
 const covers=assignments.flatMap(c=>Array.isArray(c.dailyAssignments)&&c.dailyAssignments.length?
  c.dailyAssignments.filter(a=>a.date===day).map(a=>({...c,...a})):c.startDate<=day&&day<=c.endDate?[c]:[])
  .filter(c=>(c.workerIds||[]).map(norm).includes(id));
 if(covers.length!==1)return null;
 const cover=covers[0],workers=(cover.workerIds||[]).map(norm),slot=workers.indexOf(id);
 if(String(cover.leaveId)!==String(leaveId)||norm(cover.leaveEmpId)!==target||
    !['one','two'].includes(cover.mode)||workers.length!==(cover.mode==='two'?2:1)||
    new Set(workers).size!==workers.length||workers.includes(target))return null;
 if(Array.isArray(creditCloud.leaveCoverCancellations)&&creditCloud.leaveCoverCancellations.some(c=>String(c.leaveId)===String(leaveId)&&
    str(c.startDate)<=day&&day<=str(c.endDate||c.startDate)))return null;
 const targetRoster=creditCloud.schedules?.find(x=>norm(x.empId)===target)?.schedule,targetMeta=targetRoster?.__meta?.[day]||{};
 const shifts=[targetRoster?.[day],targetMeta.leaveOriginalShift,targetMeta.reportOriginalShift].filter(v=>['早','中','晚'].includes(v));
 const sameDay=cover.mode==='two'&&(cover.periodMode==='same-day'||cover.coverPeriodMode==='same-day');
 if(!sameDay&&new Set(shifts).size!==1)return null;
 const bounds=sameDay?['16','24']:{早:['08','16'],中:['16','24'],晚:['24','08']}[shifts[0]];
 const rule=[report.category,report.code,report.declaredHours,report.convertedHours,report.normalStart,report.normalEnd,
  report.overtimeStart,report.overtimeEnd,report.position,report.typeName];
 try{
  api.validate([rule]);
  if(!Number.isFinite(Number(report.declaredHours))||Number(report.declaredHours)<=0)return null;
  let ot=api.interval(work,report.overtimeStart,report.overtimeEnd);
  if(report.category==='延'){
   const normal=api.interval(work,report.normalStart,report.normalEnd);
   const offset=report.position==='after'?normal[1]-ot[0]:normal[0]-ot[1];
   if(offset%86400000!==0)return null;
   ot=ot.map(t=>t+offset);
  }
  const full=api.interval(day,bounds[0],bounds[1]),mid=(full[0]+full[1])/2;
  const expected=cover.mode==='one'?full:slot===0?[full[0],mid]:[mid,full[1]];
  if(ot[0]!==expected[0]||ot[1]!==expected[1]||Number(report.declaredHours)!==(ot[1]-ot[0])/3600000)return null;
  const pairs=api.reportAttendancePairs(cloud.records,id,work,report);
  if(pairs.length!==1)return null;
  const pair=pairs[0];
  if(String(pair.row?.clockIn?.id)!==String(report.attendanceInId)||String(pair.row?.clockOut?.id)!==String(report.attendanceOutId)||
     pair.row?.overlapIssue||pair.row?.pairingIssue||pair.row?.timePrecisionIssue||
     ((report.category==='延'||neutralFullShift)&&!api.inferRule(pair.start,pair.end,work,[rule],report.category,false))||
     api.ruleAttendanceIssue(pair.start,pair.end,work,rule,api.inferRule(pair.start,pair.end,work,[rule],report.category,false)?null:roster))return null;
 }catch(_){return null;}
 return {state:'reported',report,date:work,associationVerified:true};
}
function p79ProveUnlinkedLeaveOvertime(leaveId,entry,resolved,contexts){
 const norm=v=>String(v||'').trim().toUpperCase();
 const day=String(entry.coverDate||entry.overtimeDate||entry.date||''),id=norm(entry.empId),target=norm(entry.forEmpId);
 const candidate=resolved.other?.length===1&&resolved.other[0];
 const report=candidate?.report,cloud=contexts.get(day),api=typeof window!=='undefined'&&window.P79Overtime;
 if(resolved.state!=='unverified'||!entry.approvedLeave||!api||!id||!target||target===id||!candidate||candidate.date!==day||
    report.planned!==false||report.adjustedIndependentFrom||report.independentOvertime===true||report.category!=='延'||Number(report.declaredHours)!==4||report.note!=='請假代班加班'||
    report.leaveId||report.leaveHandoffId||report.forEmpId||report.coverDate||
    report.workDate!==day||report.overtimeDate!==day||!report.attendanceInId||!report.attendanceOutId)return null;
 const getAssignment=(data,date)=>{
  if(!Array.isArray(data?.leaveCoverAssignments))return null;
  const matches=data.leaveCoverAssignments.flatMap(c=>{
   if(Array.isArray(c.dailyAssignments)&&c.dailyAssignments.length)
    return c.dailyAssignments.filter(a=>a.date===date).map(a=>({...c,...a}));
   return c.startDate<=date&&date<=c.endDate?[c]:[];
  }).filter(c=>(c.workerIds||[]).map(norm).includes(id));
  if(matches.length!==1)return null;
  const cover=matches[0],workers=(cover.workerIds||[]).map(norm);
  return String(cover.leaveId)===String(leaveId)&&norm(cover.leaveEmpId)===target&&cover.mode==='two'&&
   workers.length===2&&new Set(workers).size===2&&!workers.includes(target)?workers:null;
 };
 const getRoster=data=>data?.schedules?.find(row=>norm(row.empId)===id)?.schedule;
 const roster=getRoster(cloud),meta=roster?.__meta?.[day],workers=getAssignment(cloud,day);
 if(!workers||!meta||meta.forEmpId||meta.leaveId||meta.leaveHandoffId||meta.coverAssignmentId)return null;
 const slot=workers.indexOf(id),hour=v=>String(v??'').trim().replace(/:00$/,'').padStart(2,'0');
 const [from,to]=slot===0?['16','20']:['20','24'];
 if(hour(report.overtimeStart)!==from||hour(report.overtimeEnd)!==to)return null;
 const fields=['category','code','typeName','declaredHours','convertedHours','normalStart','normalEnd','overtimeStart','overtimeEnd','position'];
 // Require a distinct already-linked formal report of the same assignment
 // and the same rule on an adjacent approved leave date.
 const hasReference=[...contexts].some(([date,data])=>{
  if(date===day||date<entry.approvedLeave.start||date>entry.approvedLeave.end||
     JSON.stringify(getAssignment(data,date))!==JSON.stringify(workers))return false;
  const prior=getRoster(data)?.__meta?.[date],r=prior?.overtimeReport;
  if(!r?.id||r.id===report.id||r.planned!==false||r.deleted||r.revoked||prior.overtimeExcluded||
     (prior.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(r.id)))return false;
  return [r.leaveId,r.leaveHandoffId,prior.leaveId,prior.leaveHandoffId].filter(Boolean).length>0&&
   [r.leaveId,r.leaveHandoffId,prior.leaveId,prior.leaveHandoffId].filter(Boolean).every(v=>String(v)===String(leaveId))&&
   norm(r.forEmpId||prior.forEmpId)===target&&r.coverDate===date&&r.workDate===date&&r.overtimeDate===date&&
   fields.every(k=>String(r[k]??'')===String(report[k]??''));
 });
 if(!hasReference||day<entry.approvedLeave.start||day>entry.approvedLeave.end)return null;
 const rule=[report.category,report.code,report.declaredHours,report.convertedHours,report.normalStart,report.normalEnd,
  report.overtimeStart,report.overtimeEnd,report.position,report.typeName];
 try{
  const pairs=api.reportAttendancePairs(cloud.records,id,day,report);
  if(pairs.length!==1)return null;
  const pair=pairs[0];
  if(String(pair.row?.clockIn?.id)!==String(report.attendanceInId)||String(pair.row?.clockOut?.id)!==String(report.attendanceOutId)||
     !api.inferRule(pair.start,pair.end,day,[rule],'延')||
     api.ruleAttendanceIssue(pair.start,pair.end,day,rule,roster))return null;
 }catch(_){return null;}
 return {state:'reported',report,date:day,associationVerified:true};
}

return {coverage:p79LeaveCoverage,dates:p79LeaveReportDates,resolve:p79ResolveLeaveOvertime,prove:(id,e,r,contexts)=>p79ProveLegacyIndependentLeaveOvertime(id,e,r,contexts)||p79ProveGeneralLeaveOvertime(id,e,r,contexts)||p79ProveUnlinkedLeaveOvertime(id,e,r,contexts)||p79ProveActualOutsideCover(id,e,r,contexts)||r};
}
