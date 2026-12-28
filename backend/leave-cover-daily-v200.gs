// V200: explicit per-day no-cover is an assignment decision, not proof of absence.
// The route already holds the existing save write lock.
function p79ReadLeaveCoverAssignments_(ss) {
  const sh=ss.getSheetByName(P79_LEAVE_COVER_SHEET);
  if(!sh||sh.getLastRow()<2)return [];
  return sh.getRange(2,1,sh.getLastRow()-1,P79_LEAVE_COVER_HEADERS.length).getDisplayValues()
    .filter(function(row){return !!row[0] && (['two','rest','one'].includes(row[4])||(row[4]==='no-cover'&&String(row[5]).trim()==='[]'));}).map(function(row){
      let workers=[];
      try{workers=JSON.parse(row[5]||'[]');}catch(ignore){}
      return {leaveId:String(row[0]),leaveEmpId:String(row[1]),startDate:p79DateOnly_(row[2]),endDate:p79DateOnly_(row[3]),mode:String(row[4]),workerIds:Array.isArray(workers)?workers:[],updatedBy:String(row[6]),updatedAt:String(row[7])};
    });
}
function p79SaveDailyLeaveCoverAssignments_(ss,data){
  const session=gcRequireSystemPermission_(ss,data.token||data.gcToken||'','leave','manage');
  const leaveId=String(data.leaveId||'').trim(),norm=normalizeEmpId_;
  const leaves=readLeaveRecords_(getSheetFast_(ss,SHEET_LEAVE,LEAVE_HEADERS));
  const leave=leaves.find(x=>String(x.id)===leaveId&&x.status==='已核准');
  if(!leaveId||!leave)throw Error('請假尚未核准或不存在');
  const start=p79DateOnly_(leave.startTime),end=p79DateOnly_(leave.endTime),master=p79GetEmployeeMasterCached_(ss);
  const target=master.find(x=>norm(x.empId)===norm(leave.empId));
  if(!target||!p79CanReadScopedEmployee_(session,'leave',target))throw Error('請假人員不在管理範圍');
  const dates=[];
  if(!start||!end||start>end)throw Error('請假日期無效');
  for(let ms=Date.parse(start+'T12:00:00Z'),last=Date.parse(end+'T12:00:00Z');ms<=last;ms+=86400000){
    dates.push(new Date(ms).toISOString().slice(0,10));if(dates.length>62)throw Error('一次代班安排最多62天');
  }
  if(!dates.length||!Array.isArray(data.dailyAssignments)||data.dailyAssignments.length!==dates.length)throw Error('須逐日選擇完整代班方式');
  const current=p79ReadLeaveCoverAssignments_(ss),plan=new Map(),months=new Map();
  const rows=d=>{const m=d.slice(0,7);if(!months.has(m))months.set(m,readScheduleMonthOnly_(ss,m)||[]);return months.get(m);};
  for(const a of data.dailyAssignments){
    const date=String(a?.date||''),mode=String(a?.mode||''),count=({'one':1,'two':2,'rest':1,'no-cover':0})[mode];
    if(!dates.includes(date)||plan.has(date)||count===undefined||!Array.isArray(a.workerIds)||a.workerIds.length!==count)throw Error('代班日期、模式或人數無效');
    const ids=a.workerIds.map(norm);
    if(ids.some(id=>!id||id===norm(leave.empId))||new Set(ids).size!==ids.length)throw Error('代班工號無效或重複');
    for(const id of ids){
      const p=master.find(x=>norm(x.empId)===id);
      if(!p||!isEmployeeActive_(p)||!p79LeaveCoverSameUnit_(p,target)||!p79CanReadScopedEmployee_(session,'leave',p))throw Error(date+' 代班人員不在同正式單位或管理範圍');
      if(leaves.some(l=>l.status==='已核准'&&norm(l.empId)===id&&p79DateOnly_(l.startTime)<=date&&date<=p79DateOnly_(l.endTime)))throw Error(date+' 代班人員已核准請假');
      if(current.some(c=>c.leaveId!==leaveId&&c.startDate<=date&&date<=c.endDate&&c.workerIds.map(norm).includes(id)))throw Error(date+' 代班人員已有其他安排');
      if(mode==='rest'&&!['休','例','例休','排休','休假'].includes(String(rows(date).find(r=>norm(r.empId)===id)?.schedule?.[date]||'')))throw Error(date+' 未確認排休');
    }
    plan.set(date,{date,mode,workerIds:ids});
  }
  // Never replace an existing worker if a formal or linked report is present.
  // Pending tasks without a report are removed by the new no-cover assignment.
  for(const date of dates){
    const next=plan.get(date),prior=current.filter(c=>c.leaveId===leaveId&&c.startDate<=date&&date<=c.endDate);
    const keep=new Set(next.workerIds);
    for(const c of prior)for(const worker of c.workerIds.map(norm)){
      if(keep.has(worker))continue;
      for(const delta of [-1,0,1]){
        const d=new Date(Date.parse(date+'T12:00:00Z')+delta*86400000).toISOString().slice(0,10);
        const row=rows(d).find(x=>norm(x.empId)===worker);
        if(!row?.schedule)throw Error(date+' 原代班班表尚未讀齊，未變更原安排');
        const meta=row.schedule.__meta?.[d]||{};
        for(const r of [meta.overtimeReport,...(Array.isArray(meta.overtimeReports)?meta.overtimeReports:[])]){
          if(!r?.id||r.deleted||r.revoked||(meta.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(r.id)))continue;
          const linked=String(r.leaveHandoffId||r.leaveId||meta.leaveId||'')===leaveId,credit=String(r.coverDate||r.overtimeDate||d);
          if(linked||((d===date||credit===date)&&r.planned!==true))throw Error(date+' 原代班已有加班報單，請先從申報加班明細核對；原報單及安排保留');
        }
      }
    }
  }
  const sheet=ensureSheet_(ss,P79_LEAVE_COVER_SHEET,P79_LEAVE_COVER_HEADERS),width=P79_LEAVE_COVER_HEADERS.length;
  const old=sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,width).getValues():[];
  const indexes=[];old.forEach((row,i)=>{if(String(row[0])===leaveId)indexes.push(i+2);});
  const same=(c,a)=>norm(c.leaveEmpId)===norm(leave.empId)&&c.mode===a.mode&&JSON.stringify(c.workerIds.map(norm))===JSON.stringify(a.workerIds);
  const equivalent=dates.every(date=>{const matches=current.filter(c=>c.leaveId===leaveId&&c.startDate<=date&&date<=c.endDate);return matches.length===1&&same(matches[0],plan.get(date));});
  if(!equivalent){
    const values=dates.map(date=>{const a=plan.get(date);return [leaveId,norm(leave.empId),date,date,a.mode,JSON.stringify(a.workerIds),String(session.name||session.empId||''),new Date()];});
    // Touch only this leave's existing rows and newly appended rows.
    for(let i=0;i<values.length;i++){if(i<indexes.length)sheet.getRange(indexes[i],1,1,width).setValues([values[i]]);else sheet.appendRow(values[i]);}
    for(let i=values.length;i<indexes.length;i++)sheet.getRange(indexes[i],1,1,width).clearContent();
    SpreadsheetApp.flush();
    const readback=p79ReadLeaveCoverAssignments_(ss);
    if(!dates.every(date=>{const m=readback.filter(c=>c.leaveId===leaveId&&c.startDate<=date&&date<=c.endDate);return m.length===1&&same(m[0],plan.get(date));}))throw Error('逐日代班尚未通過雲端讀回，請重新核對');
    touchLeaveSyncRevision_();touchScheduleSyncRevision_();
  }
  return {ok:true,leaveId,dailyAssignmentsSaved:true,dailyAssignments:dates.map(d=>plan.get(d)),duplicate:equivalent,handoffDeferred:true};
}
