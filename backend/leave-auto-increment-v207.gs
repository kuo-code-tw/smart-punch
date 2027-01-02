// Candidate V207: backend-only leave-cover filing. No new public route.
// The decision function is pure: official inputs only, no implicit write.
function p79AutoLeaveDayV207_(day,n){
 return new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
}
function p79AutoLeaveDecisionV207_(input,engine){
 const norm=v=>String(v||'').trim().toUpperCase(),worker=norm(input.empId),credit=input.coverDate;
 const {covers,leaves,cancellations,months,records,config}=input,api=engine.api;
 const blocked=reason=>({state:'blocked',reason});
 if(!worker||!/^\d{4}-\d{2}-\d{2}$/.test(credit)||!Array.isArray(records)||!Array.isArray(covers)||!Array.isArray(leaves)||!Array.isArray(cancellations))return blocked('source-incomplete');
 const matches=covers.flatMap(c=>Array.isArray(c.dailyAssignments)&&c.dailyAssignments.length?
  c.dailyAssignments.filter(a=>a.date===credit).map(a=>({...c,...a})):c.startDate<=credit&&credit<=c.endDate?[c]:[])
  .filter(c=>(c.workerIds||[]).map(norm).includes(worker));
 if(matches.length!==1)return blocked('assignment-not-unique');
 const cover=matches[0],target=norm(cover.leaveEmpId),workers=cover.workerIds.map(norm),idx=workers.indexOf(worker);
 if(!['one','two'].includes(cover.mode)||workers.length!==(cover.mode==='one'?1:2)||new Set(workers).size!==workers.length||workers.includes(target)||!target)return blocked('assignment-invalid');
 const leave=leaves.filter(l=>String(l.id)===String(cover.leaveId)&&norm(l.empId)===target&&l.status==='已核准');
 if(leave.length!==1)return blocked('leave-not-approved');
 const coverage=engine.coverage(leave[0],covers,cancellations);
 if(!coverage.units.some(u=>u.date===credit&&norm(u.empId)===worker)||coverage.restDates.includes(credit))return blocked('assignment-cancelled');
 const unit={date:credit,coverDate:credit,empId:worker,forEmpId:target,leaveId:String(cover.leaveId)};
 const resolved=engine.resolve(unit.leaveId,unit,months);
 if(!['pending','planned'].includes(resolved.state)||resolved.other?.length)return blocked('existing-or-uncertain');
 if(input.receipt?.state==='cover-waived'||input.receipt?.state==='no-cover')return blocked('existing-receipt');
 const roster=(id,d)=>months.get(d.slice(0,7))?.schedules?.find(r=>norm(r.empId)===id)?.schedule;
 const absent=roster(target,credit),tm=absent?.__meta?.[credit]||{};
 const shifts=[absent?.[credit],tm.leaveOriginalShift,tm.reportOriginalShift,tm.overtimeOriginalShift].filter(v=>['早','中','晚'].includes(v));
 if(new Set(shifts).size!==1)return blocked('target-shift-unconfirmed');
 const shift=shifts[0],full=api.interval(credit,...({早:['08','16'],中:['16','24'],晚:['24','08']}[shift]));
 const mid=(full[0]+full[1])/2,expected=cover.mode==='one'?full:idx===0?[full[0],mid]:[mid,full[1]];
 const active=api.activeReportRows(config?.[api.CONFIG]||[],config||{});
 const dates=resolved.state==='planned'?[resolved.date]:engine.dates(unit);
 const old=resolved.report||null,choices=[];
 const flex=old?.flexibleLeaveCoverPlanV208===true&&cover.mode==='two'&&resolved.date===credit;
 const rowOf=r=>[r.category,r.code,r.declaredHours,r.convertedHours??'',r.normalStart||'',r.normalEnd||'',r.overtimeStart,r.overtimeEnd,r.position||'full',r.typeName||''];
 for(const date of dates){
  const own=roster(worker,date),m=own?.__meta?.[date]||{};
  if(!own||!Object.prototype.hasOwnProperty.call(own,date)||m.overtimeExcluded||m.overtimeRevocations?.length||m.overtimeReports?.length)continue;
  if(old&&(!old.id||m.overtimeReport?.id!==old.id||old.deleted||old.revoked||old.planned!==true||
    ['approvalStatus','approvedBy','approvedAt','reviewedBy','reviewedAt'].some(k=>old[k]!=null&&old[k]!=='')||
    String(old.workDate||date)!==date||String(old.overtimeDate||m.overtimeDate||date)!==credit||
    String(old.coverDate||credit)!==credit))continue;
  if(!old&&m.overtimeReport)continue;
  const normal=own[date],requiredHours=cover.mode==='one'?8:4;
  const normalStart={早:480,中:960,晚:0}[normal];
  const candidates=active.filter(r=>Number(r[2])===requiredHours&&!api.specialFullRuleKind(r)&&!api.isElectionRule(r)&&!api.specialExtensionKind(r)&&
   (cover.mode==='one'?['休','例','國','代'].includes(r[0])&&r[8]==='full'&&(['休','例','國'].includes(normal)||!!old):
    r[0]==='延'&&(flex||normalStart!==undefined)));
  for(const rule of candidates){
   let span=api.interval(date,rule[6],rule[7]);
   if(rule[0]==='延'){
    const n=api.interval(date,rule[4],rule[5]),offset=rule[8]==='after'?n[1]-span[0]:n[0]-span[1];
    if(offset%86400000!==0||!flex&&(n[0]-Date.parse(date+'T00:00:00+08:00'))/60000%1440!==normalStart)continue;
    span=span.map(t=>t+offset);
   }
   const sameDay=cover.mode==='two'&&date===credit&&span[0]===api.interval(credit,idx===0?'16':'20',idx===0?'20':'24')[0]&&span[1]===api.interval(credit,idx===0?'16':'20',idx===0?'20':'24')[1];
   const explicitSameDay=cover.periodMode==='same-day'||cover.coverPeriodMode==='same-day';
   if(!flex&&(explicitSameDay?!sameDay:!sameDay&&(span[0]!==expected[0]||span[1]!==expected[1])))continue;
   if(!old&&cover.mode==='one'&&(date!==credit||rule[0]!==normal))continue;
   const pairs=api.reportAttendancePairs(records,worker,date,api.report(rule),engine.buildRows);
   if(pairs.length!==1)continue;
   const p=pairs[0],inId=String(p.row?.clockIn?.id||''),outId=String(p.row?.clockOut?.id||'');
   if(!inId||!outId||p.row.overlapIssue||p.row.pairingIssue||p.row.timePrecisionIssue||
     p.end>input.now||p.end-p.start>18*3600000||input.punchId&&![inId,outId].includes(String(input.punchId)))continue;
   if(api.specialPriorityPart(p.start,p.end,date,own,active)||api.specialSplit(p.start,p.end,date,active).length)continue;
   if(api.ruleAttendanceIssue(p.start,p.end,date,rule,flex?null:own))continue;
   if(rule[0]==='延'){
    const original=old?api.report(rowOf(old)):null;
    const inferred=original&&api.actualPunchExtensionRule(p.start,p.end,date,active,original)||api.actualPunchExtensionRule(p.start,p.end,date,active);
    if(!inferred||JSON.stringify(api.report(inferred))!==JSON.stringify(api.report(rule)))continue;
   }else if(Math.abs(p.start-span[0])>45*60000||Math.abs(p.end-span[1])>45*60000||p.end<span[1]-15*60000)continue;
   // Credit follows workday except the established following-morning night-cover rule.
   const actualCredit=shift==='晚'&&cover.mode==='two'&&idx===1?credit:date;
   if(actualCredit!==credit&&!sameDay)continue;
   if(old&&JSON.stringify(api.report(rowOf(old)))!==JSON.stringify(api.report(rule))&&!sameDay&&!flex)continue;
   choices.push({date,rule,p,inId,outId,sameDay,span});
  }
 }
 if(choices.length!==1)return blocked('punch-or-rule-not-unique');
 const c=choices[0],date=c.date,requiredHours=Number(c.rule[2]);
 // Check linked partner overlap, own duplicate punches, existing daily segments,
 // and the accounting month. The conservative default ceiling does not assume an exception.
 const seen=new Set();let monthHours=0,dayHours=0;
 for(const [month,data] of months){
  if(!Array.isArray(data?.schedules))return blocked('month-incomplete');
  for(const row of data.schedules){
   for(const [d,m] of Object.entries(row.schedule?.__meta||{})){
    if(m.overtimeExcluded)continue;
    for(const r of [m.overtimeReport,...(m.overtimeReports||[])]){
     if(!r?.id||r.deleted||r.revoked||(m.overtimeRevocations||[]).some(x=>x.confirmed&&String(x.reportId)===String(r.id)))continue;
     if(norm(row.empId)===worker){
      if(old&&String(r.id)===String(old.id)&&d===date)continue;
      if(seen.has(String(r.id)))return blocked('duplicate-report-id');
      seen.add(String(r.id));
      if(r.attendanceInId===c.inId||r.attendanceOutId===c.outId)return blocked('punch-already-reported');
      if(!Number.isFinite(Number(r.declaredHours))||Number(r.declaredHours)<=0)return blocked('unknown-hours');
      if(String(r.overtimeDate||d).slice(0,7)===credit.slice(0,7))monthHours+=Number(r.declaredHours);
      if(String(r.workDate||d)===date)dayHours+=Number(r.declaredHours);
     }else if(String(r.leaveId||r.leaveHandoffId||m.leaveId||'')===unit.leaveId&&String(r.coverDate||d)===credit&&r.planned===false){
      let span=api.interval(String(r.workDate||d),r.overtimeStart,r.overtimeEnd);
      if(r.category==='延'){const n=api.interval(String(r.workDate||d),r.normalStart,r.normalEnd),offset=r.position==='after'?n[1]-span[0]:n[0]-span[1];span=span.map(t=>t+offset);}
      if(c.span[0]<span[1]&&span[0]<c.span[1])return blocked('partner-overlap');
     }
    }
   }
  }
 }
 if(!months.has(credit.slice(0,7))||monthHours+requiredHours>46||dayHours+requiredHours+(c.rule[0]==='延'?8:0)>12)return blocked('hours-ceiling');
 const r=api.report(c.rule);
 return {state:'ready',request:{id:old?String(old.id):input.makeId(unit),replaceReportId:old?String(old.id):'',empId:worker,date,workDate:date,
  overtimeDate:credit,coverDate:credit,leaveHandoffId:unit.leaveId,forEmpId:target,planned:false,category:r.category,code:r.code,typeName:r.typeName,
  ruleIdentityV1:[r.category,r.code,r.declaredHours,r.convertedHours??'',r.normalStart||'',r.normalEnd||'',r.overtimeStart,r.overtimeEnd,r.position||'full',r.typeName||''],
  coverPeriodMode:c.sameDay?'same-day':'',actualPunchCoverV1:r.category==='延'&&!c.sameDay&&!flex,
  attendanceInId:c.inId,attendanceOutId:c.outId,note:old?String(old.note||''):'請假代班加班'},evidence:{start:c.p.start,end:c.p.end,originalId:old?String(old.id):''}};
}

// Durable, per-punch queue. The caller must only invoke this after confirmed
// official persistence; no browser-accessible request accepts queue items.
// Immutable event identity prevents one correction from erasing another.
const P79_AUTO_LEAVE_QUEUE_V207_='P79_AUTO_LEAVE_V207:';
function p79AutoLeaveQueueItemV207_(record,reason,now,hash){
 const empId=normalizeEmpId_(record?.empId),punchId=normalizeId_(record?.id),type=attendanceRecordTypeCode_(record);
 const date=String(record?.timeStr||'').slice(0,10).replace(/\//g,'-');
 if(!empId||!punchId||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!['IN','OUT'].includes(type))return null;
 const manual=/manual|editRecord|batchEditRecords|cross-month/i.test(String(reason));
 if(type!=='OUT'&&!manual)return null;
 const time=p79OvertimePunchEpochV1_(record);
 if(!Number.isFinite(time)||time>now)return null;
 const key=P79_AUTO_LEAVE_QUEUE_V207_+hash([empId,punchId,time,type]);
 return {key,empId,punchId,date,time,type,queuedAt:now,attempt:0,nextAt:now};
}
function p79AutoLeaveEnqueueV207_(record,reason){
 const props=PropertiesService.getScriptProperties();
 if(props.getProperty('P79_AUTO_LEAVE_V207_ENABLED')!=='1')return;
 const item=p79AutoLeaveQueueItemV207_(record,reason,Date.now(),p79LeaveReceiptHashV1_);
 if(!item)return;
 // Do not replace a queued retry or its original identity.
 if(!props.getProperty(item.key))props.setProperty(item.key,JSON.stringify(item));
}
function p79AutoLeaveDueV207_(all,now,limit){
 return Object.entries(all).filter(([k])=>k.indexOf(P79_AUTO_LEAVE_QUEUE_V207_)===0).flatMap(([k,v])=>{
  try{const e=JSON.parse(v);return e.key===k&&e.nextAt<=now&&Number.isFinite(e.queuedAt)?[e]:[];}catch(_){return [];}
 }).sort((a,b)=>a.queuedAt-b.queuedAt||a.key.localeCompare(b.key)).slice(0,limit);
}
function p79AutoLeaveRetryV207_(item,now,error){
 return {...item,attempt:item.attempt+1,nextAt:now+Math.min(3600000,60000*Math.pow(2,Math.min(item.attempt,6))),
  lastError:String(error?.message||error||'retry').slice(0,150)};
}

// The worker is intentionally not registered as a separate trigger. Integration
// is gated until the complete production-source and cross-boundary regression
// is approved. Each run consumes at most two queue items.
function p79AutoLeaveRunV207_(all){
 const props=PropertiesService.getScriptProperties();
 if(props.getProperty('P79_AUTO_LEAVE_V207_ENABLED')!=='1')return {enabled:false};
 const result={checked:0,saved:0,blocked:0,retry:0};
 const due=p79AutoLeaveDueV207_(all||props.getProperties(),Date.now(),2);
 for(const item of due){
  // Same exclusion as the existing direct writer. Do not contend for minutes.
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(250)){result.retry++;break;}
  let userLock=null;
  try{
   userLock=LockService.getUserLock();
   if(!userLock.tryLock(250)){result.retry++;continue;}
   const raw=props.getProperty(item.key);
   if(!raw||JSON.parse(raw).time!==item.time)continue;
   result.checked++;
   const status=p79AutoLeaveProcessV207_(item,lock,userLock);
   if(status==='saved')result.saved++;else result.blocked++;
   // Success or an explicitly terminal decision. Transient exceptions retain work.
   props.deleteProperty(item.key);
  }catch(e){
   result.retry++;
   props.setProperty(item.key,JSON.stringify(p79AutoLeaveRetryV207_(item,Date.now(),e)));
  }finally{
   if(userLock?.hasLock())userLock.releaseLock();
   lock.releaseLock();
  }
 }
 return result;
}
function p79AutoLeaveProcessV207_(item,lock,userLock){
 if(!lock?.hasLock()||!userLock?.hasLock())throw Error('auto-filing lock not held');
 const ss=getSpreadsheet_(true),engine=p79AutoLeaveProofEngineV207_(),worker=item.empId;
 // This service identity never accepts external data or a caller token. It
 // exists only inside the private, locked time-driven worker.
 const session={adminRole:'superadmin',empId:'SYSTEM_AUTO_LEAVE_V207',name:'系統自動申報',systemPermissions:{schedule:'none'}};
 const group={ss,session,cache:new Map()},months=new Map();
 const readMonth=m=>{
  if(!months.has(m)){
   const rows=p79GroupValue_(group,'schedule:'+m,()=>readScheduleMonthOnly_(ss,m));
   if(!Array.isArray(rows))throw Error('official schedule unavailable');
   months.set(m,{schedules:rows});
  }
 };
 const shiftMonth=(d,n)=>{const t=new Date(d+'T12:00:00Z');t.setUTCDate(1);t.setUTCMonth(t.getUTCMonth()+n);return t.toISOString().slice(0,7);};
 const credits=[-1,0,1].map(n=>p79AutoLeaveDayV207_(item.date,n));
 const covers=p79GroupValue_(group,'covers',()=>p79ReadLeaveCoverAssignments_(ss));
 const relevant=credits.filter(d=>covers.some(c=>(c.workerIds||[]).map(normalizeEmpId_).includes(worker)&&c.startDate<=d&&d<=c.endDate||
  (c.dailyAssignments||[]).some(a=>a.date===d&&(a.workerIds||[]).map(normalizeEmpId_).includes(worker))));
 if(!relevant.length)return 'blocked';
 const leaves=p79GroupValue_(group,'leaves',()=>readLeaveRecords_(getSheetFast_(ss,SHEET_LEAVE,LEAVE_HEADERS)));
 const cancellations=p79LinkedCancellationViewsV102_(ss);
 const config=p79GroupValue_(group,'rules',()=>getSystemConfig_());
 const version=p79LeaveReceiptVersionV1_();
 const official=new Map();
 for(const d of new Set(relevant.flatMap(d=>[-1,0,1].map(n=>p79AutoLeaveDayV207_(d,n))))){
  readMonth(d.slice(0,7));
  for(const r of p79OfficialOvertimePunchesV1_(ss,worker,d,group)){
   const id=String(r.id),prior=official.get(id);
   if(prior&&(p79OvertimePunchEpochV1_(prior)!==p79OvertimePunchEpochV1_(r)||attendanceRecordTypeCode_(prior)!==attendanceRecordTypeCode_(r)))throw Error('official punch identity conflict');
   official.set(id,r);
  }
 }
 // Superseded queued correction cannot generate a new report.
 const event=official.get(String(item.punchId));
 if(!event||p79OvertimePunchEpochV1_(event)!==item.time||attendanceRecordTypeCode_(event)!==item.type)return 'blocked';
 for(const d of relevant)for(const n of [-1,0,1])readMonth(shiftMonth(d,n));
 const choices=[];
 for(const credit of relevant){
  const ledger=ss.getSheetByName('代班加班核對_'+credit.slice(0,7)),states=new Map();
  if(ledger&&ledger.getLastRow()>1){
   if(ledger.getRange(1,1).getValue()!=='P79_LEAVE_OVERTIME_RECEIPT_V1')throw Error('receipt sheet conflict');
   for(const [v] of ledger.getRange(2,1,ledger.getLastRow()-1,1).getValues()){
    const event=JSON.parse(v);if(event?.key)states.set(event.key,event);
   }
  }
  const matching=covers.flatMap(c=>Array.isArray(c.dailyAssignments)&&c.dailyAssignments.length?c.dailyAssignments.filter(a=>a.date===credit).map(a=>({...c,...a})):c.startDate<=credit&&credit<=c.endDate?[c]:[])
   .filter(c=>(c.workerIds||[]).map(normalizeEmpId_).includes(worker));
  if(matching.length!==1)continue;
  const c=matching[0],key=p79LeaveReceiptKeyV1_(c.leaveId,{empId:worker,forEmpId:c.leaveEmpId,date:credit});
  const result=p79AutoLeaveDecisionV207_({empId:worker,coverDate:credit,punchId:item.punchId,now:Date.now(),covers,leaves,cancellations,months,
   records:[...official.values()],config,receipt:states.get(key),makeId:u=>'auto-cover-'+p79LeaveReceiptHashV1_([u.leaveId,u.empId,u.forEmpId,u.date]).replace(/=+$/,'')},engine);
  if(result.state==='ready')choices.push(result);
 }
 if(choices.length!==1)return 'blocked';
 const request=choices[0].request,month=request.date.slice(0,7);
 // Verify the existing pending attendance source: incomplete/changed records
 // cannot be converted to a formal declaration.
 for(const m of new Set([item.date.slice(0,7),month,p79AutoLeaveDayV207_(request.date,1).slice(0,7)])){
  if(m>attendanceCurrentMonthKey_())continue;
  const data=getAttendanceMonthData_(m,{forceFresh:true,includePending:true});
  if(data?.ok!==true||data.month!==m||!Array.isArray(data.records)||!data.availableMonths?.includes(m))throw Error('pending attendance not confirmed');
  for(const r of data.records){
   if(normalizeEmpId_(r.empId)!==worker)continue;
   const time=p79OvertimePunchEpochV1_(r);
   if(time<choices[0].evidence.start-45*60000||time>choices[0].evidence.end+45*60000)continue;
   const prior=official.get(String(r.id));
   if(!prior||p79OvertimePunchEpochV1_(prior)!==time||attendanceRecordTypeCode_(prior)!==attendanceRecordTypeCode_(r))throw Error('pending attendance conflict');
  }
 }
 if(p79LeaveReceiptVersionV1_()!==version)throw Error('official revision changed');
 group.rows=months.get(month).schedules;
 request.expectedRevision=[getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),month].join(':');
 const verify=p79SaveDirectOvertimeReport_(ss,request,lock,group);
 if(typeof verify!=='function')throw Error('formal writer returned unexpected state');
 if(group.changed){
  if(p79LeaveReceiptVersionV1_()!==version)throw Error('official revision changed before write');
  PropertiesService.getScriptProperties().setProperty('P79_DIRECT_OVERTIME_ROSTER_CAS_'+month,'1');
  P79_OT_HISTORY_ACTOR_=group.actor;
  syncSchedules_(ss,{month,schedules:group.rows,expectedEmployeeCount:group.rows.length},P79_LEAVE_DELETE_PERMIT_);
  SpreadsheetApp.flush();
  touchScheduleSyncRevision_();
 }
 const saved=verify(readScheduleMonthOnly_(ss,month));
 if(saved?.ok!==true||saved.report?.planned!==false||saved.id!==request.id||
  String(saved.report.leaveId)!==String(request.leaveHandoffId)||saved.report.coverDate!==request.coverDate||
  saved.report.workDate!==request.date||saved.report.overtimeDate!==request.overtimeDate)throw Error('formal receipt not confirmed');
 return 'saved';
}
