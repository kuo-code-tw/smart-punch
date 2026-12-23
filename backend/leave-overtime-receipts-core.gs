/* V178: Server-authenticated durable leave/overtime verification receipts.
 * No original schedule, leave, overtime, attendance or access-control writes.
 * The ledger is derived only from active official records; never trust a
 * browser-supplied state, report ID, or employee scope. */
function p79LeaveReceiptKeyV1_(leaveId,entry){return JSON.stringify([String(leaveId),normalizeEmpId_(entry.empId),String(entry.coverDate||entry.date),normalizeEmpId_(entry.forEmpId)]);}
function p79LeaveReceiptVersionV1_(){return [getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),getSyncRevision_(),getAttendanceDeltaSeq_()].join(':');}
function p79LeaveReceiptHashV1_(value){
 const canonical=x=>x&&typeof x==='object'?(Array.isArray(x)?x.map(canonical):Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]))):x;
 return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(canonical(value)),Utilities.Charset.UTF_8));
}
// Only elapsed days with complete official and pending attendance sources.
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
 const requestedDate=String(p.confirmNoCoverDate||'');
 if(requestedDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)||raw.length!==1||!hasSystemPermission_(session,'leave','manage')))throw Error('沒有變更代班權限或日期無效');
 const ids=new Set(raw),version=p79LeaveReceiptVersionV1_();
 if(!requestedDate&&String(p.knownRevision||'')===version)return {ok:true,capability:'leaveOvertimeReceiptsV1',revision:version,notModified:true};
 const engine=p79LeaveReceiptProofEngineV1_();
 const people=p79GetEmployeeMasterCached_(ss),byId=new Map(people.map(e=>[normalizeEmpId_(e.empId),e]));
 const allowed=(sys,id)=>{const e=byId.get(normalizeEmpId_(id));return !!e&&p79CanReadScopedEmployee_(session,sys,e);};
 const leaves=readLeaveRecords_(getSheetFast_(ss,SHEET_LEAVE,LEAVE_HEADERS)).filter(l=>ids.has(String(l.id))&&String(l.status)==='已核准'&&allowed('leave',l.empId));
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
  const result={leaveId:id,signature:coverage.signature,states:{},receipts:{},noCoverDates:[]};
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
    // A no-cover receipt is a derived leave status; it never edits the
    // underlying leave assignment or any personal/linked overtime report.
    if(!['reported','independent'].includes(resolved.state)&&coverage.complete){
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
     if(before?.legacy===true&&before.fingerprint===fingerprint&&before.version===version&&['reported','independent'].includes(before.state)){
      const candidate=resolved.other.find(x=>String(x.report?.id)===String(before.reportId)&&x.date===before.date);
      if(candidate){resolved={...candidate,state:before.state};legacy=true;}
     }
     if(!legacy){
      const contexts=new Map();
      for(const d of days){const context=p79GetOvertimeReportContext_({empId:worker,date:d,coverDate:day,leaveHandoffId:id},group);if(!context?.ok)throw Error('正式加班資料尚未讀齊');contexts.set(d,context);}
      const proof=engine.prove(id,entry,resolved,contexts);
      if(proof&&['reported','independent'].includes(proof.state)){resolved=proof;legacy=true;}
     }
    }
    const state=resolved.state,confirmed=['reported','independent'].includes(state)&&!!resolved.report?.id;
    const event={key,state:confirmed?state:state==='pending'||state==='planned'?'pending':'unverified',fingerprint,legacy,version,reportId:confirmed?String(resolved.report.id):'',date:confirmed?resolved.date:'',at:new Date().toISOString()};
    // A receipt is written only for verified formal results or a definitive
    // invalidation of a previously confirmed receipt. No transient failures.
    const shouldWrite=(confirmed||before&&(before.state==='no-cover'||['reported','independent'].includes(before.state)&&event.state==='pending'))&&(!before||before.state!==event.state||before.fingerprint!==fingerprint||before.reportId!==event.reportId||legacy&&before.version!==version);
    if(shouldWrite){const m=day.slice(0,7);if(!writes.has(m))writes.set(m,[]);writes.get(m).push(event);}
    result.states[unit]=confirmed?state:resolved.state;
    if(confirmed||state==='planned')result.receipts[unit]={state,report:resolved.report,date:resolved.date};
   }catch(e){result.states[unit]='unverified';}
  }
  result.noCoverDates=[...new Set(coverage.units.map(u=>u.date))].filter(day=>coverage.units.filter(u=>u.date===day).every(u=>result.states[normalizeEmpId_(u.empId)+'|'+day]==='no-cover'));
  rows.push(result);
 }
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
 return {ok:true,capability:'leaveOvertimeReceiptsV1',revision:version,rows,noCoverReceiptV1:true};
}
