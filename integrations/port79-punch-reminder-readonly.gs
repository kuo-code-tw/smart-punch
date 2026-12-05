// Port79 GAS standalone read-only reminder endpoint. Add this file to the current GAS project.
// Router insertion and deployment instructions: docs/shift-reminder-deployment.md
function p79ReminderPlanPeriodsV1_(date,shift,meta,specialStart,leaves,shiftTimes){
 const H=3600000,M=60000,base=Date.parse(date+'T00:00:00+08:00');
 if(!Number.isFinite(base))return [];
 const min=v=>{if(v===null||v===undefined||v==='')return null;const m=/^(\d{1,2})(?::(\d{2}))?$/.exec(String(v));if(!m)return null;const h=Number(m[1]),n=Number(m[2]||0);return h<=48&&n<60?h*60+n:null;};
 const minuteRange=(a,b)=>{if(a===null||b===null)return null;while(b<=a)b+=1440;return b-a<=1440?[base+a*M,base+b*M]:null;};
 const range=(a,b)=>minuteRange(min(a),min(b));
 const normal={早:[8,16],中:[16,24],晚:[24,32]}[shift];
 let standard=normal?[base+normal[0]*H,base+normal[1]*H]:null;
 const r=meta?.overtimeReport;
 const active=!!r?.id&&meta?.overtimeExcluded!==true&&r.deleted!==true&&r.revoked!==true&&!/取消|撤銷|刪除|作廢|cancel|revok/i.test(String(r.status||''))&&!(meta?.overtimeRevocations||[]).some(x=>x?.confirmed===true&&String(x.reportId)===String(r.id));
 if(['離','離職'].includes(shift))return [];
 const configured=shiftTimes?.[shift]||{};
 const isSpecial=!!specialStart||['選','颱'].includes(shift);
 const hasShiftOverride=!!(meta?.shiftStart||meta?.shiftEnd||configured.start||configured.end);
 if(isSpecial||hasShiftOverride){
  const start=min(specialStart||meta?.shiftStart||configured.start);
  const end=min(meta?.shiftEnd||configured.end);
  if(start===null||end===null||start===end)return [];
  // Match the roster day for overnight shifts even when settings say 00:00.
  const span=minuteRange(start,end);
  if(!span)return [];
  if(shift==='晚'&&start<12*60){span[0]+=24*H;span[1]+=24*H;}
  standard=span;
 }
 const result=[];
 const add=(span,label,channel,suffix)=>{if(span&&span[1]>span[0]&&span[1]-span[0]<=24*H)result.push({id:date+'|'+suffix,date,label,channel,start:span[0],end:span[1]});};
 const code={早:'早班',中:'中班',晚:'晚班'}[shift]||String(shift||'');
 if(active){
  const overtime=range(r.overtimeStart,r.overtimeEnd);
  if(!overtime)return []; // unresolved overtime: never assume standard checkout
  if(r.position==='before'||r.position==='after'){
   // Reports carry a normal anchor; align time-only overtime to the actual shift day.
   const normalReport=range(r.normalStart,r.normalEnd);
   if(!standard||!normalReport)return [];
   let best=null;
   for(const offset of [-1,0,1,2]){
    const a=overtime[0]+offset*24*H,b=overtime[1]+offset*24*H;
    if(r.position==='before'&&b===standard[0])best=[a,standard[1]];
    if(r.position==='after'&&a===standard[1])best=[standard[0],b];
   }
   if(!best)return [];
   add(best,code+'＋延時加班','REGULAR','regular');
  }else if(r.position==='full'||!r.position){
   // A holiday/cover report is a single work period; independent overtime on a normal shift is separate.
   if(standard){
    const options=[-1,0,1].map(k=>[overtime[0]+k*24*H,overtime[1]+k*24*H]).sort((a,b)=>Math.abs(a[0]-standard[0])-Math.abs(b[0]-standard[0]));
    const o=options[0];
    if(o[0]<=standard[1]&&o[1]>=standard[0])add([Math.min(o[0],standard[0]),Math.max(o[1],standard[1])],code+'＋加班','REGULAR','regular');
    else{add(standard,code,'REGULAR','regular');add(o,'獨立加班','EITHER','overtime');}
   }else add(overtime,'休假／代班加班','EITHER','overtime');
  }else return [];
 }else{
  // A flag without the authoritative time is insufficient.
  if(meta?.overtime===true&&meta?.overtimeExcluded!==true)return [];
  if(standard)add(standard,code,'REGULAR','regular');
 }
 // The leave table has calendar dates. Date-only approved leave cannot establish
 // a partial-day boundary; suppress that affected period rather than invent hours.
 return result.filter(p=>!(leaves||[]).some(l=>{
  const dates=t=>{const m=/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(String(t||''));return m?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):'';};
  const a=dates(l.startTime||l.startDate),b=dates(l.endTime||l.endDate);
  const last=new Date(p.end-1+8*H).toISOString().slice(0,10);
  return a&&b&&a<=last&&b>=date;
 }));
}

function p79ReminderArchiveSheetV1_(month,kind){
 const isAttendance=kind==='attendance';
 const props=PropertiesService.getScriptProperties();
 const index=isAttendance?attendanceYearSpreadsheetPropertyKey_(month):scheduleYearSpreadsheetPropertyKey_(month);
 const sheetName=isAttendance?attendanceMonthlySheetName_(month):scheduleMonthlySheetName_(month);
 const officialBook=isAttendance?p79TryOfficialYearFile_(month):null;
 const indexedId=String(props.getProperty(index)||'').trim();
 const book=officialBook||(indexedId?SpreadsheetApp.openById(indexedId):null);
 return book?book.getSheetByName(sheetName):null;
}

function p79ReminderIdentityRowsV1_(sheet,column,width,identity){
 if(!sheet||sheet.getLastRow()<2)return [];
 if(!identity)throw Error('提醒查詢身分無效');
 const escaped=String(identity).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const finder=sheet.getRange(2,column,sheet.getLastRow()-1,1).createTextFinder('^\\s*'+escaped+'\\s*$').useRegularExpression(true).matchCase(false).matchEntireCell(true);
 const matches=finder.findAll().map(cell=>cell.getRow()).sort((a,b)=>a-b);
 // Group consecutive matches to keep RPCs bounded; never read intervening employee rows.
 const out=[];
 for(let i=0;i<matches.length;){
  let j=i+1;while(j<matches.length&&matches[j]===matches[j-1]+1)j++;
  out.push(...sheet.getRange(matches[i],1,j-i,width).getDisplayValues());i=j;
 }
 return out;
}

function p79ReminderOwnRosterV1_(ss,month,empId){
 const current=scheduleCurrentMonthKey_();
 const archive=month<current?p79ReminderArchiveSheetV1_(month,'schedule'):null;
 const live=ss.getSheetByName(SHEET_SCHEDULE);
 let sheet=live;
 if(archive&&archive.getLastRow()>1){
  // Preserve existing archive precedence: only a nonempty matching month is authoritative.
  const year=month.slice(0,4),number=String(Number(month.slice(5,7)));
  const pattern='^\\s*'+year+'[-/]?0?'+number+'\\s*$';
  const found=archive.getRange(2,5,archive.getLastRow()-1,1).createTextFinder(pattern).useRegularExpression(true).matchEntireCell(true).findNext();
  if(found)sheet=archive;
 }
 const rows=p79ReminderIdentityRowsV1_(sheet,1,SCHEDULE_HEADERS.length,empId);
 const row=rows.filter(x=>normalizeEmpId_(x[0])===empId&&normalizeScheduleMonth_(x[4])===month).pop();
 return row?safeJsonParse_(row[5],{}):{};
}

function p79ReminderOwnLeavesV1_(sheet,empId){
 // Reuse the official leave parser but feed only exact employee rows.
 const values=p79ReminderIdentityRowsV1_(sheet,3,LEAVE_HEADERS.length,empId);
 const projection={getLastRow:()=>values.length+1,getRange:()=>({getDisplayValues:()=>values})};
 return readLeaveRecords_(projection).filter(x=>normalizeEmpId_(x.empId)===empId&&String(x.status||'')==='已核准');
}

function p79ReadPunchReminderPlanV1_(params){
 const token=String(params.token||params.gcToken||params.userToken||'').trim();
 const rawSession=token&&CacheService.getScriptCache().get(GC_TOKEN_PREFIX+token);
 const session=rawSession?JSON.parse(rawSession):null;
 const empId=normalizeEmpId_(session?.empId);
 // Only the existing punch flow may refresh a stale session or reconcile sheet headers.
 if(!empId||String(session.authRevision||'')!==getEmployeeAuthRevision_())throw Error('登入身分無效');
 const now=Date.now(),H=3600000,day=new Date(now+8*H).toISOString().slice(0,10),base=Date.parse(day+'T00:00:00+08:00');
 const settings=getSystemConfig_().p79SystemSettingsV1?.punchReminder||{enabled:false};
 if(settings.enabled!==true)return {ok:true,complete:true,empId,day,settings,periods:[],previousRecords:[]};
 const ss=getSpreadsheet_(true);
 const leaveSheet=ss.getSheetByName(SHEET_LEAVE);
 if(!leaveSheet)throw Error('請假資料未讀齊');
 const leaves=p79ReminderOwnLeavesV1_(leaveSheet,empId);
 const specialStarts=p79SpecialWorkStarts_(ss),shiftTimes=p79ShiftTimes_(),months=new Map(),periods=[];
 const dates=[];
 // Current day + previous seven roster dates + next date for competing shift assignment.
 for(let offset=-7;offset<=1;offset++){
  const date=new Date(base+offset*24*H+8*H).toISOString().slice(0,10);dates.push(date);
  const month=date.slice(0,7);
  if(!months.has(month))months.set(month,p79ReminderOwnRosterV1_(ss,month,empId));
  const roster=months.get(month);
  if(!Object.prototype.hasOwnProperty.call(roster,date))continue;
  const shift=String(roster[date]||'').trim(),meta=roster.__meta?.[date]||{};
  const specialStart=p79SpecialWorkScheduled_(shift,meta)?specialStarts[date]:null;
  periods.push(...p79ReminderPlanPeriodsV1_(date,shift,meta,specialStart,leaves,shiftTimes));
 }
 const previousRecords=[],current=attendanceCurrentMonthKey_();
 const pastMonths=[...new Set(dates.map(d=>d.slice(0,7)))].filter(month=>month<current);
 const deleted=pastMonths.length?p79PunchDeletedIdsFast_(ss):{};
 // Cross-month evidence must come from official monthly archive, not local cache.
 for(const month of pastMonths){
  const sheet=p79ReminderArchiveSheetV1_(month,'attendance');
  if(!sheet)throw Error('相鄰月份正式考勤未讀齊');
  const rows=readRecords_(sheet);
  if(!Array.isArray(rows))throw Error('相鄰月份正式考勤未讀齊');
  for(const r of rows){
   if(!p79PunchSelfMatches_(session,r)||!r.id||deleted[normalizeId_(r.id)])continue;
   const t=p79OvertimePunchEpochV1_(r);
   if(!Number.isFinite(t)||t<base-9*24*H||t>now)continue;
   // Only the employee's own minimal attendance identity/time and pairing fields.
   previousRecords.push({id:r.id,empId,attNo:r.attNo,name:r.name,timeStr:r.timeStr,status:r.status,v5PairTargetId:r.v5PairTargetId,manualPairClockInId:r.manualPairClockInId,manualPairClockOutId:r.manualPairClockOutId});
  }
 }
 return {ok:true,complete:true,empId,day,settings,periods,previousRecords};
}
