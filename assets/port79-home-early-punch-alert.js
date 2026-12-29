/* 79 號碼頭首頁：早／中／晚班表出勤待核。只讀核對；正式編輯統一交給原考勤管理頁。 */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.P79HomeEarlyPunchAlert=api;
})(typeof window!=='undefined'?window:globalThis,function(root){
'use strict';
const DAY=86400000,HOUR=3600000;
const id=v=>String(v??'').trim().replace(/\s+/g,'').toUpperCase();
const att=v=>{const x=id(v).replace(/^0+/,'');return x||id(v)};
const personName=v=>String(v||'').trim().replace(/\s*[（(]\s*AQC\s*[)）]\s*$/i,'').replace(/\s+/g,'').toUpperCase();
const html=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const taipeiToday=ms=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));
const shiftDay=s=>String(s?.accountingDateKey||s?.dateKey||'').replace(/\//g,'-');
// Match the scheduling system's own shift periods. Late duty belongs to the
// previous roster workday even though IN/OUT may occur on the next civil date.
function rosterHours(code){
 const c=String(code||'').replace(/\s+/g,'').trim();
 if(['早','早班'].includes(c)||/^0?8(?::00)?[-~～至]16(?::00)?$/.test(c))return {label:'早',start:8,end:16};
 if(['中','中班'].includes(c)||/^16(?::00)?[-~～至](?:24|00)(?::00)?$/.test(c))return {label:'中',start:16,end:24};
 if(['晚','晚班'].includes(c)||/^(?:24|00)(?::00)?[-~～至]0?8(?::00)?$/.test(c))return {label:'晚',start:24,end:32};
 return null;
}
function dateKey(value){
 const m=String(value||'').match(/^(20\d{2})[-\/](\d{1,2})[-\/](\d{1,2})/);
 return m?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):'';
}
function at(value){
 const m=String(value||'').match(/^(20\d{2})[-\/](\d{1,2})[-\/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
 return m?Date.parse(m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')+'T'+m[4].padStart(2,'0')+':'+m[5]+':'+(m[6]||'00')+'+08:00'):NaN;
}
const leaveInvalid=r=>r?.deleted===true||r?.isDeleted===true||r?.cancelled===true||
 r?.canceled===true||r?.revoked===true||r?.deletedAt||r?.cancelledAt||r?.canceledAt;
const leaveConfirmed=r=>['已核准','核准','approved'].includes(String(r?.status||'').trim().toLowerCase());
function leaveEvidence(person,date,scheduleData,leaveData,leaveIndex){
 const key=id(person.empId||person.id);
 const recs=leaveIndex?leaveIndex.get(key)||[]:[...(scheduleData?.leaveRecords||[]),...(leaveData?.leaveRecords||[])];
 let found=false,full=false;
 for(const r of recs){
  if(leaveInvalid(r)||!leaveConfirmed(r)||!key||id(r.empId||r.employeeId)!==key)continue;
  const start=dateKey(r.startDate||r.startTime),end=dateKey(r.endDate||r.endTime)||start;
  if(!start||!end||date<start||date>end)continue;
  found=true;
  const perDay=r.approvedDailyDays||r.dailyDays;
  if(perDay&&typeof perDay==='object'&&!Array.isArray(perDay)){
   if(Number(perDay[date])>=1)full=true;
  }else{
   const total=Number(r.approvedDays??r.days??r.dayCount);
   const expected=1+(Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/DAY;
   if(Number.isFinite(total)&&total>=expected&&expected>0)full=true;
  }
 }
 return full?'full':found?'partial-or-unspecified':'none';
}
function excused(meta){
 return !!(meta&&(meta.approvedLeave===true||meta.leaveApproved===true||
  meta.leaveRecord?.approved===true||meta.leave?.approved===true||
  meta.absenceApproved===true||meta.restDay===true));
}
function sameEmployee(roster,punch,uniqueName){
 const a=id(roster.empId||roster.id),b=id(punch.empId||punch.employeeId);
 const x=att(roster.attNo||roster.attendanceNo||roster.attendanceId);
 const y=att(punch.attNo||punch.attendanceNo);
 if(a&&b&&a===b)return true;
 if(x&&y&&x===y)return !a||!b||a===b;
 if(a&&b||x&&y)return false;
 const n=personName(roster.name||roster.empName);
 return !!n&&uniqueName.has(n)&&n===personName(punch.name);
}
function overtimeFinish(meta,start,end){
 if(!(meta&&(meta.overtime===true||meta.overtimeReport||meta.restQuotaOvertime||meta.forEmpId)))return end;
 const value=String(meta.overtimeEnd||meta.overtimeReport?.endTime||'');
 const m=value.match(/^(\d{1,2}):(\d{2})$/);
 if(!m||Number(m[1])>24||Number(m[2])>=60)return end;
 let n=Number(m[1])+Number(m[2])/60;
 while(n<start)n+=24;
 // Early (08-16) overtime may run into next day; middle and late likewise.
 if(n<end&&n+24<=end+16)n+=24;
 return n>end&&n<=end+16?n:end;
}
function analyze(attendanceData,scheduleData,month,options={}){
 if(!Array.isArray(attendanceData?.records)||!Array.isArray(scheduleData?.schedules))
  return {count:null,details:null,unknownDays:0,reason:'正式考勤或班表資料尚未讀齊'};
 const leaveData=options.leaveData;
 if(!Array.isArray(leaveData?.leaveRecords))
  return {count:null,details:null,unknownDays:0,reason:'正式核准請假資料尚未核對，不顯示漏卡結論'};
 const build=options.buildShifts||root.P79AttendanceV6?.buildShifts;
 if(typeof build!=='function')
  return {count:null,details:null,unknownDays:0,reason:'打卡配對資料尚未準備完成'};
 const now=Number.isFinite(options.now)?options.now:Date.now(),today=taipeiToday(now);
 const sourceRows=[...attendanceData.records,...(Array.isArray(attendanceData.boundaryRecords)?attendanceData.boundaryRecords:[])];
 const punches=build(sourceRows),coverage=new Set();
 for(const p of sourceRows){
  const d=dateKey(p?.timeStr||p?.['出勤時間']||p?.datetime);
  if(d)coverage.add(d);
 }
 const nameCounts=new Map(),roster=scheduleData.schedules;
 for(const r of roster){const n=personName(r.name||r.empName);if(n)nameCounts.set(n,(nameCounts.get(n)||0)+1);}
 const uniqueName=new Set([...nameCounts].filter(([,n])=>n===1).map(([n])=>n));
 // Index each punch session by real employee identifiers once. Filtering every
 // monthly session for each person/day made the large-company audit quadratic.
 const punchIndex=new Map(),addPunch=(key,shift)=>{
  if(!key)return;
  if(!punchIndex.has(key))punchIndex.set(key,[]);
  punchIndex.get(key).push(shift);
 };
 for(const shift of punches){
  const keys=new Set();
  for(const item of [shift,shift.clockIn,shift.clockOut]){
   if(!item)continue;
   const worker=id(item.empId||item.employeeId);
   const number=att(item.attNo||item.attendanceNo);
   const name=personName(item.name||item.empName);
   if(worker)keys.add('I:'+worker);
   if(number)keys.add('A:'+number);
   if(name)keys.add('N:'+name);
  }
  for(const key of keys)addPunch(key,shift);
 }
 const leaveIndex=new Map();
 for(const item of [...(scheduleData?.leaveRecords||[]),...(leaveData?.leaveRecords||[])]){
  const key=id(item?.empId||item?.employeeId);
  if(!key)continue;
  if(!leaveIndex.has(key))leaveIndex.set(key,[]);
  leaveIndex.get(key).push(item);
 }
 const details=[],unknownDetails=[],seen=new Set();let unknownDays=0;
 const markUnknown=(person,date,shift,reason)=>{unknownDays++;unknownDetails.push({date,name:String(person.name||person.empName||'姓名未提供'),empId:String(person.empId||person.id||''),shift,reason});};
 for(const person of roster){
  const dates=person?.schedule||{};
  const keys=[id(person.empId||person.id),att(person.attNo||person.attendanceNo),personName(person.name||person.empName)];
  const candidates=new Set();
  for(const key of ['I:'+keys[0],'A:'+keys[1],'N:'+keys[2]]){
   if(key.length<=2)continue;
   for(const shift of punchIndex.get(key)||[])candidates.add(shift);
  }
  const workerId=id(person.empId||person.id)||(att(person.attNo||person.attendanceNo)?'ATT:'+att(person.attNo||person.attendanceNo):'')||(personName(person.name)?'NAME:'+personName(person.name):'');
  if(!workerId||workerId==='ATT:'||workerId==='NAME:')continue;
  for(const [date,code] of Object.entries(dates)){
   const period=rosterHours(code);
   if(!period||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!date.startsWith(month+'-')||date>today)continue;
   const meta=dates.__meta?.[date]||{},identity=workerId+'|'+date;
   if(seen.has(identity))continue;seen.add(identity);
   if(excused(meta))continue;
   const leave=leaveEvidence(person,date,scheduleData,leaveData,leaveIndex);
   if(leave==='full')continue;
   const base=Date.parse(date+'T00:00:00+08:00');
   if(!Number.isFinite(base))continue;
   const started=base+period.start*HOUR,regularEnd=base+period.end*HOUR,finished=base+overtimeFinish(meta,period.start,period.end)*HOUR;
   const startGrace=started+30*60000,endGrace=finished+HOUR;
   if(now<startGrace)continue;
   // Match work-date sessions by actual punch timestamps; the canonical paired
   // dateKey for a 00:00-08:00 late shift may be the following civil date.
   const matched=[...candidates].filter(shift=>{
    if(!sameEmployee(person,shift,uniqueName))return false;
    const first=at(shift.clockIn?.timeStr),last=at(shift.clockOut?.timeStr);
    const nearFirst=Number.isFinite(first)&&first>=started-2*HOUR&&first<finished;
    const nearLast=Number.isFinite(last)&&last>=started-2*HOUR&&last<=finished+3*HOUR;
    return nearFirst||nearLast;
   });
   const ins=matched.filter(s=>s.clockIn),outs=matched.filter(s=>s.clockOut);
   // Retain exact original event references so a pencil cannot edit the wrong
   // employee or another shift with the same event ID.
   const inEvents=[...new Map(ins.map(s=>s.clockIn).filter(Boolean).map(p=>[String(p.id||'')+'|'+String(p.timeStr||''),p])).values()];
   const outEvents=[...new Map(outs.map(s=>s.clockOut).filter(Boolean).map(p=>[String(p.id||'')+'|'+String(p.timeStr||''),p])).values()];
   const hasIn=ins.length>0,hasOut=outs.length>0;
   if(hasIn&&hasOut)continue;
   if(leave==='partial-or-unspecified'){markUnknown(person,date,period.label,'部分核准請假，尚需核對應出勤時段');continue;} // Never label approved leave as missing punches.
   // Share the scheduling calendar's independently confirmed rest status.
   // A saved old 早/中/晚 label is not proof that a zero-punch day was duty.
   const rest=options.restEvidence,restKey=workerId+'|'+date;
   if(!hasIn&&!hasOut){
    if(rest?.complete===true&&rest.absenceConfirmedDays?.[restKey]===true&&rest.days?.[restKey]?.state==='rest')continue;
    // At regular shift end, a zero-punch day is no longer a current duty alert.
    // Absence still needs official confirmation; never modify the roster here.
    // Keep the overtime/checkout grace for actual one-sided attendance.
    if(now>=regularEnd){markUnknown(person,date,period.label,'整班無卡，待正式休息日核對');continue;}
   }
   const startDay=taipeiToday(started),finishDay=taipeiToday(finished);
   const hasCoverage=coverage.has(startDay)||(coverage.has(date)&&period.start<24);
   if(!hasCoverage&&!hasIn&&!hasOut){markUnknown(person,date,period.label,'當日正式打卡資料覆蓋不足');continue;}
   if(now>=endGrace&&finishDay!==date&&!coverage.has(finishDay)&&!hasOut){
    // A missing next-day feed cannot prove that a valid checkout did not happen.
    markUnknown(person,date,period.label,'跨日下班卡來源尚未讀齊');continue;
   }
   const missingIn=!hasIn,missingOut=now>=endGrace&&!hasOut;
   if(!missingIn&&!missingOut)continue;
   const reason=missingIn&&missingOut?'上下班皆無卡':missingIn?'缺少上班卡':'缺少下班卡';
   details.push({
    date,name:String(person.name||person.empName||'姓名未提供').trim(),
    empId:String(person.empId||person.id||''),attNo:String(person.attNo||person.attendanceNo||''),
    dept:String(person.dept||person.department||''),group:String(dates.__personnel?.group||person.group||''),
    shift:period.label,scheduled:period.label==='早'?'08:00–16:00':period.label==='中'?'16:00–24:00':'00:00–08:00（次日）',
    clockIn:inEvents.map(p=>String(p.timeStr||'')).filter(Boolean).join('／'),
    clockOut:outEvents.map(p=>String(p.timeStr||'')).filter(Boolean).join('／'),
    clockInEvents:inEvents.map(p=>({id:String(p.id??''),timeStr:String(p.timeStr||'')})),
    clockOutEvents:outEvents.map(p=>({id:String(p.id??''),timeStr:String(p.timeStr||'')})),
    reason,stage:now>=endGrace?'班次已結束':period.label+'班已開始',
     expiresAt:!hasIn&&!hasOut?regularEnd:null,
    explanation:'已核對正式班表、打卡配對與核准請假；此項為待人工確認，不代表認定缺勤。'
   });
  }
 }
 details.sort((a,b)=>b.date.localeCompare(a.date)||a.shift.localeCompare(b.shift,'zh-TW')||a.name.localeCompare(b.name,'zh-TW'));
 return {count:details.length,details,unknownDetails,unknownDays,reason:unknownDays?'部分日期尚待核對':''};
}
let last=null,refresh=null,bound=false,expiryTimer=null,renderEpoch=0;
const $=key=>root.document?.getElementById(key);
function status(message){const el=$('p79EarlyPunchDialogStatus');if(el){el.textContent=message||'';el.hidden=!message;}}
// Only reuse the original attendance page, with its own cloud preflight,
// permission checks, record history and add/update actions.
function officialEditorUrl(){
 const candidate=typeof root.p79AuditAttendanceEditorUrl==='function'?root.p79AuditAttendanceEditorUrl():'';
 if(!candidate||!root.location?.href)return '';
 try{
  const url=new URL(candidate,root.location.href);
  if(url.origin!==root.location.origin||!/\/attendance\/(?:index\.html)?$/.test(url.pathname))return '';
  return url.href;
 }catch(e){return '';}
}
function pencilCell(record,index,side,editable){
 const label=side==='IN'?'上班卡':'下班卡';
 const time=side==='IN'?record.clockIn:record.clockOut;
 if(!editable)return html(time||'--');
 const missing=!time;
 return '<span class="p79-early-time-edit"><span>'+html(time||'--')+'</span>'+
  '<button type="button" class="'+(missing?'p79-early-add':'p79-early-pencil')+'" data-early-edit="'+index+
  '" data-early-side="'+side+'" title="'+(missing?'補登':'修改')+label+
  '" aria-label="'+html(record.name)+' '+html(record.date)+' '+(missing?'補登':'修改')+label+'時間">'+
  (missing?'＋':'✎')+'</button></span>';
}
function dayAfter(date){
 const dt=new Date(date+'T00:00:00Z');
 if(!Number.isFinite(dt.getTime()))return date;
 return new Date(dt.getTime()+DAY).toISOString().slice(0,10);
}
/* Keep the operator in this exact pending-duty dialog. The child form is
 * the original attendance management editor and remains its only cloud writer. */
function showEditor(record=null,side=''){
 const url=officialEditorUrl();
 if(!url){status('此帳號沒有正式考勤管理權限，無法直接修改或補卡。');return false;}
 const bridge=root.P79HomeAuditInlineEditor;
 if(!bridge?.open){status('原本考勤編輯表單尚未載入，未修改資料。');return false;}
 return bridge.open({
  url,row:record,side,onStatus:status,
  onSynced:async()=>{
   // Only refresh from formal cloud data after the ORIGINAL attendance
   // writer confirms success. Both the card and the detail table re-render.
   await recheck();
   root.dispatchEvent?.(new CustomEvent('p79-home-import-complete',{detail:{kinds:['attendance']}}));
   // The full dashboard refresh is scheduled AFTER the original edit modal
   // closes; it must not tear down a still-active cloud write.
   root.setTimeout?.(()=>{
    if(root.document.getElementById('systems')?.classList.contains('show'))
     root.document.getElementById('p79DashRefresh')?.click();
   },1100);
  }
 });
}
async function recheck(){
 if(typeof refresh!=='function')throw Error('目前無法重新核對資料');
 const next=await refresh();
 if(!next||!Array.isArray(next.attendance?.records)||!Array.isArray(next.schedule?.schedules)||!Array.isArray(next.leaveData?.leaveRecords))
  throw Error('正式考勤、排班或核准請假資料未讀齊');
 render(next.attendance,next.schedule,next.month,{leaveData:next.leaveData,restEvidence:next.restEvidence,resolveRestEvidence:next.resolveRestEvidence,preview:!!next.attendance.boundaryError||next.schedule.p79HomeScheduleSource==='history-fallback',provisionalReason:next.attendance.boundaryError||next.schedule.p79HomeLiveWarning});
 status(last?.preview||last?.count===null||last?.unknownDays?last?.reason||'':'');
}

function renderDialog(){
 const host=$('p79EarlyPunchRows');if(!host)return;
 const editable=!!officialEditorUrl()&&!last?.preview;
 const add=$('p79DashEarlyPunchDialog')?.querySelector('[data-early-add]');
 if(add)add.hidden=!editable;
 if(!last||!Array.isArray(last.details)){host.innerHTML='<p>'+html(last?.reason||'正式考勤、班表或核准請假資料尚未讀齊；不會將資料不足誤判為零筆。')+'</p>';return;}
 const unknownRows=()=>{if(!last.unknownDetails?.length)return;host.insertAdjacentHTML('beforeend','<p>另有 '+last.unknownDays+' 筆人員／日期尚需核對：</p><div class="p79-early-table-scroll"><table><thead><tr><th>日期</th><th>姓名</th><th>工號</th><th>班別</th><th>待核原因</th></tr></thead><tbody>'+last.unknownDetails.slice(0,200).map(r=>'<tr><td>'+html(r.date)+'</td><td>'+html(r.name)+'</td><td>'+html(r.empId)+'</td><td>'+html(r.shift)+'</td><td>'+html(r.reason)+'</td></tr>').join('')+'</tbody></table></div>');};
 if(!last.details.length){host.innerHTML='<p>'+(last.preview?'初步資料未找到待核候選，正式班表或請假仍待核對。':last.unknownDays?'目前沒有確認的漏卡紀錄，以下日期仍需核對。':'目前出勤正常，無漏卡待核。')+'</p>';unknownRows();return;}
 host.innerHTML=(last.preview?'<p class="p79-early-provisional" role="status">'+html(last.reason)+'</p>':'')+'<div class="p79-early-table-scroll"><table><thead><tr><th>日期</th><th>姓名</th><th>工號／考勤號</th><th>組別</th><th>班別</th><th>應出勤時段</th><th>上班卡</th><th>下班卡</th><th>待核原因</th></tr></thead><tbody>'+
  last.details.slice(0,200).map((r,index)=>'<tr><td>'+html(r.date)+'</td><td>'+html(r.name)+'</td><td>'+html(r.empId||r.attNo||'—')+'</td><td>'+html(r.group||'—')+'</td><td>'+html(r.shift)+'</td><td>'+html(r.scheduled)+'</td><td>'+pencilCell(r,index,'IN',editable)+'</td><td>'+pencilCell(r,index,'OUT',editable)+'</td><td class="p79-early-reason">'+html(r.reason)+'</td></tr>').join('')+
 '</tbody></table></div>';
 if(last.details.length>200)host.insertAdjacentHTML('beforeend','<p>畫面先顯示前 200 筆，完整資料請至考勤系統核對。</p>');
 unknownRows();
}
function clearExpiry(){
 if(expiryTimer!==null){root.clearTimeout?.(expiryTimer);expiryTimer=null;}
}
function scheduleExpiry(){
 clearExpiry();
 if(!root.document||typeof root.setTimeout!=='function'||!Array.isArray(last?.details))return;
 const expires=last.details.map(row=>row.expiresAt).filter(Number.isFinite);
 if(!expires.length)return;
 const snapshot=last;
 expiryTimer=root.setTimeout(()=>{
  expiryTimer=null;
  if(last!==snapshot)return;
  if(root.P79HomeAuditInlineEditor?.isWriting?.()){
   expiryTimer=root.setTimeout(()=>{if(last===snapshot)scheduleExpiry();},1000);return;
  }
  const now=Date.now();
  const details=snapshot.details.filter(row=>!Number.isFinite(row.expiresAt)||row.expiresAt>now);
  if(details.length!==snapshot.details.length){
   const unknownDays=snapshot.unknownDays+snapshot.details.length-details.length;
   const expired=snapshot.details.filter(row=>Number.isFinite(row.expiresAt)&&row.expiresAt<=now);
   const unknownDetails=[...(snapshot.unknownDetails||[]),...expired.map(row=>({...row,reason:'整班無卡，待正式休息日核對'}))];
   last={...snapshot,details,count:details.length,unknownDays,unknownDetails,reason:snapshot.preview?snapshot.reason:'部分日期尚待核對'};
   paint();
  }
  scheduleExpiry();
 },Math.max(1,Math.min(2147483647,Math.min(...expires)-Date.now())));
}
function render(attendanceData,scheduleData,month,options={}){
 clearExpiry();
 const epoch=++renderEpoch;
 last=analyze(attendanceData,scheduleData,month,options);
 if((options.preview||scheduleData?.p79HomeScheduleSource==='history-fallback')&&Array.isArray(last.details)){
  const warning=String(options.provisionalReason||'正式來源還在核對').slice(0,400);
  last={...last,preview:true,
   reason:'以下只是待核候選，並非確認缺勤：'+warning,
   details:last.details.map(row=>({...row,reason:row.reason+'（候選）',
    explanation:'候選資料尚未完成正式班表與核准請假核對，不能視為已認定缺勤。'}))
  };
 }
 // Only the authenticated, non-preview result may start the shared rest audit.
 // Publish known missing punches immediately, then settle unresolved dates automatically.
 if(!last.preview&&last.unknownDays>0&&typeof options.resolveRestEvidence==='function'){
  last={...last,checkingRest:true};
  void Promise.resolve().then(()=>options.resolveRestEvidence()).then(evidence=>{
   if(epoch!==renderEpoch)return;
   if(evidence?.complete===true){render(attendanceData,scheduleData,month,{...options,restEvidence:evidence,resolveRestEvidence:null});return;}
   last={...last,checkingRest:false};paint();
  }).catch(()=>{if(epoch===renderEpoch){last={...last,checkingRest:false};paint();}});
 }
 paint();
 if(!Number.isFinite(options.now))scheduleExpiry();
 return last;
}
function paint(){
 const btn=$('p79DashEarlyPunchTrigger'),value=$('p79DashEarlyPunchCount'),hint=$('p79DashEarlyPunchHint');
 if(!btn)return last;
 const mode=last.preview?'unverified':last.count===null?'unverified':last.count>0?'pending':last.unknownDays?'unverified':'clear';
 btn.dataset.alertState=mode;
 const unknown=last.preview||last.count===null||(last.count===0&&last.unknownDays>0);
 const normal=mode==='clear';
 if(value){value.textContent=normal?'正常':unknown?(last.checkingRest?'核對中':'待核對'):String(last.count);value.classList?.toggle('p79-count-status',!!(unknown||normal));}
 const unit=value?.nextElementSibling;if(unit)unit.hidden=!!(unknown||normal);
 const icon=btn.querySelector?.('.p79d-kpi-icon');if(icon)icon.textContent=normal?'✓':'⚠';
 if(hint){
  hint.textContent=last.preview?'正式來源待核對，點擊查看 ›':last.count===null?'資料待核對，點擊查看原因 ›':last.count>0?(last.unknownDays?'已確認待核班次，另有日期待核 ›':'點擊核對人員 ›'):last.unknownDays?(last.checkingRest?'正在核對休息日 ›':'部分日期待核，查看原因 ›'):'目前無出勤異常 ›';
  hint.title=last.reason||'';
 }
 btn.setAttribute('aria-label','班表出勤待核：'+(normal?'正常':unknown?'尚未確認':last.count+' 筆待核')+'，點擊查看明細');
 if($('p79DashEarlyPunchDialog')?.open){status(last.preview?'目前為快取初步比對，雲端尚未確認。':last.count===null||last.unknownDays?last.reason:'');renderDialog();}
 return last;
}
// The status card must never sit on an unexplained dash for minutes.
// Incomplete sources are displayed as *unverified*, never as 0 missing cards.
function unavailable(reason){
 ++renderEpoch;clearExpiry();
 const message=String(reason||'正式考勤、班表或核准請假尚未完成核對').slice(0,600);
 last={count:null,details:null,unknownDays:0,reason:message};
 const btn=$('p79DashEarlyPunchTrigger'),value=$('p79DashEarlyPunchCount'),hint=$('p79DashEarlyPunchHint');
 if(btn){btn.dataset.alertState='unverified';btn.setAttribute('aria-label','班表出勤待核：'+message);const icon=btn.querySelector?.('.p79d-kpi-icon');if(icon)icon.textContent='⚠';}
 if(value){value.textContent=/正在|讀取中|核對中/.test(message)?'核對中':'待核對';value.classList?.add('p79-count-status');if(value.nextElementSibling)value.nextElementSibling.hidden=true;}
 if(hint){
  hint.textContent=(/正在|讀取中|核對中/.test(message)?'核對中，點擊查看進度 ›':
   /權限/.test(message)?'資料權限不足，查看原因 ›':
   /逾時/.test(message)?'連線逾時，查看原因 ›':'資料未完成，查看原因 ›');
  hint.title=message;
 }
 if($('p79DashEarlyPunchDialog')?.open){status(message);renderDialog();}
 return last;
}
function reset(){
 ++renderEpoch;clearExpiry();
 root.P79HomeAuditInlineEditor?.close();
 last=null;
 const btn=$('p79DashEarlyPunchTrigger');
 if(btn){btn.dataset.alertState='unverified';const icon=btn.querySelector?.('.p79d-kpi-icon');if(icon)icon.textContent='⚠';}
 const value=$('p79DashEarlyPunchCount');if(value){value.textContent='核對中';value.classList?.add('p79-count-status');if(value.nextElementSibling)value.nextElementSibling.hidden=true;}
 if($('p79DashEarlyPunchHint'))$('p79DashEarlyPunchHint').textContent='等待考勤資料 ›';
}
function bind(recheckCallback){
 refresh=recheckCallback;
 const btn=$('p79DashEarlyPunchTrigger'),dialog=$('p79DashEarlyPunchDialog');
 if(bound||!btn||!dialog)return;
 bound=true;
 btn.addEventListener('click',async()=>{
  if(dialog.open)return;
  dialog.showModal();
  const host=$('p79EarlyPunchRows');
  // Never erase a usable read-only snapshot behind a slow cloud request.
  if(last&&Array.isArray(last.details)){
   renderDialog();
   status('先顯示已載入的正式資料；正在背景複核最新考勤與班表，尚未確認之前請依原始考勤管理為準。');
  }else{
   renderDialog();
   status(last?.reason||'正式考勤、班表或請假資料尚未讀齊，正在核對雲端…');
  }
  let timer;
  try{
   await Promise.race([
    recheck(),
    new Promise((_,reject)=>{timer=root.setTimeout(()=>reject(Error('正式雲端核對逾時，已保留目前資料')),12000);})
   ]);
  }catch(e){
   if(!dialog.open)return;
   const reason='最新雲端核對未完成：'+String(e?.message||e);
   if(!last?.details)unavailable(reason);
   status(reason+'；畫面保留上次資料，不可視為正式已確認。');
   if(!last?.details&&host)host.textContent=last?.reason||'尚無可確認資料；請檢查正式考勤、班表及請假權限。';
  }finally{if(timer)root.clearTimeout(timer);}
 });
 $('p79EarlyPunchRows')?.addEventListener('click',event=>{
  const action=event.target.closest?.('[data-early-edit]');
  if(!action||!last?.details||last.preview)return;
  const position=Number(action.dataset.earlyEdit);
  if(!Number.isInteger(position)||position<0||position>=Math.min(200,last.details.length))return;
  showEditor(last.details[position],String(action.dataset.earlySide||''));
 });
 dialog.querySelector('[data-early-add]')?.addEventListener('click',()=>showEditor());
 dialog.querySelectorAll('[data-early-close]').forEach(button=>button.addEventListener('click',()=>{
  if(root.P79HomeAuditInlineEditor?.isWriting?.()){status('正式考勤雲端同步中，請確認完成後再關閉。');return;}
  root.P79HomeAuditInlineEditor?.close(true);
  dialog.close();
 }));
 dialog.addEventListener('cancel',event=>{
  if(root.P79HomeAuditInlineEditor?.isWriting?.()){
   event.preventDefault();
   status('正式考勤仍在寫入雲端，請確認完成後再關閉。');
  }
 });
 dialog.addEventListener('close',()=>root.P79HomeAuditInlineEditor?.close());

}
return {analyze,render,unavailable,reset,bind};
});
