/* Monthly 79/80 terminal source reconciliation. No writes to cloud data. */
(function(root){
'use strict';
const fmt=n=>Number(n).toLocaleString('zh-TW',{maximumFractionDigits:2});
const differs=(a,b)=>Math.abs(Number(a)-Number(b))>0.01;
const signed=n=>(n>0?'+':'')+fmt(n);
function audit(stats,scope){
 const alerts=[],notes=[],totals=stats.vesselTotals||{};
 const rodSummary=root.P79TerminalRodOverview?.calculate(stats);
 const ports=rodSummary?.ports||{};
 const add=(code,level,message)=>alerts.push({code,level,message});
 if(rodSummary?.unmatched)add('rod-unmatched','review',fmt(rodSummary.unmatched)+' 筆 WORKING REPORT 明細沒有唯一可辨識的 9 支 AQC 編號，未納入逐桿小計');
 if(rodSummary?.conflicts)add('rod-berth-conflict','review',fmt(rodSummary.conflicts)+' 筆逐桿明細的 AQC 與碼頭資料矛盾，未納入逐桿小計');
 const portFor=wharf=>{
  const v=String(wharf||'').trim().toUpperCase().replace(/\s+/g,'');
  return /^(79|80)[LR]?$/.exec(v)?.[1]||'';
 };
 if(scope?.excludedShips)notes.push('本月未歸入 79／80 碼頭 '+fmt(scope.excludedShips)+' 艘船舶（含其他碼頭或碼頭未標示）');
 if(scope?.unassignedShips)add('scope-no-wharf','review',fmt(scope.unassignedShips)+' 艘船舶未標示碼頭，未列入本頁船數與櫃數');
 if(scope?.supportRecords?.length)notes.push('80 系吊桿於 81 碼頭 '+fmt(scope.supportRecords.length)+' 筆作業已獨立納入逐桿統計，保留原始碼頭，不計入 80 碼頭船舶總量。');
 if(scope?.excludedRecords)notes.push('本月已排除其他碼頭 '+fmt(scope.excludedRecords)+' 筆作業明細');
 if(scope?.unassignedRecords)add('scope-unassigned','review',fmt(scope.unassignedRecords)+' 筆作業明細沒有可確認的碼頭或 AQC，未列入統計');
 if(scope?.conflictingRecords)add('scope-conflict','review',fmt(scope.conflictingRecords)+' 筆作業明細的碼頭與吊桿編號衝突，未列入統計');
 if(!stats.ships?.length&&!stats.records?.length){
  return {alerts,notes,verdict:'尚無本月 79／80 碼頭正式資料，無法核對'};
 }
 if(!stats.ships?.length)add('no-vessel','review','尚無 79／80 碼頭的完工船舶主檔，無法完成正式總量核對');
 if(!stats.records?.length)add('no-working-report','review','尚無 79／80 碼頭 WORKING REPORT 明細，無法核對逐桿與班別');
 if(totals.missing)add('master-missing','review',fmt(totals.missing)+' 艘船的主要數量欄位缺漏，部分加總可能偏低');
 if(totals.undated)add('completion-date','review',fmt(totals.undated)+' 艘船缺少完工日期，可能未列入每日統計');
 if(totals.bundleUnknown)add('bundle-unknown','review',fmt(totals.bundleUnknown)+' 艘船的作業量差異沒有已知 Bundle 數，請核對 WORKING SHEET');
 if(totals.bundleMismatch)add('bundle-mismatch','review',fmt(totals.bundleMismatch)+' 艘船扣除已知 Bundle 後仍有差額，請核對來源欄位');
 const details=compareShips(stats);
 for(const r of details)if(r.status!=='match')add('ship-'+r.no+'-'+r.wharf,r.status==='mismatch'?'error':'review',(r.vessel||'未提供船名')+'｜'+(r.no||'無 WORKING NO.')+'｜'+r.wharf+'：'+r.reasons.join('；'));
 for(const code of ['79','80']){
  const rows=details.filter(r=>r.port===code),rod=ports[code];
  if(!rows.length)continue;
  if(rows.every(r=>r.status==='match'))notes.push(code+'碼頭 '+rows.length+' 艘完工船舶核對一致：正式 Moves '+fmt(rows.reduce((n,r)=>n+r.moves,0))+'／完整 WORKING REPORT '+fmt(rows.reduce((n,r)=>n+r.actual,0))+'；SHIFT 不再重複加總。');
  if(rod?.hasRodData)notes.push(code+'系吊桿按實際作業日期逐桿小計 '+fmt(rod.rodQuantity)+(rod.supportRecords?'（含 81 碼頭）':'')+'；與完工月份全船 Moves 屬不同統計範圍，不直接判為異常。');
  if(rod?.noRecords)notes.push(code+'碼頭有 '+fmt(rod.noRecords)+' 支吊桿本月無逐桿紀錄，請確認待命或來源未同步');
 }
 if(stats.auditPending)notes.push('跨月 WORKING REPORT 讀取中，缺少資料暫列待核對。');
 if(stats.auditFailures?.length)notes.push('跨月讀取未完成：'+stats.auditFailures.join('、'));
 return {alerts,notes,details,verdict:alerts.length?fmt(alerts.length)+' 項資料需核對':details.length&&details.every(r=>r.status==='match')?'逐船核對一致':'尚無完整資料可核對'};
}
const qty=v=>v===null||v===undefined||String(v).trim()===''?null:Number.isFinite(Number(String(v).replace(/,/g,'')))&&Number(String(v).replace(/,/g,''))>=0?Number(String(v).replace(/,/g,'')):null;
const firstQty=(...xs)=>xs.map(qty).find(x=>x!==null)??null;
const ident=v=>String(v??'').trim().toUpperCase();
const portOf=v=>/^(79|80)(?:[LR]|碼頭)?$/.exec(ident(v).replace(/\s+/g,''))?.[1]||'';
const fingerprint=r=>JSON.stringify([ident(r.workingNo),ident(r.wharf),r.workDate,r.number,r.gcNo,r.aqc,r.aqcNo,r.craneNo,r.disc,r.load,r.rawDisc,r.rawLoad,r.bundleDeduct,r.bundleRemark,r.bundleInfo,r.note,r.remark,r.workingSheetImportedAt]);
function compareShips(stats){
 const rows=(stats.auditRecords||stats.records||[]).filter(r=>r?.source==='working-report'),byId=new Map();
 for(const r of rows){const id=String(r.id??'').trim();if(!id)continue;if(!byId.has(id))byId.set(id,r);else if(byId.get(id)&&fingerprint(byId.get(id))!==fingerprint(r))byId.set(id,null);}
 return (stats.ships||[]).map(s=>{
  const ws=s.workingSheetSource||{},no=ident(s.workingNo||s.sourceWorkingNo),wharf=ident(s.wharf),port=portOf(wharf);
  const disc=firstQty(ws.disc,s.importAudit?.disc,s.disc),load=firstQty(ws.load,s.importAudit?.load,s.load),
   bill=firstQty(s.totalContainers,ws.totalContainers),shift=firstQty(s.shiftMoves,ws.shiftMoves),moves=firstQty(s.totalMoves,ws.totalMoves),
   bundle=root.P79TerminalOps?.shipBundleMetrics?root.P79TerminalOps.shipBundleMetrics(s).bundle:firstQty(s.bundleDeduct,ws.bundleDeduct);
  const refs=Array.isArray(ws.reportRecordIds)?ws.reportRecordIds.map(x=>String(x??'').trim()):[],ids=new Set(refs),hasManifest=refs.length>0&&refs.every(Boolean)&&ids.size===refs.length;
  const scope=r=>{const rw=ident(r.wharf),crane=root.P79TerminalRodOverview?.craneOf(r);return ident(r.workingNo)===no&&(!rw||portOf(rw)===port)&&(!crane||crane.slice(3,5)===port)&&(!/^(79|80)[LR]$/.test(rw)||!/^(79|80)[LR]$/.test(wharf)||rw===wharf);};
  const pending=[],errors=[],matched=[];let missing=0,conflicts=0,unknown=0;
  if(!stats.auditVerified)pending.push('雲端原始明細尚未驗證');
  if(!hasManifest)pending.push('缺少完整唯一的原始匯入明細索引');
  if(!no||!port)pending.push('船舶識別或碼頭不完整');
  if(hasManifest){for(const id of ids){if(!byId.has(id)){missing++;continue;}const r=byId.get(id);if(!r||!scope(r)){conflicts++;continue;}matched.push(r);}}
  else for(const r of byId.values())if(r&&scope(r))matched.push(r);
  if(missing)pending.push('原始明細缺少 '+missing+' 筆（可能跨月或未同步）');
  if(conflicts)pending.push('原始明細識別／碼頭衝突 '+conflicts+' 筆');
  if([disc,load,bill,shift,moves,bundle].some(v=>v===null))pending.push('WORKING SHEET 主要欄位不完整');
  let actual=0,otherMonth=0;
  for(const r of matched){
   if(qty(r.disc)===null||qty(r.load)===null){unknown++;continue;}
   const m=typeof recordMoveValues==='function'?recordMoveValues(r):null,d=qty(m?.disc),l=qty(m?.load);
   if(d===null||l===null){unknown++;continue;}actual+=d+l;if(String(r.workDate||'').slice(0,7)!==stats.month)otherMonth+=d+l;
  }
  if(unknown)pending.push('DISC／LOAD 正式計算缺少 '+unknown+' 筆');
  const unassigned=matched.filter(r=>!root.P79TerminalRodOverview?.craneOf(r)).length;
  if(unassigned)pending.push('未能辨識 AQC 吊桿 '+unassigned+' 筆');
  if(!matched.length)pending.push('尚無可核對的原始明細');
  if(!pending.length){
   if(differs(disc+load-bundle,bill))errors.push('原始 DISC＋LOAD－Bundle 與正式作業量不符');
   if(differs(bill+shift,moves))errors.push('正式作業量＋SHIFT 與總 Moves 不符');
   if(differs(actual,moves))errors.push('完整逐桿明細與正式 Moves 差 '+signed(actual-moves));
  }
  const status=pending.length?'pending':errors.length?'mismatch':'match';
  return {no,wharf,port,vessel:String(s.vessel||s.shipName||''),disc,load,bundle,bill,shift,moves,actual:matched.length&&!unknown?actual:null,diff:pending.length?null:actual-moves,otherMonth,missing,conflicts,status,reasons:pending.length?pending:errors.length?errors:['完整原始明細核對一致']};
 });
}

function render(stats,scope){
 const mount=document.getElementById('terminalReconciliationMount');
 if(!mount)return;
 const wasOpen=!!mount.querySelector?.('details.p79-audit-panel')?.open;
 const result=audit(stats,scope);
 const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const item=a=>'<li class="p79-audit-item" data-audit-level="'+(a.level==='error'?'error':'review')+'"><span class="p79-audit-symbol">!</span><span>'+safe(a.message)+'</span></li>';
 const infos=result.notes.length?'<div class="p79-audit-notes">'+result.notes.map(v=>'<div>• '+safe(v)+'</div>').join('')+'</div>':'';
 const show=v=>v===null||v===undefined?'—':fmt(v);
 const table=result.details?.length?'<div class="p79-audit-ship-scroll"><table class="p79-audit-ship-table"><thead><tr>'+['船名','WORKING NO.','碼頭','DISC','LOAD','Bundle','作業量','SHIFT','正式 Moves','逐桿 Moves','跨月已納入','差額','核對狀態／原因'].map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody>'+result.details.map(r=>'<tr data-audit-status="'+r.status+'">'+[safe(r.vessel||'—'),safe(r.no||'—'),safe(r.wharf||'—'),show(r.disc),show(r.load),show(r.bundle),show(r.bill),show(r.shift),show(r.moves),show(r.actual),show(r.otherMonth),r.diff===null?'—':signed(r.diff),safe(({match:'正常',pending:'待核對',mismatch:'異常'})[r.status]+'｜'+r.reasons.join('；'))].map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'';
 mount.innerHTML='<details class="p79-audit-panel" '+(wasOpen?'open':'')+' aria-label="碼頭資料差異核對">'+
  '<summary class="p79-audit-head" aria-label="展開或收合資料差異核對">'+
  '<div><span class="p79-audit-eyebrow">SOURCE RECONCILIATION</span><h3>🔎 資料差異自動核對</h3></div>'+
  '<span class="p79-audit-head-right"><strong class="p79-audit-count">'+result.verdict+'</strong><span class="p79-audit-toggle" aria-hidden="true"></span></span></summary>'+
  '<div class="p79-audit-content">'+
  (result.alerts.length?'<ul class="p79-audit-list">'+result.alerts.map(item).join('')+'</ul>':
   '<p class="p79-audit-clear">'+(stats.ships.length||stats.records.length?'已檢查現有資料；下列範圍與口徑說明仍需留意':'尚無正式資料可核對')+'</p>')+
  table+infos+'<p class="p79-audit-foot">依所選月份完工船舶及原始匯入明細索引核對，包含已驗證跨月明細。黃色為資料不足；紅色為完整資料仍不符；不會自動更改原始資料。</p></div></details>';
}

root.P79TerminalDataAudit={audit,render,compareShips};
})(window);
