/** V108 replacement functions for the existing authenticated PORT79 GAS. Preserve all other functions and deployment URL. */
var P79_OT_ADJACENT_V108_={};
function p79DirectMinute_(value){
 const match=String(value??'').match(/^(\d{2})(?::(\d{2}))?$/);
 if(!match)throw Error('無效時段');const hour=Number(match[1]),minute=Number(match[2]||0);
 if(hour>24||minute>59||hour===24&&minute!==0)throw Error('無效時段');return hour*60+minute;
}

function p79DirectInterval_(date,start,end){
 const base=Date.parse(date+'T00:00:00+08:00'),a=p79DirectMinute_(start),b=p79DirectMinute_(end);
 const duration=(b-a+1440)%1440;if(!Number.isFinite(base)||!duration)throw Error('無效日期或時段');
 return [base+a*60000,base+(a+duration)*60000];
}

function p79DirectRuleEnvelope_(date,row){
 const overtime=p79DirectInterval_(date,row[6],row[7]);
 if(row[0]!=='延')return {start:overtime[0],end:overtime[1],overtime};
 const normal=p79DirectInterval_(date,row[4],row[5]);
 if(normal[1]-normal[0]!==480*60000)throw Error('正常班必須為8小時');
 if(row[8]==='after'){
  const offset=normal[1]-overtime[0];if(offset%(86400000)!==0)throw Error('正常班與加班沒有相接');
  return {start:normal[0],end:overtime[1]+offset,overtime:overtime.map(t=>t+offset)};
 }
 if(row[8]==='before'){
  const offset=normal[0]-overtime[1];if(offset%86400000!==0)throw Error('正常班與加班沒有相接');
  return {start:overtime[0]+offset,end:normal[1],overtime:overtime.map(t=>t+offset)};
 }
 throw Error('延長加班須選班前或班後');
}

// V180: identify the selected active rule by its full filing semantics, not a display alias.
function p79SelectDirectRuleV180_(rules,data){
 const labels={休:'休息日加班',國:'國定假日加班',例:'例假加班',代:'休假代班加班',延:'平日延時加班'};
 const canonical=v=>{const n=String(v??'').trim();return n==='平日延長加班'?'平日延時加班':n==='代班加班'?'休假代班加班':n;};
 const type=r=>{const n=canonical(r[9]);return !n||Object.values(labels).includes(n)?labels[r[0]]:n;};
 const empty=v=>v==null||String(v).trim()==='';
 const number=v=>empty(v)?null:Number(v);
 const clock=v=>empty(v)?'':String(v).trim().replace(/^(\d{2}):00$/,'$1');
 const fingerprint=r=>JSON.stringify([r[0],String(r[1]).trim(),number(r[2]),number(r[3]),clock(r[4]),clock(r[5]),clock(r[6]),clock(r[7]),String(r[8]||'').trim(),type(r)]);
 const candidates=rules.filter(r=>Array.isArray(r)&&r[0]===data.category&&String(r[1]).trim()===String(data.code).trim());
 // Unchanged legacy API for other pages. The verified leave flow sends the complete identity.
 if(!data.ruleIdentityV1){
  const matches=candidates.filter(r=>!data.typeName||!r[9]||r[9]===data.typeName);
  if(matches.length!==1)throw Error('加班選項不存在或有重複，請重新選擇');
  return matches[0];
 }
 const identity=data.ruleIdentityV1;
 if(!Array.isArray(identity)||identity.length!==10||identity[0]!==data.category||identity[1]!==data.code||canonical(identity[9])!==canonical(data.typeName))throw Error('加班選項資料不一致，請重新核對');
 const matches=candidates.filter(r=>fingerprint(r)===fingerprint(identity));
 if(!matches.length)throw Error('雲端加班時段已變更或停用，請重新核對');
 // Rows with equivalent time, hours and type differ only in legacy representation.
 return matches.find(r=>r[9]===data.typeName)||matches[0];
}

function p79DirectResolvedRule_(row){
 var r=row.slice();
 if(r[3]===null||r[3]===undefined||String(r[3]).trim()==='')r[3]='';
 return r;
}

function p79DirectConversionReceipt_(saved,id,rule){
  var r=p79DirectResolvedRule_(rule),empty=function(v){return v===null||v===undefined||String(v).trim()==='';};
  if(!saved||saved.id!==id||saved.category!==r[0]||saved.code!==r[1]||Number(saved.declaredHours)!==Number(r[2]))return false;
  if(empty(saved.convertedHours)!==empty(r[3])||!empty(r[3])&&Number(saved.convertedHours)!==Number(r[3]))return false;
  return [4,5,6,7,8].every(function(i){return String(saved[['normalStart','normalEnd','overtimeStart','overtimeEnd','position'][i-4]]||'')===String(r[i]||'');});
}

function p79DirectReportSameRequest_(meta,request,rule){
 rule=p79DirectResolvedRule_(rule);
 var r=meta.overtimeReport;if(!r)return false;
 if(request.actualPunchFormalIndependentV1===true&&request.actualPunchFormalEditV1===true&&r.actualPunchFormalIndependentV1===true){
  const a=r.adjustedIndependentFrom;
  if(!a||request.replaceReportId!==request.id||String(a.leaveId)!==String(request.leaveHandoffId||'')||
     normalizeEmpId_(a.forEmpId)!==normalizeEmpId_(request.forEmpId)||String(a.coverDate)!==String(request.coverDate||request.date)||
     String(a.overtimeDate)!==String(request.overtimeDate||request.date)||r.leaveId||r.forEmpId||meta.forEmpId||
     r.coverDate||r.overtimeDate!==String(request.date)||r.planned!==false||r.deleted||r.revoked||meta.overtimeExcluded)return false;
  request={...request,leaveHandoffId:'',forEmpId:'',coverDate:'',overtimeDate:String(request.date)};
 }
 return (request.actualPunchFormalEditV1!==true||r.actualPunchFormalEditV1===true)&&(request.manualAdjustedPeriod!==true||r.manualAdjustedPeriod===true)&&(!request.adjustedRosterShift||r.adjustedRosterShift?.from===request.adjustedRosterShift.from&&r.adjustedRosterShift?.to===request.adjustedRosterShift.to)&&r.id===request.id&&String(r.workDate||request.date)===String(request.workDate||request.date)&&(!request.overtimeDate||String(r.overtimeDate||request.date)===String(request.overtimeDate))&&r.category===rule[0]&&r.code===rule[1]&&String(r.typeName||'')===String(rule[9]||'')&&Number(r.declaredHours)===Number(rule[2])&&String(r.convertedHours==null?'':r.convertedHours)===String(rule[3])&&[4,5,6,7,8].every(function(i){return String(r[['normalStart','normalEnd','overtimeStart','overtimeEnd','position'][i-4]]||'')===String(rule[i]||'');})&&String(meta.forEmpId||'')===String(request.forEmpId||'')&&String(r.leaveId||'')===String(request.leaveHandoffId||'')&&(!request.leaveHandoffId||String(r.coverDate||request.date)===String(request.coverDate||r.coverDate||request.date))&&String(meta.note||r.note||'')===String(request.note||'')&&r.planned===(request.planned===true)&&(request.planned===true||(String(r.attendanceInId||'')===String(request.attendanceInId||'')&&String(r.attendanceOutId||'')===String(request.attendanceOutId||'')));
}

// Edit an existing unapproved plan in place; never turn a real report back into a plan.
function p79AssertPlannedEditV1_(old,request){
 if(request.editPlannedOnly!==true)return;
 const r=old&&old.overtimeReport,date=String(request.date||'');
 if(request.planned!==true||!r||r.planned!==true||old.overtimeExcluded===true||
    String(r.id)!==String(request.id)||String(r.id)!==String(request.replaceReportId)||
    ['approvalStatus','approvedBy','approvedAt','reviewedBy','reviewedAt'].some(k=>r[k]!=null&&r[k]!==''))
  throw Error('原預排已變更、正式申報或審核，不能再修改預排');
 if(String(r.workDate||date)!==date||
    String(r.coverDate||date)!==String(request.coverDate||date)||
    String(r.overtimeDate||date)!==String(request.overtimeDate||date)||
    String(r.leaveId||'')!==String(request.leaveHandoffId||'')||
    normalizeEmpId_(old.forEmpId||r.forEmpId||'')!==normalizeEmpId_(request.forEmpId||''))
  throw Error('原預排日期或代班關聯已變更，請重新讀取原預排');
}
// Explicitly confirmed adjusted normal shift; validate again inside the same
// revision-checked write as the existing original overtime report.
function p79DirectDeclarationEndV1_(end){
 if(!Number.isFinite(end))return NaN;
 const floor=Math.floor(end/3600000)*3600000;
 return floor+(end-floor>=45*60000?3600000:0);
}
// Vessel start times may float within the normal shift, never within the paid extension.
function p79DirectFloatingNormalStartV1_(date,rule,attendance){
 if(!attendance?.inId||!attendance?.outId||rule[0]!=='延'||rule[8]!=='after'||Number(rule[2])!==4||
    !Number.isFinite(attendance.start)||!Number.isFinite(attendance.end)||!(attendance.end>attendance.start))return false;
 const n=p79DirectInterval_(date,rule[4],rule[5]),env=p79DirectRuleEnvelope_(date,rule),tol=45*60000;
 return [[480,960],[960,0],[0,480]].some(v=>p79DirectMinute_(rule[4])%1440===v[0]&&p79DirectMinute_(rule[5])%1440===v[1])&&
  n[1]-n[0]===8*3600000&&attendance.start>n[0]+tol&&attendance.start<n[1]&&
  env.overtime[1]-env.overtime[0]===4*3600000&&attendance.end>=env.overtime[1]&&attendance.end<=env.overtime[1]+tol;
}
function p79DirectManualAdjustedPeriodV1_(date,rule,attendance){
 if(!attendance||!attendance.inId||!attendance.outId||!(attendance.end>attendance.start)||attendance.end-attendance.start>24*3600000||rule[0]!=='延')return false;
 const env=p79DirectRuleEnvelope_(date,rule),n=p79DirectInterval_(date,rule[4],rule[5]);
 return Math.min(attendance.end,n[1])>Math.max(attendance.start,n[0])&&
  Math.min(attendance.end,env.overtime[1])-Math.max(attendance.start,env.overtime[0])>=60000&&
  env.overtime[1]-env.overtime[0]===Number(rule[2])*3600000;
}
// Explicit formal correction: same original receipt, date, original punches and
// compatible existing relation only. Never override approved/revoked/split receipts.
// V174: legacy independent audit is evidence, not a blanket conflict.
function p79LegacyIndependentFormalV174_(r,request){
 const a=r?.adjustedIndependentFrom,date=String(request.date);
 // V175: old formally linked receipts may retain the exact source audit without the manual-adjustment flag.
 const linkedLegacy=!!(a&&!a.reason&&r.planned===false&&r.status==='已核對出勤'&&r.category==='延'&&Number(r.declaredHours)===4&&
  r.actualPunchFormalEditV1!==true&&r.attendanceInId&&r.attendanceOutId&&r.leaveId&&r.forEmpId&&r.coverDate&&
  String(r.leaveId)===String(a.leaveId)&&normalizeEmpId_(r.forEmpId)===normalizeEmpId_(a.forEmpId)&&String(r.coverDate)===String(a.coverDate)&&
  String(r.workDate)===date&&String(r.overtimeDate)===String(a.overtimeDate));
 return !!(a&&r.actualPunchFormalIndependentV1!==true&&(r.manualAdjustedPeriod===true||linkedLegacy)&&request.actualPunchFormalIndependentV1===true&&
  a.leaveId&&String(a.leaveId)===String(request.leaveHandoffId||'')&&normalizeEmpId_(a.forEmpId)===normalizeEmpId_(request.forEmpId)&&
  String(a.coverDate)===String(request.coverDate||date)&&String(a.overtimeDate)===String(request.overtimeDate||date));
}
function p79DirectOriginalFormalReviewV1_(old,request){
 const r=old?.overtimeReport,date=String(request.date),credit=String(request.coverDate||date);
 const leave=String(request.leaveHandoffId||''),target=normalizeEmpId_(request.forEmpId||'');
 return !!(request.actualPunchFormalEditV1===true&&request.actualPunchCoverV1===true&&request.planned===false&&
  r?.id&&r.planned===false&&String(r.id)===String(request.id)&&String(r.id)===String(request.replaceReportId)&&
  !old.overtimeExcluded&&!old.overtimeReports?.length&&!r.deleted&&!r.revoked&&(!r.adjustedIndependentFrom||p79LegacyIndependentFormalV174_(r,request))&&
  (!request.expectedOriginalCode||String(r.code).trim()===String(request.expectedOriginalCode).trim())&&
  (!request.expectedOriginalCategory||String(r.category).trim()===String(request.expectedOriginalCategory).trim())&&
  !(old.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(r.id))&&
  !['approvalStatus','approvedBy','approvedAt','reviewedBy','reviewedAt'].some(k=>r[k]!=null&&r[k]!=='')&&
  String(r.workDate||date)===date&&String(r.overtimeDate||date)===String(request.overtimeDate||date)&&
  !!leave&&!!target&&[r.leaveId,r.leaveHandoffId,old.leaveId,old.leaveHandoffId].filter(Boolean).every(v=>String(v)===leave)&&
  [r.forEmpId,old.forEmpId].filter(Boolean).every(v=>normalizeEmpId_(v)===target)&&
  [r.coverDate,old.coverDate].filter(Boolean).every(v=>String(v)===credit)&&
  r.attendanceInId&&r.attendanceOutId&&String(r.attendanceInId)===String(request.attendanceInId)&&
  String(r.attendanceOutId)===String(request.attendanceOutId));
}
function p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance){
 const change=request.adjustedRosterShift;
 if(change==null)return null;
 const date=String(request.date),from=String(change.from||''),to=String(change.to||'');
 const anchors={早:[480,960],中:[960,0],晚:[0,480]};
 const keys=[...new Set([date,date.slice(-2),String(Number(date.slice(-2)))])];
 const stored=keys.filter(k=>schedule[k]!=null&&String(schedule[k]).trim()!=='');
 const formal=p79DirectOriginalFormalReviewV1_(old,request);
 if(!anchors[from]||!anchors[to]||from===to||!stored.length||stored.some(k=>String(schedule[k]).trim()!==from)||
    (formal?(request.manualReviewCoverage===true||request.manualAdjustedPeriod===true):
     (request.manualReviewCoverage!==true||!p79DirectOriginalPlannedReviewV1_(old,request)))||request.editPlannedOnly===true||
    old.overtimeExcluded===true||old.overtimeReports?.length||rule[0]!=='延'||!attendance?.inId||!attendance?.outId)
  throw Error('正式調班資料或原預排已變更，未同步班別');
 if(p79DirectMinute_(rule[4])%1440!==anchors[to][0]||p79DirectMinute_(rule[5])%1440!==anchors[to][1])
  throw Error('選定加班正常班與調整班別不符');
 const env=p79DirectRuleEnvelope_(date,rule),tol=45*60000;
 if(request.manualAdjustedPeriod===true?!p79DirectManualAdjustedPeriodV1_(date,rule,attendance):
    (!(attendance.end>attendance.start)||(Math.abs(attendance.start-env.start)>tol&&!p79DirectFloatingNormalStartV1_(date,rule,attendance))||
    Math.abs(attendance.end-env.end)>tol||attendance.start>env.overtime[0]||attendance.end<=env.overtime[0]||p79DirectDeclarationEndV1_(attendance.end)<env.overtime[1]||
    env.overtime[1]-env.overtime[0]!==Number(rule[2])*3600000))
  throw Error('實際打卡未完整符合調整後正常班及加班，未同步班別');
 return {from,to};
}
function p79PlanDirectReport_(rows,request,rule,attendance,leaveCovers,leaveRecords,coverRows){
 rule=p79DirectResolvedRule_(rule);
 const next=JSON.parse(JSON.stringify(rows||[]));
 const row=next.find(r=>String(r.empId).toUpperCase()===String(request.empId).toUpperCase());
 if(!row)throw Error('該人員尚無正式班表');
 const date=String(request.date||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.slice(0,7)!==request.month)throw Error('加班日期不符');
 if(!request.id||String(request.id).length>80)throw Error('缺少有效申報識別碼');
 p79AssertOvertimeReportNotRevoked_(next,request.id);
 const schedule=row.schedule||{},meta=schedule.__meta||{},old=meta[date]||{};
 p79AssertPlannedEditV1_(old,request);
 if(request.editPlannedOnly===true&&((request.leaveHandoffId&&!['延','代'].includes(rule[0]))||(!request.leaveHandoffId&&rule[0]==='代')))throw Error('請保留原代班關聯，另行核對申報類型');
 let coverDate=p79DirectCoverDateV107_(request,old);
 if(next.some(r=>Object.entries(r.schedule?.__meta||{}).some(([d,m])=>m?.overtimeReport?.id===request.id&&(d!==date||String(r.empId).toUpperCase()!==String(request.empId).toUpperCase()))))throw Error('此申報識別碼已用於其他人員或日期');
 // Editing an existing linked declaration preserves its verified leave coverage.
 // Do not infer from employee names or unrelated leave on the same date.
 if(old.overtimeReport?.id===request.id&&(old.overtimeReport.adjustedCoverReview===true||old.overtimeReport.adjustedIndependentFrom||old.overtimeReport.adjustedRosterShift)&&p79DirectReportSameRequest_(old,request,rule))return {rows:next,duplicate:true,report:old.overtimeReport};
 const rosterAdjustment=p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance);
 if(request.manualAdjustedPeriod===true&&(!rosterAdjustment||!p79DirectManualAdjustedPeriodV1_(date,rule,attendance)))
  throw Error('人工指定加班須確認正式調班及完整實際打卡，未寫入');
 const independentAdjusted=request.adjustedIndependentReview===true?p79DirectIndependentAdjustedV1_(next,request,rule,attendance,old):null;
 // A linked report cannot become unrelated during a normal edit, even if
 // older metadata stored the leave ID and worker target in different places.
 const originalReport=old.overtimeReport;
 const originalLeave=String(originalReport?.leaveId||originalReport?.leaveHandoffId||old.leaveId||'');
 const originalTarget=String(originalReport?.forEmpId||old.forEmpId||'');
 if(originalReport?.id&&originalLeave&&!independentAdjusted&&
    (request.id===originalReport.id||request.replaceReportId===originalReport.id)){
  const originalCover=String(originalReport.coverDate||date);
  if(request.leaveHandoffId&&String(request.leaveHandoffId)!==originalLeave||
     request.forEmpId&&normalizeEmpId_(request.forEmpId)!==normalizeEmpId_(originalTarget)||
     !originalTarget||request.coverDate&&String(request.coverDate)!==originalCover)
   throw Error('修改不得變更原請假代班關聯或代班日期');
  request={...request,leaveHandoffId:originalLeave,forEmpId:originalTarget,coverDate:originalCover};
  coverDate=originalCover;
 }
 if(old.forEmpId&&rule[0]!=='代'&&!request.leaveHandoffId&&!independentAdjusted){
  if(!old.overtimeReport||!(request.replaceReportId===old.overtimeReport.id||request.id===old.overtimeReport.id))throw Error('當日已有請假代班連結，請先選取原申報修改');
  const links=(leaveCovers||[]).filter(c=>String(c.leaveEmpId)===String(old.forEmpId)&&(c.workerIds||[]).map(String).includes(String(request.empId))&&coverDate>=c.startDate&&coverDate<=c.endDate&&(!old.overtimeReport.leaveId||String(c.leaveId)===String(old.overtimeReport.leaveId)));
  if(links.length!==1)throw Error('原申報的請假代班連結無法唯一確認，請重新讀取核對');
  if(request.forEmpId&&String(request.forEmpId)!==String(old.forEmpId))throw Error('修改類型不可同時變更請假代班對象');
  request=Object.assign({},request,{forEmpId:old.forEmpId,leaveHandoffId:links[0].leaveId});
 }
 if(request.actualPunchFormalEditV1===true){
  if(!p79DirectOriginalFormalReviewV1_(old,request))throw Error('正式原申報或原始打卡已變更，未調整班別');
  const worker=normalizeEmpId_(request.empId),credit=String(coverDate);
  const unique=(leaveCovers||[]).flatMap(c=>Array.isArray(c.dailyAssignments)&&c.dailyAssignments.length?
   c.dailyAssignments.filter(a=>String(a.date)===credit).map(a=>({...c,...a})):
   String(c.startDate)<=credit&&credit<=String(c.endDate)?[c]:[])
   .filter(c=>(c.workerIds||[]).map(normalizeEmpId_).includes(worker));
  if(unique.length!==1||String(unique[0].leaveId)!==String(request.leaveHandoffId)||
     normalizeEmpId_(unique[0].leaveEmpId)!==normalizeEmpId_(request.forEmpId)||unique[0].mode!=='two')
   throw Error('原請假日代班安排不唯一或已變更，未調整班別');
 }
 const review={old:old,attendance:attendance};
 const accounting=p79DirectDatesV108_(next.concat(coverRows||[]),request,rule,leaveCovers,leaveRecords,coverDate,review);
 if(old.overtimeReport?.id===request.id&&p79DirectReportSameRequest_(old,request,rule))return {rows:next,duplicate:true,report:old.overtimeReport};
 if(old.overtimeReport?.id===request.id&&request.replaceReportId!==request.id)throw Error('修改原申報須提供原申報識別碼與最新版本');
 if(old.overtimeReport&&['approvalStatus','approvedBy','approvedAt','reviewedBy','reviewedAt'].some(function(k){return old.overtimeReport[k]!=null&&old.overtimeReport[k]!=='';}))throw Error('原申報已有審核紀錄，請先完成正式審核變更程序');
 if(old.overtimeReport&&!request.replaceReportId)throw Error('當日已有申報，請先選取原申報修改');
 if(request.replaceReportId&&old.overtimeReport?.id!==request.replaceReportId)throw Error('原申報已變更，請重新讀取');

 const planned=request.planned===true;
 if(!planned&&(!attendance||!(attendance.end>attendance.start)))throw Error('當日尚無完整出勤紀錄，未生成加班');
 if(leaveRecords.some(l=>String(l.empId).toUpperCase()===String(request.empId).toUpperCase()&&l.status==='已核准'&&date>=String(l.startDate||l.startTime).slice(0,10).replace(/\//g,'-')&&date<=String(l.endDate||l.endTime||l.startDate||l.startTime).slice(0,10).replace(/\//g,'-')))throw Error('加班人員當日有核准請假');
 const original=rosterAdjustment?.to||(independentAdjusted&&independentAdjusted.shift||accounting.adjustedShift)||(old.reportOriginalShift??old.overtimeOriginalShift??schedule[date]??'');
 let assigned=original;
 if(rule[0]==='代'||request.leaveHandoffId){
  const cover=leaveCovers.find(c=>String(c.leaveId)===String(request.leaveHandoffId)&&String(c.leaveEmpId)===String(request.forEmpId)&&(c.workerIds||[]).map(String).includes(String(request.empId))&&coverDate>=c.startDate&&coverDate<=c.endDate);
  p79DirectCoverCheckV107_(next.concat(coverRows||[]),request,rule,cover,leaveRecords,coverDate,review);
 }
 if(accounting.independentSource)request={...request,leaveHandoffId:'',forEmpId:'',coverDate:'',overtimeDate:date};
 const envelope=p79DirectRuleEnvelope_(date,rule),actualMinutes=planned?null:Math.max(0,Math.floor((Math.min(attendance.end,envelope.overtime[1])-Math.max(attendance.start,envelope.overtime[0]))/60000));
 if(!planned&&!actualMinutes)throw Error('出勤時間沒有包含所選加班時段');
 if(request.manualReviewCoverage===true&&(!p79DirectOriginalPlannedReviewV1_(old,request)||rule[0]!=='延'||!attendance||!attendance.inId||!attendance.outId||(request.manualAdjustedPeriod===true?!p79DirectManualAdjustedPeriodV1_(date,rule,attendance):
    (attendance.start>envelope.overtime[0]||attendance.end<=envelope.overtime[0]||p79DirectDeclarationEndV1_(attendance.end)<envelope.overtime[1]||envelope.overtime[1]-envelope.overtime[0]!==Number(rule[2])*3600000))))throw Error('手動核對須由原預排、完整實際加班打卡及正確時數確認');
 const isRest=['休','國','例','颱','選'].includes(rule[0])||rule[0]==='代'&&!['早','中','晚'].includes(original);
 if(isRest){const hour=(p79DirectMinute_(rule[6])%1440)/60;assigned=hour<8?'晚':hour<16?'早':'中';}
 /* 手動申報不受原班別限制。 */
 /* 加班時段依管理員手動選取，不與原班別比對。 */
 const report={version:1,id:request.id,category:rule[0],typeName:rule[9]||'',code:rule[1],declaredHours:Number(rule[2]),convertedHours:rule[3]===''?null:Number(rule[3]),normalStart:rule[4],normalEnd:rule[5],overtimeStart:rule[6],overtimeEnd:rule[7],position:rule[8],note:String(request.note||''),leaveId:request.leaveHandoffId||'',coverDate:request.leaveHandoffId?coverDate:'',workDate:date,overtimeDate:accounting.overtimeDate,actualMinutes,planned,status:planned?'預排待出勤':'已核對出勤',attendanceInId:attendance?.inId||'',attendanceOutId:attendance?.outId||''};
 if(!accounting.independentSource&&(accounting.adjustedShift||accounting.adjustedReview))report.adjustedCoverReview=true;
 if(request.actualPunchFormalEditV1===true)report.actualPunchFormalEditV1=true;
 if(accounting.independentSource){
  report.actualPunchFormalIndependentV1=true;
  report.adjustedIndependentFrom=accounting.independentSource;
 }else if(independentAdjusted)report.adjustedIndependentFrom=independentAdjusted.source;
 else if(old.overtimeReport?.id===request.id&&old.overtimeReport.adjustedIndependentFrom){
  if(request.leaveHandoffId||request.forEmpId)throw Error('此報單已轉本人加班，不能在一般修改中恢復代班關聯');
  report.adjustedIndependentFrom=old.overtimeReport.adjustedIndependentFrom;
  if(old.overtimeReport.actualPunchFormalIndependentV1===true){
   if(planned||rule[0]!== '延')throw Error('已核對本人加班不可改為預排或代班');
   report.actualPunchFormalIndependentV1=true;report.actualPunchFormalEditV1=true;
  }
 }
 if(rosterAdjustment)report.adjustedRosterShift={...rosterAdjustment};
 if(request.manualAdjustedPeriod===true)report.manualAdjustedPeriod=true;
 const canonical=t=>p79DirectMinute_(t)===1440?'00:00':String(t).includes(':')?t:t+':00';
 const value={...old,overtimeDate:accounting.overtimeDate,type:rule[0]==='代'?'substitute':'overtime',overtime:true,overtimeType:isRest?'rest':'extended',overtimeOriginalShift:isRest?'休':original,reportOriginalShift:original,overtimeAssignedShift:assigned,overtimeStart:canonical(rule[6]),overtimeEnd:canonical(rule[7]),overtimeReport:report,note:String(request.note||''),forEmpId:rule[0]==='代'||request.leaveHandoffId?request.forEmpId||'':''};
 if(accounting.independentSource){
  for(const k of ['leaveId','leaveHandoffId','coverDate','forName','coverAssignmentId'])delete value[k];
 }
 delete value.overtimeExcluded;delete value.overtimeDeletedAt;
 if(['休','國','例','颱','選'].includes(rule[0])){value.restCategory=rule[0];value.restQuotaOvertime=true;value.restAllocationSource='manual';}
 if(planned&&['休','國'].includes(rule[0])&&String(request.note||'')==='每月未休假加班預排（正式配休）'&&['早','中','晚'].includes(String(original)))value.plannedRestOriginalCategory=rule[0];
 // 同日兩位代班只記錄申報，不把原來的排班班別改掉。
 // Changing a pending plan must not rewrite the employee's actual normal roster.
 if(rosterAdjustment){
  schedule[date]=rosterAdjustment.to;
  for(const key of new Set([date.slice(-2),String(Number(date.slice(-2)))]))
   if(Object.prototype.hasOwnProperty.call(schedule,key))schedule[key]=rosterAdjustment.to;
  value.manualRosterShift=rosterAdjustment.to;
 }else if(request.editPlannedOnly!==true&&request.manualReviewCoverage!==true&&!accounting.actualPunchReview){if(request.coverPeriodMode!=='same-day')schedule[date]=assigned;}
 meta[date]=value;schedule.__meta=meta;row.schedule=schedule;
 return {rows:next,duplicate:false,report};
}

// Ordinary monthly rest requests must never be committed with special-only conversion rows.
function p79AssertOrdinaryRestRuleV1_(data,rule,meta){
 const note=String(data?.note||'')+' '+String(meta?.overtimeReport?.id&&meta.overtimeReport.id===data?.id?meta.overtimeReport.note||'':'');
 const monthly=/每月未休假加班|每月未休假預排|未休假加班預排|跨月補報（.*原加班歸屬/.test(note);
 if(monthly&&(/^[選颱]/.test(String(rule[1]||''))||/選舉|投票|颱風|颱假/.test(String(rule[9]||''))))throw Error('每月未休假加班不得使用選舉日或颱風日專用規則');
}
function p79SaveDirectOvertimeReport_(ss,data,writeLock){
 const session=gcRequireActionPermission_(ss,data.gcToken||data.token||'','workhours','overtime.report');
 const empId=normalizeEmpId_(data.empId),date=p79DateOnly_(data.date),month=date.slice(0,7);
 if(!empId||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('缺少有效人員或日期');
 const employee=p79GetEmployeeMasterCached_(ss).find(function(e){return normalizeEmpId_(e.empId)===empId;});
 if(!employee||!p79CanReadScopedEmployee_(session,'workhours',employee))throw Error('該人員不在加班管理範圍');
 const rows=readScheduleMonthOnly_(ss,month)||[];
 const old=rows.find(function(r){return normalizeEmpId_(r.empId)===empId;});
 const meta=old&&old.schedule&&old.schedule.__meta&&old.schedule.__meta[date];
 // Retries of the exact committed request succeed even after the revision changed.
 let retry=false;
 const revision=[getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),month].join(':');

 const config=getSystemConfig_(),rules=config.overtimeConversionRowsV1;
 if(!Array.isArray(rules))throw Error('請先儲存雲端加班選項');
 const rule=p79DirectResolvedRule_(p79SelectDirectRuleV180_(rules,data));p79DirectRuleEnvelope_(date,rule);
 retry=!!(meta&&meta.overtimeReport&&meta.overtimeReport.id===data.id&&p79DirectReportSameRequest_(meta,data,rule));
 if(!retry)p79AssertOrdinaryRestRuleV1_(data,rule,meta);
 if(!retry&&(!data.expectedRevision||data.expectedRevision!==revision))throw Error('班表或請假資料已更新，請重新讀取再申報');
 if(data.adjustedRosterShift!=null&&
    (normalizeSystemPermissionLevel_(session.systemPermissions?.schedule,'none')!=='manage'||
     !p79CanReadScopedEmployee_(session,'schedule',employee)))
  throw Error('此帳號沒有該人員的正式調班權限');
 if(!(Number(rule[2])>0&&Number(rule[2])<=24)||rule[3]!==''&&!(Number.isFinite(Number(rule[3]))&&Number(rule[3])>=0&&Number(rule[3])<=100))throw Error('雲端換算選項時數無效');
 const today=Utilities.formatDate(new Date(),'Asia/Taipei','yyyy-MM-dd');
 if(data.editPlannedOnly===true)p79AssertPlannedEditV1_(meta,{...data,date:date});
 const planned=data.planned===true&&(date>=today||data.editPlannedOnly===true||retry&&meta.overtimeReport.planned===true);
 if(data.planned===true&&!planned)throw Error('過去日期須核對實際完整出勤，不可改為預排');
 let attendance=null;
 if(!retry&&!planned){
  const nextMonth=p79NextMonthV108_(month);
  const raw=p79MergeAttendanceV108_((getAttendanceMonthData_(month).records||[]).concat(Number(date.slice(-2))===new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate()?(getAttendanceMonthData_(nextMonth).records||[]):[])).filter(function(r){return normalizeEmpId_(r.empId)===empId;});
  const starts=raw.filter(function(r){return String(r.id)===String(data.attendanceInId)&&attendanceRecordTypeCode_(r)==='IN';});
  const ends=raw.filter(function(r){return String(r.id)===String(data.attendanceOutId)&&attendanceRecordTypeCode_(r)==='OUT';});
  if(starts.length!==1||ends.length!==1)throw Error('無法確認指定簽到簽退，請重新讀取出勤');
  const start=attendanceCanonicalEpoch_(starts[0]),end=attendanceCanonicalEpoch_(ends[0]);
  if(!(end>start&&end-start<=24*3600000))throw Error('出勤配對時數無效');
  const linked=String(starts[0].v5PairTargetId||starts[0].manualPairClockOutId||'')===String(ends[0].id)||String(ends[0].v5PairTargetId||ends[0].manualPairClockInId||'')===String(starts[0].id);
  const conflicting=raw.some(function(r){const t=attendanceCanonicalEpoch_(r);return t>start&&t<end&&['IN','OUT'].includes(attendanceRecordTypeCode_(r));});
  if(!linked&&conflicting)throw Error('出勤配對存在多筆紀錄，請先在出勤表核對');
  const base=Date.parse(date+'T00:00:00+08:00');if(start<base-45*60000||start>=base+2*86400000)throw Error('出勤日期與申報日不符');
  attendance={start:start,end:end,inId:starts[0].id,outId:ends[0].id};
 }
 const covers=p79ReadLeaveCoverAssignments_(ss)||[];
 const leaveSheet=ss.getSheetByName(SHEET_LEAVE);
 const leaves=leaveSheet&&leaveSheet.getLastRow()>1?readLeaveRecords_(leaveSheet):[];
 const request={...data,empId:empId,date:date,month:month,planned:planned};
 const coverDate=p79DirectCoverDateV107_(request,meta),coverMonth=coverDate.slice(0,7);
 const coverRows=request.leaveHandoffId&&coverMonth!==month?readScheduleMonthOnly_(ss,coverMonth)||[]:[];
 const plan=p79PlanDirectReport_(rows,request,rule,attendance,covers,leaves,coverRows);
 {
  if(!writeLock||!writeLock.hasLock())throw Error('尚未取得雲端寫入鎖');
  PropertiesService.getScriptProperties().setProperty('P79_DIRECT_OVERTIME_ROSTER_CAS_'+month,'1');
  P79_OT_HISTORY_ACTOR_={empId:session.empId,name:session.name};
  syncSchedules_(ss,{month:month,schedules:plan.rows,expectedEmployeeCount:plan.rows.length},P79_LEAVE_DELETE_PERMIT_);
  const verify=readScheduleMonthOnly_(ss,month).find(function(r){return normalizeEmpId_(r.empId)===empId;});
  const saved=verify&&verify.schedule&&verify.schedule.__meta&&verify.schedule.__meta[date]&&verify.schedule.__meta[date].overtimeReport;
  if(!saved||saved.workDate!==date||saved.overtimeDate!==plan.report.overtimeDate)throw Error('雙日期加班讀回不符，請保留原申報ID核對');
  if(!p79DirectConversionReceipt_(saved,data.id,rule))throw Error('加班寫入的時數、換算或時段未通過讀回確認，請保留申報識別碼再試');
  if(data.editPlannedOnly===true&&(saved.planned!==true||String(saved.leaveId||'')!==String(data.leaveHandoffId||'')||String(saved.coverDate||date)!==String(data.coverDate||date)||String(saved.note||'')!==String(data.note||'')))throw Error('預排修改尚未通過讀回核對，請保留原預排ID');
  if(plan.report.adjustedCoverReview===true&&saved.adjustedCoverReview!==true)throw Error('調班核對標記未通過正式讀回確認');
  if(data.actualPunchFormalEditV1===true&&(saved.actualPunchFormalEditV1!==true||saved.planned!==false||
     String(saved.leaveId||'')!==String(plan.report.leaveId||'')||String(saved.coverDate||'')!==String(plan.report.coverDate||'')||
     String(saved.attendanceInId||'')!==String(data.attendanceInId||'')||String(saved.attendanceOutId||'')!==String(data.attendanceOutId||'')||
     normalizeEmpId_(verify.schedule.__meta[date].forEmpId)!==normalizeEmpId_(plan.report.actualPunchFormalIndependentV1?'':data.forEmpId)||
     plan.report.actualPunchFormalIndependentV1===true&&(saved.actualPunchFormalIndependentV1!==true||String(saved.overtimeDate)!==date||saved.forEmpId||saved.adjustedIndependentFrom?.reason!==plan.report.adjustedIndependentFrom?.reason)))
   throw Error('正式申報依出勤調班及原請假關聯未通過讀回核對，保留原ID');
  if(plan.report.adjustedIndependentFrom&&['leaveId','forEmpId','coverDate','overtimeDate'].some(k=>String(saved.adjustedIndependentFrom?.[k]||'')!==String(plan.report.adjustedIndependentFrom[k]||'')))throw Error('本人加班原代班稽核未通過正式讀回確認');
  if(data.adjustedRosterShift){
   const expected=data.adjustedRosterShift,actual=saved.adjustedRosterShift,day=verify.schedule.__meta[date];
   if(data.manualAdjustedPeriod===true&&saved.manualAdjustedPeriod!==true||!actual||actual.from!==expected.from||actual.to!==expected.to||verify.schedule[date]!==expected.to||
      day.manualRosterShift!==expected.to||day.reportOriginalShift!==expected.to||day.overtimeOriginalShift!==expected.to||
      day.overtimeAssignedShift!==expected.to)
    throw Error('正式調班與加班讀回不一致，請保留原申報ID核對，勿重複送出');
  }
  plan.report=saved;
 }
 return {ok:true,id:data.id,empId:empId,date:date,workDate:date,overtimeDate:plan.report.overtimeDate,report:plan.report,duplicate:plan.duplicate,directOvertimeSaved:true,...(data.adjustedRosterShift?{rosterShift:plan.report.adjustedRosterShift.to}:{})};
}

function p79GetOvertimeReportContext_(p){
 const ss=getSpreadsheet_(true),session=gcRequireActionPermission_(ss,p.gcToken||p.token||'','workhours','overtime.report');
 const empId=normalizeEmpId_(p.empId),date=p79DateOnly_(p.date);
 const base=Date.parse(date+'T00:00:00+08:00');
 if(!empId||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(base))throw Error('缺少有效人員或申報日期');
 const employee=p79GetEmployeeMasterCached_(ss).find(function(e){return normalizeEmpId_(e.empId)===empId;});
 if(!employee||!p79CanReadScopedEmployee_(session,'workhours',employee))throw Error('該人員不在加班管理範圍');
 const month=date.slice(0,7),today=Utilities.formatDate(new Date(),'Asia/Taipei','yyyy-MM-dd'),data=date>today?{ok:true,records:[]}:getAttendanceMonthData_(month);
 if(date<=today&&Number(date.slice(-2))===new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate()){var adjacent=getAttendanceMonthData_(p79NextMonthV108_(month));if(!adjacent||adjacent.ok!==true)throw Error('相鄰月份出勤未讀齊，停止核對');data.records=p79MergeAttendanceV108_((data.records||[]).concat(adjacent.records||[]));}
 if(!data||data.ok!==true||!Array.isArray(data.records))throw Error('出勤來源未完成核對');
 const fields=['id','empId','attNo','name','dept','jobTitle','timeStr','status','type','recordType','source','manualPairClockInId','manualPairClockOutId','v5PairTargetId'];
 const records=data.records.filter(function(r){const t=attendanceCanonicalEpoch_(r);return normalizeEmpId_(r.empId)===empId&&Number.isFinite(t)&&t>=base-86400000&&t<base+3*86400000;}).map(function(r){const safe={};fields.forEach(function(k){if(r[k]!==undefined)safe[k]=r[k];});return safe;});
 const covers=(p79ReadLeaveCoverAssignments_(ss)||[]).filter(function(r){return (r.workerIds||[]).some(function(id){return normalizeEmpId_(id)===empId;});});
 const allowed=new Set([empId]);covers.filter(function(c){return String(c.leaveId)===String(p.leaveHandoffId||'');}).forEach(function(c){allowed.add(normalizeEmpId_(c.leaveEmpId));(c.workerIds||[]).forEach(function(id){const employee=p79GetEmployeeMasterCached_(ss).find(function(e){return normalizeEmpId_(e.empId)===normalizeEmpId_(id);});if(employee&&p79CanReadScopedEmployee_(session,'workhours',employee))allowed.add(normalizeEmpId_(id));});});
 const schedules=(readScheduleMonthOnly_(ss,month)||[]).filter(function(r){return allowed.has(normalizeEmpId_(r.empId));});
 const coverDate=p79DateOnly_(p.coverDate||date),coverMonth=coverDate.slice(0,7);
 if(/^\d{4}-\d{2}-\d{2}$/.test(coverDate)&&coverMonth!==month)(readScheduleMonthOnly_(ss,coverMonth)||[]).filter(function(r){return allowed.has(normalizeEmpId_(r.empId));}).forEach(function(r){var existing=schedules.find(function(x){return normalizeEmpId_(x.empId)===normalizeEmpId_(r.empId);});if(existing){existing.schedule=Object.assign({},r.schedule||{},existing.schedule||{},{__meta:Object.assign({},r.schedule&&r.schedule.__meta||{},existing.schedule&&existing.schedule.__meta||{})});}else schedules.push(r);});
 const config=getSystemConfig_(),options={overtimeConversionRowsV1:config.overtimeConversionRowsV1,overtimeReportTypesV1:config.overtimeReportTypesV1,overtimeArchivedRuleKeysV1:config.overtimeArchivedRuleKeysV1,overtimeManagerHiddenRuleKeysV1:config.overtimeManagerHiddenRuleKeysV1,overtimeDeletedBuiltinTypesV1:config.overtimeDeletedBuiltinTypesV1};
 return {ok:true,action:'getOvertimeReportContext',empId:empId,date:date,month:month,records:records,config:options,schedules:schedules,capabilities:{nightCoverOvertimeAccountingV1:true,sameDayCoverFourHourV1:true,adjustedOvertimeReviewV1:true,plannedOvertimeEditV1:true,manualOvertimeCoverageV1:true,adjustedRosterSyncV1:true,roundedManualCoverageV1:true,manualAdjustedPeriodV1:true,actualPunchCoverV1:true,actualPunchFormalEditV1:true,actualPunchFormalIndependentV1:true},report:(schedules.find(function(r){return normalizeEmpId_(r.empId)===empId;})||{}).schedule?.__meta?.[date]?.overtimeReport||null,leaveCoverAssignments:covers,revision:[getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),month].join(':'),apiVersion:API_VERSION};
}

function p79DirectCoverDateV107_(request,old){return String(request.coverDate||old&&old.overtimeReport&&old.overtimeReport.coverDate||request.date||'');}

function p79DirectCoverShiftV107_(row,date){var s=row&&row.schedule||{},m=s.__meta&&s.__meta[date]||{};return [s[date],s[date.slice(-2)],s[String(Number(date.slice(-2)))],m.leaveOriginalShift,m.reportOriginalShift,m.overtimeOriginalShift].map(function(v){return String(v||'').trim();}).find(function(v){return ['早','中','晚'].includes(v);})||'';}

// Adjusted-shift review: only an existing, unapproved planned report with
// a fresh verified attendance pair may use the new path. Never alter a new
// leave assignment, the original ID, or another day's attendance.
function p79DirectAdjustedShiftV1_(rows,request,rule,attendance){
 const date=String(request.date),row=rows.find(r=>normalizeEmpId_(r.empId)===normalizeEmpId_(request.empId));
 const s=row&&row.schedule||{},shift=[s[date],s[date.slice(-2)],s[String(Number(date.slice(-2)))]].
  map(v=>String(v||'').trim()).find(v=>['早','中','晚'].includes(v));
 const anchor={早:[480,960],中:[960,0],晚:[0,480]}[shift];
 // The operator may explicitly select a fully punched overtime interval
 // after a roster change. Automatic/batch matching stays strict.
 if(request.manualReviewCoverage===true&&rule[0]==='延'&&row&&attendance&&attendance.inId&&attendance.outId){
  const actual=p79DirectRuleEnvelope_(date,rule);
  if(request.manualAdjustedPeriod===true?!!request.adjustedRosterShift&&p79DirectManualAdjustedPeriodV1_(date,rule,attendance):
   (attendance.start<=actual.overtime[0]&&attendance.end>actual.overtime[0]&&p79DirectDeclarationEndV1_(attendance.end)>=actual.overtime[1]&&actual.overtime[1]-actual.overtime[0]===Number(rule[2])*3600000))
   return {shift:shift||String(s[date]||s[date.slice(-2)]||s[String(Number(date.slice(-2)))]||''),envelope:actual};
 }
 if(!anchor||rule[0]!=='延'||p79DirectMinute_(rule[4])%1440!==anchor[0]||p79DirectMinute_(rule[5])%1440!==anchor[1])
  throw Error('調班後所選加班時段與最新正式正常班不符，請重新選擇');
 if(!attendance||!(attendance.end>attendance.start)||!attendance.inId||!attendance.outId)throw Error('調班後須核對完整實際打卡');
 const env=p79DirectRuleEnvelope_(date,rule),hour=3600000,tol=45*60000;
 const endFloor=Math.floor(attendance.end/hour)*hour;
 const cutoff=endFloor+(attendance.end-endFloor>=tol?hour:0);
 if((Math.abs(attendance.start-env.start)>tol&&!p79DirectFloatingNormalStartV1_(date,rule,attendance))||Math.abs(attendance.end-env.end)>tol||cutoff<env.end||
    env.overtime[1]-env.overtime[0]!==Number(rule[2])*hour)
  throw Error('調班後實際上下班與所選加班時段不符，請重新核對');
 return {shift:shift,envelope:env};
}
function p79DirectOriginalPlannedReviewV1_(old,request){
 const r=old&&old.overtimeReport,date=String(request.date);
 return !!(r&&r.planned===true&&request.planned===false&&String(r.id)===String(request.id)&&
  String(request.replaceReportId)===String(r.id)&&String(r.workDate||date)===date&&
  !['approvalStatus','approvedBy','approvedAt','reviewedBy','reviewedAt'].some(k=>r[k]!=null&&r[k]!==''));
}
function p79DirectAdjustedLinkedV1_(rows,request,rule,coverDate,targetShift,review){
 const old=review&&review.old,r=old&&old.overtimeReport;
 if(!p79DirectOriginalPlannedReviewV1_(old,request))return null;
 if(String(r.leaveId||'')!==String(request.leaveHandoffId||'')||
    normalizeEmpId_(old.forEmpId||r.forEmpId)!==normalizeEmpId_(request.forEmpId)||
    String(r.coverDate||request.date)!==coverDate)return null;
 const actual=p79DirectAdjustedShiftV1_(rows,request,rule,review.attendance);
 const periods={早:['08','16'],中:['16','24'],晚:['24','08']};
 const target=periods[targetShift];
 if(!target||Number(rule[2])!==4)throw Error('調班後原請假班別或四小時代班時段未能確認');
 const bounds=p79DirectInterval_(coverDate,target[0],target[1]);
 if(actual.envelope.overtime[0]<bounds[0]||actual.envelope.overtime[1]>bounds[1])
  throw Error('調班後實際加班時段不屬於原請假班別，請改為本人加班核對');
 // An adjusted worker may not claim the same leave coverage interval as
 // another already confirmed report. Actual independent overtime remains
 // possible, but must be explicitly confirmed as such.
 for(const row of rows){
  if(normalizeEmpId_(row.empId)===normalizeEmpId_(request.empId))continue;
  for(const [day,m] of Object.entries(row.schedule?.__meta||{})){
   const other=m?.overtimeReport;
   if(!other||other.planned!==false||m.overtimeExcluded||String(other.leaveId||'')!==String(request.leaveHandoffId)||
      String(other.coverDate||day)!==coverDate||(m.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(other.id)))continue;
   const otherRule=[other.category,other.code,other.declaredHours,other.convertedHours,other.normalStart,other.normalEnd,other.overtimeStart,other.overtimeEnd,other.position];
   const span=p79DirectRuleEnvelope_(String(other.workDate||day),otherRule).overtime;
   if(actual.envelope.overtime[0]<span[1]&&span[0]<actual.envelope.overtime[1])
    throw Error('調班後實際加班時段不屬於原請假班別，請改為本人加班核對');
  }
 }
 const credit=targetShift==='晚'?coverDate:String(request.date);
 if(String(r.overtimeDate||request.date)!==credit||String(request.overtimeDate||request.date)!==credit)
  throw Error('調班後加班歸屬日須個別核對，原申報保留');
 return {shift:actual.shift,overtimeDate:credit};
}
function p79DirectIndependentAdjustedV1_(rows,request,rule,attendance,old){
 const r=old&&old.overtimeReport,date=String(request.date);
 if(!p79DirectOriginalPlannedReviewV1_(old,request)||!r.leaveId||!old.forEmpId||
    request.leaveHandoffId||request.forEmpId||
    String(r.leaveId)!==String(request.sourceLeaveHandoffId||'')||
    normalizeEmpId_(old.forEmpId)!==normalizeEmpId_(request.sourceForEmpId)||
    String(r.coverDate||date)!==date||String(r.overtimeDate||date)!==date||
    String(request.coverDate||date)!==date||String(request.overtimeDate||date)!==date)
  throw Error('原代班申報關聯或日期已變更，未改為本人加班');
 const actual=p79DirectAdjustedShiftV1_(rows,request,rule,attendance);
 return {shift:actual.shift,source:{leaveId:String(r.leaveId),forEmpId:String(old.forEmpId),coverDate:date,overtimeDate:date}};
}

// Formal actual-punch review: no roster or leave assignment is rewritten.
function p79DirectActualPunchCoverV1_(rows,request,rule,cover,coverDate,review){
 const old=review?.old||{},r=old.overtimeReport,att=review?.attendance,date=String(request.date);
 const formal=request.actualPunchFormalEditV1===true,sameDay=request.coverPeriodMode==='same-day'||cover.coverPeriodMode==='same-day'||cover.periodMode==='same-day';
 if(request.actualPunchCoverV1!==true||request.planned!==false||request.editPlannedOnly||request.adjustedIndependentReview||
    (!formal&&request.adjustedRosterShift)||request.manualAdjustedPeriod||cover.mode!=='two'||(!formal&&sameDay))return null;
 if(formal&&!p79DirectOriginalFormalReviewV1_(old,request))throw Error('正式原申報或原始打卡已變更，未調整班別');
 const workers=(cover.workerIds||[]).map(normalizeEmpId_),worker=normalizeEmpId_(request.empId),target=normalizeEmpId_(request.forEmpId);
 if(workers.length!==2||new Set(workers).size!==2||!workers.includes(worker)||worker===target||
    normalizeEmpId_(cover.leaveEmpId)!==target||old.overtimeExcluded||old.overtimeReports?.length)
  throw Error('原代班關聯或申報狀態無法確認');
 if(r&&!formal&&(!p79DirectOriginalPlannedReviewV1_(old,request)||String(r.leaveId||'')!==String(request.leaveHandoffId)||
    normalizeEmpId_(old.forEmpId||r.forEmpId)!==target||String(r.coverDate||date)!==coverDate))
  throw Error('原申報已變更，保留原紀錄');
 if(!r&&request.replaceReportId)throw Error('原申報已不存在');
 if(old.forEmpId&&normalizeEmpId_(old.forEmpId)!==target)throw Error('原代班對象已變更');
 if(!att?.inId||!att?.outId||String(att.inId)!==String(request.attendanceInId)||String(att.outId)!==String(request.attendanceOutId)||
    !(att.end>att.start)||att.end-att.start>18*3600000||rule[0]!=='延'||Number(rule[2])!==4)
  throw Error('須有唯一完整上下班打卡及有效四小時代班規則');
 if(formal&&((request.expectedPunchStart!=null&&Number(request.expectedPunchStart)!==att.start)||(request.expectedPunchEnd!=null&&Number(request.expectedPunchEnd)!==att.end)))throw Error('正式打卡時間已變更，未調整班別');
 const anchors={早:[480,960],中:[960,0],晚:[0,480]};
 const shift=Object.keys(anchors).find(k=>p79DirectMinute_(rule[4])%1440===anchors[k][0]&&p79DirectMinute_(rule[5])%1440===anchors[k][1]);
 const env=p79DirectRuleEnvelope_(date,rule),tol=45*60000;
 if(!shift||(Math.abs(att.start-env.start)>tol&&!p79DirectFloatingNormalStartV1_(date,rule,att))||Math.abs(att.end-env.end)>tol||
    p79DirectDeclarationEndV1_(att.end)<env.end||env.overtime[1]-env.overtime[0]!==4*3600000)
  throw Error('完整打卡與所選正常班及加班時段不符');
 const targetRow=rows.find(x=>normalizeEmpId_(x.empId)===target&&p79DirectCoverShiftV107_(x,coverDate));
 const targetShift=p79DirectCoverShiftV107_(targetRow,coverDate),period={早:['08','16'],中:['16','24'],晚:['24','08']}[targetShift];
 let coverageMismatch=false;
 if(formal&&sameDay){
  const slot=workers.indexOf(worker),expected=p79DirectInterval_(coverDate,slot===0?'16':'20',slot===0?'20':'24');
  coverageMismatch=date!==coverDate||env.overtime[0]!==expected[0]||env.overtime[1]!==expected[1];
 }else{
  if(!period)throw Error('原請假班別尚未確認');
  const bounds=p79DirectInterval_(coverDate,period[0],period[1]);
  coverageMismatch=env.overtime[0]<bounds[0]||env.overtime[1]>bounds[1];
 }
 const legacyIndependent=formal&&p79LegacyIndependentFormalV174_(r,request);
 const independent=coverageMismatch||legacyIndependent;
 if(independent&&(!formal||request.actualPunchFormalIndependentV1!==true))
  throw Error(sameDay?'實際出勤不符合已儲存的同日代班時段，原代班保留待核':'實際加班已判斷；時段不在原請假班段，原代班保留待核');
 // Do not count the same worker's punch pair or overlapping overtime twice.
 if(formal)for(const row of rows){
  if(normalizeEmpId_(row.empId)!==worker)continue;
  for(const [day,m] of Object.entries(row.schedule?.__meta||{})){
   if(m?.overtimeExcluded)continue;
   for(const other of [m?.overtimeReport,...(Array.isArray(m?.overtimeReports)?m.overtimeReports:[])]){
    if(!other?.id||other.deleted||other.revoked||other.planned!==false||
       (day===date&&String(other.id)===String(request.id))||
       (m.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(other.id)))continue;
    if(String(other.attendanceInId||'')===String(att.inId)||String(other.attendanceOutId||'')===String(att.outId))throw Error('同一實際打卡已有其他正式申報');
    if(Math.abs(Date.parse(day+'T00:00:00+08:00')-Date.parse(date+'T00:00:00+08:00'))>2*86400000)continue;
    const span=p79DirectRuleEnvelope_(String(other.workDate||day),[other.category,other.code,other.declaredHours,other.convertedHours,other.normalStart,other.normalEnd,other.overtimeStart,other.overtimeEnd,other.position]).overtime;
    if(env.overtime[0]<span[1]&&span[0]<env.overtime[1])throw Error('本人實際加班與其他正式申報重疊');
   }
  }
 }
 // Only active COVER claims need the other worker's coverage overlap check.
 // A mismatch becomes wholly independent; no partial or duplicate cover claim.
 if(!independent)for(const row of rows){
  if(normalizeEmpId_(row.empId)===worker)continue;
  for(const [day,m] of Object.entries(row.schedule?.__meta||{})){
   for(const other of [m?.overtimeReport,...(Array.isArray(m?.overtimeReports)?m.overtimeReports:[])]){
    if(!other?.id||other.planned!==false||m.overtimeExcluded||String(other.leaveId||'')!==String(request.leaveHandoffId)||
       String(other.coverDate||day)!==coverDate||(m.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(other.id)))continue;
    const span=p79DirectRuleEnvelope_(String(other.workDate||day),[other.category,other.code,other.declaredHours,other.convertedHours,other.normalStart,other.normalEnd,other.overtimeStart,other.overtimeEnd,other.position]).overtime;
    if(env.overtime[0]<span[1]&&span[0]<env.overtime[1])throw Error('實際代班時段與其他已申報代班重疊');
   }
  }
 }
 const credit=formal&&sameDay?coverDate:targetShift==='晚'?coverDate:date;
 const sourceCredit=String(request.overtimeDate||date);
 if((!independent&&sourceCredit!==credit)||r&&String(r.overtimeDate||date)!==sourceCredit)
  throw Error('加班歸屬日不一致，原紀錄保留');
 if(formal){
  const own=rows.find(x=>normalizeEmpId_(x.empId)===worker)?.schedule||{};
  const normal=String(own[date]||'');
  if(normal!==shift&&(!request.adjustedRosterShift||request.adjustedRosterShift.from!==normal||request.adjustedRosterShift.to!==shift))
   throw Error('實際出勤正常班與正式班別不同，須同步核對正式調班權限');
  if(normal===shift&&request.adjustedRosterShift)throw Error('正式班別已更新，請重新核對原申報');
 }
 if(independent)return {shift,overtimeDate:date,actualPunchReview:true,independentSource:{
  ...(legacyIndependent?r.adjustedIndependentFrom:{}),leaveId:String(request.leaveHandoffId),forEmpId:target,coverDate:String(coverDate),overtimeDate:sourceCredit,
  reason:coverageMismatch?'actual-punch-outside-cover':'legacy-independent-reconciliation'
 }};
 return {shift,overtimeDate:credit,actualPunchReview:true};
}

function p79DirectCoverCheckV107_(rows,request,rule,cover,leaves,coverDate,review){ 
 var date=String(request.date),valid=function(d){return /^\d{4}-\d{2}-\d{2}$/.test(d)&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d;};
 if(!valid(coverDate))throw Error('原請假日期無效');
 var leave=(leaves||[]).find(function(l){return String(l.id)===String(request.leaveHandoffId)&&String(l.empId).toUpperCase()===String(request.forEmpId).toUpperCase()&&l.status==='已核准'&&coverDate>=String(l.startDate||l.startTime).slice(0,10).replace(/\//g,'-')&&coverDate<=String(l.endDate||l.endTime||l.startDate||l.startTime).slice(0,10).replace(/\//g,'-');});
 if(!cover||!leave)throw Error('對應請假或代班安排已變更，未生成加班');
 // A revised pending plan is not proof of coverage. Keep the source link/date
 // and defer the actual coverage decision to formal filing.
 if(request.editPlannedOnly===true){
  p79AssertPlannedEditV1_(review&&review.old,request);
  return {overtimeDate:String(review.old.overtimeReport.overtimeDate||date)};
 }
 // Formal correction must pass fresh-punch validation before legacy slot checks.
 if(request.actualPunchFormalEditV1===true){
  const formal=p79DirectActualPunchCoverV1_(rows,request,rule,cover,coverDate,review);
  if(!formal)throw Error('正式申報依實際出勤修正未通過核對');
  return formal;
 }
 // New two-person leave cover is two explicit same-day four-hour periods.
 // Keep the old adjacent-day rule for previously created historical reports.
 if(request.coverPeriodMode==='same-day'){
  if(cover.mode!=='two'||date!==coverDate)throw Error('兩位代班加班必須歸在原請假日 '+coverDate);
  var workerIndex=(cover.workerIds||[]).findIndex(function(id){return String(id).toUpperCase()===String(request.empId).toUpperCase();});
  if(workerIndex<0||workerIndex>1)throw Error('代班人員不在正式安排中');
  var expectedStart=workerIndex===0?'16':'20',expectedEnd=workerIndex===0?'20':'24';
  if(!['代','延'].includes(String(rule[0]))||Number(rule[2])!==4||
     p79DirectMinute_(rule[6])!==p79DirectMinute_(expectedStart)||
     p79DirectMinute_(rule[7])!==p79DirectMinute_(expectedEnd))
   throw Error('原請假日 '+coverDate+' 的代班加班只能申報 '+expectedStart+':00–'+expectedEnd+':00（4 小時）');
  return;
 }
 const actualPunch=p79DirectActualPunchCoverV1_(rows,request,rule,cover,coverDate,review);
 if(actualPunch)return actualPunch;
 if(date===coverDate&&rule[0]!=='延')return;
 if(cover.mode!=='two'){if(date!==coverDate)throw Error('此代班模式不支援跨日工作日期');return;}
 var target=rows.find(function(r){return String(r.empId).toUpperCase()===String(request.forEmpId).toUpperCase()&&p79DirectCoverShiftV107_(r,coverDate);});
 var shift=p79DirectCoverShiftV107_(target,coverDate),index=(cover.workerIds||[]).findIndex(function(id){return String(id).toUpperCase()===String(request.empId).toUpperCase();}),p=null;
 var add=function(d,n){return new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);};
 if(shift==='晚')p=index===0?[coverDate,'中','16','24','24','04','after']:[add(coverDate,1),'早','08','16','04','08','before'];
 if(shift==='早')p=index===0?[add(coverDate,-1),'晚','24','08','08','12','after']:[coverDate,'中','16','24','12','16','before'];
 if(!p){if(date!==coverDate)throw Error('原請假班別無法確認跨日代班');return;}
 var own=rows.find(function(r){return String(r.empId).toUpperCase()===String(request.empId).toUpperCase()&&p79DirectCoverShiftV107_(r,date);});
 const changedShift=date!==p[0]||p79DirectCoverShiftV107_(own,date)!==p[1];
 const changedPeriod=rule[0]!=='延'||Number(rule[2])!==4||rule[8]!==p[6]||![4,5,6,7].every(function(i){return p79DirectMinute_(rule[i])===p79DirectMinute_(p[i-2]);});
 if(changedShift||changedPeriod){
  const adjusted=p79DirectAdjustedLinkedV1_(rows,request,rule,coverDate,shift,review);
  if(adjusted)return adjusted;
  throw Error(changedShift?'代班工作日期或本人正常班已變更，請重新核對':'代班加班時段與原請假班別不符，請重新核對');
 }
}

function p79OtEntriesFromRowsV108_(date,people,rows){
 var map={};rows.forEach(function(row){var id=normalizeEmpId_(row.empId);if(!people[id])return;
 Object.entries(row.schedule&&row.schedule.__meta||{}).forEach(function(pair){var workDate=pair[0],m=pair[1]||{};if(m.overtimeExcluded===true)return;
 var revoked={};(m.overtimeRevocations||[]).forEach(function(r){if(r&&r.confirmed)revoked[String(r.reportId)]=true;});
 (Array.isArray(m.overtimeReports)?m.overtimeReports:[]).concat(m.overtimeReport||[]).forEach(function(r){if(!r||!r.id||revoked[String(r.id)]||String(r.overtimeDate||workDate)!==date)return;
 var key=id+'|'+String(r.id);if(map[key])throw Error('正式加班申報ID重複，停止彙總');
 map[key]={date:date,workDate:workDate,empId:id,reportId:String(r.id),report:r,person:people[id]};});});});return map;
}

function p79DirectDatesV108_(rows,request,rule,covers,leaves,coverDate,review){
 var date=String(request.date||''),expected=date,adjusted=null;
 if(request.workDate&&String(request.workDate)!==date)throw Error('實際出勤日與班表日期不符');
 if(request.leaveHandoffId){
  var cover=(covers||[]).find(function(c){return String(c.leaveId)===String(request.leaveHandoffId)&&normalizeEmpId_(c.leaveEmpId)===normalizeEmpId_(request.forEmpId)&&c.workerIds.map(normalizeEmpId_).includes(normalizeEmpId_(request.empId))&&c.startDate<=coverDate&&c.endDate>=coverDate;});
  adjusted=p79DirectCoverCheckV107_(rows,request,rule,cover,leaves,coverDate,review)||null;
  var target=rows.find(function(r){return normalizeEmpId_(r.empId)===normalizeEmpId_(request.forEmpId)&&p79DirectCoverShiftV107_(r,coverDate);});
  if(cover.mode==='two'&&p79DirectCoverShiftV107_(target,coverDate)==='晚'&&cover.workerIds.map(normalizeEmpId_).indexOf(normalizeEmpId_(request.empId))===1)expected=coverDate;
  if(adjusted)expected=adjusted.overtimeDate;
  // Do not create a second report while a legacy same-cover report exists elsewhere.
  rows.filter(function(r){return normalizeEmpId_(r.empId)===normalizeEmpId_(request.empId);}).forEach(function(row){Object.entries(row.schedule&&row.schedule.__meta||{}).forEach(function(pair){var day=pair[0],m=pair[1]||{},r=m.overtimeReport;if(day===date||!r||!r.id||m.overtimeExcluded)return;if(String(r.leaveId)===String(request.leaveHandoffId)&&String(r.coverDate||day)===coverDate&&String(m.forEmpId)===String(request.forEmpId))throw Error('原代班已有申報 '+r.id+'，須沿用原ID核對雙日期，未新增重複申報');});});
 }
 if(!adjusted?.independentSource&&request.overtimeDate&&String(request.overtimeDate)!==expected)throw Error('加班歸屬日應為 '+expected+'，未寫入錯日申報');
 return {workDate:date,overtimeDate:expected,coverDate:coverDate,adjustedShift:adjusted&&adjusted.shift||'',adjustedReview:!!(adjusted&&request.manualReviewCoverage===true),actualPunchReview:adjusted?.actualPunchReview===true,independentSource:adjusted?.independentSource||null};
}

function p79NextMonthV108_(month){return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),1)).toISOString().slice(0,7);}

function p79MergeAttendanceV108_(rows){var seen={},out=[];rows.forEach(function(r){var id=String(r.id||'');if(!seen[id]){seen[id]=true;out.push(r);}});return out;}

function p79OtReportEntries_(ss,date,people,monthRows){
 var month=date.slice(0,7),rows=Array.isArray(monthRows)?monthRows:(readScheduleMonthOnly_(ss,month)||[]);
 var next=p79NextMonthV108_(month),key=ss.getId()+'|'+next;
 if(!Object.prototype.hasOwnProperty.call(P79_OT_ADJACENT_V108_,key))P79_OT_ADJACENT_V108_[key]=readScheduleMonthOnly_(ss,next)||[];
 return p79OtEntriesFromRowsV108_(date,people,rows.concat(P79_OT_ADJACENT_V108_[key]));
}

function p79OtHistoryFilingContent_(snapshot){
 if(!snapshot)return null;
 var report=snapshot.report||{},fields=['version','id','category','typeName','code',
  'declaredHours','convertedHours','normalStart','normalEnd','overtimeStart',
  'overtimeEnd','position','note','leaveId','leaveHandoffId','forEmpId','coverDate','workDate','overtimeDate','adjustedCoverReview','adjustedIndependentFrom','adjustedRosterShift','manualAdjustedPeriod','actualPunchFormalEditV1','actualPunchFormalIndependentV1'];
 var declared={};fields.forEach(function(k){if(report[k]!==undefined)declared[k]=report[k];});
 return {report:declared,forEmpId:String(snapshot.forEmpId||''),excluded:snapshot.excluded===true};
}

function p79RemoveLeaveCoverLinks_(ss,leaveIds,finalize,deletedLeaves,activeLeaves){
  const sheet=ss.getSheetByName(P79_LEAVE_COVER_SHEET);
  const covers=sheet&&sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,P79_LEAVE_COVER_HEADERS.length).getValues():[];
  const ids=new Set(leaveIds.map(String)),removed=covers.filter(function(c){return ids.has(String(c[0]));});
  const months=new Set();
  const includeDates=function(startValue,endValue){
    const start=p79DateOnly_(startValue),end=p79DateOnly_(endValue||startValue);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start>end)
      throw new Error('請假／代班日期無效，未刪除任何資料');
    let days=0;
    for(let day=new Date(start+'T12:00:00Z'),last=new Date(end+'T12:00:00Z');day<=last;day.setUTCDate(day.getUTCDate()+1)){
      months.add(day.toISOString().slice(0,7));
      if(++days>731||months.size>24)throw new Error('請假／代班範圍異常，請先核對');
    }
  };
  removed.forEach(function(c){includeDates(c[2],c[3]);});
  (deletedLeaves||[]).forEach(function(leave){includeDates(leave.startTime||leave.startDate,leave.endTime||leave.endDate);});
  Array.from(months).forEach(function(month){months.add(p79NextMonthV108_(month));});
  const restored=[],pending=[];
  const changes=[];months.forEach(function(month){
    const rows=readScheduleMonthOnly_(ss,month)||[];
    const plan=p79LeaveRemovalPlan_(rows,covers,leaveIds);
    const reconciled=p79LeaveRestoreRosterPlan_(plan.rows,deletedLeaves,activeLeaves,month);
    if(plan.affected.length||reconciled.changed.length){
      changes.push({month:month,before:rows,after:reconciled.rows});
      restored.push.apply(restored,reconciled.changed);
      pending.push.apply(pending,reconciled.pending);
    }
  });
  const committed=[];
  try{
    changes.forEach(function(c){committed.push(c);syncSchedules_(ss,{month:c.month,schedules:c.after,expectedEmployeeCount:c.after.length},P79_LEAVE_DELETE_PERMIT_);});
    if(sheet&&removed.length)p79WriteLeaveCoverRows_(sheet,covers.filter(function(c){return !ids.has(String(c[0]));}));
    if(finalize)finalize();
  }catch(error){
    try{committed.reverse().forEach(function(c){p79RestoreSchedulesAfterFailedWrite_(ss,{month:c.month,schedules:c.before,expectedEmployeeCount:c.before.length},P79_LEAVE_DELETE_PERMIT_);});if(sheet&&removed.length)p79WriteLeaveCoverRows_(sheet,covers);}catch(rollback){throw new Error('連動刪除未完成且回復未確認，請重新載入核對：'+error.message);}
    throw error;
  }
  if(removed.length||finalize){touchLeaveSyncRevision_();touchScheduleSyncRevision_();}
  return {removedCoverAssignments:removed.length,
    restoredScheduleDays:restored,restorePendingDays:pending,
    updatedMonths:changes.map(function(c){return c.month;})};
}

