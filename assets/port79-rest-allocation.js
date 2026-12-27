/* Monthly roster labels: accounting quota, not a statutory cycle validator. */
function p79RestQuota(month) {
  if (!/^2026-(0[1-9]|1[0-2])$/.test(month)) throw new Error('目前已核對的國定假日年度為115年（2026）；其他年度尚未建立，未進行自動配對。');
  const holidays = {
    '01-01':'開國紀念日','02-15':'春節前一日','02-16':'除夕','02-17':'春節初一','02-18':'春節初二','02-19':'春節初三',
    '02-28':'和平紀念日','04-04':'兒童節','04-05':'清明節','05-01':'勞動節','06-19':'端午節',
    '09-25':'中秋節','09-28':'教師節','10-10':'國慶日','10-25':'臺灣光復暨金門古寧頭大捷紀念日','12-25':'行憲紀念日'
  };
  const [y,m]=month.split('-').map(Number), days=new Date(y,m,0).getDate(), slots=[];
  for(let d=1;d<=days;d++) {
    const date=month+'-'+String(d).padStart(2,'0'), week=new Date(y,m-1,d).getDay();
    if(week===0)slots.push({category:'例',sourceDate:date});
    if(week===6)slots.push({category:'休',sourceDate:date});
    if(holidays[date.slice(5)])slots.push({category:'國',sourceDate:date,holidayName:holidays[date.slice(5)]});
  }
  return {days,slots,counts:slots.reduce((a,s)=>(a[s.category]++,a),{'例':0,'休':0,'國':0})};
}

// A month with no national-holiday quota cannot turn historical "國" labels
// into new national leave. This is a display/accounting guard; confirmed
// overtime reports and saved source records still require an explicit audit.
function p79RestVisibleCategory(month,category) {
  return category==='國'&&!p79RestQuota(month).slots.some(slot=>slot.category==='國')?'休':category;
}

function p79RestWeekStart(date,anchor=''){
  const day=Date.parse(String(date)+'T00:00:00Z');
  if(!Number.isFinite(day))return '';
  const parsed=Date.parse(String(anchor)+'T00:00:00Z');
  const base=Number.isFinite(parsed)?parsed:day-new Date(day).getUTCDay()*86400000;
  return new Date(base+Math.floor((day-base)/604800000)*604800000).toISOString().slice(0,10);
}
function p79RestCategoryPriority(){return ['例','休','國'];}
// V141: Election is a separate event, not an extra ordinary rest day.
function p79RestElectionEventDay(date){
  const special=globalThis.P79SpecialOvertime;
  return date==='2026-11-28'||special?.kindsForDate?.(date)?.some(k=>k.kind==='election')===true||
    special?.electionDates?.().includes(date)===true||/選舉|投票/.test(String(globalThis.P79OfficialCalendar?.get?.(date)?.name||''));
}
function p79RestElectionQuotaExcluded(date,roster={},meta=roster.__meta?.[date]||{}){
  const report=meta.overtimeReport;
  const active=!!String(report?.id||'').trim()&&meta.overtimeExcluded!==true&&
    !(meta.overtimeRevocations||[]).some(x=>x?.confirmed===true&&String(x.reportId)===String(report.id));
  if(active&&(/^選/.test(String(report.code||''))||/選舉|投票/.test(String(report.typeName||''))))return true;
  const election=p79RestElectionEventDay(date)||String(roster[date]||'').trim()==='選';
  if(!active)return election;
  // A saved report with an explicit period on another calendar day (24-08)
  // must not be removed just because its accounting date is an election day.
  const minute=x=>{const m=String(x??'').trim().match(/^(\d{1,2})(?::(\d{2}))?$/);if(!m)return NaN;const h=+m[1],n=+(m[2]||0);return h<=24&&n<60&&(h!==24||n===0)?h*60+n:NaN;};
  let a=minute(report.overtimeStart??meta.overtimeStart),b=minute(report.overtimeEnd??meta.overtimeEnd);
  if(a===0&&/24(?::00)?\s*[-–—～]\s*0?8/.test(String(report.code||'')))a=1440;
  const duration=(b-a+1440)%1440,base=Date.parse(date+'T00:00:00Z');
  if(!Number.isFinite(duration)||duration<=0||!Number.isFinite(base))return election&&report.planned===true;
  let overlap=false;
  for(let n=Math.floor(a/1440);n<=Math.floor((a+duration-1)/1440);n++){
    if(p79RestElectionEventDay(new Date(base+n*86400000).toISOString().slice(0,10)))overlap=true;
  }
  // Do not silently revoke or change any saved report. A conflicting ordinary
  // preplan is excluded from the ordinary quota and remains visible for review.
  return overlap&&report.planned===true&&['例','休','國'].includes(report.category)&&
    (/每月未休假加班|每月未休假預排|未休假加班預排/.test(String(report.note||'')+' '+String(meta.note||''))||meta.restQuotaOvertime===true);
}
function p79AllocateRestMonth(schedule,meta,month,excludedDates=[],employmentStart='',employmentEnd='',nationalExcludedDates=[],typhoonDates=[],observedOffDates=[],quotaExemptReportDates=[],cycleStart='',approvedLeaveDates=[]) {
  const quota=p79RestQuota(month), result=JSON.parse(JSON.stringify(meta||{})), excluded=new Set(excludedDates),nationalBlocked=new Set(nationalExcludedDates),typhoonProtected=new Set(typhoonDates);
  // A fully checked no-punch work shift is shown as 休 in the roster. Reconcile it
  // with the SAME quota allocator instead of letting the UI count an extra 休
  // while the shared monthly ledger still has an unfilled 國 day.
  // Caller supplies only evidence-verified no-punch dates; never infer from a
  // blank or pending attendance record inside this pure allocator.
  const observedOff=new Set(observedOffDates),quotaExempt=new Set(quotaExemptReportDates);
  // An approved leave is a legitimate covered date, even if its roster cell
  // was removed when leave was approved. Never fill a genuinely unplanned date.
  const approvedLeave=new Set(approvedLeaveDates);
  for(const date of approvedLeave)excluded.add(date);
  for(const date of Object.keys(schedule||{})){
    if(!date.startsWith(month+'-')||!p79RestElectionQuotaExcluded(date,schedule,result[date]||{}))continue;
    excluded.add(date);nationalBlocked.add(date);quotaExempt.add(date);
  }
  const noNationalQuota=!quota.slots.some(slot=>slot.category==='國');
  // A saved bare 國 in a zero-national month was an off-day classification,
  // not proof that the employee worked. Reclassify in this calculation copy.
  // The calendar also displays timed codes (例08-16 / 休16-24 / 國08-16)
  // as statutory rest categories. Reserve those existing labels BEFORE
  // placing any new automatic 例/休/國, or a 5例4休 roster becomes 6例3休.
  // A plain 休 remains flexible, and 0-quota 國 is never reserved.
  // User-picked 例 is stored as raw 休 plus
  // {manualRosterShift:'例', restCategory:'例', source:'manual'}.
  // Previous versions incorrectly treated all those entries as immutable.
  // A choice is NOT a lock: only explicit locks, formal reports, leave/cover
  // and verified work protect it from reconciling a monthly 例 surplus.
  const isSavedExample=date=>{
    const value=String(schedule[date]||'').trim(),item=result[date]||{};
    return /^(例)(?=$|[0-9])/.test(value)||
      value==='休'&&(String(item.manualRosterShift||'').trim()==='例'||
        item.restAllocationSource==='manual'&&item.restCategory==='例');
  };
  let hasExampleSurplus=false;
  const movableExample=date=>{
    const item=result[date]||{},value=String(schedule[date]||'').trim();
    return hasExampleSurplus&&isSavedExample(date)&&['例','休'].includes(value)&&
      !excluded.has(date)&&!typhoonProtected.has(date)&&!quotaExempt.has(date)&&
      !item.restCategoryLocked&&!item.restAllocationLocked&&
      !item.restQuotaOvertime&&!item.overtime&&!item.overtimeReport&&
      !item.overtimeReports?.length&&!item.forEmpId&&item.type!=='substitute';
  };
  const fixedRosterRest=date=>{
    const value=String(schedule[date]||'').trim();
    const category=/^(例|休|國)(?=$|[0-9])/.exec(value)?.[1]||'';
    return category==='休'&&value==='休'||category==='國'&&noNationalQuota||
      category==='例'&&movableExample(date)?'':category;
  };
  const isRestCandidate=date=>schedule[date]==='休'||movableExample(date)||
    (noNationalQuota&&schedule[date]==='國')||
    (observedOff.has(date)&&['早','中','晚'].includes(String(schedule[date]||'').trim()));
  // Partial-night rest proof comes only from the official dual-source attendance audit.
  const nightSplit=date=>observedOff.has(date)&&
    ['晚','休'].includes(String(schedule[date]||'').trim())&&
    !!String(result[date]?.overtimeReport?.id||'').trim()&&
    !['例','休','國'].includes(result[date]?.overtimeReport?.category)&&
    result[date]?.overtimeExcluded!==true&&
    !(result[date]?.overtimeRevocations||[]).some(x=>
      x?.confirmed===true&&String(x.reportId)===String(result[date]?.overtimeReport?.id));
  const allDates=Array.from({length:quota.days},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
  const dates=allDates.filter(d=>(!employmentStart||d>=employmentStart)&&(!employmentEnd||d<employmentEnd));
  quota.slots=quota.slots.filter(s=>(!employmentStart||s.sourceDate>=employmentStart)&&(!employmentEnd||s.sourceDate<employmentEnd));
  quota.counts=quota.slots.reduce((a,s)=>(a[s.category]++,a),{'例':0,'休':0,'國':0});
  hasExampleSurplus=dates.filter(date=>isSavedExample(date)&&
    !excluded.has(date)&&!typhoonProtected.has(date)&&!quotaExempt.has(date)).length>quota.counts.例;
  if(dates.some(d=>!String(schedule[d]||'').trim()&&!approvedLeave.has(d)))throw new Error('本月有未排班日期，請補齊班表後再配對');
  // Clear stale unapproved national classifications on the calculation copy.
  // Never rewrite the saved roster or a locked/confirmed report.
  if(noNationalQuota)for(const date of dates){
    const item=result[date];
    if(item?.restCategory!=='國'||item.restCategoryLocked||item.restAllocationLocked||
       item.restQuotaOvertime||item.overtimeReport||item.overtimeReports?.length||
       item.overtime||item.forEmpId)continue;
    for(const field of ['restCategory','restSourceDate','restHolidayName',
      'restAllocationSource','restPreferredCategory'])delete item[field];
    if(!Object.keys(item).length)delete result[date];
  }
  // Remove only fields owned by this allocator; preserve manual overtime and substitutions.
  for(const date of dates) {
    const item=result[date];if(!item||!['auto-v1','auto-excess-v1','roster'].includes(item.restAllocationSource))continue;
    for(const field of ['restCategory','restSourceDate','restHolidayName','restQuotaOvertime','restAllocationSource'])delete item[field];
    if(!Object.keys(item).length)delete result[date];
  }
  // 颱風日不是例／休／國；清除舊的自動或人工休假額度註記，但不改原班別，
  // 也不觸碰正式加班、代班、鎖定欄位。颱日不得藉舊標記消耗任何休假額度。
  for(const date of dates) {
    if(!typhoonProtected.has(date))continue;
    const item=result[date];if(!item)continue;
    const formalWork=item.overtimeReport||item.overtimeReports?.length||item.overtime||
      item.forEmpId||item.type==='substitute'||item.restQuotaOvertime;
    if(formalWork)continue;
    for(const field of ['restCategory','restSourceDate','restHolidayName',
      'restQuotaOvertime','restAllocationSource','restPreferredCategory'])delete item[field];
    if(!Object.keys(item).length)delete result[date];
  }
  // A substitute assignment can retain the rest label from the original roster.
  // That label is no longer an off day or a rest-quota declaration. Ignore only
  // its allocation fields on this calculation copy; never delete the assignment.
  const substitutionDates=new Set();
  for(const date of dates) {
    const item=result[date];if(!item)continue;
    const substitute=item.forEmpId||item.type==='substitute'||item.overtimeReport?.category==='代';
    const restReport=['例','休','國'].includes(item.overtimeReport?.category);
    if(!substitute||restReport||nightSplit(date))continue;
    substitutionDates.add(date);
    for(const field of ['restCategory','restSourceDate','restHolidayName','restQuotaOvertime','restAllocationSource'])delete item[field];
  }
  // A bare "休" remains flexible even if old import/manual metadata labeled
  // it as 休. It may become 例 or 國 only when that is needed to fill the
  // higher-priority quota. A 國 label on a typhoon day likewise must not
  // consume 國 quota invisibly. Explicit 例/國 manual declarations on ordinary
  // dates, actual overtime, substitutes and locked records remain protected.
  // When a previously manually selected 休 has since become a working
  // shift, remove only its stale rest classification. It must not block the
  // entire 83-person batch or be treated as approved overtime.
  for(const date of dates){
    const item=result[date];
    if(!item||item.restCategory!=='休'||isRestCandidate(date)||
       item.restQuotaOvertime||item.restAllocationLocked||item.restCategoryLocked||
       item.overtimeReport||item.overtimeReports?.length||item.overtime||
       item.forEmpId||item.type==='substitute')continue;
    for(const key of ['restCategory','restSourceDate','restHolidayName',
      'restAllocationSource','restPreferredCategory'])delete item[key];
    if(!Object.keys(item).length)delete result[date];
  }
  // Explicit 例/國 cells are already visible rest categories. Reserve their
  // own quota before allocating flexible 休 days, including imported cells
  // without metadata. Otherwise the grid and monthly ledger count different days.
  for(const date of dates){
    const category=fixedRosterRest(date),item=result[date]||{};
    if(!category||excluded.has(date)||typhoonProtected.has(date)||
       category==='國'&&nationalBlocked.has(date)||item.restCategory||
       item.restAllocationLocked||item.restCategoryLocked||item.restQuotaOvertime||
       item.overtime||item.overtimeReport||item.overtimeReports?.length||
       item.forEmpId||item.type==='substitute')continue;
    // manualRosterShift records where the shift came from; matching timed
    // holiday labels still consume their category. This is calculation-only.
    result[date]={...item,restCategory:category,restAllocationSource:'roster'};
  }
  const flexible=new Set();
  for(const date of dates){
    const item=result[date]||{};
    if(!isRestCandidate(date)||item.restQuotaOvertime||
       item.restAllocationLocked||item.restCategoryLocked||
       (!nightSplit(date)&&(item.overtime||item.overtimeReport||item.overtimeReports?.length||
       item.forEmpId||item.type==='substitute')))continue;
    if(item.restCategory==='休'||item.restPreferredCategory==='休'||
       item.restCategory==='國'&&nationalBlocked.has(date)||
       movableExample(date))flexible.add(date);
  }
  const used=new Set(),slots=quota.slots.map(s=>({...s})),remaining=[],conflicts=[];
  const available=dates.filter(date=>
    isRestCandidate(date)&&!substitutionDates.has(date)&&!excluded.has(date)&&!quotaExempt.has(date)&&
    (!result[date]?.restCategory||flexible.has(date)||movableExample(date))&&
    !result[date]?.restAllocationLocked&&!result[date]?.restCategoryLocked&&
    (!result[date]?.overtime||nightSplit(date))&&
    (!result[date]?.overtimeReport||nightSplit(date))&&
    (!result[date]?.overtimeReports?.length||nightSplit(date))&&
    (!result[date]?.forEmpId||nightSplit(date))&&
    // A manually selected/imported "休" is a genuine off-day. The manual
    // roster shift must stay untouched, but the monthly 例/休 accounting may
    // assign a missing 例 quota to it. Never reclassify explicitly selected
    // 例/國, work shifts, confirmed overtime, or locked records.
    (!result[date]?.manualRosterShift||
      String(result[date].manualRosterShift).trim()==='休'&&
        String(schedule[date]||'').trim()==='休'||movableExample(date)||nightSplit(date))&&
    !result[date]?.restQuotaOvertime);
  // Only a non-revoked formal report can consume an unworked rest quota
  // for a working shift. Historical overtime/restQuotaOvertime flags are not proof.
  const verifiedRestReport=item=>{
    const r=item?.overtimeReport;
    return !!String(r?.id??'').trim()&&['例','休','國'].includes(r?.category)&&
      item.overtimeExcluded!==true&&
      !(item.overtimeRevocations||[]).some(x=>x?.confirmed===true&&
        String(x.reportId)===String(r.id));
  };
  // Confirmed cloud reports reserve their category ONCE, even when a previous
  // roster edit did not carry a matching restCategory annotation. Otherwise
  // newly included no-punch days can fill the same quota twice.
  // Ordinary manual categories still take precedence and cannot be moved.
  for(const date of dates){
    const item=result[date];
    if(!item||typhoonProtected.has(date)||quotaExempt.has(date))continue;
    if(verifiedRestReport(item)){
      const category=item.overtimeReport.category;
      let index=slots.findIndex(s=>s.category===category&&
        (!item.restSourceDate||s.sourceDate===item.restSourceDate));
      if(index<0)index=slots.findIndex(s=>s.category===category);
      // Existing over-quota reports are audited by balance(); never invent
      // another slot and never overwrite or silently revoke the report.
      if(index>=0)slots.splice(index,1);
      used.add(date);
      continue;
    }
    const fixedCategory=fixedRosterRest(date);
    const reservedCategory=fixedCategory||(movableExample(date)?'':item.restCategory);
    if(!reservedCategory||item.restAllocationSource==='auto-v1'&&!fixedCategory||
       flexible.has(date)&&!fixedCategory||excluded.has(date)||
       item.restQuotaOvertime||!(isRestCandidate(date)||fixedCategory))continue;
    // The visible original code is authoritative for a fixed date. A stale
    // non-formal restCategory must not reserve a different quota in parallel.
    const sourceDate=fixedCategory&&fixedCategory!==item.restCategory?'':item.restSourceDate;
    let index=slots.findIndex(s=>s.category===reservedCategory&&
      (!sourceDate||s.sourceDate===sourceDate));
    if(index<0){
      // A wrong old source-date does not invalidate the entire employee's
      // monthly calculation. Reserve one category slot and flag its origin.
      index=slots.findIndex(s=>s.category===reservedCategory);
      if(index>=0)conflicts.push({date,category:reservedCategory,reason:'來源日期不符',sourceDate:sourceDate||''});
    }
    if(index<0){
      // Preserve explicit manual/imported leave. Do NOT overwrite it to force
      // 5/4, and do NOT silently discard the rest of this employee's audit.
      conflicts.push({date,category:reservedCategory,reason:'既有例休國超過配額',sourceDate:sourceDate||''});
      used.add(date);
      continue;
    }
    slots.splice(index,1);used.add(date);
  }
  const assign=(date,slot)=>{
    const prior=result[date]||{},hadManualRest=prior.restCategory==='休'&&prior.restAllocationSource==='manual';
    const preference=prior.restPreferredCategory==='休'||hadManualRest?'休':'';
    // Keep stable field order across repeated automatic allocations, so the
    // second click/save does not trigger a false cloud write.
    const clean={...prior};
    for(const field of ['restCategory','restSourceDate','restHolidayName',
      'restQuotaOvertime','restAllocationSource','restPreferredCategory'])delete clean[field];
    result[date]={...clean,restCategory:slot.category,restSourceDate:slot.sourceDate,
      restHolidayName:slot.holidayName||'',restQuotaOvertime:false,restAllocationSource:'auto-v1',
      ...(nightSplit(date)?{restSegmentSource:'night-split-v1'}:{}),
      ...(preference?{restPreferredCategory:preference}:{})};
    used.add(date);
  };
  const priority=Object.fromEntries(p79RestCategoryPriority().map((c,i)=>[c,i]));
  slots.sort((a,b)=>priority[a.category]-priority[b.category]||a.sourceDate.localeCompare(b.sourceDate));
  for(const slot of slots){
    const pool=available.filter(date=>!used.has(date)&&
      (slot.category!=='國'||!nationalBlocked.has(date)));
    pool.sort((a,b)=>{
      const pref=date=>result[date]?.restPreferredCategory==='休'||
        result[date]?.restAllocationSource==='manual'&&result[date]?.restCategory==='休';
      // Fill the 例 quota from existing movable 例 first. Reassign only
      // remaining unprotected 例 to missing 休, never the reverse.
      const rank=date=>slot.category==='例'
        ?(movableExample(date)?0:pref(date)?2:1)
        :slot.category==='休'
          ?(movableExample(date)?2:pref(date)||
            String(schedule[date]).trim()==='休'?0:1)
          :0;
      const x=rank(a),y=rank(b);
      // Preserve monthly priority, then spread each category across the
      // employee's known continuous cycles, without changing protected days.
      const occupied=date=>{
        if(!cycleStart||slot.category==='國')return 0;
        const week=p79RestWeekStart(date,cycleStart);
        return Number([...used].some(d=>p79RestWeekStart(d,cycleStart)===week&&
          (verifiedRestReport(result[d])?result[d].overtimeReport.category:result[d]?.restCategory)===slot.category));
      };
      return Number(nightSplit(b))-Number(nightSplit(a))||occupied(a)-occupied(b)||x-y||
        Math.abs(Number(a.slice(8))-Number(slot.sourceDate.slice(8)))-
        Math.abs(Number(b.slice(8))-Number(slot.sourceDate.slice(8)))||a.localeCompare(b);
    });
    if(pool.length)assign(pool[0],slot);
    else remaining.push(slot);
  }
  // More saved 例 days than monthly 例 slots remain genuine off-days.
  // Mark the editable excess as ordinary 休 rather than invent a work shift
  // or count the same legacy 例 beyond its quota. Totals may truthfully
  // exceed the 休 quota; the UI never adds a second-row "超休" marker.
  for(const date of available){
    if(used.has(date)||!movableExample(date))continue;
    const prior=result[date]||{},clean={...prior};
    for(const field of ['restCategory','restSourceDate','restHolidayName',
      'restQuotaOvertime','restAllocationSource','restPreferredCategory'])delete clean[field];
    result[date]={...clean,restCategory:'休',restSourceDate:'',
      restHolidayName:'',restQuotaOvertime:false,restAllocationSource:'auto-excess-v1'};
    used.add(date);
  }
  // 未被休假日分配覆蓋的額度只能列為「尚未安排」。
  // 不可在工作日自動建立 restQuotaOvertime；只有明確申報／人工安排才有加班。
  const unresolved=remaining.slice();
  const assigned=dates.filter(d=>!typhoonProtected.has(d)&&!quotaExempt.has(d)).map(d=>result[d]).filter(x=>x?.restCategory);
  return {meta:result,quota:quota.counts,off:assigned.filter(x=>!x.restQuotaOvertime).length,
    overtime:assigned.filter(x=>x.restQuotaOvertime).length,unresolved,conflicts};
}

function p79RestActualOvertimeMinutes(totalMinutes,meta) {
  if(!Number.isFinite(totalMinutes)||totalMinutes<=0)return 0;
  if(meta?.restQuotaOvertime===true&&['例','休','國'].includes(meta.restCategory))return totalMinutes;
  return totalMinutes>510 ? totalMinutes-480 : 0;
}

/* Read-only second pass: existing rest and reports always reserve quota first.
 * Inferred days never move an existing assignment or create a national holiday
 * unless the candidate is itself the official source date. */
function p79AllocateInferredRest(month,candidates,occupied,quota,cycleStart=''){
  const remaining=new Set(candidates),assigned={};
  const rows=occupied.slice(),slots=p79RestQuota(month).slots;
  const gap=category=>Math.max(0,Number(quota[category]||0)-rows.filter(x=>x.category===category).length);
  const add=(date,category)=>{assigned[date]=category;remaining.delete(date);rows.push({date,category});};
  // A real national date has priority over generic weekly slots.
  for(const slot of slots.filter(s=>s.category==='國')){
    if(gap('國')&&remaining.has(slot.sourceDate))add(slot.sourceDate,'國');
  }
  for(const category of ['例','休']){
    while(gap(category)&&remaining.size){
      const sameCycle=date=>rows.filter(x=>x.category===category&&
        p79RestWeekStart(x.date,cycleStart)===p79RestWeekStart(date,cycleStart)).length;
      const pool=[...remaining].filter(date=>sameCycle(date)===0);
      // Do not force excess 例 or 休 into a cycle already containing one.
      if(!pool.length)break;
      const distance=date=>Math.min(...slots.filter(s=>s.category===category)
        .map(s=>Math.abs(Date.parse(date)-Date.parse(s.sourceDate))));
      pool.sort((a,b)=>distance(a)-distance(b)||a.localeCompare(b));
      add(pool[0],category);
    }
  }
  return {assigned,excess:[...remaining].sort()};
}
