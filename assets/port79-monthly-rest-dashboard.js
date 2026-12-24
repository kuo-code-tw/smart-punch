/* Monthly unused-leave overtime: presentation-only dashboard.
 * Sources of truth remain the existing monthly-rest controller and verified cloud data.
 * No API calls, cloud writes, synthetic attendance, or new approval logic here. */
(function(global, document){
'use strict';
if(global.P79MonthlyRestDashboard)return;
const $=(root,sel)=>root.querySelector(sel);
const $$=(root,sel)=>Array.from(root.querySelectorAll(sel));
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;' ,'"':'&quot;',"'":'&#39;'}[ch]));
const text=(root,sel)=>$(root,sel)?.textContent?.trim()||'';
const norm=value=>String(value||'').trim().toLowerCase();
// Display localization may rewrite a cell to ROC dates; never use that
// localized text as a different work-date identity.
function workDateKey(value){
 const m=String(value||'').trim().match(/^(\d{3,4})[-/](\d{1,2})[-/](\d{1,2})$/);
 if(!m)return '';
 const year=Number(m[1])+(m[1].length===3?1911:0);
 const date=year+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
 const ms=Date.parse(date+'T00:00:00Z');
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===date?date:'';
}
const hasDataRow=tr=>tr&&tr.hasAttribute('data-row');
function periodLabel(value){
 const raw=String(value||'').trim();
 const match=raw.match(/^(.*?)(\d{2})-(\d{2})$/);
 return match?match[1]+' '+match[2]+':00 – '+match[3]+':00':raw||'時段待核';
}
// Keep the original reason for the detail view and tooltip; shorten only the list.
function compactEligibilityReason(value){
 const reason=String(value||'尚未符合預排資格').trim();
 if(/出勤已確認，原排正常班，待核假別後申報|已核對完整出勤；原排正常班/.test(reason))return '正常班，待核假別';
 if(/已核對完整出勤；正式申報資格仍待核對/.test(reason))return '出勤已核，資格待核';
 const missing=reason.match(/仍缺\s*([例休國]\d+天(?:[／/][例休國]\d+天)*)/);
 if(missing)return '仍缺 '+missing[1]+'，待核日期';
 if(/班表參考時段尚未取得申報資格/.test(reason))return '班表參考，待核資格';
 return reason;
}
function suggestionStatus(x){
 if(x.proposalOnly===true)return '預排待核';
 if(x.referenceOnly)return x.eligible?'可預排':'待核對';
 return x.planned?'可預排':'可申報';
}
function suggestionPeriod(x){
 const period=periodLabel(x.period);
 return (x.category&&!period.startsWith(x.category)?x.category+' ':'')+period;
}
function suggestionText(x){return x.date+' '+suggestionPeriod(x);}
function compactRosterStatus(row){
 if(row.reviewType!=='deficit')return row.status;
 if(row.residualOnly)return '尚缺 '+row.due+' 天';
 if(!row.suggestions?.length)return '無建議';
 return [...new Set(row.suggestions.map(suggestionStatus))].join('／');
}
function quotaProgressLabel(progress,preview=false){
 if(!progress)return '';
 return ['例','休','國'].map(c=>{
  const p=progress[c];if(!p)return c+'—';
  return c+(preview?p.afterUsed:p.used)+'/'+(preview?p.afterRemaining:p.remaining);
 }).join('／');
}
// Recompute display-only quota from the selected dated rows. The controller's
// baseline used/remaining values already include saved reports and reserved rest.
// Do not add its selected count again: native and local reference selections
// share this one preview, deduplicated by employee and date.
function selectedQuotaByPerson(rows,reviewKeys){
 const counts=new Map(),seen=new Set();
 for(const row of rows){
  if(!['ready','plan','reference'].includes(row.kind)||!['例','休','國'].includes(row.category)||!/^\d{4}-\d{2}-\d{2}$/.test(row.date))continue;
  // A dated proposal awaiting category confirmation is a selectable quota trial,
  // not a writable candidate. Keep the formal/preplan eligibility gates separate.
  if(row.kind==='reference'?((row.eligible!==true&&row.proposalOnly!==true)||!reviewSelected(reviewKeys,row)):selectionMode(row)!=='native'||!row.checked)continue;
  const emp=norm(row.empId||row.id),key=emp+'|'+row.date;
  if(!emp||seen.has(key))continue;
  seen.add(key);
  if(!counts.has(emp))counts.set(emp,{'例':0,'休':0,'國':0});
  counts.get(emp)[row.category]++;
 }
 return counts;
}
function quotaSelectionPreview(progress,counts){
 if(!progress)return null;
 return Object.fromEntries(['例','休','國'].map(c=>{
  const p=progress[c];
  if(!p)return [c,p];
  const selected=Math.min(Math.max(0,Number(p.remaining)||0),Math.max(0,Number(counts?.[c])||0));
  return [c,{...p,selected,afterUsed:p.used+selected,afterRemaining:Math.max(0,p.remaining-selected),afterConfirmed:(Number(p.confirmed)||0)+selected}];
 }));
}
// Keep exactly one quota line. Selected dates only change its display preview.
function quotaDisplayMarkup(progress,allowPreview=true){
 const preview=allowPreview&&!!progress&&Object.values(progress).some(p=>p.selected>0&&p.previewAllowed!==false);
 const label=quotaProgressLabel(progress,preview)||'額度待核對';
 const title=preview?'勾選試算（含預排與待核對日期）；不代表正式申報成功，實際額度以雲端確認為準':'已使用額度／剩餘缺額（天）';
 return '<small class="mr-ux-quota" style="display:block;color:'+(preview?'#075985':'#475569')+';margin-top:4px" title="'+esc(title)+'">'+esc(label)+(preview?' <span style="font-size:10px">試算</span>':'')+'</small>';
}
// Date colours describe the actual report, never an inferred range of completed days.
function filingDateState(row,cutoff=''){
 const status=String(row.status||''),date=String(row.date||'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return 'neutral';
 if(row.kind==='existing'&&status==='已核對出勤'&&!row.cancelled&&!row.historical)return 'done';
 if(/已取消|歷史版本|撤銷|作廢/.test(status))return 'neutral';
 if(/失敗|錯誤|未確認成功/.test(status))return 'failed';
 if(row.kind==='ready'&&!row.disabled&&status==='可申報')return cutoff&&date<=cutoff?'locked':'ready';
 return 'review';
}
const filingColours={done:['#166534','#dcfce7','已正式申報'],ready:['#1d4ed8','#dbeafe','尚未申報'],review:['#92400e','#fef3c7','待核對／預排'],failed:['#b91c1c','#fee2e2','申報失敗'],locked:['#475569','#e2e8f0','截止日內，尚未確認申報'],neutral:['#475569','#f1f5f9','無正式申報確認']};
function filingDateMarkup(row,cutoff='',latest=''){
 const date=row.suggestions?.length===1?row.suggestions[0].date:row.date;
 const state=filingDateState({...row,date},cutoff),[fg,bg,label]=filingColours[state];
 const value=date||(row.residualOnly?'未安排':'—');
 const actual='<span class="mr-ux-filing-date" data-date-state="'+state+'" style="display:inline-block;padding:3px 6px;border-radius:5px;color:'+fg+';background:'+bg+';font-weight:700;white-space:nowrap" title="'+esc(label)+'" aria-label="'+esc(value+' '+label)+'">'+esc(value)+'</span>';
 const previous=latest&&latest!==date?'<small style="display:block;margin-top:4px;color:#166534;font-weight:700;white-space:nowrap" title="最近已核對的正式申報日期，不代表之前每一天均已申報">已報 '+esc(latest.slice(5))+'</small>':'';
 return actual+previous;
}
function latestConfirmedDates(prior){
 const dates=new Map();
 for(const r of prior||[]){
  const key=norm(r.empId);
  if(!key||filingDateState(r)!=='done')continue;
  if(!dates.has(key)||r.date>dates.get(key))dates.set(key,r.date);
 }
 return dates;
}
function rowQuotaProgress(tr){
 try{
  const p=JSON.parse(tr?.dataset?.quotaProgress||'null');
  return p&&['例','休','國'].every(c=>p[c]&&Number.isFinite(p[c].used)&&Number.isFinite(p[c].remaining))?p:null;
 }catch{return null;}
}
function submissionMessage(nativeStatus,localHint,submitting=false){
 const status=String(nativeStatus||'').trim();
 return (submitting?status||localHint:localHint||status)||'正在讀取正式雲端資料…';
}
function sourceRows(el){
 const ready=$$(el,'#mrRows tr[data-row]').map(tr=>{
  const td=tr.cells,pick=$(tr,'.pick');
  return {kind:'ready',id:tr.dataset.row,empId:tr.dataset.emp||'',date:$(tr,'.date')?.value||'',name:$(tr,'.person')?.firstChild?.textContent?.trim()||'',
   category:$(tr,'.category')?.value||'',period:$(tr,'.rule')?.selectedOptions?.[0]?.textContent||'',hours:td[5]?.textContent?.trim()||'—',
   status:td[6]?.textContent?.trim()||'',checked:!!pick?.checked,disabled:!!pick?.disabled,
   quotaProgress:rowQuotaProgress(tr),audit:$(tr,'[data-audit]')?.dataset.audit||''};
 }).filter(r=>r.date);
 const planned=$$(el,'#mrPlannedRows tr').filter(tr=>$(tr,'.plan-pick')).map(tr=>{
  const td=tr.cells,pick=$(tr,'.plan-pick');
  return {kind:'plan',id:pick.dataset.planIndex,empId:tr.dataset?.emp||'',date:workDateKey(tr.dataset?.workDate||td[1]?.textContent),name:td[3]?.textContent?.trim()||'',
    category:td[4]?.textContent?.trim()||'',period:td[5]?.textContent?.trim()||'',hours:tr.dataset?.hours||'—',
    quotaProgress:rowQuotaProgress(tr),status:td[6]?.textContent?.trim()||'預排待核',saved:tr.dataset?.saved==='true',checked:!!pick.checked,disabled:!!pick.disabled};
 });
 const prior=$$(el,'#mrExistingRows tr').filter(tr=>tr.cells.length===8).map(tr=>{
  const td=tr.cells;
  return {kind:'existing',id:td[7]?.textContent?.trim()||'',empId:tr.dataset?.emp||'',quotaProgress:rowQuotaProgress(tr),date:workDateKey(tr.dataset?.workDate||td[0]?.textContent),name:td[2]?.textContent?.trim()||'',
    category:td[3]?.textContent?.trim()||'',period:td[4]?.textContent?.trim()||'',hours:'—',
    status:td[5]?.textContent?.trim()||'',source:td[6]?.textContent?.trim()||''};
 });
 // The controller audits the full authorized roster, including employees who
 // have no eligible date or existing report. Surface these person-level rows
 // separately from dated declarations; never manufacture a date or hours.
 const roster=new Map();
 for(const tr of $$(el,'#mrNeedRows tr')){
  const pick=$(tr,'.need-plan'),td=tr.cells;
  if(!pick||td.length!==6)continue;
  const id=String(pick.dataset.emp||td[1]?.textContent||'').trim();
  if(!id||roster.has(id.toUpperCase()))continue;
  const quota=td[4]?.textContent?.trim()||'尚無法計算',reason=td[5]?.textContent?.trim()||'須核對正式班表與考勤';
  const missing=tr.dataset?.reviewType==='missing'||quota==='尚無法計算'||/班表缺漏/.test(reason);
  const counts=quota.match(/^例(\d+(?:\.\d+)?)／休(\d+(?:\.\d+)?)／國(\d+(?:\.\d+)?)$/);
  const quotaProgress=rowQuotaProgress(tr);
  const splitCounts=quota.match(/^例\d+\/(\d+)／休\d+\/(\d+)／國\d+\/(\d+)$/);
  const due=missing?null:quotaProgress?['例','休','國'].reduce((sum,c)=>sum+quotaProgress[c].remaining,0):(splitCounts||counts)?(splitCounts||counts).slice(1).reduce((sum,n)=>sum+Number(n),0):null;
  const reviewType=due===null?'missing':due>0?'deficit':'exception';
  // Zero remaining quota does not mean the source has no attendance exception.
  // The controller already excludes people with no deficit and no exceptions.
  let suggestions=[];try{const parsed=JSON.parse(tr.dataset?.periodSuggestions||'[]');if(Array.isArray(parsed))suggestions=parsed.filter(x=>x&&typeof x.date==='string'&&typeof x.period==='string'&&x.period.trim());}catch{}
  if(reviewType!=='deficit')suggestions=[];
  const period=suggestions.length?suggestions.map(suggestionText).join('；'):reviewType==='deficit'?'無建議時段':'—';
  roster.set(id.toUpperCase(),{kind:'roster',id,date:'',lastReported:tr.dataset?.lastReported||'',nextReportDate:tr.dataset?.nextReportDate||'',name:td[3]?.textContent?.trim()||'',role:td[2]?.textContent?.trim()||'',category:reviewType==='missing'?'尚無法計算':reviewType==='exception'?'無缺額':quota,quotaProgress,period,suggestions,canPreplan:reviewType==='deficit'&&tr.dataset?.canPreplan==='true',hours:'—',reviewType,due,status:reviewType==='missing'?'缺資料':reviewType==='deficit'?'未休缺額':'出勤／申報待核對',source:reason,checked:false,disabled:true});
 }
 return {ready,planned,prior,roster:[...roster.values()]};
}
// One employee/work-date per visible row. Native candidates retain their
// exact controller IDs; a reference never becomes a payable report.
function quotaFullyAllocated(progress){
 return !!progress&&['例','休','國'].every(c=>progress[c]&&Number.isFinite(Number(progress[c].remaining))&&progress[c].remaining!=null&&Number(progress[c].remaining)===0);
}
function dailyPendingRows(data){
 const people=new Map(data.roster.map(r=>[String(r.id).trim().toUpperCase(),r]));
 const key=(emp,date)=>String(emp||'').trim().toUpperCase()+'|'+workDateKey(date);
 const dated=new Map(),result=[];
 // Every saved active declaration (including a preplan awaiting attendance)
 // occupies its employee/work-date; cancelled/history-only rows do not.
 const occupiedDates=new Set([...(data.prior||[]).filter(r=>r.id&&r.empId&&r.date&&!/已取消|歷史版本/.test(r.status)),...(data.planned||[]).filter(r=>r.saved===true&&r.empId&&r.date)].map(r=>key(r.empId,r.date)));
 for(const raw of [...data.ready,...data.planned]){
  const row={...raw,date:workDateKey(raw.date)};
  if(!row.empId||!row.date)continue;
  const person=people.get(String(row.empId||'').trim().toUpperCase());
  // Completed quotas leave the actionable list, not the official record archive.
  if(quotaFullyAllocated(row.quotaProgress||person?.quotaProgress)||row.kind==='plan'&&row.saved===true)continue;
  const item={...row,role:person?.role||row.role||'',quota:person?.category||'',quotaProgress:row.quotaProgress||person?.quotaProgress||null,lastReported:person?.lastReported||''};
  // The real dated row takes precedence over the person's preview of it.
  const k=key(row.empId||row.audit||row.name,row.date);
  if(dated.has(k)||occupiedDates.has(k))continue;
  dated.set(k,item);result.push(item);
 }
 for(const person of data.roster.filter(r=>r.reviewType==='deficit'&&!quotaFullyAllocated(r.quotaProgress))){
  const covered=new Set(result.filter(r=>String(r.empId||'').trim().toUpperCase()===String(person.id).trim().toUpperCase()).map(r=>r.date));
  for(const rawHint of person.suggestions||[]){
   const hint={...rawHint,date:workDateKey(rawHint.date)};
   if(!hint.date||covered.has(hint.date))continue;
   const k=key(person.id,hint.date);
   if(dated.has(k)||occupiedDates.has(k))continue;
   const item={kind:'reference',id:person.id,empId:person.id,date:hint.date,name:person.name,role:person.role,
    category:hint.category||String(hint.period||'').match(/^[休例國]/)?.[0]||'',period:suggestionPeriod(hint),
    quota:person.category,quotaProgress:person.quotaProgress||null,lastReported:person.lastReported,hours:'—',status:'待核對',source:hint.note||person.source,
    checked:false,disabled:true,reviewType:'deficit',actualReference:hint.actualReference===true,proposalOnly:hint.proposalOnly===true,eligible:hint.proposalOnly!==true&&(hint.eligible===true||!hint.referenceOnly),eligibilityIssue:hint.issue||'',canPreplan:hint.proposalOnly!==true&&person.canPreplan===true};
   covered.add(hint.date);dated.set(k,item);result.push(item);
  }
  // A dated proposal covers the display slot, not official quota or eligibility.
  // Keep a residual row only for deficits that still have no assigned date.
  const usable=result.filter(r=>norm(r.empId)===norm(person.id)&&
   (r.kind==='plan'&&r.saved!==true&&!/失敗|未確認|讀回|儲存預排中/.test(r.status)||
    r.kind==='ready'&&r.status==='可申報'||
    r.kind==='reference'&&r.eligible===true));
  const assigned=[...usable,...result.filter(r=>norm(r.empId)===norm(person.id)&&r.kind==='reference'&&r.proposalOnly===true)];
  const remainingByCategory=person.quotaProgress?Object.fromEntries(['例','休','國'].map(c=>[
   c,Math.max(0,Number(person.quotaProgress[c]?.remaining||0)-new Set(assigned.filter(r=>r.category===c).map(r=>r.date)).size)
  ])):null;
  const remaining=remainingByCategory?Object.values(remainingByCategory).reduce((a,b)=>a+b,0):Math.max(0,Number(person.due||0)-new Set(assigned.map(r=>r.date)).size);
  if(remaining>0){
   const detail=remainingByCategory?['例','休','國'].filter(c=>remainingByCategory[c]>0).map(c=>c+remainingByCategory[c]+'天').join('／'):'尚缺 '+remaining+' 天';
   result.push({...person,suggestions:[],period:detail+'，尚無其他可用日期',due:remaining,
    category:person.category,canPreplan:usable.length===0&&person.canPreplan,residualOnly:true});
  }
 }
 return result.sort((a,b)=>String(a.date||'9999').localeCompare(String(b.date||'9999'))||
  String(a.name||'').localeCompare(String(b.name||''),'zh-Hant')||String(a.id).localeCompare(String(b.id)));
}
// Selection for inspection is independent of the official submit checkbox.
 // Pending/uncertain rows may be inspected even when cloud rules block filing.
function selectionKey(row){return JSON.stringify([row.kind,row.id,row.date,row.name,row.category,row.period]);}
function selectedDatedReferences(rows,selected,mode,asOf=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date())){
 return rows.filter(r=>r.kind==='reference'&&r.eligible===true&&reviewSelected(selected,r)&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&
  (mode==='formal'?r.date<=asOf:r.date>=asOf&&!r.actualReference));
}
function selectedPlanPeople(rows,selected){
 return [...new Map(rows.filter(r=>r.canPreplan&&['roster','reference'].includes(r.kind)&&reviewSelected(selected,r)).map(r=>[norm(r.empId||r.id),r.empId||r.id])).values()];
}
function personActionRows(data,person){
 const key=String(person?.id||'').trim().toUpperCase();
 if(!key||person?.kind!=='roster'||person.reviewType!=='deficit')return [];
 return [...data.ready,...data.planned].filter(row=>String(row.empId||'').trim().toUpperCase()===key&&selectionMode(row)==='native');
}
function selectionMode(row){
 if(!row)return 'none';
 if(row.kind==='roster'||row.kind==='reference')return 'review';
 if(row.kind==='existing')return row.status==='已核對出勤'?'none':'review';
 if(row.kind==='plan')return /儲存預排中|待雲端讀回|雲端已接收/.test(row.status)?'none':row.disabled?'review':'native';
 if(row.kind==='ready')return !row.disabled&&/可申報/.test(row.status)&&
   !/缺|不足|無法|失敗|錯誤/.test(row.status)?'native':'review';
 return 'none';
}
function markForReview(selected,row,checked){
 if(selectionMode(row)!=='review')return false;
 const key=selectionKey(row);
 if(checked)selected.add(key);else selected.delete(key);
 return true;
}
function reviewSelected(selected,row){return selectionMode(row)==='review'&&selected.has(selectionKey(row));}
function mount(el){
 if(!el||el.id!=='p79MonthlyRest'||$(el,'#mrUxRoot'))return;
 const body=$(el,'.body'),originalMonth=$(el,'#mrMonth'),originalDept=$(el,'#mrDept'),originalJob=$(el,'#mrJob');
 if(!body||!originalMonth||!originalDept||!originalJob)return;
 const style=document.createElement('style');style.id='mrUxStyle';
 style.textContent=`
 /* This modal is centered in the viewport, never the sidebar-offset workspace. */
 #p79MonthlyRest[open]{position:fixed!important;inset:0!important;margin:auto!important;transform:none!important;box-sizing:border-box!important;width:min(1640px,calc(100vw - 32px))!important;max-width:calc(100vw - 32px)!important;height:auto!important;min-height:min(540px,calc(100dvh - 32px))!important;max-height:calc(100dvh - 32px)!important;padding:0!important;border-radius:18px!important;overflow:hidden!important;background:#f8fbff!important;color:#172b4d!important;display:flex!important;flex-direction:column!important}
 #p79MonthlyRest::backdrop{background:#10244470;backdrop-filter:blur(3px)}
 #p79MonthlyRest>header{flex:0 0 auto}
 #p79MonthlyRest>.body{flex:1 1 auto!important;min-height:0!important;max-height:none!important;padding:0!important;overflow:auto!important;overscroll-behavior:contain;display:block!important;background:#f8fbff}
 #p79MonthlyRest>.body>:not(#mrUxRoot){display:none!important}
 #p79MonthlyRest>header{padding:10px 16px!important;background:#fff!important;min-height:54px;display:grid!important;grid-template-columns:1fr minmax(0,auto) 1fr;gap:2px 12px!important;text-align:center} #p79MonthlyRest>header [data-close]{grid-column:3;grid-row:1;align-self:center;justify-self:end}
 #p79MonthlyRest>header>b{grid-column:2;grid-row:1;font-size:21px;color:#122b54;text-align:center;justify-self:center}
 #p79MonthlyRest>header [data-close]{background:#e4edf8!important;color:#315072!important;font-weight:700}
 #p79MonthlyRest>footer:not(#mrUxFooter){display:none!important}
 #p79MonthlyRest #mrUxRoot{display:flex;flex-direction:column;gap:10px;padding:12px 14px;min-width:0;font-family:"Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif}
 #p79MonthlyRest #mrUxRoot *{box-sizing:border-box}
 #p79MonthlyRest #mrUxSubtitle{display:none}
 #p79MonthlyRest .mr-ux-banner{border-radius:10px;background:#e7f1ff;color:#214a80;padding:7px 10px;font-size:13px;font-weight:650;display:flex;align-items:center;gap:8px;min-height:42px}
 #p79MonthlyRest #mrUxFrom{font-size:12px;font-weight:700;flex:0 1 auto;max-width:43%;line-height:1.4;overflow-wrap:anywhere;border-left:1px solid #bed5ef;padding-left:10px}
 #p79MonthlyRest #mrUxReload{min-height:34px;min-width:36px;flex:none;padding:6px 9px}
 #p79MonthlyRest .mr-ux-banner .mr-ux-info{display:inline-grid;place-items:center;width:25px;height:25px;flex:none;border-radius:50%;background:#4b9afb;color:white;font-weight:900}
 #p79MonthlyRest #mrUxProgress{flex:1;min-width:0;white-space:normal;overflow-wrap:anywhere}
 #p79MonthlyRest .mr-ux-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
 #p79MonthlyRest .mr-ux-stat{display:flex;align-items:center;gap:10px;border:1px solid #c7ddf8;border-radius:12px;padding:9px 13px;background:linear-gradient(145deg,#fff,#eff6ff);min-height:72px}
 #p79MonthlyRest .mr-ux-stat:nth-child(2){background:linear-gradient(145deg,#fff,#ecfbf4);border-color:#bbdfcf}
 #p79MonthlyRest .mr-ux-stat:nth-child(3){background:linear-gradient(145deg,#fff,#fff9ed);border-color:#e6dfc7}
 #p79MonthlyRest .mr-ux-stat:nth-child(4){background:linear-gradient(145deg,#fff,#f3f0ff);border-color:#d7d0f5}
 #p79MonthlyRest .mr-ux-symbol{display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:10px;background:#e4f1ff;font-size:22px;color:#1468d9}
 #p79MonthlyRest .mr-ux-stat:nth-child(2) .mr-ux-symbol{background:#e4f8ec;color:#047857}
 #p79MonthlyRest .mr-ux-stat:nth-child(3) .mr-ux-symbol{background:#fff2d8;color:#b96900}
 #p79MonthlyRest .mr-ux-stat:nth-child(4) .mr-ux-symbol{background:#ebeaff;color:#5447c7}
 #p79MonthlyRest .mr-ux-stat span:not(.mr-ux-symbol){display:block;color:#253f66;font-size:14px;font-weight:800}
 #p79MonthlyRest .mr-ux-stat strong{display:block;color:#1554a4;font-size:28px;line-height:1.25}
 #p79MonthlyRest .mr-ux-tools{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;background:white;border:1px solid #dce7f6;border-radius:12px;padding:9px 10px;box-shadow:0 2px 8px #174f850a}
 #p79MonthlyRest .mr-ux-tools>label{flex:0 0 auto;display:flex;flex-direction:row;align-items:center;gap:4px;font-weight:700;font-size:12px;white-space:nowrap;min-width:0}
 #p79MonthlyRest .mr-ux-tools input,#p79MonthlyRest .mr-ux-tools select{height:36px;min-width:0;max-width:100%;border:1px solid #cbd9eb;border-radius:7px;padding:5px 7px;color:#1f3557;background:#fff;font-size:13px}
 #p79MonthlyRest #mrUxMonth{width:116px}
 #p79MonthlyRest #mrUxCutoff{width:122px}
 #p79MonthlyRest #mrUxDept,#p79MonthlyRest #mrUxJob{width:clamp(88px,6.5vw,108px)}
 #p79MonthlyRest #mrUxState{width:clamp(90px,6.2vw,100px)}
 #p79MonthlyRest #mrUxName{width:clamp(96px,6.8vw,120px)}
 #p79MonthlyRest #mrUxCutoff{cursor:pointer;position:relative;color-scheme:light}
 #p79MonthlyRest #mrUxCutoff:disabled{cursor:not-allowed}
 #p79MonthlyRest #mrUxCutoff::-webkit-calendar-picker-indicator{display:block!important;visibility:visible!important;opacity:1!important;cursor:pointer}
 #p79MonthlyRest .mr-ux-tools .mr-ux-spacer{flex:1 1 8px;min-width:6px}
 #p79MonthlyRest .mr-ux-actions{display:flex;align-items:center;gap:6px;flex:0 0 auto;padding-left:8px;border-left:1px solid #dce7f6}
 #p79MonthlyRest :is(button,input,select,summary):focus-visible{outline:2px solid #2563eb;outline-offset:2px}
 #p79MonthlyRest .mr-ux-tools button:disabled{cursor:not-allowed;opacity:.5}
 #p79MonthlyRest .mr-ux-primary{background:linear-gradient(#2581ff,#055de5)!important;color:#fff!important;box-shadow:0 4px 8px #125de324;font-weight:800}
 #p79MonthlyRest .mr-ux-outline{background:#f8fbff!important;border:1px solid #bed1e9!important;color:#245077!important;font-weight:750}
 #p79MonthlyRest .mr-ux-tools button{min-height:36px;white-space:nowrap;padding:6px 9px;font-size:12px;flex:none}
 #p79MonthlyRest .mr-ux-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:13px;min-height:0;align-items:start}
 #p79MonthlyRest .mr-ux-card{min-width:0;background:white;border:1px solid #dce7f6;border-radius:16px;padding:14px;box-shadow:0 3px 11px #174f850d}
 #p79MonthlyRest .mr-ux-tabs{display:flex;justify-content:safe center;overflow-x:auto;border-bottom:1px solid #d9e6f6;gap:12px;padding:0 4px 5px}
 #p79MonthlyRest .mr-ux-tabs button{background:none!important;border:0!important;padding:6px 10px!important;font-size:15px!important;font-weight:800!important;color:#637894!important}
 #p79MonthlyRest .mr-ux-tabs button[aria-selected="true"]{color:#0864dc!important;border-bottom:3px solid #0d7cf7!important;border-radius:0!important}
 #p79MonthlyRest .mr-ux-table-scroll{overflow-x:auto;overflow-y:visible;max-height:none;min-height:0}
 #p79MonthlyRest .mr-ux-table{width:100%;border-collapse:collapse;white-space:nowrap;min-width:850px;font-size:13px}
 #p79MonthlyRest .mr-ux-table th{background:#e9f3ff;padding:8px 7px;color:#344d71;font-size:13px;text-align:center!important;vertical-align:middle}
 #p79MonthlyRest .mr-ux-table td{padding:9px 7px;border-bottom:1px solid #e2eaf5;vertical-align:middle;text-align:center!important}
 #p79MonthlyRest .mr-ux-table tbody tr:nth-child(even){background:#f7faff}
 #p79MonthlyRest .mr-ux-table tbody tr:has(input[type=checkbox]:checked){background:#eaf3ff}
 @media(hover:hover){#p79MonthlyRest .mr-ux-table tbody tr:hover{background:#f0f6ff}}
 #p79MonthlyRest .mr-ux-table td:first-child,#p79MonthlyRest .mr-ux-table th:first-child{width:36px}
 #p79MonthlyRest .mr-ux-table input[type=checkbox]{width:18px!important;height:18px!important;min-height:18px!important;margin:0 auto;vertical-align:middle}
 #p79MonthlyRest .mr-ux-pill{display:inline-flex;align-items:center;border-radius:99px;padding:5px 10px;font-size:12px;font-weight:800}
 #p79MonthlyRest .mr-ux-pill.ready{background:#daf6e4;color:#056b3d}
 #p79MonthlyRest .mr-ux-pill.review{background:#fff0ce;color:#b66b00}
 #p79MonthlyRest .mr-ux-pill.missing{background:#fee5e5;color:#bf3030}
 #p79MonthlyRest .mr-ux-pill.done{background:#e4ecff;color:#315eaf}
 #p79MonthlyRest .mr-ux-kind{border-radius:8px;background:#e2f0ff;color:#1357a8;padding:5px 9px;font-weight:800}
 #p79MonthlyRest .mr-ux-table button{padding:4px 5px!important;color:#2e588e!important;background:transparent!important;font-size:12px!important;font-weight:800}
 #p79MonthlyRest .mr-ux-table button:disabled{opacity:.35}
 #p79MonthlyRest #mrUxReviewSummary{max-height:200px;overflow:auto;grid-column:1/-1}
 #p79MonthlyRest .mr-ux-reason-popup-title{font-size:14px;font-weight:800;color:#123359;margin:4px 3px 6px}
 #p79MonthlyRest .mr-ux-reason-help{position:relative;flex:0 0 auto;margin-left:0}
 #p79MonthlyRest .mr-ux-reason-help>summary{display:grid;place-items:center;list-style:none;width:26px;height:26px;box-sizing:border-box;cursor:help;font-size:17px;font-weight:700;line-height:1;color:#315986;background:#eaf3ff;border:1px solid #dce7f6;border-radius:50%;padding:0}
 #p79MonthlyRest .mr-ux-reason-help>summary::-webkit-details-marker{display:none}
 #p79MonthlyRest .mr-ux-reason-help>summary::marker{content:''}
 #p79MonthlyRest .mr-ux-reason-help>summary:focus-visible{outline:2px solid #315986;outline-offset:2px}
 #p79MonthlyRest .mr-ux-reason-popup{position:absolute;z-index:30;right:0;top:100%;width:min(286px,calc(100vw - 76px));max-height:45vh;overflow:auto;box-sizing:border-box;padding:8px;background:white;border:1px solid #dce7f6;border-radius:12px;box-shadow:0 8px 24px #174f8533}
 #p79MonthlyRest .mr-ux-reason-popup .mr-ux-reason{margin:4px 0;padding:8px}
 @media(hover:none){#p79MonthlyRest .mr-ux-reason-help>summary{cursor:pointer;width:30px;height:30px}}
 #p79MonthlyRest .mr-ux-reason{padding:12px;border-radius:11px;background:#eaf3ff;margin:8px 0;line-height:1.55}
 #p79MonthlyRest .mr-ux-reason b{display:block;font-size:13px;color:#183b6c}
 #p79MonthlyRest .mr-ux-reason small{display:block;font-size:11px;color:#526e91}
 #p79MonthlyRest #mrUxFooter{position:static!important;flex:0 0 auto!important;z-index:auto;border-radius:0;background:#e0edfe!important;padding:8px 12px!important;display:flex!important;gap:8px;align-items:center;flex-wrap:nowrap;border-top:1px solid #c7ddf8}
 #p79MonthlyRest #mrUxSelected{flex:0 0 auto;white-space:nowrap}
 #p79MonthlyRest #mrUxFooter button{min-height:42px;min-width:118px;font-size:15px;font-weight:800;flex:0 0 auto;white-space:nowrap}
 #p79MonthlyRest #mrUxFooter button:disabled{opacity:.45;cursor:not-allowed}
 #p79MonthlyRest #mrUxHint{color:#334155;font-size:12px;white-space:nowrap;min-width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis}
 #p79MonthlyRest #mrUxProgress{max-height:100px;overflow:auto;overscroll-behavior:contain}
 #p79MonthlyRest .mr-ux-status{display:flex;justify-content:center;align-items:center;gap:6px;white-space:nowrap}
 #p79MonthlyRest .mr-ux-eligibility{display:inline-block;white-space:nowrap;max-width:18em;overflow:hidden;text-overflow:ellipsis;font-size:12px;line-height:1.4;color:#92400e;text-align:center;margin:0}

 @media(max-width:1320px){#p79MonthlyRest .mr-ux-tools{flex-wrap:wrap}#p79MonthlyRest .mr-ux-actions{margin-left:auto}}
 @media(max-width:750px){#p79MonthlyRest[open]{width:calc(100vw - 16px)!important;max-width:calc(100vw - 16px)!important;max-height:calc(100dvh - 16px)!important;min-height:min(500px,calc(100dvh - 16px))!important}
 #p79MonthlyRest #mrUxRoot{padding:8px;gap:8px}#p79MonthlyRest .mr-ux-banner{flex-wrap:wrap}#p79MonthlyRest #mrUxFrom{max-width:none;flex:1 1 100%;order:3;border-left:0;padding:0 0 0 33px}#p79MonthlyRest .mr-ux-stats{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}#p79MonthlyRest .mr-ux-stat{padding:8px;min-height:62px}#p79MonthlyRest .mr-ux-stat strong{font-size:21px}#p79MonthlyRest .mr-ux-grid{grid-template-columns:1fr}#p79MonthlyRest .mr-ux-tools>label{flex:1 1 43%}#p79MonthlyRest .mr-ux-tools input,#p79MonthlyRest .mr-ux-tools select{flex:1;min-width:0;width:0}#p79MonthlyRest .mr-ux-tools .mr-ux-spacer{display:none}
 #p79MonthlyRest .mr-ux-actions{flex:1 1 100%;flex-wrap:wrap;justify-content:flex-start;border-left:0;border-top:1px solid #dce7f6;padding:7px 0 0;margin:2px 0 0}
 #p79MonthlyRest #mrUxFooter{flex-wrap:wrap}#p79MonthlyRest #mrUxHint{white-space:normal;overflow:visible;flex:1 1 140px}#p79MonthlyRest #mrUxSelected{white-space:normal;flex:1 1 100%}}
 `;
 el.appendChild(style);
 const subtitle=document.createElement('div');subtitle.id='mrUxSubtitle';subtitle.textContent='自動編排、快速核對、正式申報一頁完成';
 const header=$(el,'header');if(header){$(header,'b')?.after(subtitle);}
 const shell=document.createElement('section');shell.id='mrUxRoot';
 shell.innerHTML=`
 <div class="mr-ux-banner"><span class="mr-ux-info">i</span><span id="mrUxProgress">正在核對正式班表、出勤及申報資料…</span><span id="mrUxFrom" aria-live="polite"></span><button type="button" id="mrUxReload" class="mr-ux-outline" title="重新讀取雲端資料">↻</button></div>
 <div class="mr-ux-stats">
 <div class="mr-ux-stat"><span class="mr-ux-symbol">⌛</span><div><span>待處理日期</span><strong id="mrUxPending">—</strong></div></div>
 <div class="mr-ux-stat"><span class="mr-ux-symbol">✓</span><div><span>可正式申報</span><strong id="mrUxReady">—</strong></div></div>
 <div class="mr-ux-stat"><span class="mr-ux-symbol">⚲</span><div><span>未休缺額人員</span><strong id="mrUxReview">—</strong></div></div>
 <div class="mr-ux-stat"><span class="mr-ux-symbol">✓</span><div><span>已完成</span><strong id="mrUxDone">—</strong></div></div>
 </div>
 <div class="mr-ux-tools">
 <label>月份 <input type="month" id="mrUxMonth"></label>
 <label>已申報截止日 <input type="date" id="mrUxCutoff" aria-label="選擇已申報截止日" title="點擊日期欄位開啟日曆，留空核對整月"></label>
 <label>部門 <select id="mrUxDept"></select></label>
 <label>職稱 <select id="mrUxJob"><option value="">全部職稱</option></select></label>
 <label>姓名 <input type="search" id="mrUxName" placeholder="搜尋姓名" autocomplete="off"></label>
 <label>狀態 <select id="mrUxState"><option value="">全部狀態</option><option value="ready">可申報</option><option value="review">待核對</option><option value="missing">缺資料</option><option value="plan">預排建議</option></select></label>
 <span class="mr-ux-spacer" aria-hidden="true"></span>
 <div class="mr-ux-actions" role="group" aria-label="預排與核對操作">
 <button type="button" id="mrUxAuto" class="mr-ux-primary">✦ 自動配對日期</button>
 <button type="button" id="mrUxBatch" class="mr-ux-outline">☑ 批次核對</button>
 <button type="button" id="mrUxExport" class="mr-ux-outline">⇧ 匯出</button>
 <button type="button" id="mrUxRepair" class="mr-ux-outline" title="掃描本月份全部授權人員，確認後取消選舉日／颱風日錯誤未休假預排">↻ 異常預排修正</button>
 <details class="mr-ux-reason-help" id="mrUxReasonHelp"><summary aria-label="待核對原因說明，滑鼠移入查看或點擊展開">ⓘ</summary>
 <div class="mr-ux-reason-popup">
 <div class="mr-ux-reason-popup-title">待核對原因</div>
 <div id="mrUxReviewSummary" role="status" aria-live="polite" style="font-size:12px;color:#476587;line-height:1.55;margin:8px 2px">勾選待核對資料後，可在這裡檢視所選項目；不會直接申報。</div>
 <div class="mr-ux-reason"><b>▤ 時段衝突</b><small>建議時段與既有排班／打卡不一致時需重新核對。</small></div>
 <div class="mr-ux-reason"><b>▧ 缺少必要資料</b><small>班表、出勤或人員資料缺漏時不允許直接申報。</small></div>
 <div class="mr-ux-reason"><b>♙ 人員異動</b><small>到職、離職、職稱或權限變更時依正式資料重新確認。</small></div>
 </div></details>
 </div>
 </div>
 <div class="mr-ux-grid">
 <section class="mr-ux-card"><div class="mr-ux-tabs">
 <button type="button" id="mrUxTabPending" aria-selected="true">▤ 待處理名單 <span id="mrUxPendingTab"></span></button>
 <button type="button" id="mrUxTabAudit" aria-selected="false">已預排／待核對 <span id="mrUxAuditTab"></span></button>
 <button type="button" id="mrUxTabDone" aria-selected="false">✓ 已完成 <span id="mrUxDoneTab"></span></button>
 </div>
 <div class="mr-ux-table-scroll"><table class="mr-ux-table"><thead><tr>
 <th><input type="checkbox" id="mrUxAll" aria-label="全選目前可處理項目"></th>
 <th>日期</th><th>姓名</th><th>休假類型／額度</th><th>建議日期／時段</th><th>工時</th><th>狀態</th><th>操作</th>
 </tr></thead><tbody id="mrUxRows"></tbody></table></div>
 <p id="mrUxListHint" style="font-size:11px;color:#617e9f;margin:9px 3px 0">所有數字均取自當月正式來源，尚未核實的預排不等於已申報。</p>
 </section>
</div>
 <footer id="mrUxFooter"><span id="mrUxSelected">已勾選 0 筆</span>
 <span id="mrUxHint" role="status" aria-live="polite"></span><button type="button" id="mrUxSavePlan" class="mr-ux-outline" disabled>▣ 儲存預排</button>
 <button type="button" id="mrUxSubmit" class="mr-ux-primary" disabled>➤ 正式申報</button></footer>`;
 body.prepend(shell);
 const actionFooter=$(shell,'#mrUxFooter');
 if(actionFooter)el.appendChild(actionFooter);
 const q=sel=>$(shell,sel)||$(actionFooter||el,sel);
 // Mouse hover is temporary; native details retains touch and keyboard access.
 const reasonHelp=q('#mrUxReasonHelp');
 reasonHelp?.addEventListener?.('pointerenter',event=>{if(event.pointerType==='mouse')reasonHelp.open=true;});
 reasonHelp?.addEventListener?.('pointerleave',event=>{if(event.pointerType==='mouse')reasonHelp.open=false;});
 reasonHelp?.querySelector?.('summary')?.addEventListener?.('click',event=>{if(event.pointerType==='mouse'&&reasonHelp.open)event.preventDefault();});
 reasonHelp?.addEventListener?.('keydown',event=>{if(event.key==='Escape'&&reasonHelp.open){event.preventDefault();event.stopPropagation();reasonHelp.open=false;}});
 const state={tab:'pending',name:'',status:'',hint:'',snapshot:null,rendering:false,disposed:false,reviewSelected:new Set(),submitting:false};
 function rows(){
  const data=sourceRows(el);
  const pendingReports=data.prior.filter(r=>r.status!=='已核對出勤'&&!/已取消|歷史版本/.test(r.status));
  const verified=data.prior.filter(r=>r.status==='已核對出勤'&&!/已取消|歷史版本/.test(r.status));
  const deficits=data.roster.filter(r=>r.reviewType==='deficit'&&!quotaFullyAllocated(r.quotaProgress));
  const exceptions=data.roster.filter(r=>r.reviewType!=='deficit');
  const daily=dailyPendingRows(data);
  // Show remaining deficits in pending even if no eligible date was found.
  const pending=daily;
  const savedPlanRows=data.planned.filter(r=>r.saved&&!pendingReports.some(p=>norm(p.empId)===norm(r.empId)&&p.date===r.date)).map(r=>({...r,kind:'existing',status:'預排已儲存（待出勤）'}));
  const audit=[...pendingReports,...savedPlanRows,...exceptions.filter(r=>!quotaFullyAllocated(r.quotaProgress))];
  return {data,pending,audit,verified,deficits,exceptions};
 }
 function kind(row){
  if(row.kind==='roster')return row.status==='缺資料'?'missing':'review';
  if(row.kind==='existing')return row.status==='已核對出勤'?'done':'review';
  if(row.kind==='plan')return 'plan';
  if(/缺|不足|無法|失敗|錯誤/.test(row.status))return 'missing';
  if(!row.disabled&&/可申報/.test(row.status))return 'ready';
  return 'review';
 }
 function label(row){if(row.kind==='plan'&&/儲存預排中|待雲端讀回|雲端已接收|讀回未確認|預排未確認|失敗/.test(row.status))return row.status;if(row.kind==='roster')return compactRosterStatus(row);if(row.kind==='existing'&&/^(預排|請假重疊)/.test(row.status))return row.status;const type=kind(row);return {ready:'可申報',review:'待核對',missing:'缺資料',plan:'預排建議',done:'已完成'}[type];}
 function currentView(){const data=rows();let shown=state.tab==='done'?data.verified:state.tab==='audit'?data.audit:data.pending;
  if(state.name)shown=shown.filter(r=>norm(r.name).includes(norm(state.name)));
  if(state.status&&state.tab!=='done')shown=shown.filter(r=>kind(r)===state.status);
  return {...data,shown};
 }
 function render(){
  if(state.disposed||state.rendering)return;state.rendering=true;
  try{
   const locked=el.dataset.preplanLocked==='true';
   for(const control of el.querySelectorAll('[data-preplan-ui-disabled]')){control.disabled=control.dataset.preplanUiDisabled==='true';delete control.dataset.preplanUiDisabled;}
   const originalState=text(el,'#mrStatus');
   const month=originalMonth.value;
   if(q('#mrUxMonth').value!==month)q('#mrUxMonth').value=month;
   const nativeCutoff=$(el,'#mrCutoff'),cutoff=q('#mrUxCutoff');
   if(nativeCutoff){cutoff.min=nativeCutoff.min;cutoff.max=nativeCutoff.max;cutoff.disabled=nativeCutoff.disabled;
    if(cutoff.value!==nativeCutoff.value)cutoff.value=nativeCutoff.value;}
   const from=global.P79MonthlyRest?.forwardReportStart(month,cutoff.value)||month+'-01';
   const cutoffSync=nativeCutoff?.dataset.cloudSync;
   const futureCutoff=!!cutoff.value&&from===month+'-01';
   const cutoffLabel=futureCutoff?'未來截止日已選定｜仍核對整月、今天至月底預排':cutoff.value?(from.startsWith(month+'-')?'從 '+from.slice(5)+' 起申報':'本月已無後續日期'):'核對整月（未設定截止日）';
   q('#mrUxFrom').textContent=cutoffLabel+(cutoffSync==='cloud'?'｜已讀取雲端':cutoffSync==='local'?'｜僅本機，GAS 尚未更新':cutoffSync==='loading'?'｜雲端核對中':cutoffSync==='error'?'｜雲端核對失敗':'');
   cutoff.style.backgroundColor=cutoff.value?'#fef3c7':'';
   cutoff.style.color=cutoff.value?'#92400e':'';
   cutoff.style.borderColor=cutoff.value?'#d97706':'';
   cutoff.title='點擊開啟日曆並選擇截止日；不代表截止日前每一天均已正式申報';
   q('#mrUxFrom').style.color=cutoff.value?'#1d4ed8':'#64748b';
   const sourceOptions=originalDept.innerHTML;
   if(q('#mrUxDept').innerHTML!==sourceOptions)q('#mrUxDept').innerHTML=sourceOptions;
   if(q('#mrUxDept').value!==originalDept.value)q('#mrUxDept').value=originalDept.value;
   if(q('#mrUxJob').innerHTML!==originalJob.innerHTML)q('#mrUxJob').innerHTML=originalJob.innerHTML;
   if(q('#mrUxJob').value!==originalJob.value)q('#mrUxJob').value=originalJob.value;
   q('#mrUxDept').disabled=originalDept.disabled;
   q('#mrUxJob').disabled=originalJob.disabled;
   const view=currentView(),{data,pending,audit,verified,shown,deficits,exceptions}=view;
   // Discard local inspection picks for rows no longer in the live source.
   const reviewKeys=new Set([...pending,...audit].filter(r=>selectionMode(r)==='review').map(selectionKey));
   for(const key of state.reviewSelected)if(!reviewKeys.has(key))state.reviewSelected.delete(key);
   const isPicked=r=>selectionMode(r)==='review'?reviewSelected(state.reviewSelected,r):!!r.checked;
   const selectedPending=(state.tab==='done'?[]:state.tab==='audit'?audit:pending).filter(isPicked);
   const selectedReview=selectedPending.filter(r=>selectionMode(r)==='review');
   const selectedQuota=selectedQuotaByPerson([...pending,...audit],state.reviewSelected);
   const formalCount=pending.filter(r=>r.kind==='ready'&&r.checked&&!r.disabled).length;
   const planCount=pending.filter(r=>r.kind==='plan'&&r.checked&&!r.disabled).length;
   const needs=deficits.length;
   const ready=pending.filter(r=>kind(r)==='ready').length;
   const sourceLoaded=!!text(el,'#mrAuditSummary');
   if(sourceLoaded&&state.hint.startsWith('正式資料仍未讀取完成'))state.hint='';
   const pendingTotal=pending.filter(r=>r.kind!=='roster').length;
   q('#mrUxPending').textContent=sourceLoaded?pendingTotal+' 筆':'—';
   q('#mrUxReady').textContent=sourceLoaded?ready+' 筆':'—';
   q('#mrUxReview').textContent=sourceLoaded?needs+' 人':'—';
   q('#mrUxDone').textContent=sourceLoaded?verified.length+' 筆':'—';
   q('#mrUxPendingTab').textContent=sourceLoaded?'('+pendingTotal+' 筆／'+needs+' 人)':'';
   q('#mrUxAuditTab').textContent=sourceLoaded?'('+audit.filter(r=>r.kind!=='roster').length+' 筆／'+new Set(audit.filter(r=>r.kind==='roster').map(r=>r.id)).size+' 人)':'';
   q('#mrUxDoneTab').textContent=sourceLoaded?'('+verified.length+')':'';
   const info=originalState.replace(/\s+/g,' ').trim();
   const sourceFailed=!sourceLoaded&&/讀取失敗|核對失敗|錯誤|無法取得|無法載入/.test(info);
   q('#mrUxProgress').textContent=sourceFailed?'資料讀取失敗｜'+(info||'請按右側重新讀取'):submissionMessage(info,state.hint,state.submitting);
   q('#mrUxProgress').setAttribute('role',sourceFailed?'alert':'status');
   q('#mrUxReload').title=sourceFailed?'重新讀取正式班表與考勤':'重新讀取雲端資料';
   q('#mrUxTabPending').setAttribute('aria-selected',String(state.tab==='pending'));
   q('#mrUxTabAudit').setAttribute('aria-selected',String(state.tab==='audit'));
   q('#mrUxTabDone').setAttribute('aria-selected',String(state.tab==='done'));
   const eligible=state.tab!=='done'?shown.filter(r=>selectionMode(r)!=='none'):[];
   q('#mrUxAll').disabled=eligible.length===0;
   q('#mrUxAll').checked=eligible.length>0&&eligible.every(isPicked);
   q('#mrUxAll').indeterminate=eligible.some(isPicked)&&!q('#mrUxAll').checked;
   const countLabel=list=>{const people=list.filter(r=>r.kind==='roster').length;return (list.length-people)+' 筆'+(people?'／'+people+' 人':'');};
   const proposalCount=selectedPending.filter(r=>r.kind==='reference'&&r.proposalOnly===true).length;
   q('#mrUxSelected').textContent='已配對 '+formalCount+' 筆可申報｜預排 '+planCount+' 筆'+(proposalCount?'｜待確認試算 '+proposalCount+' 筆':'');
   q('#mrUxReviewSummary').innerHTML=selectedPending.length?
     '<b>已選取 '+countLabel(selectedPending)+' 供核對（其中 '+countLabel(selectedReview)+' 僅供檢視）</b>'+
     selectedPending.slice(0,8).map(r=>'<div style="border-top:1px solid #dbe8f9;margin-top:7px;padding-top:7px">'+
       esc(r.date||'本月')+'｜'+esc(r.name)+'｜'+esc(label(r))+
       '<small style="display:block;color:#657b95">'+esc(r.kind==='roster'?r.period:r.status||'待核對')+'</small></div>').join('')+
     (selectedPending.length>8?'<small>另有 '+(selectedPending.length-8)+' 項已勾選</small>':''):
     '勾選待核對資料後，可在這裡檢視所選項目；不會直接申報。';
   const nativeSave=$(el,'#mrSave'),nativePlan=$(el,'#mrSavePlans');
   // A reference remains a reference. Open the existing guarded editor with
   // every selected eligible employee, including a multi-person selection.
   const manualPlanPeople=selectedPlanPeople((state.tab==='audit'?audit:pending).filter(r=>r.kind==='roster'&&!r.date),state.reviewSelected);
   const datedPlans=state.tab==='pending'?selectedDatedReferences(pending,state.reviewSelected,'plan'):[];
   const datedFormal=state.tab==='pending'?selectedDatedReferences(pending,state.reviewSelected,'formal'):[];
   const canOpenPlan=state.tab!=='done'&&!originalMonth.disabled&&manualPlanPeople.length>0;
   const hasNativePlans=state.tab==='pending'&&planCount>0&&!nativePlan?.disabled;
   const canBatchPlan=!originalMonth.disabled&&datedPlans.length>0;
   const canBatchFormal=!originalMonth.disabled&&datedFormal.length>0;
   q('#mrUxSavePlan').disabled=!hasNativePlans&&!canBatchPlan&&!canOpenPlan;
   q('#mrUxSavePlan').textContent=canBatchPlan?'▣ 批次預排核對（'+(planCount+datedPlans.length)+' 筆）':hasNativePlans?'▣ 儲存預排（'+planCount+' 筆）':canOpenPlan?'▣ 設定預排（'+manualPlanPeople.length+' 人）':'▣ 儲存預排（0 筆）';
   q('#mrUxSavePlan').title='符合資格的日期直接儲存雲端預排並扣抵正式額度；實際出勤核實後才申報加班。';
   q('#mrUxSubmit').disabled=!canBatchFormal&&(!formalCount||!!nativeSave?.disabled||!/申報/.test(nativeSave?.textContent||''));
   q('#mrUxSubmit').textContent=canBatchFormal?'➤ 批次申報核對（'+(formalCount+datedFormal.length)+' 筆）':'➤ 正式申報（'+formalCount+' 筆）';
   if(state.tab!=='pending')q('#mrUxSubmit').disabled=true;
   if(state.tab==='done')q('#mrUxSavePlan').disabled=true;
   q('#mrUxHint').textContent=state.submitting?(originalMonth.disabled?(info||'正在核對雲端資料…'):/未寫入資料|無符合|查無/.test(info)?'未寫入；詳細原因請看各筆狀態及上方核對結果。':'核對結果請看上方訊息。'):canBatchFormal||canBatchPlan?'優先原日期；不符時自動搜尋同人員同假別的合格日期及時段':canOpenPlan&&!hasNativePlans?'無日期項目可手動設定預排':state.tab==='audit'?'異常核對不代表尚有休假缺額':state.tab==='done'?'已完成項目唯讀，不會重複申報':proposalCount?'已勾選日期先試算額度；假別待確認，尚未儲存或申報':planCount?'預排不等於正式申報':'正式申報需核實完整出勤';
   const latestDates=latestConfirmedDates(data.prior);
   q('#mrUxRows').innerHTML=shown.map(r=>{
    const quota=state.tab==='done'?r.quotaProgress:quotaSelectionPreview(r.quotaProgress,selectedQuota.get(norm(r.empId||r.id)));
    const type=kind(r),status=r.proposalOnly===true?'預排待核':r.kind==='reference'&&!r.eligible?'僅參考':label(r),selectable=state.tab!=='done'&&selectionMode(r)!=='none';
    const id=esc(r.id),kindKey=esc(r.kind),key=esc(selectionKey(r));
    const reason=r.eligibilityIssue||r.source||'尚未符合預排資格';
    const operations=r.kind==='roster'&&r.canPreplan&&!originalMonth.disabled?
     '<button type="button" data-action="preplan" data-key="'+key+'">設定預排</button><button type="button" data-action="view" data-key="'+key+'">◎ 檢視</button>':r.kind==='ready'?
     '<button type="button" data-action="edit" data-kind="ready" data-id="'+id+'" data-key="'+key+'">✎ 編輯</button><button type="button" data-action="view" data-kind="ready" data-id="'+id+'" data-key="'+key+'">◎ 檢視</button>':
     '<button type="button" data-action="view" data-kind="'+kindKey+'" data-id="'+id+'" data-key="'+key+'">◎ 檢視</button>';
    return '<tr><td><input type="checkbox" data-action="pick" data-kind="'+kindKey+'" data-id="'+id+'" data-key="'+key+'" '+(isPicked(r)?'checked ':'')+(selectable?'':'disabled ')+
      'aria-label="勾選 '+esc(r.name)+' '+esc(r.date)+'"></td><td>'+filingDateMarkup(r,futureCutoff?'':cutoff.value,latestDates.get(norm(r.empId||r.id))||'')+'</td><td>'+esc(r.name)+(r.role?'<small style="display:block;color:#64748b">'+esc(r.role)+(r.kind==='roster'?'｜'+(r.reviewType==='deficit'?'未休缺額':'異常核對'):'')+'</small>':'')+'</td>'+
      '<td><span class="mr-ux-kind">'+esc(r.category)+'</span>'+quotaDisplayMarkup(quota,state.tab!=='done')+'</td><td>'+(r.suggestions?.length?r.suggestions.map(x=>'<div style="margin:3px 0"><b>'+esc((r.suggestions.length>1?x.date.slice(5)+'　':'')+suggestionPeriod(x))+'</b>'+'<small style="margin-left:6px;color:#64748b">'+esc(suggestionStatus(x))+'</small>'+'</div>').join(''):esc(periodLabel(r.period)))+'</td><td>'+esc(r.hours)+'</td>'+
      '<td><div class="mr-ux-status"><span class="mr-ux-pill '+(type==='plan'?'review':type)+'">'+esc(status)+'</span>'+(r.kind==='reference'&&!r.eligible||r.residualOnly?'<small class="mr-ux-eligibility" title="'+esc(reason)+'">'+esc(compactEligibilityReason(reason))+'</small>':'')+'</div></td><td>'+operations+'</td></tr>';
   }).join('')||'<tr><td colspan="8" style="padding:24px;color:#64748b">'+(sourceFailed?'讀取失敗，請按上方 ↻ 重新讀取。':!sourceLoaded?'正在讀取雲端資料，完成後顯示名單。':'目前篩選沒有資料；請確認月份、部門或雲端核對狀態。')+'</td></tr>';
   q('#mrUxListHint').textContent='顯示 '+countLabel(shown)+(state.tab==='pending'&&shown.some(r=>r.residualOnly)?'｜尚缺日期者保留在待處理名單，請檢視原因或設定預排':'');
   q('#mrUxExport').disabled=!shown.length;
   q('#mrUxRepair').disabled=originalMonth.disabled||!sourceLoaded||typeof el.p79RepairAbnormalPreplans!=='function'||global.p79OvertimeStatusContext?.canRevoke?.()!==true;
   if(locked){
    for(const root of [shell,actionFooter].filter(Boolean))for(const control of root.querySelectorAll('button,input,select,textarea')){control.dataset.preplanUiDisabled=String(control.disabled);control.disabled=true;}
    q('#mrUxHint').textContent=info||'正在逐筆確認預排，完成後自動解鎖';
   }
  }finally{state.rendering=false;}
 }
 function updatePick(row,checked){
  if(!row)return;
  // A checkbox is scoped to exactly one dated record, never the employee.
  if(selectionMode(row)==='review'){markForReview(state.reviewSelected,row,checked);return;}
  if(selectionMode(row)==='native')nativePick(row,checked);
 }
 function nativePick(row,checked){
  if(!row||!['ready','plan'].includes(row.kind))return;
  const input=row.kind==='plan'?
    $(el,'#mrPlannedRows .plan-pick[data-plan-index="'+row.id+'"]'):
    $(el,'#mrRows tr[data-row="'+row.id+'"] .pick');
  if(!input||input.disabled)return;
  input.checked=checked;input.dispatchEvent(new Event('change',{bubbles:true}));
 }
 function details(row){
  if(!row)return;
  const source=row.kind==='ready'?$(el,'#mrRows tr[data-row="'+row.id+'"] [data-audit]'):null;
  if(source){source.click();return;}
  global.alert([row.name,row.date,row.category,periodLabel(row.period),row.status,...(row.suggestions||[]).map(x=>suggestionText(x)+'｜'+(x.note||suggestionStatus(x))),row.source||''].filter(Boolean).join('\n'));
 }
 function edit(row){
  if(!row||row.kind!=='ready')return;
  const source=$(el,'#mrRows tr[data-row="'+row.id+'"]');
  if(!source)return;
  const date=$(source,'.date'),category=$(source,'.category'),rule=$(source,'.rule');
  if(!date||!category||!rule)return;
  const editor=document.createElement('dialog');editor.className='mr-ux-editor';
  editor.style.cssText='width:min(470px,calc(100vw - 32px));padding:22px;border:1px solid #c4d9f5;border-radius:14px;box-shadow:0 18px 60px #1233;background:white;color:#173a64;font:14px system-ui';
  editor.innerHTML='<h3 style="margin-top:0">編輯未休假申報候選</h3><p>'+esc(row.name)+'｜'+esc(row.date)+'</p>'+
    '<label style="display:block;margin:12px 0">日期 <input id="mrUxEditDate" type="date" min="'+esc(date.min)+'" max="'+esc(date.max)+'" value="'+esc(date.value)+'" style="width:100%"></label>'+
    '<label style="display:block;margin:12px 0">假別 <select id="mrUxEditCategory" style="width:100%">'+category.innerHTML+'</select></label>'+
    '<label style="display:block;margin:12px 0">出勤時段 <select id="mrUxEditRule" style="width:100%">'+rule.innerHTML+'</select></label>'+
    '<p style="font-size:12px;color:#526e91">此處只修改待核候選。正式送出前仍會重新核對班表、出勤、假別與雲端額度。</p>'+
    '<div style="display:flex;gap:10px;justify-content:flex-end"><button type="button" id="mrUxEditCancel">取消</button><button type="button" id="mrUxEditApply" style="background:#1167e9;color:white">套用變更</button></div>';
  document.body.appendChild(editor);
  const cat=$(editor,'#mrUxEditCategory'),code=$(editor,'#mrUxEditRule');cat.value=category.value;code.value=rule.value;
  const close=()=>{editor.close();editor.remove();};
  $(editor,'#mrUxEditCancel').onclick=close;editor.oncancel=()=>{editor.remove();};
  $(editor,'#mrUxEditApply').onclick=()=>{
   const locate=()=>$(el,'#mrRows tr[data-row="'+row.id+'"]');
   const apply=(selector,value)=>{const control=$(locate(),selector);if(!control||control.disabled)return;control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));};
   const nextCat=cat.value,nextRule=code.value,nextDate=$(editor,'#mrUxEditDate').value;
   if(!nextDate)return;
   const catChanged=nextCat!==category.value;
   if(catChanged)apply('.category',nextCat);
   else if(nextRule!==rule.value)apply('.rule',nextRule);
   if(nextDate!==row.date)apply('.date',nextDate);
   state.submitting=false;state.hint='候選資料已更新；正式申報前仍須再次雲端核對。';
   close();render();
  };
  editor.showModal();
 }
 q('#mrUxMonth').onchange=e=>{if(!originalMonth.disabled){state.submitting=false;state.hint='';state.reviewSelected.clear();originalMonth.value=e.target.value;originalMonth.dispatchEvent(new Event('change',{bubbles:true}));}};
 const cutoffPicker=q('#mrUxCutoff');
 cutoffPicker.onclick=()=>{if(cutoffPicker.disabled)return;if(typeof cutoffPicker.showPicker==='function'){try{cutoffPicker.showPicker();}catch(_){/* Native calendar icon remains available. */}}};
 q('#mrUxCutoff').onchange=e=>{
  const input=$(el,'#mrCutoff');if(!input||input.disabled)return;
  state.submitting=false;state.reviewSelected.clear();state.hint='';input.value=e.target.value;input.dispatchEvent(new Event('change',{bubbles:true}));render();
 };
 q('#mrUxDept').onchange=e=>{if(!originalDept.disabled){state.reviewSelected.clear();originalDept.value=e.target.value;originalDept.dispatchEvent(new Event('change',{bubbles:true}));render();}};
 q('#mrUxJob').onchange=e=>{if(!originalJob.disabled){state.reviewSelected.clear();originalJob.value=e.target.value;originalJob.dispatchEvent(new Event('change',{bubbles:true}));render();}};
 q('#mrUxName').oninput=e=>{state.name=e.target.value;render();};
 q('#mrUxState').onchange=e=>{state.status=e.target.value;render();};
 q('#mrUxTabPending').onclick=()=>{state.tab='pending';render();};
 q('#mrUxTabAudit').onclick=()=>{state.tab='audit';state.status='';q('#mrUxState').value='';render();};
 q('#mrUxTabDone').onclick=()=>{state.tab='done';render();};
 q('#mrUxReload').onclick=()=>{state.submitting=false;state.hint='';state.reviewSelected.clear();$(el,'#mrLoad')?.click();render();};
 q('#mrUxRepair').onclick=async()=>{
  if(originalMonth.disabled||typeof el.p79RepairAbnormalPreplans!=='function')return;
  state.submitting=false;state.hint='';state.reviewSelected.clear();state.tab='pending';
  try{await el.p79RepairAbnormalPreplans();}finally{render();}
 };
 q('#mrUxAuto').onclick=()=>{
  const mode=$(el,'#mrAutoMode');if(!mode||mode.disabled)return;
  mode.checked=true;mode.dispatchEvent(new Event('change',{bubbles:true}));
  state.tab='pending';state.submitting=false;state.hint='配對完成；符合資格的日期可在下方勾選。';render();
 };
 q('#mrUxBatch').onclick=()=>{
  const view=currentView();
  const selected=(state.tab==='audit'?view.audit:state.tab==='pending'?view.pending:[]).filter(r=>selectionMode(r)==='review'?
   reviewSelected(state.reviewSelected,r):!!r.checked);
  if(!selected.length){
   state.submitting=false;state.hint='請先勾選待核對資料；可以勾選灰色狀態的項目查看原因，但不會直接申報。';
  }else{
   const blocked=selected.filter(r=>selectionMode(r)==='review').length;
   state.submitting=false;state.hint='已選取 '+selected.length+' 項核對資料，其中 '+blocked+' 項待查核；上方 ⓘ 可檢視所選項目，尚未修改正式申報狀態。';
  }
  render();
 };
 q('#mrUxAll').onchange=e=>{for(const r of currentView().shown.filter(r=>selectionMode(r)!=='none'))updatePick(r,e.target.checked);render();};
 q('#mrUxRows').addEventListener('change',e=>{
  const target=e.target;if(target.dataset.action!=='pick')return;
  const row=currentView().shown.find(x=>selectionKey(x)===target.dataset.key);
  updatePick(row,target.checked);render();
 });
 q('#mrUxRows').addEventListener('click',e=>{
  const button=e.target.closest('[data-action]');if(!button)return;
  const row=currentView().shown.find(x=>selectionKey(x)===button.dataset.key);
  if(button.dataset.action==='view')details(row);
  if(button.dataset.action==='edit')edit(row);
  if(button.dataset.action==='preplan'&&['roster','reference'].includes(row?.kind)&&row.canPreplan&&!originalMonth.disabled)el.p79OpenMonthlyRestPlan?.(row.empId||row.id);
 });
 q('#mrUxSavePlan').onclick=async()=>{
  if(state.tab==='done'||originalMonth.disabled)return;
  const button=$(el,'#mrSavePlans'),view=currentView();
  const dated=state.tab==='pending'?[...selectedDatedReferences(view.pending,state.reviewSelected,'plan'),...view.pending.filter(r=>r.kind==='plan'&&r.checked&&!r.disabled)]:[];
  if(dated.length&&typeof el.p79ProcessMonthlyRestSelection==='function'){state.hint='';state.submitting=true;try{const task=el.p79ProcessMonthlyRestSelection(dated,'plan');render();await task;}finally{state.submitting=false;render();}return;}
  if(state.tab==='pending'&&button&&!button.disabled&&view.pending.some(r=>r.kind==='plan'&&r.checked&&!r.disabled)){state.hint='';state.submitting=true;try{const task=button.onclick();render();await task;}finally{state.submitting=false;render();}return;}
  const people=selectedPlanPeople((state.tab==='audit'?view.audit:view.pending).filter(r=>r.kind==='roster'&&!r.date),state.reviewSelected);
  if(people.length)el.p79OpenMonthlyRestPlan?.(people);
 };
 q('#mrUxSubmit').onclick=()=>{
  if(state.tab!=='pending'||originalMonth.disabled)return;
  const view=currentView();
  const dated=[...selectedDatedReferences(view.pending,state.reviewSelected,'formal'),...view.pending.filter(r=>r.kind==='ready'&&r.checked&&!r.disabled)];
  if(dated.length&&typeof el.p79ProcessMonthlyRestSelection==='function'){state.hint='';state.submitting=true;el.p79ProcessMonthlyRestSelection(dated,'formal');render();return;}
  const submit=$(el,'#mrSave');
  if(!submit||!sourceRows(el).ready.some(r=>r.checked&&!r.disabled))return;
  if(!submit.disabled&&/申報/.test(submit.textContent||'')&&!/預排/.test(submit.textContent||'')){
   state.hint='';state.submitting=true;
   submit.click();render();
  }
  else{state.submitting=false;state.hint='請先核對實際出勤與申報日期。';render();}
 };
 q('#mrUxExport').onclick=()=>{
  const records=currentView().shown;if(!records.length)return;
  const clean=x=>{let v=String(x??'');if(/^[=+@\-]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"';};
  const rows=[['日期','姓名','職稱','假別／缺額','建議日期／時段','工時','狀態','來源類型','核對原因'],...records.map(r=>[r.suggestions?.length===1?r.suggestions[0].date:r.date,r.name,r.role||'',r.category,periodLabel(r.period),r.hours,label(r),r.kind==='roster'?(r.reviewType==='deficit'?'人員缺額核對':'人員異常核對'):r.kind,r.source||r.status])];
  const csv='\uFEFF'+rows.map(r=>r.map(clean).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download='每月未休假加班-'+(originalMonth.value||'')+'.csv';
  document.body.appendChild(anchor);anchor.click();anchor.remove();
  global.setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const observers=[];
 const lockObserver=new MutationObserver(()=>render());
 lockObserver.observe(el,{attributes:true,attributeFilter:['data-preplan-locked']});
 observers.push(lockObserver);
 // Observe the actual filter controls so the visible mirror unlocks immediately.
 for(const control of [originalDept,originalJob]){
  const observer=new MutationObserver(()=>render());
  observer.observe(control,{attributes:true,attributeFilter:['disabled'],childList:true,subtree:true});
  observers.push(observer);
 }
 for(const selector of ['#mrRows','#mrPlannedRows','#mrExistingRows','#mrNeedRows','#mrAutoSupplementRows','#mrAuditSummary','#mrStatus','#mrSave','#mrSavePlans']){
  const node=$(el,selector);if(!node)continue;
  const observer=new MutationObserver(()=>render());
  // DOM MutationObserver forbids attributeFilter together with attributes:false.
  // This previously threw on the first table observer, leaving every KPI as '—'.
  const button=['#mrSave','#mrSavePlans'].includes(selector);
  const options={childList:true,subtree:selector==='#mrStatus'||selector==='#mrAuditSummary',characterData:selector==='#mrStatus'};
  if(button){options.attributes=true;options.attributeFilter=['disabled'];}
  observer.observe(node,options);
  observers.push(observer);
 }
 // If an upstream request remains unresolved, show a bounded diagnostic
 // instead of an endless loading banner; do not assume zero reports or submit.
 const slowCheck=global.setTimeout?.(()=>{
  if(state.disposed||text(el,'#mrAuditSummary'))return;
  const status=text(el,'#mrStatus');
  if(!/讀取失敗|錯誤|無法|未完成/.test(status)){
   state.hint='正式資料仍未讀取完成。請確認網路，或關閉視窗後重新開啟；未取得資料前不能申報。';
   render();
  }
 },45000);
 el.addEventListener('close',()=>{
  state.disposed=true;observers.forEach(o=>o.disconnect());
  if(slowCheck!=null)global.clearTimeout?.(slowCheck);
 },{once:true});
 render();
}
global.P79MonthlyRestDashboard={mount,submissionMessage,sourceRows,periodLabel,selectionKey,selectionMode,markForReview,reviewSelected,personActionRows,selectedPlanPeople,selectedDatedReferences,dailyPendingRows,quotaFullyAllocated,selectedQuotaByPerson,quotaSelectionPreview,quotaProgressLabel,quotaDisplayMarkup,filingDateState,filingDateMarkup,latestConfirmedDates};
})(window,document);
