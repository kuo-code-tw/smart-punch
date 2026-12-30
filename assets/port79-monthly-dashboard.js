/* 79號碼頭 2026-10-30 管理首頁：本月船舶＋考勤唯讀分析。
   不修改打卡、排班、資料庫、後端、既有登入事件。 */
(function(root){
'use strict';
const $=id=>root.document?.getElementById(id);
const num=v=>v===null||v===undefined||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
const first=(obj,keys)=>{for(const k of keys){if(obj?.[k]!==undefined&&obj[k]!==null&&obj[k]!=='')return obj[k]}return null};
const numberFrom=(obj,keys)=>num(first(obj,keys));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(v,d=0)=>v===null||v===undefined||!Number.isFinite(v)?'—':v.toLocaleString('zh-TW',{minimumFractionDigits:d,maximumFractionDigits:d});
// Use the same leader-role vocabulary as the AQC personnel screen.
function isPeopleLeader(value){return /^(?:AQC[\s(（／/・·:\-]*)?(?:副)?組長[)）]?$/.test(String(value||'').normalize('NFKC').trim().toUpperCase())}
function personNameRole(value){
 const suffix=String(value||'').trim().match(/[（(]([^()（）]+)[)）]\s*$/);
 return suffix&&isPeopleLeader(suffix[1])?suffix[1].trim():'';
}
function displayPersonName(value){const name=String(value||'').trim();return (personNameRole(name)?name.replace(/\s*[（(][^()（）]+[)）]\s*$/,''):name.replace(/\s*[（(]\s*AQC\s*[)）]\s*$/i,'')).trim()}
function peopleTitle(e){
 const title=String(first(e,['jobTitle','職務','職稱','title','position','deptDetail','role'])||'').trim();
 return /^(admin|superadmin|employee|user)$/i.test(title)?'':title;
}
const genericAqcTitle=value=>String(value||'').normalize('NFKC').trim().toUpperCase()==='AQC';
function rosterGroup(value){const v=String(value||'').trim().replace(/\s/g,'').toUpperCase();const m=v.match(/^([ABCD])(?:組)?$/);return m?m[1]+'組':''}
// Prefer the recorded operation group; use schedule grouping only as a fallback.
function operationGroup(record,groupMap){
 const label=rosterGroup(first(record,['group','employeeGroup','team','groupName']));
 const id=String(record?.groupId||'').trim().toUpperCase();
 if(id&&groupMap.has(id))return groupMap.get(id);
 const canonical={G1:'A組',G2:'B組',G3:'C組',G4:'D組'};
 return label||canonical[id]||'';
}
function assignPersonGroups(people,scheduleData){
 const ids=new Set(),nameMap=new Map(),aliasMap=new Map(),groupMap=new Map(),titleMap=new Map(),monthTitleMap=new Map();
 const realId=v=>{const id=String(v||'').trim().toUpperCase();return id&&!id.startsWith('NAME:')?id:''};
 const nameKey=v=>displayPersonName(v).replace(/\s+/g,'');
 const add=(map,key,id)=>{if(!key||!id)return;if(!map.has(key))map.set(key,new Set());map.get(key).add(id)};
 for(const e of scheduleData?.employees||[]){
  const id=realId(first(e,['empId','employeeId','id','工號']));if(!id)continue;
  ids.add(id);add(nameMap,nameKey(first(e,['name','empName','employeeName','姓名'])),id);
  for(const a of [e.attendanceNo,e.attNo,e.attendanceId,e['考勤號碼']])add(aliasMap,realId(a),id);
  const group=rosterGroup(e.group||e.team);if(group)groupMap.set(id,group);
  const title=peopleTitle(e)||personNameRole(first(e,['name','empName','employeeName','姓名']));
  const groupRole=isPeopleLeader(e.group||e.team)?String(e.group||e.team):'';
  if(title||groupRole)titleMap.set(id,groupRole&&(!title||genericAqcTitle(title))?groupRole:title);
 }
 for(const row of scheduleData?.schedules||[]){
  const id=realId(first(row,['empId','employeeId','id','工號']));if(!id)continue;
  ids.add(id);add(nameMap,nameKey(first(row,['name','empName','employeeName','姓名'])),id);
  const group=rosterGroup(row.schedule?.__personnel?.group||row.group);
  if(group)groupMap.set(id,group);
  const personnel=row.schedule?.__personnel||{};
  const title=peopleTitle(personnel)||peopleTitle(row)||personNameRole(first(row,['name','empName','employeeName','姓名']));
  const groupRole=isPeopleLeader(personnel.group||row.group)?String(personnel.group||row.group):'';
  if(title||groupRole)monthTitleMap.set(id,isPeopleLeader(groupRole)&&(!title||genericAqcTitle(title))?groupRole:title);
 }
 const unique=set=>set?.size===1?[...set][0]:'';
 const merged=new Map();
 for(const p of people||[]){
  const name=displayPersonName(p.name),raw=realId(p.id),byName=unique(nameMap.get(nameKey(name)));
  const alias=unique(aliasMap.get(raw));
  const id=raw?(ids.has(raw)?raw:alias&&(!name||byName===alias)?alias:raw):byName;
  const key=id?'EMP:'+id:'NAME:'+nameKey(name);
  const explicit=[...new Set((p.operationGroups||[p.group]).map(rosterGroup).filter(Boolean))];
  const current=merged.get(key);
  const operationLeader=p.operationLeader===true||isPeopleLeader(p.jobTitle)||!!personNameRole(p.name)||isPeopleLeader(p.group);
  if(!current){merged.set(key,{...p,id:id||p.id,name,operationGroups:explicit,operationLeader});continue;}
  current.operationLeader=current.operationLeader||operationLeader;
  const hours=(Number(current.hours)||0)+(Number(p.hours)||0);
  const timed=(Number(current.timedMoves)||0)+(Number(p.timedMoves)||0);
  current.moves=(Number(current.moves)||0)+(Number(p.moves)||0);
  current.hours=hours;current.timedMoves=timed;
  current.hatches=current.hatches==null&&p.hatches==null?null:(Number(current.hatches)||0)+(Number(p.hatches)||0);
  current.efficiency=hours>0?timed/hours:null;
  current.operationGroups=[...new Set([...current.operationGroups,...explicit])];
 }
 return [...merged.values()].map(p=>{
  const fallback=groupMap.get(realId(p.id))||'';
  const groups=p.operationGroups.length?p.operationGroups:fallback?[fallback]:[];
  const id=realId(p.id),masterTitle=titleMap.get(id)||'',monthTitle=monthTitleMap.get(id)||'';
  // Month-specific role takes precedence. A generic AQC label does not erase an explicit leader designation.
  const officialTitle=monthTitle&&!(genericAqcTitle(monthTitle)&&isPeopleLeader(masterTitle))?monthTitle:masterTitle;
  const leader=isPeopleLeader(officialTitle)||(!officialTitle||genericAqcTitle(officialTitle))&&p.operationLeader===true;
  const jobTitle=leader?'組長':officialTitle||p.jobTitle||'';
  return {...p,jobTitle,leader,group:groups[0]||'',groups};
 }).sort((a,b)=>(b.efficiency??-1)-(a.efficiency??-1)||b.moves-a.moves);
}
const isoMonth=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')};
function importTimestamp(master){
 const values=[master?.workingSheetImportedAt,master?.workingSheetSource?.importedAt].filter(v=>Number.isFinite(Date.parse(String(v||''))));
 return values.sort((a,b)=>Date.parse(b)-Date.parse(a))[0]||'';
}
function taipeiDay(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
function weeklyWindow(month,today=taipeiDay()){
 const last=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
 const end=month===today.slice(0,7)?today:last;
 const start=new Date(Date.parse(end+'T12:00:00Z')-6*86400000).toISOString().slice(0,10);
 return {start,end,future:month>today.slice(0,7)};
}
function weeklyEfficiency(vessels,month,today=taipeiDay()){
 const window=weeklyWindow(month,today),days=Array.from({length:7},(_,i)=>({date:new Date(Date.parse(window.start+'T12:00:00Z')+i*86400000).toISOString().slice(0,10),quantity:0,hours:0,count:0,gph:null})),byDate=new Map(days.map(d=>[d.date,d]));
 for(const s of vessels){const day=byDate.get(s.date),qty=s.containers??s.moves;if(!day||s.deleted||!(qty>0)||!(s.rate>0))continue;day.quantity+=qty;day.hours+=qty/s.rate;day.count++;}
 for(const day of days)if(day.hours>0)day.gph=day.quantity/day.hours;
 return {...window,days};
}

function shipCompletionTimestamp(master){
 const ws=master?.workingSheetSource||{};
 // WORKING SHEET LASHING is the actual completion instant; importing a file is not completion.
 const sources=[master?.lashingDateTime,ws.lashingDateTime,master?.actualCompletionDateTime,
  master?.workCompletionDateTime,master?.finishDateTime,master?.completionDateTime,
  ws.actualCompletionDateTime,ws.completionDateTime];
 const pad=v=>String(v).padStart(2,'0');
 for(const raw of sources){
  const m=String(raw??'').trim().match(/^(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/i);
  if(!m)continue;
  const year=+m[1],month=+m[2],day=+m[3],hour=+m[4],minute=+m[5],second=+(m[6]||0);
  const check=new Date(Date.UTC(year,month-1,day));
  if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day||hour>23||minute>59||second>59)continue;
  const local=year+'-'+pad(month)+'-'+pad(day)+'T'+pad(hour)+':'+pad(minute)+':'+pad(second);
  if(!m[7])return local; // WORKING SHEET stores Taiwan local wall time with no offset.
  const zone=m[7].replace(/^([+-]\d{2})(\d{2})$/,'$1:$2');
  const instant=new Date(local+zone);
  if(!Number.isFinite(instant.getTime()))continue;
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',
   day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(instant);
  const fields={};parts.forEach(p=>{if(p.type!=='literal')fields[p.type]=p.value;});
  return fields.year+'-'+fields.month+'-'+fields.day+'T'+fields.hour+':'+fields.minute+':'+fields.second;
 }
 return '';
}
function shipCompletionDate(master,completedAt=shipCompletionTimestamp(master)){
 if(completedAt)return completedAt.slice(0,10);
 const ws=master?.workingSheetSource||{};
 for(const raw of [master?.lashingDate,ws.lashingDate,master?.lastDate,master?._cloudLastDate,
  master?.cloudLastDate,master?.workEndDate,master?.endDate,ws.endDate]){
  const m=String(raw??'').trim().match(/^(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if(!m)continue;
  const y=+m[1],mo=+m[2],d=+m[3],check=new Date(Date.UTC(y,mo-1,d));
  if(check.getUTCFullYear()===y&&check.getUTCMonth()===mo-1&&check.getUTCDate()===d)
   return y+'-'+String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0');
 }
 return '';
}
function latestCompletedVessels(vessels,limit=5){
 const jobs=new Map(),key=v=>String(v.completedAt||v.completionDate||v.date||'');
 for(const v of vessels||[]){
  if(!v||v.deleted)continue;
  const id=String(v.workingNo||v.name+'|'+v.voyage),prior=jobs.get(id);
  if(!prior||key(v)>key(prior))jobs.set(id,v);
 }
 return [...jobs.values()].sort((a,b)=>key(b).localeCompare(key(a))||
  String(a.workingNo||a.name).localeCompare(String(b.workingNo||b.name))).slice(0,limit);
}
// Homepage only: keep the official No. unchanged and order naturally by descending serial.
function completedVesselsByNo(vessels,limit=5){
 const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
 const no=v=>String(v.workingNo??'').trim();
 return latestCompletedVessels(vessels,Number.MAX_SAFE_INTEGER).sort((a,b)=>{
  const x=no(a),y=no(b);
  if(!x||!y)return Number(!x)-Number(!y);
  const nx=/^\d/.test(x),ny=/^\d/.test(y);
  if(nx!==ny)return Number(ny)-Number(nx);
  return collator.compare(y,x);
 }).slice(0,limit);
}
function latestImportedVessels(vessels,limit=5){
 const jobs=new Map();for(const v of vessels){if(v.deleted||!Number.isFinite(Date.parse(String(v.importedAt||''))))continue;const key=v.workingNo||v.name+'|'+v.voyage;const previous=jobs.get(key);if(!previous||Date.parse(v.importedAt)>Date.parse(previous.importedAt))jobs.set(key,v);}
 return [...jobs.values()].sort((a,b)=>Date.parse(b.importedAt)-Date.parse(a.importedAt)||String(a.workingNo).localeCompare(String(b.workingNo))).slice(0,limit);
}
// Read-only ship schedule display. Never use last work date as a fabricated ETA/ETD.
function shipScheduleRows(masters,today=taipeiDay()){
 const clean=v=>String(v??'').trim();
 const timestamp=v=>{
  const x=clean(v);if(!x)return '';
  const match=x.match(/^(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2}))?/);
  if(!match)return '';
  const yyyy=Number(match[1]),mm=Number(match[2]),dd=Number(match[3]),hh=match[4]===undefined?null:Number(match[4]),minute=match[5]===undefined?null:Number(match[5]);
  const valid=new Date(Date.UTC(yyyy,mm-1,dd));if(valid.getUTCFullYear()!==yyyy||valid.getUTCMonth()!==mm-1||valid.getUTCDate()!==dd||hh!==null&&hh>23||minute!==null&&minute>59)return '';
  return match[1]+'-'+match[2].padStart(2,'0')+'-'+match[3].padStart(2,'0')+(hh===null?'':' '+String(hh).padStart(2,'0')+':'+String(minute).padStart(2,'0'));
 };
 const rows=(masters||[]).filter(m=>m&&m.deleted!==true&&m.isDeleted!==true&&!m.deletedAt).map((m,i)=>{
  const eta=timestamp(first(m,['eta','ETA','etaTime','estimatedArrival','estimatedArrivalTime','plannedArrival','scheduledArrival','arrivalTime','arrivalDate','estimatedBerthTime','planBerthTime'])),
   etd=timestamp(first(m,['etd','ETD','etdTime','estimatedDeparture','estimatedDepartureTime','plannedDeparture','scheduledDeparture','departureTime','departureDate','estimatedSailingTime'])),
   workStart=timestamp(first(m,['firstDate','workStartDate','operationStartDate'])),
   workEnd=timestamp(first(m,['lastDate','_cloudLastDate','workEndDate','endDate','finishTime']));
  const primary=eta||etd||workStart||workEnd;
  const kind=eta?'eta':etd?'etd':workStart?'work':workEnd?'work':'unknown';
  const dateLabel=eta?'預計抵港':etd?'預計離港':workStart?'作業首日':workEnd?'作業末日':'日期未提供';
  const originalStatus=clean(first(m,['status','vesselStatus','operationStatus']));
  return {
   key:clean(m.workingNo)||'ship-'+i,name:clean(first(m,['vesselName','shipName','vessel','name']))||'未填船名',
   voyage:clean(first(m,['voyageE','voyageI','voyage']))||'—',wharf:clean(first(m,['wharf','berth','pier','terminal']))||'—',
   eta,etd,workStart,workEnd,primary,kind,dateLabel,status:originalStatus|| (eta||etd?'船期已登錄':workStart||workEnd?'有作業紀錄':'待補資料'),
   workingNo:clean(m.workingNo)
  };
 });
 const group=r=>r.kind==='unknown'?3:(r.kind!=='work'&&r.primary.slice(0,10)>=today)?0:(r.kind!=='work'?1:2);
 rows.sort((a,b)=>{const ga=group(a),gb=group(b);if(ga!==gb)return ga-gb;return ga===0?a.primary.localeCompare(b.primary):b.primary.localeCompare(a.primary)||a.name.localeCompare(b.name,'zh-TW');});
 return rows;
}
// A month snapshot cannot certify the full efficiency audit.
function homeVesselWarning(master,recordsById,versionView,workingReportAudit){
 const errors=[],pending=[];
 const status=String(master?.status||'').trim(),reason=String(master?.reviewReason||'').trim();
 if(/^(?:異常|錯誤|error|abnormal|mismatch)$/i.test(status)||/待審|待核|待確認|pending|review/i.test(status))
  pending.push('來源曾標記待核對／異常，須以船舶作業管理目前核對結果為準'+(reason?'：'+reason:''));
 const moves=numberFrom(master,['totalMoves','sheetTotalMoves']),boxes=numberFrom(master,['totalContainers','ttlCtnr','TTLCtnr','containerCount']),
  shift=numberFrom(master,['shiftMoves','sheetShiftMoves']),bundle=numberFrom(master,['bundleDeduct']),hatches=numberFrom(master,['hatches','sheetHatches']);
 const check=versionView?.masterShiftAudit?.(moves,boxes,shift,bundle);
 if(check?.verified&&check.ok===false)errors.push('船舶 SHIFT 異常：Moves '+moves+' − 櫃數 '+boxes+' 與 SHIFT '+shift+' 不一致');
 else if(!check?.verified)pending.push('首頁主檔欄位尚不足以完成 SHIFT 核對');
 const ids=master?.workingSheetSource?.reportRecordIds;
 let directMatch=false;
 if(Array.isArray(ids)&&ids.length){
  const unique=[...new Set(ids.map(String))],rows=unique.map(key=>recordsById.get(key));
  const exact=unique.length===ids.length&&rows.every(r=>r&&String(r.source||'')==='working-report'&&
   String(r.workingNo||'').trim().toUpperCase()===String(master.workingNo||'').trim().toUpperCase()&&
   (!r.wharf||!master.wharf||String(r.wharf).trim().toUpperCase()===String(master.wharf).trim().toUpperCase()));
  if(!exact)pending.push('首頁未取得完整原匯入人員明細（可能包含跨月或子作業），請以船舶作業管理核對為準');
  else{
   const simple=bundle===0&&moves!==null&&rows.every(r=>numberFrom(r,['disc'])!==null&&numberFrom(r,['load'])!==null&&
    (numberFrom(r,['bundleDeduct'])===null||numberFrom(r,['bundleDeduct'])===0));
   const hcKnown=hatches!==null&&rows.every(r=>numberFrom(r,['hatches'])!==null);
   const sum=simple?rows.reduce((n,r)=>n+numberFrom(r,['disc'])+numberFrom(r,['load']),0):null;
   const hc=hcKnown?rows.reduce((n,r)=>n+numberFrom(r,['hatches']),0):null;
   if(simple&&Math.abs(sum-moves)>0.01)pending.push('首頁原始人員 Moves '+sum+'／船舶 '+moves+'，須依正式效率計算核對');
   if(hcKnown&&Math.abs(hc-hatches)>0.01)pending.push('首頁原始 H/C '+hc+'／船舶 '+hatches+'，須依正式明細核對');
   directMatch=!!(check?.ok&&simple&&hcKnown&&Math.abs(sum-moves)<=0.01&&Math.abs(hc-hatches)<=0.01);
  }
 }
 if(workingReportAudit?.status==='mismatch'){
  const diff=workingReportAudit.diff;
  if(Number.isFinite(diff)&&Math.abs(diff)>0.01)errors.push('司機櫃數差 '+(diff>0?'+':'')+diff+'（WR '+workingReportAudit.containers+'／WS '+workingReportAudit.moves+'）');
  for(const reason of workingReportAudit.reasons||[])if(!/^櫃數差額/.test(reason))errors.push(reason);
 }else if(workingReportAudit?.status==='pending'){
  pending.push(...(workingReportAudit.reasons||[]));
 }
 const audit=master?.bundleAudit||master?.workingSheetSource?.bundleAudit;
 if(!directMatch&&(audit?.ok===false||audit?.status==='pending-review'))pending.push('歷史匯入 Bundle 曾待核對；以目前正式船舶資料為準');
 return {warningLevel:errors.length?'error':'',warningReasons:[...new Set(errors)],reviewReasons:[...new Set(pending)],homeAuditComplete:workingReportAudit?.status==='match'||directMatch};
}
function analyzeVessels(data){
 if(!data||!Array.isArray(data.shipMasters))throw Error('船舶月份資料不完整');
 const versionView=root.P79VesselVersionView||
  (typeof module==='object'&&module.exports&&typeof require==='function'?require('./port79-vessel-versions.js'):null);
 const active=versionView?.collapse?.(data.shipMasters);
 const masters=active?.rows||data.shipMasters;
 const excluded=new Set(active?.excludedWorkingNos||[]);
 const details=(Array.isArray(data.records)?data.records:[]).filter(r=>
  !excluded.has(String(r?.workingNo||'').trim().toUpperCase()));
 const homeAnalytics=root.P79HomeAnalytics||
  (typeof module==='object'&&module.exports&&typeof require==='function'?require('./port79-home-analytics.js'):null);
 const recordsById=new Map();
 for(const row of details){const key=String(row?.id??'').trim();if(!key)continue;recordsById.set(key,recordsById.has(key)?null:row);}
 let totalMoves=0,validMoves=0,containers=0,validContainers=0,weight=0,weighted=0,rateSum=0,rateCount=0;
 const vessels=masters.map(m=>{
  const moves=numberFrom(m,['totalMoves','sheetTotalMoves'])??(
    (numberFrom(m,['disc'])!==null&&numberFrom(m,['load'])!==null)?
    numberFrom(m,['disc'])+numberFrom(m,['load']):null
  );
  const boxes=numberFrom(m,['totalContainers','ttlCtnr','TTLCtnr','containerCount']);
  const rate=numberFrom(m,['gph','shipGph']);
  const completedAt=shipCompletionTimestamp(m),completionDate=shipCompletionDate(m,completedAt);
  if(moves!==null){totalMoves+=moves;validMoves++}
  if(boxes!==null){containers+=boxes;validContainers++}
  if(rate!==null&&rate>=0){rateSum+=rate;rateCount++;if(moves!==null&&moves>0){weight+=moves;weighted+=rate*moves}}
  return {name:String(first(m,['vesselName','shipName','vessel','name'])||'未填船名'),
   chineseName:String(first(m,['vesselChineseName','chineseName','localName','shipNameChinese'])||'').trim(),
   workingNo:String(m.workingNo??''),voyage:String(first(m,['voyageE','voyageI','voyage'])||''),
   // 與正式船舶管理系統的「碼頭」欄位一致，不推測缺失的靠泊資料。
   wharf:String(first(m,['wharf','berth','berthNo','terminal','pier'])??first(m.workingSheetSource,['wharf','berth','berthNo','terminal','pier'])??'').trim(),
   moves,containers:boxes,rate,completedAt,completionDate,importedAt:importTimestamp(m),deleted:m.deleted===true||m.isDeleted===true||!!m.deletedAt,date:attendanceDate({date:first(m,['_cloudLastDate','lastDate','endDate','finishTime'])}),hours:null,status:String(m.status||''),...homeVesselWarning(m,recordsById,versionView,homeAnalytics?.vesselWorkingReportAudit?.(m,masters,details,String(data.month||completionDate||'').slice(0,7)))};
 });
 vessels.sort((a,b)=>(b.moves??-1)-(a.moves??-1));
 const people=new Map(),jobHours=new Map();let workHours=0,timedRows=0;
 const operationGroupMap=new Map(),operationLeaderGroups=new Set();
 for(const g of Array.isArray(data.groups)?data.groups:[]){const id=String(g?.id||g?.groupId||'').trim().toUpperCase(),label=g.name||g.groupName||g.label;if(id){operationGroupMap.set(id,rosterGroup(label));if(isPeopleLeader(label))operationLeaderGroups.add(id);}}
 for(const r of details){
  if(!r||typeof r!=='object')continue;
  const hours=numberFrom(r,['timeHours','workingHours','effectiveHours']);
  if(hours!==null&&hours>0){workHours+=hours;timedRows++;const job=String(r.workingNo||'');jobHours.set(job,(jobHours.get(job)||0)+hours)}
  const id=String(first(r,['empId','employeeId','attNo'])||'').trim();
  const rawName=first(r,['name','employeeName']),name=displayPersonName(rawName);
  if(!id&&!name)continue;
  const key=id||'NAME:'+name;
  const p=people.get(key)||{name:name||id,id,dept:String(first(r,['dept','department','unit'])||'—'),group:'',operationGroups:[],moves:0,validMoves:0,timedMoves:0,hours:0,hatches:0,validHatches:0};
  // Preserve explicit source role independently of the physical operation group.
  if(isPeopleLeader(peopleTitle(r))||personNameRole(rawName)||isPeopleLeader(first(r,['group','employeeGroup','team','groupName']))||operationLeaderGroups.has(String(r.groupId||'').trim().toUpperCase()))p.operationLeader=true;
  const group=operationGroup(r,operationGroupMap);
  if(group&&!p.operationGroups.includes(group))p.operationGroups.push(group);
  p.group=p.operationGroups[0]||'';
  // Hatch covers (H/C) are a separate measure from container Moves.
  // An absent hatch field is unknown, not an invented zero.
  const hatchCount=numberFrom(r,['hatches','hatchCover','hatchCovers','hatchCoverCount','hc']);
  if(hatchCount!==null&&hatchCount>=0){p.hatches+=hatchCount;p.validHatches++;}
  const moves=numberFrom(r,['totalMoves','moves','containers'])??(
   numberFrom(r,['disc'])!==null&&numberFrom(r,['load'])!==null?
   numberFrom(r,['disc'])+numberFrom(r,['load']):null);
  if(moves!==null&&moves>=0){p.moves+=moves;p.validMoves++;if(hours!==null&&hours>0){p.hours+=hours;p.timedMoves+=moves}}
  people.set(key,p);
 }
 for(const v of vessels)v.hours=jobHours.get(v.workingNo)??null;
 const personRows=[...people.values()].filter(p=>p.validMoves>0).map(p=>({...p,hatches:p.validHatches>0?p.hatches:null,efficiency:p.hours>0?p.timedMoves/p.hours:null})).sort((a,b)=>(b.efficiency??-1)-(a.efficiency??-1)||b.moves-a.moves);
 return {count:masters.length,moves:validMoves?totalMoves:null,containers:validContainers?containers:null,
  averageGph:weight>0?weighted/weight:rateCount?rateSum/rateCount:null,
  vessels,scheduleRows:shipScheduleRows(masters),people:personRows,workHours:timedRows?workHours:null,timedRows,detailCount:details.length,completeness:{moves:validMoves,containers:validContainers,total:masters.length}};
}
function attendanceDate(r){
 const raw=first(r,['timeStr','datetime','dateTime','timestamp','attendanceTime','clockTime','workDate','date']);
 if(typeof raw==='number')return new Date(raw).toISOString().slice(0,10);
 const m=String(raw??'').match(/(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
 return m?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):'';
}

function p79HomePunchMs(value){
 const m=String(value||'').trim().match(/^(20\d{2})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
 return m?Date.parse(m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')+'T'+m[4].padStart(2,'0')+':'+m[5]+':'+(m[6]||'00')+'+08:00'):NaN;
}
function p79HomePendingTiming(shift,date,scheduleData,now){
 const norm=v=>String(v||'').trim().toUpperCase();
 const roster=Array.isArray(scheduleData?.schedules)?scheduleData.schedules:[];
 let matched=roster.filter(r=>shift.empId&&norm(r.empId||r.id)===norm(shift.empId));
 if(matched.length!==1)matched=roster.filter(r=>shift.attNo&&norm(r.attNo||r.attendanceNo).replace(/^0+/,'')===norm(shift.attNo).replace(/^0+/,''));
 if(matched.length!==1)matched=roster.filter(r=>shift.name&&norm(displayPersonName(r.name||r.empName))===norm(displayPersonName(shift.name)));
 const record=matched.length===1?matched[0]:null,code=String(record?.schedule?.[date]||'').trim();
 const inMs=p79HomePunchMs(shift.clockIn?.timeStr);
 const ranges={早:[8,16],中:[16,24],晚:[24,32]};
 let hours=ranges[code];
 if(!hours){
  const m=code.match(/^(\d{1,2})(?::(\d{2}))?\s*[-~～至]\s*(\d{1,2})(?::(\d{2}))?$/);
  if(m){
   const begin=Number(m[1])+Number(m[2]||0)/60;let finish=Number(m[3])+Number(m[4]||0)/60;
   if(finish<=begin)finish+=24;
   if(begin<=32&&finish<=48&&Number(m[2]||0)<60&&Number(m[4]||0)<60)hours=[begin,finish];
  }
 }
 const base=Date.parse(date+'T00:00:00+08:00');
 let end=hours&&Number.isFinite(base)?base+hours[1]*3600000:NaN;
 if(Number.isFinite(end)){
  const meta=record?.schedule?.__meta?.[date]||{};
  if(meta.overtime===true||meta.overtimeReport||meta.restQuotaOvertime||meta.forEmpId){
   const m=String(meta.overtimeEnd||meta.overtimeReport?.endTime||'').match(/^(\d{1,2}):(\d{2})$/);
   if(m&&Number(m[1])<=24&&Number(m[2])<60){
    let finish=Number(m[1])+Number(m[2])/60;
    if(finish<=hours[0])finish+=24;
    if(finish>hours[1]&&finish<=48)end=base+finish*3600000;
   }
  }
 }
 // If the official shift is absent or inconsistent with clock-in, do not assume the shift ended.
 const reliable=Number.isFinite(end)&&Number.isFinite(inMs)&&end>inMs&&end-inMs<=24*3600000;
 const reviewAfter=reliable?end+60*60000:Number.isFinite(inMs)?inMs+24*3600000:NaN;
 return {shift:code,stillWorking:Number.isFinite(reviewAfter)&&now<reviewAfter,reviewAfter};
}
function analyzeAttendance(data,month,boundaryRecords,reviewOptions={}){
 if(!data||!Array.isArray(data.records))throw Error('考勤月份資料不完整');
 const records=data.records,uniquePeople=new Set(),peopleDays=new Set(),weeks=[0,0,0,0,0],seenWeeks=Array.from({length:5},()=>new Set());
 let punchIn=0,punchOut=0,other=0;const now=Number.isFinite(reviewOptions.now)?reviewOptions.now:Date.now();const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now)),todayPeople=new Set(),todayLatest=new Map();
 for(const r of records){
  const id=String(first(r,['empId','employeeId','attNo','name','employeeName'])||'').trim();
  if(id)uniquePeople.add(id);
  const day=attendanceDate(r);if(day.startsWith(month)){
   if(id&&/上班|簽到|clock.?in|check.?in/i.test(String(first(r,['type','action','status'])||'')))peopleDays.add(id+'|'+day);
   const week=Math.min(4,Math.max(0,Math.floor((Number(day.slice(8,10))-1)/7)));
   weeks[week]++;
   if(id&&/上班|簽到|clock.?in|check.?in/i.test(String(first(r,['type','action','status'])||'')))seenWeeks[week].add(id);
  }
  const status=String(first(r,['type','action','status'])||'');
  if(day===today&&id){if(/上班|簽到|clock.?in|check.?in/i.test(status))todayPeople.add(id);const stamp=String(first(r,['timeStr','datetime','dateTime','timestamp'])||'');if(!todayLatest.has(id)||stamp>todayLatest.get(id).stamp)todayLatest.set(id,{stamp,status})}
  if(/上班|簽到|clock.?in|check.?in/i.test(status))punchIn++;
  else if(/下班|簽退|clock.?out|check.?out/i.test(status))punchOut++;
  else other++;
 }
 const adjacent=boundaryRecords||data.boundaryRecords;
 const reviewShifts=root.P79AttendanceV6?.buildShifts?root.P79AttendanceV6.buildShifts(Array.isArray(adjacent)&&adjacent.length?records.concat(adjacent):records).filter(s=>{
  const date=String(s.accountingDateKey||s.dateKey||'').replaceAll('/','-');
  if(!date.startsWith(month+'-')||date>today||s.clockIn&&s.clockOut&&!s.timePrecisionIssue)return false;
   if(s.clockIn&&!s.clockOut&&!s.timePrecisionIssue&&p79HomePendingTiming(s,date,reviewOptions.scheduleData,now).stillWorking)return false;
   return date<today;
 }):null;
 const pendingDetails=reviewShifts===null?null:reviewShifts.map((s,i)=>({
  key:String(s.key||i),date:String(s.accountingDateKey||s.dateKey||'').replaceAll('/','-'),
  empId:String(s.empId||''),attNo:String(s.attNo??''),name:displayPersonName(s.name)||'姓名未提供',
  dept:String(s.dept||''),unit:String(s.unit||''),group:'',jobTitle:String(s.jobTitle||''),shift:p79HomePendingTiming(s,String(s.accountingDateKey||s.dateKey||'').replaceAll('/','-'),reviewOptions.scheduleData,now).shift,
  clockIn:String(s.clockIn?.timeStr||''),clockOut:String(s.clockOut?.timeStr||''),
  clockInRecordId:String(s.clockIn?.id??''),clockOutRecordId:String(s.clockOut?.id??''),
  reason:s.timePrecisionIssue?'原始打卡時間不完整':!s.clockIn&&!s.clockOut?'上下班皆無卡':!s.clockIn?'缺少上班卡':!s.clockOut?'缺少下班卡':'打卡時間待核',
  explanation:s.timePrecisionIssue?'原始打卡紀錄缺少完整時間，無法可靠核對上下班。':!s.clockIn?'目前只有下班打卡，系統沒有找到同一員工可配對的上班卡。':!s.clockOut?'目前只有上班打卡，系統沒有找到同一員工可配對的下班卡。':'此班次的打卡時間需要人工核對。',
  suggestion:s.timePrecisionIssue?'請確認原始日期與完整時分秒；補正後重新核對。':!s.clockIn?'請核對當日與前後跨日紀錄、工號及上下班卡方向；必要時補登上班卡。':!s.clockOut?'請核對當日與隔日的下班卡、打卡方向及工號；必要時補登下班卡。':'請核對班別與原始打卡。',
  pairReason:String(s.v6PairReason||''),note:String(s.noteText||'')
 })).sort((a,b)=>b.date.localeCompare(a.date)||a.name.localeCompare(b.name,'zh-TW'));
 return {recordCount:records.length,peopleCount:uniquePeople.size,personDays:peopleDays.size,
   punchIn,punchOut,other,weeks,today,todayCount:todayPeople.size,todayOnDuty:[...todayPeople].filter(id=>/上班|簽到|clock.?in|check.?in/i.test(todayLatest.get(id)?.status||'')).length,weeklyPeople:seenWeeks.map(s=>s.size),pendingShifts:pendingDetails===null?null:pendingDetails.length,pendingDetails};
}
function p79HomeScheduleObject(row){
 if(row?.schedule&&typeof row.schedule==='object'&&!Array.isArray(row.schedule))return row.schedule;
 for(const value of [row?.schedule,row?.scheduleJson,row?.fullScheduleJSON,row?.fullScheduleJson]){
  if(typeof value!=='string'||!value.trim())continue;
  try{const parsed=JSON.parse(value);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))return parsed;}catch(_){}
 }
 return {};
}
function p79HomeOvertimeDate(raw,report,month){
 const date=String(report?.overtimeDate||raw||'').trim().replaceAll('/','-');
 if(/^20\d{2}-\d{2}-\d{2}$/.test(date)){
  const parsed=Date.parse(date+'T00:00:00Z');
  return Number.isFinite(parsed)&&new Date(parsed).toISOString().slice(0,10)===date?date:'';
 }
 if(/^\d{1,2}$/.test(date)){
  const day=Number(date),candidate=month+'-'+String(day).padStart(2,'0');
  const parsed=Date.parse(candidate+'T00:00:00Z');
  if(day>=1&&day<=31&&Number.isFinite(parsed)&&new Date(parsed).toISOString().slice(0,10)===candidate)return candidate;
 }
 return '';
}
// This is the department DISPLAY label, not the fourth-level unit used for
// scheduling/cover eligibility. HR writes the current four-level organization
// independently of the legacy dept column. Read the closest parent first.
function homeOvertimeDepartment(person){
 if(!person||typeof person!=='object')return '';
 const sources=[person,person.orgHierarchy,person.organization,person.orgPath].filter(x=>x&&typeof x==='object'&&!Array.isArray(x));
 const level=aliases=>{
  for(const source of sources){
   if(!aliases.some(k=>Object.prototype.hasOwnProperty.call(source,k)))continue;
   return aliases.map(k=>typeof source[k]==='string'?source[k].trim():'').find(Boolean)||'';
  }
  return '';
 };
 return level(['office','businessOffice','offices'])||
  level(['division','businessDivision','divisions'])||
  level(['section','orgUnit','sections','unit'])||
  level(['headquarters','headquarter','headOffice'])||
  String(person.dept||person.department||'').trim();
}
function homeOvertimeEmployeeIndex(people){
 const result=new Map();
 for(const person of Array.isArray(people)?people:[]){
  const id=String(person?.empId||person?.employeeId||person?.id||'').trim().toUpperCase();
  if(id)result.set(id,result.has(id)?null:person); // Ambiguous IDs never borrow another person's organization.
 }
 return result;
}
function analyzeOvertime(data,month){
 if(!data||!Array.isArray(data.schedules))throw Error('排班月份資料不完整');
 const titles=new Map(),seen=new Set(),details=[];
 const roster=homeOvertimeEmployeeIndex(data.employees),master=homeOvertimeEmployeeIndex(data.currentEmployees),supplemental=homeOvertimeEmployeeIndex(data.supplementalEmployees);
 let hours=0,count=0,declaredSubmittedHours=0,convertedHours=0,missingConversion=0,officialCount=0,plannedCount=0,plannedHours=0;
 const key=v=>String(v??'').trim().toUpperCase();
 const ensure=title=>{if(!titles.has(title))titles.set(title,{title,hours:0,count:0,actualHours:0,convertedHours:0,officialCount:0,missingConversion:0});return titles.get(title);};
 // Only enrich existing authorized schedule employees/rows by exact ID.
 // Never add staff from the HR endpoint to the report scope, or merge by name.
 const personFor=id=>master.get(id)||roster.get(id)||supplemental.get(id)||null;
 const titleFor=person=>String(person?.jobTitle||person?.deptDetail||person?.position||person?.role||'').trim();
 for(const [id,e] of roster){
  const title=titleFor(personFor(id))||titleFor(e);
  if(title)ensure(title);
 }
 for(const row of data.schedules){
  const schedule=p79HomeScheduleObject(row),personnel=schedule.__personnel||{};
  const employeeId=key(row.empId||row.employeeId||row.id),person=personFor(employeeId);
  const title=titleFor(person)||
    String(row.jobTitle||row.deptDetail||row.position||row.role||personnel.jobTitle||personnel.role||'').trim()||'未設定職稱';
  const item=ensure(title);
  for(const [rawDate,meta] of Object.entries(schedule.__meta||{})){
   const r=meta?.overtimeReport;
   const date=p79HomeOvertimeDate(rawDate,r,month);
   if(!date.startsWith(month+'-')||!r?.id||seen.has(String(r.id))||
      r.deleted===true||r.isDeleted===true||r.revoked===true||r.cancelled===true||r.canceled===true||
      !!r.deletedAt||!!r.cancelledAt||!!r.canceledAt||meta?.overtimeExcluded===true||
      (meta?.overtimeRevocations||[]).some(x=>x?.confirmed===true&&String(x.reportId||'')===String(r.id))||
      /撤銷|刪除|取消|revoked|cancel/i.test(String(r.status||'')))continue;
   const h=num(r.declaredHours??r.rule?.declaredHours);
   if(h===null||h<0)continue;
   seen.add(String(r.id));hours+=h;count++;item.hours+=h;item.count++;
   // Only a persisted conversion on a formally submitted report is authoritative.
   // Do not derive historical payroll hours from today's rules, nor count plans.
   const planned=r.planned===true||/預排|尚未申報|待排/.test(String(r.status||''));
   const savedConverted=num(r.convertedHours);
   const converted=!planned&&savedConverted!==null&&savedConverted>=0?savedConverted:null;
   if(planned){plannedCount++;plannedHours+=h;}
   else{
    officialCount++;item.officialCount++;declaredSubmittedHours+=h;item.actualHours+=h;
    if(converted===null){missingConversion++;item.missingConversion++;}
    else{convertedHours+=converted;item.convertedHours+=converted;}
   }
   details.push({
    id:String(r.id),date,empId:employeeId,
    name:String(person?.name||person?.fullName||row.name||row.empName||personnel.name||'').trim()||'—',
    // An explicitly empty current master must not resurrect an old roster dept.
    dept:person?homeOvertimeDepartment(person):homeOvertimeDepartment(row),
    title,code:String(r.code||''),typeName:String(r.typeName||''),
    declaredHours:h,convertedHours:converted,planned,
    status:planned?'預排／待核對':'已申報'
   });
  }
 }
 const titleRows=[...titles.values()];
 return {month,hours,count,declaredSubmittedHours,convertedHours,missingConversion,officialCount,plannedCount,plannedHours,
  actualRows:titleRows.filter(r=>r.officialCount>0).map(r=>({title:r.title,hours:r.actualHours,count:r.officialCount})).sort((a,b)=>b.hours-a.hours||a.title.localeCompare(b.title,'zh-TW')),
  rows:titleRows.sort((a,b)=>b.hours-a.hours||a.title.localeCompare(b.title,'zh-TW')),
  convertedRows:titleRows.filter(r=>r.officialCount>0).map(r=>({title:r.title,hours:r.convertedHours,count:r.officialCount,missingConversion:r.missingConversion}))
   .sort((a,b)=>b.hours-a.hours||a.title.localeCompare(b.title,'zh-TW')),
  details:details.sort((a,b)=>b.date.localeCompare(a.date)||a.name.localeCompare(b.name,'zh-TW')||a.id.localeCompare(b.id))};
}
const api={analyzeVessels,analyzeAttendance,analyzeOvertime,attendanceDate,importTimestamp,shipCompletionTimestamp,shipCompletionDate,latestCompletedVessels,completedVesselsByNo,weeklyWindow,weeklyEfficiency,latestImportedVessels,shipScheduleRows,displayPersonName,isPeopleLeader,rosterGroup,assignPersonGroups};
if(typeof module==='object'&&module.exports)module.exports=api;
root.P79MonthlyDashboard=api;
if(!root.document)return;
let overtimeDisplayMode='actual',lastOvertimeData=null;
let vesselRefreshEpoch=0,overtimeRefreshEpoch=0,attendanceRefreshEpoch=0;
let homeOvertimeOrgSource=null,homeOvertimeOrgTimer=0,homeOvertimeOrgFlight=null,homeOvertimeOrgDirty=false,homeOvertimeOrgGeneration=0;
const homeOvertimeOrgEvents=new Set();
let loadedKey='',loading=false,sessionStamp='',pendingReviewItems=null,pendingReviewMonth='',pendingReviewDialog=null,pendingReviewSelection=-1,lastPendingReadAt=0,pendingReviewRefreshing=false,pendingReviewError='',pendingReviewVerifiedAt='';
function session(){try{return JSON.parse(root.sessionStorage.getItem('port79_user_session')||'null')}catch(_){return null}}
function permissions(){
 const s=session(),role=String(s?.adminRole||s?.role||'').toLowerCase();
 if(!s||s.punchOnly||!['admin','superadmin'].includes(role))return {vessel:false,attendance:false,schedule:false};
 if(role==='superadmin')return {vessel:true,attendance:true,schedule:true};
 const fine=s.finePermissions?.history||{};
 const allow=String(s.systemPermissions?.history||'none')!=='none';
 return {vessel:allow&&fine['vessel.view']===true,attendance:allow&&fine['attendance.view']===true,schedule:allow&&fine['schedule.view']===true};
}
function statusText(id,value){const e=$(id);if(e)e.textContent=value}
function setMetric(id,value){statusText(id,value)}
// 待核 KPI 僅依正式檢核結果變色。未知狀態不當作零筆，零筆不使用警示紅。
function setPendingReviewVisualState(state){
 const card=$('p79DashPendingReviewTrigger')||$('p79DashAnomalies')?.closest('.p79d-kpi');
 if(!card)return;
 const kind=['clear','pending','unverified'].includes(state)?state:'unverified';
 card.dataset.reviewState=kind;
 const icon=card.querySelector('.p79d-kpi-icon');
 if(icon)icon.textContent=kind==='clear'?'✓':kind==='pending'?'!':'?';
 card.setAttribute('aria-label',kind==='clear'?'本月沒有待核班次，點擊查看核對明細':kind==='pending'?'本月有打卡待核班次，點擊查看異常明細':'本月待核資料尚未核對完成，點擊查看明細');
}
function options(){return new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'long'}).format(new Date((month()||isoMonth())+'-01T00:00:00'))}
function month(){return $('p79DashMonth')?.value||isoMonth()}
function selectedMonthTitle(){const [y,m]=(month()||isoMonth()).split('-');return y+'年'+Number(m)+'月'}
function checkMonth(){const m=month();if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(m))throw Error('請選擇正確月份');return m}
function formatBars(id,values,labels){
 const container=$(id);if(!container)return;
 if(!values||!values.length||values.every(n=>n===0)){container.replaceChildren();container.textContent='這個月份沒有可繪製的資料';return}
 const max=Math.max(1,...values);
 container.innerHTML=values.map((v,i)=>'<div class="p79d-bar-col"><span class="p79d-bar-value">'+fmt(v)+'</span><span class="p79d-bar" style="height:'+Math.max(3,Math.round(90*v/max))+'px"></span><span class="p79d-bar-label">'+esc(labels[i]||'')+'</span></div>').join('');
}
function vesselTrend(v){
 const ranked=[...v.vessels].filter(x=>x.moves!==null).sort((a,b)=>b.moves-a.moves).slice(0,12).reverse();
 formatBars('p79DashShipBars',ranked.map(x=>x.moves),ranked.map(x=>x.name.length>8?x.name.slice(0,8)+'…':x.name));
}
function vesselTable(v){
 const el=$('p79DashShipRanking');if(!el)return;
 if(!v.vessels.length){el.innerHTML='<tr><td colspan="6">本月沒有船舶資料</td></tr>';return}
 const latest=completedVesselsByNo(v.vessels,Number.MAX_SAFE_INTEGER);
 el.innerHTML=latest.length?latest.map(s=>{const no=String(s.workingNo??'').trim(),day=String(s.completionDate||'');const completed=s.completedAt?String(s.completedAt).slice(5,16).replace('T',' ').replace('-','/'):day?day.slice(5).replace('-','/')+'（時間未記錄）':'—';return '<tr><td title="'+esc(no||'船舶管理未提供 No.')+'">'+esc(no||'—')+'</td><td>'+esc(s.name)+(s.chineseName?'（'+esc(s.chineseName)+'）':'')+'</td><td>'+esc(s.wharf||'—')+'</td><td>'+fmt(s.moves)+'</td><td>'+esc(completed)+'</td><td>'+fmt(s.rate,2)+'</td></tr>';}).join(''):'<tr><td colspan="6">本月沒有船舶資料</td></tr>';
}
function peopleTable(v){
 const el=$('p79DashPeopleRanking');if(!el)return;
 if(!v.people.length){el.innerHTML='<tr><td colspan="6">本月尚無可核對的個人作業明細</td></tr>';return}
 el.innerHTML=v.people.map((p,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(p.name)+'</td><td>'+fmt(p.moves)+'</td><td>'+fmt(p.hatches)+'</td><td>'+fmt(Number.isFinite(p.hours)&&p.hours>0?p.hours:null,2)+'</td><td>'+fmt(p.efficiency,2)+'</td></tr>').join('');
}
function showVessels(v){
 setMetric('p79DashShipCount',fmt(v.count));setMetric('p79DashMoves',fmt(v.moves));
 setMetric('p79DashContainers',fmt(v.containers));setMetric('p79DashGph',fmt(v.averageGph,2));setMetric('p79DashWorkHours',fmt(v.workHours,1));
 statusText('p79DashWorkHoursNote',v.timedRows<v.detailCount?'部分明細有有效工時':'依有效作業明細');
 vesselTable(v);vesselTrend(v);peopleTable(v);
 statusText('p79DashShipSource','已載入本月船舶歷史資料｜作業量為 Moves；效率為既有 GPH 欄位平均；缺少的欄位不以 0 代替。');
 root.P79ReferenceDashboard?.vessels(v);
 statusText('p79DashPersonSource','個人效率＝有有效工時的作業明細 Moves ÷ 對應工時（參考值）；未提供工時者顯示「—」。');
}
function renderHomeOvertimeList(data){
 const list=$('p79DashOvertimeRecords'),section=$('p79DashOvertimeList');
 if(!list||!section)return;
 // This screen is READ ONLY. The work-hours subsystem owns all mutations.
 if(!permissions().schedule){
  list.replaceChildren();section.hidden=true;return;
 }
 section.hidden=false;list.replaceChildren();
 const rows=Array.isArray(data?.details)?data.details:[];
 statusText('p79DashOvertimeCount','共 '+rows.length+' 筆（含預排）');
 if(!rows.length){
  const tr=root.document.createElement('tr'),td=root.document.createElement('td');
  td.colSpan=8;td.textContent=data?.sourceWarning?'即時加班資料尚未核對完成；歷史快照目前無可顯示紀錄':'本月沒有可查詢的加班申報紀錄';
  tr.append(td);list.append(tr);return;
 }
 for(const item of rows.slice(0,100)){
  const tr=root.document.createElement('tr');
  for(const value of [item.date,item.name,item.dept,item.title,
    item.code||item.typeName,item.declaredHours+' 小時',
    item.planned?'預排':item.convertedHours===null?'待換算':fmt(item.convertedHours,2)+' 小時',item.status]){
   const td=root.document.createElement('td');td.textContent=String(value||'—');tr.append(td);
  }
  list.append(tr);
 }
 if(rows.length>100)statusText('p79DashOvertimeCount',
  '共 '+rows.length+' 筆（含預排）；首頁先顯示最新100筆，完整明細請到加班管理');
}
// Only the verified work-hours filing engine may supply the actionable count.
function setHomeOvertimeReportCount(state,data){
 if(!homeOvertimeAllowed())state='denied';
 if(state==='ready'&&(data?.sourceWarning||!Number.isSafeInteger(data?.eligibleCount)||data.eligibleCount<0))state='unverified';
 const labels={
  loading:['讀取中','正在核對可申報紀錄…'],
  updating:['更新中','正在更新可申報筆數…'],
  unverified:['待核對','正式來源待核對，查看清單 ›'],
  error:['讀取失敗','統計待更新，查看清單 ›'],
  denied:['無申報權限','查看清單 ›']
 };
 const previous=Number.isSafeInteger(data?.previousCount)&&data.previousCount>=0;
 const values=state==='ready'?[data.eligibleCount+' 筆','可申報，查看清單 ›']:state!=='denied'&&previous
  ?[data.previousCount+' 筆（待更新）',(data?.reason||'上次核對筆數，非最新統計')+'，查看清單 ›']
  :['error','updating'].includes(state)&&data?.reason?[state==='error'?'讀取失敗':'更新中',data.reason+'，查看清單 ›']
  :labels[state]||labels.unverified;
 statusText('p79HomeOvertimeReportCount',values[0]);
 statusText('p79HomeOvertimeReportHint',values[1]);
}
function showOvertime(a){
 lastOvertimeData=a;
 const unverified=!!a.sourceWarning,missing=Number(a.missingConversion)||0,actual=overtimeDisplayMode==='actual';
 const value=unverified?'待核對':actual?fmt(a.declaredSubmittedHours,1):missing?'待換算':fmt(a.convertedHours,2);
 setMetric('p79DashOvertimeHours',value);
 setMetric('p79DashOvertimeUnit',unverified||!actual&&missing?'':'小時');
 statusText('p79DashOvertimeLabel','本月申報加班');
 const unreportedLong=unverified?'未申報／預排資料待核對':
  '另計：未申報／預排（已有紀錄） '+a.plannedCount+' 筆／'+fmt(a.plannedHours,1)+' 小時（不計入）';
 statusText('p79DashOvertimeUnreported',unverified?'未報待核':
  '未報／預排 '+a.plannedCount+'筆·'+fmt(a.plannedHours,1)+'h');
 $('p79DashOvertimeUnreported')?.setAttribute?.('title',unreportedLong);
 $('p79DashOvertimeLabel')?.setAttribute?.('title',actual?'本月已申報實際時數':'本月已申報換算時數');
 const note=unverified?'· 即時班表未核對；正式加班總數暫不可確認':
  missing?'· 已申報 '+a.officialCount+' 筆：實際 '+fmt(a.declaredSubmittedHours,1)+' 小時；其中 '+missing+' 筆缺換算值，換算總數待核對':
  '· 已申報 '+a.officialCount+' 筆：實際 '+fmt(a.declaredSubmittedHours,1)+' 小時 → 換算 '+fmt(a.convertedHours,2)+' 小時；另列未申報／預排 '+a.plannedCount+' 筆';
 statusText('p79DashScheduleSource',note);
 const buttons=$('p79DashOvertimeMode');
 buttons?.querySelectorAll?.('[data-overtime-mode]').forEach(btn=>{
  const active=btn.dataset.overtimeMode===overtimeDisplayMode;
  btn.classList.toggle('active',active);
  btn.setAttribute('aria-pressed',String(active));
 });
 renderHomeOvertimeList(a);
 root.P79ReferenceDashboard?.setOvertimeMode?.(overtimeDisplayMode);
 root.P79ReferenceDashboard?.setOvertimeReport(a);
}
function setOvertimeDisplayMode(mode){
 if(!['actual','converted'].includes(mode)||mode===overtimeDisplayMode)return;
 overtimeDisplayMode=mode;
 if(lastOvertimeData)showOvertime(lastOvertimeData);
 else{
  $('p79DashOvertimeMode')?.querySelectorAll?.('[data-overtime-mode]').forEach(btn=>{
   const active=btn.dataset.overtimeMode===mode;
   btn.classList.toggle('active',active);btn.setAttribute('aria-pressed',String(active));
  });
  statusText('p79DashOvertimeLabel','本月申報加班');
  $('p79DashOvertimeLabel')?.setAttribute?.('title',mode==='actual'?'本月已申報實際時數':'本月已申報換算時數');
  root.P79ReferenceDashboard?.setOvertimeMode?.(mode);
 }
}
function ensurePendingReview(){
 if(pendingReviewDialog)return;
 const card=$('p79DashAnomalies')?.closest('.p79d-kpi');if(!card)return;
 const nativeButton=card.tagName==='BUTTON';
 if(!nativeButton){card.tabIndex=0;card.setAttribute('role','button');}
 card.setAttribute('aria-haspopup','dialog');card.setAttribute('aria-label','查看本月打卡待核錯誤與原因');card.classList.add('p79-review-card');
 card.addEventListener('click',openPendingReview);
 if(!nativeButton)card.addEventListener('keydown',e=>{if(e.target===card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();openPendingReview();}});
 const style=root.document.createElement('style');
 style.textContent=[
 '.p79-review-card{cursor:pointer}.p79-review-card:hover{box-shadow:0 6px 20px #15375c25}',
 '.p79-review-card:focus-visible{outline:3px solid #2463ae;outline-offset:2px}',
 '.p79-review-head-note{font-size:12px;color:#5b6e84;line-height:1.6;margin:6px 0 12px}',
 '.p79-review-detail p{line-height:1.65;margin:9px 0;padding:10px 12px;border:1px solid #dde9f5;border-radius:8px}',
 '.p79-review-detail .p79-review-cause{background:#fff8ed;color:#875017;border-color:#f9d2a5}',
 '.p79-review-detail .p79-review-advice{background:#eff7ff;color:#194e7f;border-color:#bedcfa}',
 '.p79-review-detail p b{display:block;margin-bottom:4px}',
 '.p79-review-status{display:block;font-size:12px;color:#526883;margin:3px 0}',
 '#p79PendingReviewDialog{width:min(1050px,calc(100vw - 24px));max-height:85vh;border:0;border-radius:14px;padding:0;background:#fff;color:#17365b;box-shadow:0 20px 60px #0005}',
 '#p79PendingReviewDialog::backdrop{background:#12243e99}',
 '.p79-review-wrap{padding:20px;max-height:85vh;overflow:auto}',
 '.p79-review-head{display:flex;justify-content:space-between;gap:16px;align-items:center}',
 '.p79-review-head h2{margin:0;font-size:19px}',
 '.p79-review-head button{cursor:pointer;padding:7px 11px;border:0;border-radius:7px;background:#edf2f8}',
 '.p79-review-sub{color:#697b91;margin:7px 0 14px;font-size:13px}',
 '.p79-review-scroll{width:100%;overflow:auto}',
 '.p79-review-table{border-collapse:collapse;width:100%;min-width:790px;font-size:13px}',
 '.p79-review-table th,.p79-review-table td{padding:10px;text-align:left;border-bottom:1px solid #e4e9f0;white-space:nowrap}',
 '.p79-review-table th{background:#eff5fb;color:#365370}',
 '.p79-review-table tbody tr{cursor:pointer}.p79-review-table tbody tr:hover,.p79-review-table tbody tr:focus,.p79-review-table tbody tr.selected{background:#eaf4ff;outline:0}',
 '.p79-review-issue{color:#c04b3a;font-weight:700}',
 '.p79-review-detail{margin-top:14px;padding:14px;background:#f7fafd;border:1px solid #dce7f3;border-radius:9px}',
 '.p79-review-detail dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:9px 16px;margin:10px 0}',
 '.p79-review-detail dt{font-size:12px;color:#61738b}',
 '.p79-review-detail dd{margin:3px 0 0;overflow-wrap:anywhere}',
 '.p79-review-detail button{border:0;background:#1d62ad;color:white;border-radius:7px;padding:9px 13px;cursor:pointer}',
 '.p79-review-empty{text-align:center;padding:18px;color:#62748b}'
 ].join('\n');root.document.head.appendChild(style);
 pendingReviewDialog=root.document.createElement('dialog');pendingReviewDialog.id='p79PendingReviewDialog';
 pendingReviewDialog.setAttribute('aria-labelledby','p79PendingReviewTitle');
 pendingReviewDialog.innerHTML='<div class="p79-review-wrap"><header class="p79-review-head"><h2 id="p79PendingReviewTitle">本月打卡待核明細</h2><button type="button" data-review-close aria-label="關閉明細">✕</button></header><p class="p79-review-sub" id="p79PendingReviewCaption"></p><span class="p79-review-status" id="p79PendingReviewFreshness"></span><p class="p79-review-head-note">待核是系統自動偵測的打卡配對問題，不等於認定員工缺勤。請確認原始紀錄後再修正。</p><div id="p79PendingReviewRows"></div></div>';
 root.document.body.appendChild(pendingReviewDialog);
 pendingReviewDialog.addEventListener('click',e=>{
  if(e.target===pendingReviewDialog||e.target.closest('[data-review-close]')){pendingReviewDialog.close();return;}
  if(e.target.closest('[data-review-attendance]')){if(permissions().attendance&&typeof root.launchSystem==='function')root.launchSystem('attendance');return;}
  const row=e.target.closest('[data-review-index]');
  if(row){pendingReviewSelection=Number(row.dataset.reviewIndex);renderPendingReview();}
 });
 pendingReviewDialog.addEventListener('keydown',e=>{
  const row=e.target.closest('[data-review-index]');
  if(row&&(e.key==='Enter'||e.key===' ')){e.preventDefault();pendingReviewSelection=Number(row.dataset.reviewIndex);renderPendingReview();}
 });
}
function openPendingReview(){
 if(!permissions().attendance)return;
 ensurePendingReview();if(!pendingReviewDialog)return;
 // 未完成即時核對以前，不再先展示可能過期的快取異常名單。
 pendingReviewItems=null;pendingReviewSelection=-1;pendingReviewError='';pendingReviewVerifiedAt='';
 setMetric('p79DashAnomalies','—');
 setPendingReviewVisualState('unverified');
 statusText('p79DashReviewHint','正在核對雲端正式考勤…');
 renderPendingReview();if(!pendingReviewDialog.open)pendingReviewDialog.showModal();
 refreshPendingReviewFromCloud();
}
async function refreshPendingReviewFromCloud(){
 if(pendingReviewRefreshing||!permissions().attendance||!pendingReviewDialog?.open)return;
 const ym=month(),token=root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'',empId=String(session()?.empId||'');
 if(!token||!empId){pendingReviewError='管理員登入資料不足';renderPendingReview();return;}
 pendingReviewRefreshing=true;pendingReviewError='';renderPendingReview();
 try{
  const epoch=attendanceRefreshEpoch;
  const data=await requestHomeAttendance(ym,token);
  if(epoch!==attendanceRefreshEpoch||!pendingReviewDialog.open||month()!==ym||session()?.empId!==empId||
    (root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'')!==token||!permissions().attendance)return;
  if(!Array.isArray(data.records))throw Error('雲端考勤明細格式不完整');
  const scheduleData=permissions().schedule?await request('schedule',ym,token,true).catch(()=>null):null;
  const leaveData=await requestApprovedLeave(token).catch(()=>null);
  const checked=await verifyAttendancePendingWithOfficial(data,ym,token,scheduleData);
  if(epoch!==attendanceRefreshEpoch||month()!==ym||homeOvertimeToken()!==token)return;
  showAttendance(checked);
  await renderVerifiedHomePunch(checked.boundaryError?null:data,scheduleData,ym,leaveData,token);
  if(scheduleData)enrichPendingReview(scheduleData);
  if(checked.boundaryError)pendingReviewError=checked.boundaryError;
  pendingReviewVerifiedAt=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date());
  lastPendingReadAt=Date.now();
 }catch(error){pendingReviewError=String(error?.message||error);}
 finally{pendingReviewRefreshing=false;renderPendingReview();}
}
function renderPendingReview(){
 if(!pendingReviewDialog||!permissions().attendance)return;
 const rows=pendingReviewItems,monthKey=pendingReviewMonth||month();
 statusText('p79PendingReviewFreshness',pendingReviewRefreshing?'正在核對雲端正式考勤…':pendingReviewError?'雲端重新核對失敗：'+pendingReviewError:pendingReviewVerifiedAt?'最近核對：'+pendingReviewVerifiedAt:'依首頁已載入的考勤資料');
 statusText('p79PendingReviewTitle',monthKey.slice(0,4)+'年'+Number(monthKey.slice(5))+'月打卡待核明細');
 statusText('p79PendingReviewCaption',Array.isArray(rows)?'共 '+rows.length+' 筆待核班次，點擊一列即可查看完整資訊':'考勤資料尚未完成載入');
 const host=$('p79PendingReviewRows');if(!host)return;
 if(!Array.isArray(rows)){host.innerHTML='<p class="p79-review-empty">考勤明細尚未讀齊，請更新首頁資料。</p>';return;}
 if(!rows.length){host.innerHTML='<p class="p79-review-empty">所選月份目前沒有待核班次。</p>';return;}
 if(pendingReviewSelection>=rows.length)pendingReviewSelection=-1;
 const selected=rows[pendingReviewSelection];
 host.innerHTML='<div class="p79-review-scroll"><table class="p79-review-table"><thead><tr><th>日期</th><th>員工姓名</th><th>工號／考勤號</th><th>部門／組別</th><th>班別</th><th>上班卡</th><th>下班卡</th><th>待核原因</th></tr></thead><tbody>'+
 rows.map((r,i)=>'<tr data-review-index="'+i+'" tabindex="0" class="'+(i===pendingReviewSelection?'selected':'')+'"><td>'+esc(r.date)+'</td><td>'+esc(r.name)+'</td><td>'+esc(r.empId||r.attNo||'—')+'</td><td>'+esc([r.dept,r.unit,r.group].filter(Boolean).join('／')||'—')+'</td><td>'+esc(r.shift||'—')+'</td><td>'+esc(r.clockIn||'—')+'</td><td>'+esc(r.clockOut||'—')+'</td><td class="p79-review-issue">'+esc(r.reason)+'</td></tr>').join('')+
 '</tbody></table></div>'+
 (selected?'<section class="p79-review-detail"><strong>'+esc(selected.name)+'｜'+esc(selected.date)+'｜'+esc(selected.reason)+'</strong><dl>'+
 [['工號',selected.empId],['考勤號',selected.attNo],['部門',selected.dept],['組別',selected.group],['班別',selected.shift],['職稱',selected.jobTitle],['上班卡時間',selected.clockIn],['下班卡時間',selected.clockOut],['上班卡紀錄ID',selected.clockInRecordId],['下班卡紀錄ID',selected.clockOutRecordId],['備註',selected.note]].map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value||'—')+'</dd></div>').join('')+
 '</dl><p class="p79-review-cause"><b>系統為什麼列為待核？</b>'+esc(selected.explanation||selected.reason)+'</p><p class="p79-review-advice"><b>建議核對方式</b>'+esc(selected.suggestion||'請核對原始打卡紀錄與班別。')+'</p><button type="button" data-review-attendance>前往考勤管理核對 ›</button></section>':'<p class="p79-review-empty">選取上方紀錄即可查看打卡明細。</p>');
}
function enrichPendingReview(data){
 if(!Array.isArray(pendingReviewItems)||!Array.isArray(data?.schedules))return;
 const norm=v=>String(v||'').trim().toUpperCase();
 for(const item of pendingReviewItems){
  const ids=data.schedules.filter(r=>item.empId&&norm(r.empId||r.id)===norm(item.empId));
  const att=data.schedules.filter(r=>item.attNo&&norm(r.attNo||r.attendanceNo)===norm(item.attNo));
  const names=data.schedules.filter(r=>item.name&&norm(displayPersonName(r.name))===norm(item.name));
  const match=ids.length===1?ids[0]:att.length===1?att[0]:names.length===1?names[0]:null;
  if(!match)continue;
  item.shift=String(match.schedule?.[item.date]||'');
  item.dept=item.dept||String(match.dept||'');
  item.unit=item.unit||String(match.unit||'');
  item.group=String(match.schedule?.__personnel?.group||match.group||'');
 }
 if(pendingReviewDialog?.open)renderPendingReview();
}
// 首頁停留與切回視窗時，不自動刷新待核資料；點待核卡或手動更新才重讀雲端。
function showAttendance(a){
 setPendingReviewVisualState(a.boundaryError||!Number.isFinite(a.pendingShifts)?'unverified':a.pendingShifts===0?'clear':'pending');
 pendingReviewItems=a.pendingDetails;pendingReviewMonth=month();pendingReviewSelection=Array.isArray(a.pendingDetails)&&a.pendingDetails.length?0:-1;lastPendingReadAt=Date.now();
 statusText('p79DashReviewHint',a.boundaryError?'正式資料核對未完成 ›':a.pendingShifts===null?'資料尚未載入':a.pendingShifts>0?'點擊查看 '+a.pendingShifts+' 筆異常原因 ›':'已核對：無待核班次 ›');
 setMetric('p79DashAttendancePeople',fmt(a.peopleCount));
 setMetric('p79DashPunchRecords',fmt(a.recordCount));
 setMetric('p79DashPersonDays',fmt(a.personDays));
 setMetric('p79DashPunchIns',fmt(a.punchIn));setMetric('p79DashAnomalies',fmt(a.pendingShifts));
 const total=a.punchIn+a.punchOut+a.other;
 const percentage=total?Math.round(100*a.punchIn/total):null;
 const donut=$('p79DashDonut');
 if(donut)donut.style.setProperty('--p79d-donut-angle',String(percentage??0)+'%');
 setMetric('p79DashDonutRate',percentage===null?'—':percentage+'%');
 setMetric('p79DashPunchLegend','上班卡 '+fmt(a.punchIn)+' 筆／下班卡 '+fmt(a.punchOut)+' 筆／其他 '+fmt(a.other)+' 筆');
 formatBars('p79DashAttendanceBars',a.weeks,['第1週','第2週','第3週','第4週','第5週']);
 statusText('p79DashAttendanceSource',a.boundaryError?'考勤待核尚未完成即時核對：'+a.boundaryError:'依正式打卡紀錄統計；出勤人日以有上班卡的日期計算。');
 root.P79ReferenceDashboard?.attendance(a,month());
 if(pendingReviewDialog?.open)renderPendingReview();
}
function reset(){
 ++overtimeRefreshEpoch;
 lastOvertimeData=null;
 homeOvertimeOrgSource=null;homeOvertimeOrgDirty=false;++homeOvertimeOrgGeneration;
 if(homeOvertimeOrgTimer)root.clearTimeout(homeOvertimeOrgTimer);homeOvertimeOrgTimer=0;
 statusText('p79DashOvertimeUnreported','未申報／預排資料待讀取');
 root.P79HomeEarlyPunchAlert?.reset();
 const list=$('p79DashOvertimeRecords'),section=$('p79DashOvertimeList');
 if(list)list.replaceChildren();
 if(section)section.hidden=true;
 setPendingReviewVisualState('unverified');
 pendingReviewItems=null;pendingReviewMonth='';pendingReviewSelection=-1;pendingReviewError='';pendingReviewVerifiedAt='';if(pendingReviewDialog?.open)pendingReviewDialog.close();
 statusText('p79DashReviewHint','點擊查看異常原因 ›');
 for(const id of ['p79DashOvertimeHours','p79DashAnomalies','p79DashWorkHours','p79DashShipCount','p79DashMoves','p79DashContainers','p79DashGph','p79DashAttendancePeople','p79DashPunchRecords','p79DashPersonDays','p79DashPunchIns','p79DashDonutRate'])setMetric(id,'—');
 for(const id of ['p79DashShipRanking','p79DashPeopleRanking']){const el=$(id);if(el)el.innerHTML='<tr><td colspan="6">等待月份資料</td></tr>'}
 for(const id of ['p79DashShipBars','p79DashAttendanceBars']){const el=$(id);if(el)el.textContent='等待載入'}
 setMetric('p79DashPunchLegend','尚未讀取考勤資料');
 const donut=$('p79DashDonut');if(donut)donut.style.setProperty('--p79d-donut-angle','0%');
 root.P79ReferenceDashboard?.reset();
}
function accessError(){return '目前登入身分沒有此類歷史資料的檢視權限，請由權限管理員確認。'}
// The missing-punch audit must use the same *official* leave source as HR
// summaries. A failed/unauthorized leave read never means "no approved leave".
async function requestApprovedLeave(token,timeoutMs=30000){
 const current=session(),role=String(current?.adminRole||current?.role||'').toLowerCase();
 if(role!=='superadmin'&&!['view','manage'].includes(String(current?.systemPermissions?.leave)))
  throw Error('目前帳號沒有正式請假紀錄檢視權限');
 const raw=String(root.sessionStorage.getItem('port79_gas_url')||'');
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(raw))throw Error('請假資料連線未驗證');
 const url=new URL(raw);url.searchParams.set('action','getLeaveData');url.searchParams.set('token',token);
 url.searchParams.set('_',String(Date.now()));
 const controller=new AbortController(),timer=root.setTimeout(()=>controller.abort(),timeoutMs);
 try{
  const response=await root.fetch(url.toString(),{cache:'no-store',signal:controller.signal}),data=await response.json();
  if(!response.ok||data?.ok!==true||!Array.isArray(data.leaveRecords))
   throw Error(data?.error||'核准請假紀錄尚未讀齊');
  // The employee list is optional for this read-only absence check.
  return {...data,employees:Array.isArray(data.employees)?data.employees:[]};
 }finally{root.clearTimeout(timer);}
}
async function request(kind,ym,token,forceCloud,timeoutMs=90000){
 const base=String(root.sessionStorage.getItem('port79_gas_url')||'').trim();
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(base))throw Error('尚未取得已驗證的資料服務網址');
 const url=new URL(base);url.searchParams.set('action','historyGetMonthData');url.searchParams.set('type',kind);url.searchParams.set('month',ym);
 url.searchParams.set('token',token);url.searchParams.set('gcToken',token);
 if(!root.P79HistoryRead?.read)throw Error('歷史資料唯讀模組尚未載入');
 return root.P79HistoryRead.read(url.toString(),{forceCloud:forceCloud===true||(kind==='vessel'&&ym===taipeiDay().slice(0,7)),timeoutMs}).then(data=>{
  if(data.month&&String(data.month)!==ym)throw Error('雲端回傳月份與選取月份不同，已拒絕顯示');
  return data;
 });
}
// 本月加班必須以正式雲端班表為主，不能只讀可能尚未更新的歷史月份快照。
// Preview only a valid, scoped, unexpired IndexedDB entry. Never launch a
// second history cloud read just to make the pending-punch card look fast.
async function previewHomeMonth(kind,ym,token){
 const base=String(root.sessionStorage.getItem('port79_gas_url')||'').trim();
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(base)||
    !root.Port79DataCache?.getHistoryPreview)return null;
 const url=new URL(base);
 url.searchParams.set('action','historyGetMonthData');
 url.searchParams.set('type',kind);
 url.searchParams.set('month',ym);
 url.searchParams.set('token',token);
 url.searchParams.set('gcToken',token);
 const preview=await Promise.race([
  root.Port79DataCache.getHistoryPreview(url.toString()).catch(()=>null),
  new Promise(resolve=>root.setTimeout(()=>resolve(null),1200))
 ]);
 if(!preview||preview.ok!==true||preview.month&&String(preview.month)!==ym)return null;
 return preview;
}
async function requestHomeCurrentSchedule(ym,token,timeoutMs=25000){
 const base=String(root.sessionStorage.getItem('port79_gas_url')||'').trim();
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(base))throw Error('尚未取得已驗證的班表服務網址');
 const url=new URL(base);
 url.searchParams.set('action','getScheduleDataSecure');
 url.searchParams.set('gcToken',token);
 url.searchParams.set('month',ym);
 url.searchParams.set('_',String(Date.now()));
 const controller=new AbortController(),timer=root.setTimeout(()=>controller.abort(),timeoutMs);
 try{
  const response=await root.fetch(url.toString(),{cache:'no-store',redirect:'follow',signal:controller.signal});
  const data=await response.json();
  if(!response.ok||data?.ok!==true||!Array.isArray(data.schedules)||
     data.month&&String(data.month)!==ym)throw Error(data?.error||'正式班表回傳資料不完整或月份不符');
  return {...data,month:ym,p79HomeScheduleSource:'live'};
 }finally{root.clearTimeout(timer);}
}
// Let the current month's live roster and an explicitly provisional historical
// roster race, rather than waiting for two consecutive network timeouts.
function pendingAuditSchedule(ym,token){
 
 const live=requestHomeCurrentSchedule(ym,token,12000);
 const historical=request('schedule',ym,token,false,13000).then(data=>({
  ...data,p79HomeScheduleSource:'history-fallback',
  p79HomeLiveWarning:'即時班表待核對；目前僅供候選比對'
 }));
 return {initial:Promise.any([live,historical]),live};
}
async function requestHomeOvertimeSchedule(ym,token,forceCloud=false,timeoutMs=90000){
 
 try{return await requestHomeCurrentSchedule(ym,token,Math.min(25000,timeoutMs));}
 catch(error){
  // 即時來源失敗時保留歷史月份唯讀備援，但不允許把快照零筆說成當月確定無加班。
  const fallback=await request('schedule',ym,token,true,timeoutMs);
  return {...fallback,p79HomeScheduleSource:'history-fallback',
   p79HomeLiveWarning:'正式即時班表未核對完成：'+String(error?.message||error)};
 }
}
// 每月 1 日的下班卡可能對應上月最後一天的夜班上班卡。
// 歷史 API 的跨月鄰界讀取失敗時，不可把「未找到本月上班卡」直接認定為異常。
// 這裡只做唯讀跨月複查；其他首頁指標仍只依原月份資料計算。
// 重驗只用已正式配對的原始紀錄消除假陽性，絕不憑時間猜測或更動打卡。
function reconcilePendingAgainstOfficial(summary,officialRecords){
 if(!Array.isArray(summary?.pendingDetails)||!Array.isArray(officialRecords)||!root.P79AttendanceV6?.buildShifts)return summary;
 const paired=root.P79AttendanceV6.buildShifts(officialRecords).filter(s=>s.clockIn&&s.clockOut&&!s.timePrecisionIssue);
 const norm=v=>String(v||'').replace(/\s+/g,'').toUpperCase();
 const time=v=>{
  const n=root.P79AttendanceV6.normalizeTime(String(v||''));
  const t=Date.parse(n.replace(/\//g,'-').replace(' ','T')+'+08:00');
  return Number.isFinite(t)?t:NaN;
 };
 const samePerson=(a,b)=>a.empId&&b.empId?norm(a.empId)===norm(b.empId):
   a.attNo&&b.attNo?norm(a.attNo).replace(/^0+/,'')===norm(b.attNo).replace(/^0+/,''):false;
 const details=summary.pendingDetails.filter(r=>{
  const side=r.clockIn?'clockIn':'clockOut',eventTime=time(r[side]);
  if(!Number.isFinite(eventTime))return true;
  // 同員工、同一側打卡且 15 分鐘內相鄰重複刷卡，正式已配對班次優先。
  const verified=paired.some(s=>samePerson(r,s)&&Number.isFinite(time(s[side]?.timeStr))&&
    Math.abs(time(s[side].timeStr)-eventTime)<=15*60*1000);
  return !verified;
 });
 return {...summary,pendingDetails:details,pendingShifts:details.length,verifiedFromOfficial:true};
}
async function requestOfficialAttendanceAudit(action,ym,token,timeoutMs=25000){
 const base=String(root.sessionStorage.getItem('port79_gas_url')||'').trim();
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(base))throw Error('無法驗證正式考勤資料服務網址');
 const url=new URL(base);
 url.searchParams.set('action',action);url.searchParams.set('month',ym);
 url.searchParams.set('token',token);url.searchParams.set('gcToken',token);
 url.searchParams.set('fresh','1');
 if(!root.P79HistoryRead?.read)throw Error('正式考勤唯讀模組未載入');
 const data=await root.P79HistoryRead.read(url.toString(),{forceCloud:true,timeoutMs});
 if(!Array.isArray(data.records)||data.month&&String(data.month)!==ym)throw Error('正式考勤回傳資料不完整或月份不符');
 return data;
}
// Only reuse an in-flight or just-completed formal read for the same identity,
// selected physical month and mutation generation; do not promote a history snapshot.
const homeOfficialReads=new Map();
function homeOfficialMonth(ym,token){
 const identity=homeCountIdentity(),key=JSON.stringify([identity,ym,attendanceRefreshEpoch]);
 const prior=homeOfficialReads.get(key);
 if(prior&&(!prior.finished||Date.now()-prior.finished<10000))return prior.promise;
 const entry={finished:0,promise:null};
 entry.promise=Promise.all([
  requestOfficialAttendanceAudit('getAttendanceMainDirect',ym,token),
  requestOfficialAttendanceAudit('getAttendanceMonthRaw',ym,token)
 ]).then(([main,raw])=>{
  if(identity!==homeCountIdentity()||key!==JSON.stringify([identity,ym,attendanceRefreshEpoch]))throw Error('資料版本或登入範圍已變更');
  // Main/direct is the official version of a conflicting same-ID event.
  // Preserve genuinely distinct raw events and all correction lineage.
  const rows=new Map();
  for(const r of [...raw.records,...main.records]){
   if(!r||typeof r!=='object')continue;
   const day=attendanceDate(r);if(day&&!day.startsWith(ym+'-'))continue;
   const id=String(r.id??'').trim();
   const person=String(r.empId||r.employeeId||r.attNo||r.attendanceNo||'').trim().toUpperCase();
   const key=id?'id:'+person+'|'+id:'record:'+JSON.stringify(r);
   rows.set(key,r);
  }
  entry.finished=Date.now();
  return {month:ym,records:[...rows.values()],main,raw};
 }).catch(error=>{if(homeOfficialReads.get(key)===entry)homeOfficialReads.delete(key);throw error;});
 homeOfficialReads.set(key,entry);
 if(homeOfficialReads.size>12)homeOfficialReads.delete(homeOfficialReads.keys().next().value);
 return entry.promise;
}
function offsetHomeMonth(ym,offset){
 return new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7))-1+offset,1)).toISOString().slice(0,7);
}
async function requestHomeAttendance(ym,token){
 const current=await homeOfficialMonth(ym,token),boundaryRecords=[],errors=[];
 const previousDay=new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7))-1,0)).toISOString().slice(0,10);
 const next=offsetHomeMonth(ym,1),neighbors=[];
 if(current.records.some(r=>attendanceDate(r)===ym+'-01'&&/下班|簽退|clock.?out|check.?out/i.test(String(first(r,['type','action','status'])||''))))
  neighbors.push([offsetHomeMonth(ym,-1),previousDay]);
 if(next<=taipeiDay().slice(0,7))neighbors.push([next,next+'-01']);
 await Promise.all(neighbors.map(async ([m,d])=>{
  try{const data=await homeOfficialMonth(m,token);boundaryRecords.push(...data.records.filter(r=>attendanceDate(r)===d));}
  catch(error){errors.push(m+'：'+String(error?.message||error));}
 }));
 return {...current,official:true,boundaryRecords,boundaryError:errors.join('；')};
}
async function verifyAttendancePendingWithOfficial(data,ym,token,scheduleData){
 if(data.official){
  const summary=analyzeAttendance(data,ym,null,{scheduleData});
  return data.boundaryError?{...summary,pendingDetails:null,pendingShifts:null,boundaryError:data.boundaryError}:summary;
 }
 let result=await reconcileAttendanceBoundary(data,ym,token,true,scheduleData);
 if(result.pendingShifts===0)return result;
 // 歷史資料快取可能保留已補卡前的舊結果。再讀「正式主表」無快取核對。
 // 主表無法確認時，以全來源無損資料複核；任何查詢失敗都不把舊名單當真。
 const errors=[];
 for(const action of ['getAttendanceMainDirect','getAttendanceMonthRaw']){
  try{
   const official=await requestOfficialAttendanceAudit(action,ym,token);
   result=reconcilePendingAgainstOfficial(result,official.records);
   if(result.pendingShifts===0)return result;
  }catch(error){errors.push(action+': '+String(error?.message||error));}
 }
 if(errors.length){
  return {...result,pendingDetails:null,pendingShifts:null,boundaryError:'雲端複核未完成；'+errors.join('；')};
 }
 return result;
}
async function reconcileAttendanceBoundary(data,ym,token,forceCloud,scheduleData){
 const initial=analyzeAttendance(data,ym,null,{scheduleData});
 if(!Array.isArray(initial.pendingDetails)||!initial.pendingDetails.some(r=>r.date===ym+'-01'&&!r.clockIn&&r.clockOut))return initial;
 const lastPrevDay=new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7))-1,0)).toISOString().slice(0,10);
 try{
  const previous=await request('attendance',lastPrevDay.slice(0,7),token,true);
  if(!Array.isArray(previous.records))throw Error('上月正式考勤格式不完整');
  const neighbors=previous.records.filter(r=>attendanceDate(r)===lastPrevDay);
  if(!neighbors.length)throw Error('無法取得上月最後一天正式打卡資料');
  return analyzeAttendance(data,ym,neighbors,{scheduleData});
 }catch(error){
  // 查不到上月資料只能標為「未核對」，不能把跨月正常班次灌進異常統計。
  return {...initial,pendingDetails:null,pendingShifts:null,boundaryError:String(error?.message||error)};
 }
}
// Same authenticated rest auditor used by the scheduling calendar. Read-only:
// do not write punches, roster, approved leave or overtime reports.
async function verifiedHomeRestEvidence(scheduleData,ym,token){
 if(!Array.isArray(scheduleData?.schedules)||!root.P79ScheduleRestEvidence?.create||
    !root.P79RestAttendance||!root.P79SchedulePunchRestore?.displayShiftFromClockIn||
    !root.P79AttendanceV6?.buildShifts||!root.P79AttendanceV6?.normalizeTime)return null;
 const norm=v=>String(v??'').trim().toUpperCase();
 const master=new Map((scheduleData.employees||[]).map(p=>[norm(p.empId||p.id),p]));
 const schedules=scheduleData.schedules.filter(r=>norm(r.empId||r.id)&&r.schedule&&typeof r.schedule==='object')
  .map(r=>({...r,empId:norm(r.empId||r.id)}));
 const people=schedules.map(row=>{
  const p=master.get(row.empId)||{};
  return {id:row.empId,name:row.name||p.name||'',
   attNo:row.attNo||row.attendanceNo||p.attNo||p.attendanceNo||'',
   startDate:row.startDate||p.startDate||''};
 });
 if(!people.length)return null;
 const authenticated=()=>root.sessionStorage.getItem('port79_user_token')||
  root.sessionStorage.getItem('port79_admin_token')||'';
 const clock=record=>{
  const n=root.P79AttendanceV6.normalizeTime(String(record?.timeStr||
    record?.['出勤時間']||record?.datetime||''));
  if(!/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(n))return NaN;
  return Date.parse(n.replaceAll('/','-').replace(' ','T')+'+08:00');
 };
 const client=root.P79ScheduleRestEvidence.create({
  token:()=>authenticated()===token?token:'',
  employees:()=>people,schedules:()=>schedules,
  dateEligible:(person,date)=>{
   const start=String(person.startDate||'').replaceAll('/','-').slice(0,10);
   return !/^\d{4}-\d{2}-\d{2}$/.test(start)||date>=start;
  },
  buildShifts:rows=>root.P79AttendanceV6.buildShifts(rows),
  timestamp:clock,leaveDates:()=>[],
  shiftForSession:row=>root.P79SchedulePunchRestore.displayShiftFromClockIn(row.clockIn,row.clockOut),
  now:()=>Date.now(),update:()=>{},
  read:async month=>{
   const {main,raw}=await homeOfficialMonth(month,token);
   if(authenticated()!==token)throw Error('核對期間登入身分已改變');
   if(main.records.length===0&&raw.records.length>0)
    return {...raw,absenceReferenceRecords:null,absenceReferenceError:'正式主表未完整取得，原始資料僅能依完整度核實'};
   return {...main,absenceReferenceRecords:raw.records,absenceReferenceError:''};
  }
 });
 try{
  const evidence=await client.refresh(ym);
  return authenticated()===token&&evidence?.complete===true?evidence:null;
 }catch(error){return null;} // Unknown evidence never becomes missing or writes.
}
async function renderVerifiedHomePunch(attendance,schedule,ym,leaveData,token){
 // Publish known punch pairs immediately; the shared rest proof settles unknown days asynchronously.
 if(month()!==ym||!session()||!permissions().attendance||!permissions().schedule)return;
 if((root.sessionStorage.getItem('port79_user_token')||
     root.sessionStorage.getItem('port79_admin_token')||'')!==token)return;
 root.P79HomeEarlyPunchAlert?.render(attendance,schedule,ym,{leaveData,preview:!!attendance?.boundaryError,provisionalReason:attendance?.boundaryError,resolveRestEvidence:()=>verifiedHomeRestEvidence(schedule,ym,token)});
}
async function refreshImportedVessels(){
 const s=session(),p=permissions();if(!s||!p.vessel||!$('systems')?.classList.contains('show'))return;
 const ym=checkMonth(),token=root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'',account=String(s.empId||'');if(!token)return;
 const epoch=++vesselRefreshEpoch;
 const valid=()=>epoch===vesselRefreshEpoch&&month()===ym&&String(session()?.empId||'')===account&&permissions().vessel&&$('systems')?.classList.contains('show')&&(root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'')===token;
 statusText('p79DashShipSource','正在讀取匯入後的最新船舶資料…');
 try{
  const data=await request('vessel',ym,token,true);if(!valid())return;
  if(!Array.isArray(data.shipMasters)||!Array.isArray(data.records))throw Error('船舶資料尚未完整讀回');
  const report=analyzeVessels(data),range=weeklyWindow(ym);
  if(!range.future&&range.start.slice(0,7)!==ym){try{const previous=await request('vessel',range.start.slice(0,7),token,true);report.weekVessels=[...analyzeVessels(previous).vessels,...report.vessels];}catch(error){report.weekError='跨月船舶資料尚未讀齊';}}
  if(!valid())return;showVessels(report);statusText('p79DashShipSource','已讀取最新雲端船舶資料｜依所選月份與實際完工時間排序');
 }catch(error){if(valid())statusText('p79DashShipSource','最新船舶更新未完成，保留上次顯示：'+String(error.message||error));}
}

let homeOvertimeOpening=false,homeOvertimeIdentity='';
function homeOvertimeToken(){return root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||''}
function homeOvertimeAllowed(){const s=session(),role=String(s?.adminRole||s?.role||'').toLowerCase();return !!s&&!s.punchOnly&&$('systems')?.classList.contains('show')&&(role==='superadmin'||role==='admin'&&['view','manage'].includes(s.systemPermissions?.workhours)&&s.finePermissions?.workhours?.['overtime.view']!==false)}
function homeOvertimeFrame(){return $('p79HomeOvertimeListFrame')}
let homeCountFrame=null,homeCountKey='',homeCountTimer=0,homeCountStartTimer=0;
let homeCountRetryTimer=0,homeCountAttempt=0,homeCountCycleKey='',homeCountBackoffUntil=0,homeCountLast=null;
const HOME_COUNT_MAX_ATTEMPTS=3,HOME_COUNT_TIMEOUT=180000;
function homeCountIdentity(){
 const s=session();
 return JSON.stringify([String(s?.empId||''),homeOvertimeToken(),month(),s?.adminRole||s?.role||'',s?.systemPermissions||{},s?.finePermissions?.workhours||{},s?.dataScope||{},s?.dataScopeJobs||{},root.sessionStorage?.getItem('port79_gas_url')||'']);
}
function stopHomeOvertimeCount(clearKey=false){
 if(homeCountStartTimer)root.clearTimeout(homeCountStartTimer);homeCountStartTimer=0;
 if(homeCountTimer)root.clearTimeout(homeCountTimer);homeCountTimer=0;
 if(homeCountRetryTimer)root.clearTimeout(homeCountRetryTimer);homeCountRetryTimer=0;
 if(homeCountFrame){homeCountFrame.remove();homeCountFrame=null;}
 if(clearKey){homeCountKey='';homeCountCycleKey='';homeCountAttempt=0;homeCountBackoffUntil=0;}
}
function displayHomeCount(state,data={}){
 const key=homeCountIdentity();
 if(homeCountLast?.key!==key)homeCountLast=null;
 if(state==='denied'||data.permissionFailure===true)homeCountLast=null;
 if(state==='ready'&&!data.sourceWarning&&Number.isSafeInteger(data.eligibleCount)&&data.eligibleCount>=0)
  homeCountLast={key,count:data.eligibleCount};
 setHomeOvertimeReportCount(state,{...data,previousCount:homeCountLast?.count});
}
function homeCountReason(stage){
 return ({timeout:'雲端核對逾時',attendance:'考勤來源尚未核對',roster:'正式班表尚未核對',quota:'整月假別額度尚未核對',config:'加班規則尚未核對',revision:'資料版本尚未核對',auth:'登入或權限待核對',format:'雲端資料格式待核對',network:'雲端暫時無法連線'})[stage]||'正式資料尚未核對';
}
function failHomeOvertimeCount(key,data={}){
 if(homeCountIdentity()!==key||!homeOvertimeAllowed())return;
 stopHomeOvertimeCount();
 const permissionFailure=data.stage==='auth';
 const reason=homeCountReason(data.stage);
 displayHomeCount('error',{reason,permissionFailure});
 if(data.retryable===false||permissionFailure){homeCountBackoffUntil=Infinity;return;}
 homeCountKey=''; // terminal failure must not poison the same month/key
 if(homeCountAttempt<HOME_COUNT_MAX_ATTEMPTS){
  const delay=homeCountAttempt===1?5000:15000;
  homeCountRetryTimer=root.setTimeout(()=>{
   homeCountRetryTimer=0;
   if(homeCountIdentity()===key&&homeOvertimeAllowed()&&root.document.visibilityState!=='hidden'&&!$('p79HomeOvertimeListDialog')?.open)startHomeOvertimeCount(false,true);
  },delay);
  displayHomeCount('updating',{reason:reason+'，將自動重試 '+(homeCountAttempt+1)+'/'+HOME_COUNT_MAX_ATTEMPTS});
 }else homeCountBackoffUntil=Date.now()+60000;
}
function homeOvertimeListUrl(countOnly){
 const url='./work-hours/?p79HomeOvertimeList=1&p79HomeOvertimeMonth='+encodeURIComponent(month())+'&homeCount=20261210-v2&deviceIsolation=20261210-v1&countRecovery=20261227-v1&formalRefresh=20261229-v1'+(countOnly?'&p79HomeOvertimeCountOnly=1':'');
 return typeof root.buildSsoHref==='function'?root.buildSsoHref(url):url;
}
function startHomeOvertimeCount(force=false,retry=false){
 if(!homeOvertimeAllowed()||!homeOvertimeToken()){
  stopHomeOvertimeCount(true);homeCountLast=null;setHomeOvertimeReportCount('denied');return;
 }
 if(root.document.visibilityState==='hidden'||$('p79HomeOvertimeListDialog')?.open||(typeof homeRevisionRunning!=='undefined'&&(homeRevisionRunning||homeRevisionDirty)))return;
 const key=homeCountIdentity();
 if(homeCountCycleKey!==key){stopHomeOvertimeCount(true);homeCountCycleKey=key;if(homeCountLast?.key!==key)homeCountLast=null;}
 // One reader per account/month. A manual refresh joins a running reader.
 if(homeCountKey===key&&(homeCountFrame||homeCountStartTimer))return;
 if(!force&&!retry&&(homeCountKey===key||homeCountRetryTimer||Date.now()<homeCountBackoffUntil))return;
 stopHomeOvertimeCount();
 if(!retry){homeCountAttempt=0;homeCountBackoffUntil=0;}
 homeCountCycleKey=key;homeCountKey=key;displayHomeCount(force||retry?'updating':'loading');
 const launch=()=>{
  homeCountStartTimer=0;
  if(root.document.visibilityState==='hidden'||!homeOvertimeAllowed()||homeCountIdentity()!==key||$('p79HomeOvertimeListDialog')?.open){if(homeCountKey===key)homeCountKey='';return;}
  homeCountAttempt++;
  const frame=root.document.createElement('iframe');
  frame.hidden=true;frame.style.display='none';frame.setAttribute('aria-hidden','true');
  frame.setAttribute('sandbox','allow-same-origin allow-scripts');
  frame.referrerPolicy='same-origin';frame.title='唯讀核對可申報筆數';
  homeCountFrame=frame;frame.src=homeOvertimeListUrl(true);
  root.document.body.appendChild(frame);
  homeCountTimer=root.setTimeout(()=>{
   if(homeCountFrame!==frame)return;
   failHomeOvertimeCount(key,{stage:'timeout'});
  },HOME_COUNT_TIMEOUT);
 };
 if(force||retry)launch();else{
  const deadline=Date.now()+15000;
  const waitForDashboard=()=>{if(loading&&Date.now()<deadline&&root.document.visibilityState!=='hidden'){homeCountStartTimer=root.setTimeout(waitForDashboard,1000);return;}launch();};
  homeCountStartTimer=root.setTimeout(waitForDashboard,2500);
 }
}
function receiveHomeOvertimeCount(event,frame){
 const data=event.data;
 if(data?.type!=='p79-home-overtime-count'||data.month!==month()||!homeOvertimeAllowed())return false;
 if(event.origin!==root.location.origin||event.source!==frame?.contentWindow)return false;
 if(!['ready','denied','error','loading'].includes(data.state))return false;
 if(data.state==='ready'&&(data.sourceWarning||!Number.isSafeInteger(data.eligibleCount)||data.eligibleCount<0)){
  if(frame===homeCountFrame)failHomeOvertimeCount(homeCountIdentity(),{stage:'format',retryable:false});
  else displayHomeCount('unverified');
  return true;
 }
 if(data.state==='error'){
  if(frame===homeCountFrame)failHomeOvertimeCount(homeCountIdentity(),data);
  else displayHomeCount('error',{reason:homeCountReason(data.stage),permissionFailure:data.stage==='auth'});
  return true;
 }
 displayHomeCount(data.state,data);return data.state!=='loading';
}
function openHomeOvertime(){
 const dialog=$('p79HomeOvertimeListDialog'),frame=homeOvertimeFrame();
 if(!homeOvertimeAllowed()||!dialog||!frame||dialog.open)return;
 const token=homeOvertimeToken();
 if(!token){root.alert('請先登入管理員');return}
 homeOvertimeIdentity=String(session()?.empId||'')+'|'+token;
 stopHomeOvertimeCount(true);
 const url=homeOvertimeListUrl(false);
 frame.style.visibility='hidden';
 const status=$('p79HomeOvertimeListStatus');if(status)status.textContent='正在載入原工時加班申報清單…';
 frame.src=url;
 dialog.showModal();
}
function closeHomeOvertime(){
 const dialog=$('p79HomeOvertimeListDialog'),frame=homeOvertimeFrame();
 if(!dialog?.open)return;
 try{
  if(frame?.contentWindow?.p79HomeOvertimeCanClose?.()===false){statusText('p79HomeOvertimeListStatus','請先完成或關閉清單內的申報、修改視窗，再關閉本視窗。');return;}
 }catch(_){}
 dialog.close();
 if(frame){frame.style.visibility='hidden';frame.removeAttribute('src');}
 homeOvertimeIdentity='';
 if(homeOvertimeAllowed()&&!homeRevisionRunning&&!homeRevisionDirty){startHomeOvertimeCount(true);void refreshHomeOvertimeAfterSave();}
}
function bindHomeOvertimeList(){
 const dialog=$('p79HomeOvertimeListDialog'),frame=homeOvertimeFrame();
 $('p79HomeOvertimeListClose')?.addEventListener('click',closeHomeOvertime);
 dialog?.addEventListener('cancel',event=>{event.preventDefault();closeHomeOvertime();});
 frame?.addEventListener('load',()=>{
  if(!dialog?.open)return;
  // Fail closed: an old or redirected full-system document cannot be displayed.
  try{
   const doc=frame.contentDocument;
   if(!doc?.documentElement.classList.contains('p79-home-overtime-embedded')||!doc.getElementById('p79HomeOvertimeListOnlyStyle')){
    frame.style.visibility='hidden';
    statusText('p79HomeOvertimeListStatus','清單專用版尚未載入，請關閉後重新開啟。');
   }
  }catch(_){frame.style.visibility='hidden';statusText('p79HomeOvertimeListStatus','無法驗證清單專用版，請重新開啟。');}
 });
 root.addEventListener('message',event=>{
  if(homeCountFrame&&homeCountKey===homeCountIdentity()&&event.source===homeCountFrame.contentWindow){
   const active=homeCountFrame;if(receiveHomeOvertimeCount(event,active)&&homeCountFrame===active)stopHomeOvertimeCount();return;
  }
  if(event.origin!==root.location.origin||event.source!==frame?.contentWindow||!dialog?.open||homeOvertimeIdentity!==String(session()?.empId||'')+'|'+homeOvertimeToken()||!homeOvertimeAllowed())return;
  if(event.data?.type==='p79-home-overtime-count'){receiveHomeOvertimeCount(event,frame);return;}
  if(event.data?.type==='p79-home-overtime-list-ready'){
   try{
    const doc=frame.contentDocument;
    if(!doc?.documentElement.classList.contains('p79-home-overtime-embedded')||!doc.getElementById('p79HomeOvertimeListOnlyStyle'))return;
    frame.style.visibility='visible';
    statusText('p79HomeOvertimeListStatus','');
   }catch(_){}
   return;
  }
  if(event.data?.type==='p79-home-overtime-saved'){queueHomeFormalRefresh();}
 });
}

// Re-resolve departments after confirmed HR changes using a narrow authenticated
// master read; never refresh attendance, vessel, or all local cache databases.
function homeOvertimeOrganizationIdentity(ym=month()){
 const s=session();
 return JSON.stringify([ym,s?.empId,homeOvertimeToken(),root.sessionStorage.getItem('port79_gas_url'),s?.adminRole,s?.systemPermissions,s?.finePermissions,s?.dataScope,s?.dataScopeJobs]);
}
function homeOvertimeOrganizationAllowed(identity){
 return $('systems')?.classList.contains('show')&&permissions().schedule&&identity===homeOvertimeOrganizationIdentity();
}
async function requestHomeOvertimeEmployeeMaster(ym,token){
 const s=session(),role=String(s?.adminRole||s?.role||'').toLowerCase();
 if(role==='superadmin'||['view','manage','edit'].includes(String(s?.systemPermissions?.hr||''))){
  const base=String(root.sessionStorage.getItem('port79_gas_url')||'');
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(base))throw Error('人資主檔來源未驗證');
  const url=new URL(base);url.searchParams.set('action','hrGetEmployees');url.searchParams.set('token',token);url.searchParams.set('_',String(Date.now()));
  const ctl=new AbortController(),timer=root.setTimeout(()=>ctl.abort(),25000);
  try{
   const response=await root.fetch(url.toString(),{cache:'no-store',signal:ctl.signal}),data=await response.json();
   if(!response.ok||data?.ok!==true||!Array.isArray(data.employees))throw Error(data?.error||'人資主檔尚未確認');
   return data.employees;
  }finally{root.clearTimeout(timer);}
 }
 // Other managers retain their existing scope: use the authorized roster's
 // employee master, never call an HR endpoint they cannot access.
 const data=await requestHomeCurrentSchedule(ym,token,25000);
 if(!Array.isArray(data.employees))throw Error('班表員工主檔尚未確認');
 return data.employees;
}
function displayHomeOvertimeSource(source){
 if(!source||!homeOvertimeOrganizationAllowed(source.identity))return;
 // Updating department display must not recalculate accounting or retain
 // full HR/attendance payloads. Only exact-ID labels for existing report rows.
 const report=source.report;
 const details=source.master?report.details.map(row=>source.master.has(row.empId)?{...row,dept:source.master.get(row.empId)}:row):report.details;
 showOvertime({...report,details});
}
function publishHomeOvertimeSource(data,ym,token,supplemental=[]){
 const identity=homeOvertimeOrganizationIdentity(ym);
 if(!homeOvertimeOrganizationAllowed(identity)||token!==homeOvertimeToken())return;
 const prior=homeOvertimeOrgSource?.identity===identity?homeOvertimeOrgSource:null;
 if(prior?.report.sourceMode==='live'&&data.p79HomeScheduleSource!=='live')return;
 const report={...analyzeOvertime({...data,supplementalEmployees:supplemental},ym),
  sourceWarning:data.p79HomeLiveWarning||'',sourceMode:data.p79HomeScheduleSource||'history'};
 const source={identity,month:ym,report,master:prior?.master||null,masterAttempted:prior?.masterAttempted===true};
 homeOvertimeOrgSource=source;
 displayHomeOvertimeSource(source);
 // A historical snapshot may have old employee attributes even when its
 // overtime records are valid. One master read, independently of the report.
 const missing=lastOvertimeData?.details?.some(row=>!row.dept);
 if((ym!==taipeiDay().slice(0,7)||data.p79HomeScheduleSource==='history-fallback'||missing)&&
    !source.master&&!source.masterAttempted&&(!homeOvertimeOrgFlight||homeOvertimeOrgFlight.generation!==homeOvertimeOrgGeneration))homeOvertimeOrgDirty=true;
 if(homeOvertimeOrgDirty)scheduleHomeOvertimeOrgRefresh();
}
function scheduleHomeOvertimeOrgRefresh(){
 if(!homeOvertimeOrgDirty||homeOvertimeOrgFlight||homeOvertimeOrgTimer||!homeOvertimeOrgSource||root.document.visibilityState==='hidden')return;
 homeOvertimeOrgTimer=root.setTimeout(()=>{
  homeOvertimeOrgTimer=0;
  const source=homeOvertimeOrgSource;
  if(!source||!homeOvertimeOrganizationAllowed(source.identity))return;
  homeOvertimeOrgDirty=false;source.masterAttempted=true;
  const flight={identity:source.identity,generation:homeOvertimeOrgGeneration};homeOvertimeOrgFlight=flight;
  void requestHomeOvertimeEmployeeMaster(source.month,homeOvertimeToken()).then(people=>{
   // A newer report snapshot may finish during the read; apply only to the
   // same account, permissions, endpoint and selected month.
   const current=homeOvertimeOrgSource;
   if(current?.identity!==flight.identity||flight.generation!==homeOvertimeOrgGeneration||!homeOvertimeOrganizationAllowed(flight.identity)||homeOvertimeOrgDirty)return;
   const byId=homeOvertimeEmployeeIndex(people),labels=new Map();
   for(const row of current.report.details){
    const person=byId.get(row.empId);
    if(person)labels.set(row.empId,homeOvertimeDepartment(person));
   }
   current.master=labels;
   displayHomeOvertimeSource(current);
  }).catch(()=>{ /* Preserve prior display; no retry loop on a failed master read. */ })
  .finally(()=>{if(homeOvertimeOrgFlight===flight)homeOvertimeOrgFlight=null;if(homeOvertimeOrgDirty)scheduleHomeOvertimeOrgRefresh();});
 },250);
}
function onHomeOvertimeOrganizationChange(event){
 const e=event?.data||event;
 if(!e||e.v!==1||typeof e.id!=='string'||e.id.length>150||!Number.isFinite(e.at)||!Array.isArray(e.topics)||
    !e.topics.some(t=>['people','organization','permissions'].includes(t))||homeOvertimeOrgEvents.has(e.id))return;
 if(!permissions().schedule||!homeOvertimeToken())return;
 homeOvertimeOrgEvents.add(e.id);if(homeOvertimeOrgEvents.size>128)homeOvertimeOrgEvents.delete(homeOvertimeOrgEvents.values().next().value);
 homeOvertimeOrgDirty=true;
 scheduleHomeOvertimeOrgRefresh();
}

async function refreshHomeOvertimeAfterSave(){
 const ym=month(),token=homeOvertimeToken(),account=String(session()?.empId||''),epoch=++overtimeRefreshEpoch,orgIdentity=homeOvertimeOrganizationIdentity(ym);
 const valid=()=>epoch===overtimeRefreshEpoch&&homeOvertimeOrganizationAllowed(orgIdentity)&&month()===ym&&token===homeOvertimeToken()&&account===String(session()?.empId||'')&&homeOvertimeAllowed()&&permissions().schedule;
 if(!valid())return;
 try{
  const data=await requestHomeOvertimeSchedule(ym,token,true,45000);
  if(!valid())return;
  if(data.p79HomeScheduleSource==='history-fallback')throw Error('即時班表未完成核對');
  publishHomeOvertimeSource(data,ym,token);
 }catch(error){/* hours and actionable count have independent sources */}
}
let homeRevisionTimer=0,homeRevisionRunning=false,homeRevisionDirty=false;
function queueHomeFormalRefresh(){
 if(!$('systems')?.classList.contains('show')||!homeOvertimeToken())return;
 ++attendanceRefreshEpoch;++overtimeRefreshEpoch;
 homeOfficialReads.clear();homeRevisionDirty=true;homeVersionProbe=null;
 stopHomeOvertimeCount(true);
 if(homeOvertimeAllowed())displayHomeCount('updating');
 if(permissions().attendance){
  setPendingReviewVisualState('unverified');setMetric('p79DashAnomalies','—');
  pendingReviewItems=null;
  root.P79HomeEarlyPunchAlert?.unavailable('正在重新核對正式考勤異動…');
 }
 if(homeRevisionTimer||homeRevisionRunning||root.document.visibilityState==='hidden')return;
 homeRevisionTimer=root.setTimeout(runHomeFormalRefresh,350);
}
async function runHomeFormalRefresh(){
 homeRevisionTimer=0;
 if(!homeRevisionDirty||homeRevisionRunning||root.document.visibilityState==='hidden')return;
 homeRevisionDirty=false;homeRevisionRunning=true;
 const ym=month(),token=homeOvertimeToken(),identity=homeCountIdentity(),epoch=attendanceRefreshEpoch,p=permissions();
 const valid=()=>epoch===attendanceRefreshEpoch&&identity===homeCountIdentity()&&$('systems')?.classList.contains('show');
 try{
  if(!valid())return;
  const attendance=p.attendance?retryHomeRead(()=>requestHomeAttendance(ym,token),valid):Promise.resolve(null);
  const schedule=p.schedule?retryHomeRead(()=>requestHomeCurrentSchedule(ym,token,25000),valid):Promise.resolve(null);
  const leave=p.attendance&&p.schedule?retryHomeRead(()=>requestApprovedLeave(token,25000),valid):Promise.resolve(null);
  const [a,b,c]=await Promise.allSettled([attendance,schedule,leave]);
  if(!valid())return;
  if(b.status==='fulfilled'&&b.value&&p.schedule){publishHomeOvertimeSource(b.value,ym,token);root.P79ReferenceDashboard?.setGroupRoster(b.value,ym);}
  if(c.status==='fulfilled'&&c.value&&root.P79ApprovedLeaveSummary?.aggregate)root.P79ReferenceDashboard?.setLeaveReport(root.P79ApprovedLeaveSummary.aggregate({...c.value,month:ym}));
  if(a.status==='fulfilled'&&a.value&&p.attendance){
   const snapshot=a.value,roster=b.status==='fulfilled'?b.value:null;
   const checked=await verifyAttendancePendingWithOfficial(snapshot,ym,token,roster);
   if(!valid())return;
   showAttendance(checked);if(roster)enrichPendingReview(roster);
   if(roster&&c.status==='fulfilled'&&c.value)await renderVerifiedHomePunch(snapshot,roster,ym,c.value,token);
   else if(p.schedule)root.P79HomeEarlyPunchAlert?.unavailable('正式班表或核准請假尚未核對');
  }else if(p.attendance)root.P79HomeEarlyPunchAlert?.unavailable('正式考勤異動核對未完成');
 }catch(error){
  if(valid()&&p.attendance)root.P79HomeEarlyPunchAlert?.unavailable('正式來源異動核對未完成：'+String(error?.message||error));
 }finally{
  homeRevisionRunning=false;
  if(homeRevisionDirty){if(root.document.visibilityState!=='hidden')homeRevisionTimer=root.setTimeout(runHomeFormalRefresh,350);}
  else if(valid()){startHomeOvertimeCount(true);void checkHomeFormalVersion();}else startHomeOvertimeCount();
 }
}
function onHomeFormalNotice(event){
 const e=event?.data||event;
 if(!e||!Number.isFinite(Number(e.at))||Math.abs(Date.now()-Number(e.at))>3600000)return;
 if(e.month&&/^\d{4}-\d{2}$/.test(e.month)&&![month(),offsetHomeMonth(month(),-1),offsetHomeMonth(month(),1)].includes(e.month))return;
 queueHomeFormalRefresh();
}
const homeFormalNoticeIds=new Set();
function onHomeManagementNotice(event){
 const e=event?.data||event;
 onHomeOvertimeOrganizationChange(e);
 if(e?.v===1&&typeof e.id==='string'&&e.id.length<150&&Array.isArray(e.topics)&&e.topics.some(t=>['attendance','schedule','overtime','leave','cover'].includes(t))&&!homeFormalNoticeIds.has(e.id)){
  homeFormalNoticeIds.add(e.id);if(homeFormalNoticeIds.size>128)homeFormalNoticeIds.delete(homeFormalNoticeIds.values().next().value);onHomeFormalNotice(e);
 }
}
let homeVersionProbe=null,homeVersionFlight=null;
async function checkHomeFormalVersion(){
 if(!homeOvertimeAllowed()||!permissions().schedule||!permissions().attendance||root.document.visibilityState==='hidden'||homeRevisionRunning||homeRevisionDirty)return;
 const identity=homeCountIdentity(),now=Date.now();
 if(homeVersionFlight||homeVersionProbe?.identity===identity&&now-homeVersionProbe.at<30000)return;
 const viewer=root.Port79DataCache?.viewerKey?.()?.split('@')[0];
 if(!viewer)return;
 const base=String(root.sessionStorage.getItem('port79_gas_url')||'').trim();
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(base))return;
 const url=new URL(base);url.searchParams.set('action','getOvertimeReportCacheMeta');url.searchParams.set('month',month());
 url.searchParams.set('token',homeOvertimeToken());url.searchParams.set('gcToken',homeOvertimeToken());url.searchParams.set('_',String(now));
 const ctl=new AbortController(),timer=root.setTimeout(()=>ctl.abort(),12000),epoch=attendanceRefreshEpoch;
 const previous=homeVersionProbe?.identity===identity?homeVersionProbe:null;
 homeVersionFlight=ctl;
 try{
  const response=await root.fetch(url.toString(),{cache:'no-store',signal:ctl.signal}),data=await response.json();
  if(identity!==homeCountIdentity()||epoch!==attendanceRefreshEpoch||!response.ok||data?.ok!==true||data.viewer!==viewer||data.month!==month()||data.cacheSchemaVersion!==1||typeof data.version!=='string'||!data.version)return;
  homeVersionProbe={identity,at:Date.now(),version:data.version};
  if(previous&&previous.version!==data.version)queueHomeFormalRefresh();
 }catch(_){/* Metadata alone never promotes or changes the last verified count. */}
 finally{root.clearTimeout(timer);if(homeVersionFlight===ctl)homeVersionFlight=null;}
}
function onHomeVesselImportComplete(event){if(event?.detail?.kinds?.includes('vessel'))void refreshImportedVessels();}
// Only retry transient read failures; never retry authorization or invalid data.
async function retryHomeRead(read,valid){
 for(let attempt=0;;attempt++){
  try{return await read(attempt);}
  catch(error){
   const reason=String(error?.message||error);
   if(attempt>=2||!valid()||!/正在更新|正在同步|忙碌|稍後|逾時|超時|timeout|aborted|failed to fetch|network error|\b(?:429|502|503|504)\b/i.test(reason)||/權限|未授權|登入|格式不完整|月份不符/.test(reason))throw error;
   await new Promise(resolve=>root.setTimeout(resolve,attempt===0?2000:5000));
   if(!valid())throw error;
  }
 }
}
async function load(forceCloud=false){
 if(loading)return;
 const vesselEpochAtStart=vesselRefreshEpoch;
 const s=session(),p=permissions();if(!s)return;
 if(!p.vessel&&!p.attendance&&!p.schedule){
  root.P79HomeEarlyPunchAlert?.unavailable('資料權限不足：此帳號沒有歷史考勤檢視權限。請管理員核對歷史查詢的考勤與班表權限。');
  return;
 }
 const ym=checkMonth(),token=root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'';
 if(!token){statusText('p79DashMessage','沒有管理員登入權杖，請重新登入');return}
 loading=true;const button=$('p79DashRefresh');
 if(button)button.disabled=true;
 reset();root.P79ReferenceDashboard?.setGroupRoster(null,ym);statusText('p79DashMonthLabel',selectedMonthTitle());statusText('p79DashMonthLabel2',selectedMonthTitle());
 statusText('p79DashMessage','正在唯讀查詢 '+selectedMonthTitle()+' 的船舶與考勤資料…');
 const failures=[];
 let scheduleSnapshot=null,attendanceSnapshot=null,leaveSnapshot=null,attendanceBoundaryError='';
 let authoritativePunchRendered=false;
 const attendanceEpoch=attendanceRefreshEpoch,runIdentity=homeCountIdentity();
 const validAttendanceRun=()=>attendanceEpoch===attendanceRefreshEpoch&&validHomeRun();
 const validHomeRun=()=>runIdentity===homeCountIdentity()&&month()===ym&&String(session()?.empId||'')===String(s.empId||'')&&
   (root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'')===token&&
   $('systems')?.classList.contains('show');
 const validPunchRun=()=>validAttendanceRun()&&permissions().attendance&&permissions().schedule;
 // Start all mandatory sources at the same time. Previously the audit card
 // waited behind the entire vessel->attendance->schedule reporting sequence,
 // including 90-second official reads and cross-month reconciliation.
 // The independent audit cannot leave the operator staring at a dash forever.
 const attendanceAuditPromise=p.attendance?
  retryHomeRead(attempt=>requestHomeAttendance(ym,token),
   ()=>validAttendanceRun()&&permissions().attendance):Promise.reject(Error('缺少正式考勤檢視權限'));
 const rosterChecks=p.schedule?pendingAuditSchedule(ym,token):null;
 const scheduleAuditPromise=rosterChecks?rosterChecks.initial:Promise.reject(Error('缺少正式班表檢視權限'));
 const liveRosterRetry=rosterChecks?.live?rosterChecks.live.catch(error=>{
  if(!validPunchRun())throw error;
  return requestHomeCurrentSchedule(ym,token,45000);
 }):null;
 if(liveRosterRetry)void liveRosterRetry.catch(()=>{});
 const leavePromise=retryHomeRead(attempt=>requestApprovedLeave(token,attempt===0?16000:30000),validHomeRun);
 // Attendance totals and leave reporting do not depend on vessel reads or on
 // the much slower cross-month missing-punch audit.
 void attendanceAuditPromise.then(data=>{
  if(!validAttendanceRun()||!permissions().attendance||!Array.isArray(data?.records))return;
  const totals=analyzeAttendance(data,ym);
  showAttendance({...totals,pendingDetails:null,pendingShifts:null,boundaryError:'出勤人數及人日已讀取；待核班次另行核對'});
 }).catch(error=>{
  if(validAttendanceRun()&&permissions().attendance)statusText('p79DashAttendanceSource','考勤讀取未完成：'+String(error?.message||error));
 });
 void leavePromise.then(data=>{
  if(!validAttendanceRun())return;
  root.P79ReferenceDashboard?.setLeaveReport(root.P79ApprovedLeaveSummary.aggregate({...data,month:ym}));
  leaveSnapshot=data;
 }).catch(error=>{
  if(validAttendanceRun())root.P79ReferenceDashboard?.setLeaveReport({month:ym,error:'核准請假資料未完成核對：'+String(error?.message||error)});
 });
 // Overtime must not be stranded on the first (possibly historical) roster.
 // Keep the audit's fast preview independent of the authoritative overtime report.
 const overtimeEpoch=overtimeRefreshEpoch,orgIdentity=p.schedule?homeOvertimeOrganizationIdentity(ym):'';
 let overtimeSnapshot=null,overtimeEmployeeRoster=[];
 const validOvertimeRun=()=>overtimeEpoch===overtimeRefreshEpoch&&homeOvertimeOrganizationAllowed(orgIdentity)&&month()===ym&&
   String(session()?.empId||'')===String(s.empId||'')&&permissions().schedule&&
   $('systems')?.classList.contains('show')&&
   (root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'')===token;
 function publishOvertime(data){
  if(!validOvertimeRun()||!Array.isArray(data?.schedules))return;
  // A late history result or HR refresh must not replace verified live data.
  if(overtimeSnapshot?.p79HomeScheduleSource==='live'&&data.p79HomeScheduleSource!=='live')return;
  overtimeSnapshot=data;
  // A later leave response is supplemental, not a replacement for the
  // scoped HR master attached to the live schedule.
  publishHomeOvertimeSource(data,ym,token,overtimeEmployeeRoster);
 }
 if(rosterChecks){
  void rosterChecks.initial.then(publishOvertime).catch(()=>{});
  if(rosterChecks.live){
   // The audit uses a short 12s deadline. Retry the read-only official source
   // once with a longer deadline instead of freezing the chart on a snapshot.
   void liveRosterRetry.then(publishOvertime).catch(()=>{});
  }
  void leavePromise.then(data=>{
   if(!validOvertimeRun())return;
   overtimeEmployeeRoster=Array.isArray(data.employees)?data.employees:[];
   if(overtimeSnapshot)publishOvertime(overtimeSnapshot);
  }).catch(()=>{});
 }
 const pendingAuditResult=Promise.allSettled([attendanceAuditPromise,scheduleAuditPromise]).then(async ([a,b])=>{
  if(a.status!=='fulfilled')throw a.reason;
  const roster=b.status==='fulfilled'?b.value:null;
  const checked=await verifyAttendancePendingWithOfficial(a.value,ym,token,roster);
  if(validAttendanceRun()&&permissions().attendance){showAttendance(checked);if(roster)enrichPendingReview(roster);}
  return checked;
 });
 void pendingAuditResult.catch(()=>{});
 const checkPromise=Promise.allSettled([attendanceAuditPromise,scheduleAuditPromise,leavePromise]);
 let auditDeadlineTimer=0;
 auditDeadlineTimer=root.setTimeout(()=>{
  if(!validPunchRun())return;
  authoritativePunchRendered=true;
  root.P79HomeEarlyPunchAlert?.unavailable('正式來源尚未全部回覆；系統會繼續完成本次查詢及暫時性錯誤重試。');
 },20000);
 root.P79HomeEarlyPunchAlert?.unavailable(
  p.attendance&&p.schedule?'正在同時核對正式考勤、班表及核准請假；20 秒內顯示結果。':
   '權限不足：缺少正式考勤或班表檢視權限，無法確認待核班次。');
 void checkPromise.then(results=>{
  if(auditDeadlineTimer)root.clearTimeout(auditDeadlineTimer);
  if(!validPunchRun())return;
  authoritativePunchRendered=true;
   const names=['正式考勤','正式班表','核准請假'];
  const errors=results.map((item,index)=>{
   if(item.status!=='fulfilled')return names[index]+'：'+String(item.reason?.message||item.reason||'無法讀取').slice(0,180);
   const d=item.value;
   const valid=index===0?Array.isArray(d?.records):index===1?Array.isArray(d?.schedules):Array.isArray(d?.leaveRecords);
   return valid?'':names[index]+'：正式資料格式不完整';
  }).filter(Boolean);
  const attendance=results[0].status==='fulfilled'&&Array.isArray(results[0].value?.records)?results[0].value:null;
  const schedule=results[1].status==='fulfilled'&&Array.isArray(results[1].value?.schedules)?results[1].value:null;
  const leave=results[2].status==='fulfilled'&&Array.isArray(results[2].value?.leaveRecords)?results[2].value:null;
  if(attendance&&schedule){
   const fallback=schedule.p79HomeScheduleSource==='history-fallback',provisional=fallback||!leave||!!attendance.boundaryError;
   const reasons=[];
   if(fallback)reasons.push('即時班表尚未核對，使用歷史備援班表');
   if(!leave)reasons.push('核准請假未核實');
   if(attendance.boundaryError)reasons.push(attendance.boundaryError);
   if(errors.length)reasons.push(errors.join('；'));
   root.P79HomeEarlyPunchAlert?.render(attendance,schedule,ym,{
    leaveData:leave||{leaveRecords:[]},resolveRestEvidence:()=>validPunchRun()?verifiedHomeRestEvidence(schedule,ym,token):null,
    preview:provisional,provisionalReason:reasons.join('；')
   });
   // If fallback arrived first, automatically upgrade to verified live roster
   // without asking the operator to reopen the dashboard.
   if(fallback&&rosterChecks?.live){
    void liveRosterRetry.then(live=>{
     if(!validPunchRun())return;
     root.P79HomeEarlyPunchAlert?.render(attendance,live,ym,{
      leaveData:leave||{leaveRecords:[]},resolveRestEvidence:()=>validPunchRun()?verifiedHomeRestEvidence(live,ym,token):null,
      preview:!leave||!!attendance.boundaryError,provisionalReason:attendance.boundaryError||(!leave?'核准請假未核實':'')
     });
    }).catch(()=>{});
   }
   return;
  }
  root.P79HomeEarlyPunchAlert?.unavailable(
   (errors.length?errors.join('；'):'考勤與班表未同時取得')+
   '。請檢查資料權限或雲端連線後重新讀取。');
 }).catch(error=>{
  if(auditDeadlineTimer)root.clearTimeout(auditDeadlineTimer);
  if(validPunchRun())root.P79HomeEarlyPunchAlert?.unavailable('正式來源核對中斷：'+String(error?.message||error));
 });
 // Fast read-only preview uses already downloaded month snapshots. It never
 // writes attendance or claims that the cached count is formally verified.
 const previewLeave=Promise.race([leavePromise.catch(()=>null),
  new Promise(resolve=>root.setTimeout(()=>resolve(null),1500))]);
 const previewPromise=Promise.allSettled([
  p.attendance?previewHomeMonth('attendance',ym,token):Promise.resolve(null),
  p.schedule?previewHomeMonth('schedule',ym,token):Promise.resolve(null),
  previewLeave
 ]).then(([a,b,l])=>{
  const valid=month()===ym&&session()?.empId===s.empId&&
   (root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'')===token&&
   permissions().attendance&&permissions().schedule&&validAttendanceRun()&&!authoritativePunchRendered;
  if(!valid)return;
  const att=a.status==='fulfilled'?a.value:null;
  const schedule=b.status==='fulfilled'?b.value:null;
  const leave=l.status==='fulfilled'?l.value:null;
  if(Array.isArray(att?.records)&&Array.isArray(schedule?.schedules)&&Array.isArray(leave?.leaveRecords))
   root.P79HomeEarlyPunchAlert?.render(att,schedule,ym,{leaveData:leave,preview:true});
 });
 void previewPromise.catch(error=>console.warn('考勤預覽未完成',error));
 try{
  for(const [kind,allowed,captionId,render] of [['vessel',p.vessel,'p79DashShipSource',showVessels],['attendance',p.attendance,'p79DashAttendanceSource',showAttendance],['schedule',p.schedule,'p79DashScheduleSource',showOvertime]]){
   if(!allowed){statusText(captionId,accessError());if(kind==='schedule'){root.P79ReferenceDashboard?.setOvertimeReport({month:ym,error:'目前帳號沒有職稱加班統計的檢視權限'});renderHomeOvertimeList(null);}continue}
   try{
    const data=kind==='schedule'?(scheduleSnapshot||await scheduleAuditPromise):kind==='attendance'?await attendanceAuditPromise:await request(kind,ym,token,forceCloud);
    if(month()!==ym||!$('systems')?.classList.contains('show')||!permissions()[kind])return;
    if(kind==='vessel'&&vesselEpochAtStart!==vesselRefreshEpoch||kind==='schedule'&&!validOvertimeRun()||kind==='attendance'&&!validAttendanceRun())continue;
    if(kind==='vessel'&&Array.isArray(data.shipMasters)){
     const report=analyzeVessels(data),range=weeklyWindow(ym);
     if(!range.future&&range.start.slice(0,7)!==ym){
      try{const previous=await request('vessel',range.start.slice(0,7),token,forceCloud);report.weekVessels=[...analyzeVessels(previous).vessels,...report.vessels];}
      catch(error){report.weekError='跨月船舶資料尚未讀齊，請重新讀取';failures.push(report.weekError);}
      if(month()!==ym||!$('systems')?.classList.contains('show')||!permissions().vessel)return;
     }
     if(vesselEpochAtStart===vesselRefreshEpoch)render(report);
    }
    else if(kind==='attendance'&&Array.isArray(data.records)){
      if(p.schedule&&!scheduleSnapshot){
       try{scheduleSnapshot=await scheduleAuditPromise;}catch(_){scheduleSnapshot=null;}
      }
      const checked=await pendingAuditResult;
      if(!validAttendanceRun()||!permissions().attendance)continue;
      attendanceSnapshot=data;attendanceBoundaryError=String(checked.boundaryError||'');
      // Pending audit already published independently; do not repaint old results.
    }
    else if(kind==='schedule'&&Array.isArray(data.schedules)){
      scheduleSnapshot=data;
      enrichPendingReview(data);
      publishOvertime(data);
      // Read-only roster grouping for the people-efficiency leaderboard.
      root.P79ReferenceDashboard?.setGroupRoster(data,ym);
    }
    else throw Error('該月份資料結構不完整');
   }catch(error){if(kind==='vessel'&&vesselEpochAtStart!==vesselRefreshEpoch||kind==='attendance'&&!validAttendanceRun()||kind==='schedule'&&!validOvertimeRun())continue;const message=error?.message||String(error);failures.push((kind==='vessel'?'船舶':kind==='schedule'?'加班':'考勤')+'：'+message);statusText(captionId,'無法載入：'+message);if(kind==='schedule'&&validOvertimeRun()&&!overtimeSnapshot){root.P79ReferenceDashboard?.setOvertimeReport({month:ym,error:'加班申報資料讀取失敗：'+message});renderHomeOvertimeList(null);} }
  }
  try{
   const data=await leavePromise;
   if(!validAttendanceRun()||month()!==ym||session()?.empId!==s.empId||(root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'')!==token)return;
   if(!leaveSnapshot){
    root.P79ReferenceDashboard?.setLeaveReport(root.P79ApprovedLeaveSummary.aggregate({...data,month:ym}));
    leaveSnapshot=data;
   }
   // Overtime HR enrichment is handled independently above; never restore the audit's older snapshot here.
  }catch(error){if(validAttendanceRun())root.P79ReferenceDashboard?.setLeaveReport({month:ym,error:'核准請假資料未完成核對：'+String(error.message||error)});}
  // The independent bounded audit above owns this card; do not overwrite a
  // confirmed result with this reporting loop's unrelated boundary error.
  loadedKey=ym;
  const visibleFailures=failures.filter(message=>message!=='考勤：歷史資料讀取逾時，尚未取得完整資料；請稍後重新讀取。');
  statusText('p79DashMessage',failures.length?visibleFailures.join('；'):'已讀取 '+selectedMonthTitle()+' 的可用歷史資料。');
 }finally{loading=false;if(button)button.disabled=false;if(runIdentity!==homeCountIdentity()&&$('systems')?.classList.contains('show')){loadedKey='';root.setTimeout(()=>load(false).catch(()=>{}),0);}}
}
function showWhenAdmin(){
 const reportButton=$('p79HomeOvertimeReport');if(reportButton){reportButton.disabled=!homeOvertimeAllowed()||homeOvertimeOpening;reportButton.title=homeOvertimeAllowed()?'在首頁開啟原工時加班申報清單':'需要工時加班查看權限';}
 const el=$('systems'),s=session(),role=String(s?.adminRole||s?.role||'').toLowerCase();
 const allow=el?.classList.contains('show')&&['admin','superadmin'].includes(role)&&!s?.punchOnly;
 if(!allow){stopHomeOvertimeCount(true);homeCountLast=null;setHomeOvertimeReportCount('denied');if(sessionStamp||loadedKey){sessionStamp='';loadedKey='';reset();}return;}
 if(root.document.visibilityState==='hidden')return;
 startHomeOvertimeCount();
 const can=permissions();
 const identity=homeCountIdentity();
 if(sessionStamp&&sessionStamp!==identity){++attendanceRefreshEpoch;homeOfficialReads.clear();loadedKey='';reset();}
 if(!can.attendance||!can.schedule){
  root.P79HomeEarlyPunchAlert?.unavailable(
   '資料權限不足：需要歷史查詢的考勤檢視與班表檢視權限。請由權限管理員確認。');
 }
 if(sessionStamp===identity&&loadedKey===month())return;
 sessionStamp=identity;
 if(!loadedKey){void checkHomeFormalVersion();root.setTimeout(()=>load(false).catch(e=>{statusText('p79DashMessage',String(e?.message||e))}),150);}
}
function init(){
 if(!$('p79Dashboard'))return;
 const selector=$('p79DashMonth');if(selector&&!selector.value)selector.value=isoMonth();
 $('p79DashOvertimeMode')?.addEventListener('click',event=>{
  const target=event.target?.closest?.('[data-overtime-mode]');
  if(target)setOvertimeDisplayMode(target.dataset.overtimeMode);
 });
 root.P79HomeEarlyPunchAlert?.bind(async()=>{
  const ym=checkMonth(),p=permissions(),account=String(session()?.empId||''),epoch=attendanceRefreshEpoch;
  const token=root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'';
  if(!p.attendance||!p.schedule||!token)throw Error('沒有正式考勤與排班的完整檢視權限');
  const [attendance,schedule,leaveData]=await Promise.all([
   requestHomeAttendance(ym,token),
   requestHomeOvertimeSchedule(ym,token,true),
   requestApprovedLeave(token)
  ]);
  const currentToken=root.sessionStorage.getItem('port79_user_token')||root.sessionStorage.getItem('port79_admin_token')||'';
  if(epoch!==attendanceRefreshEpoch||month()!==ym||String(session()?.empId||'')!==account||token!==currentToken||!permissions().attendance||!permissions().schedule)
    throw Error('月份或登入身分已變更，請重新開啟警示');
  // Live records are sufficient to show the real punch pairs immediately.
  // A slow full-month rest audit must never blank the operator's table.
  return {attendance,schedule,leaveData,resolveRestEvidence:()=>verifiedHomeRestEvidence(schedule,ym,token),month:ym};
 });
 $('p79HomeOvertimeReport')?.addEventListener('click',openHomeOvertime);
 bindHomeOvertimeList();
 root.addEventListener?.('p79-home-import-complete',onHomeVesselImportComplete);
 // The existing management bus emits only confirmed write acknowledgments.
 // Broadcast and storage can arrive twice; the event ID deduplicates them.
 root.addEventListener?.('storage',event=>{try{if(event.key==='p79-management-revision-v1'&&event.newValue)onHomeManagementNotice(JSON.parse(event.newValue));else if(['port79_attendance_sync_notice_v1','p79_schedule_month_saved_v1','p79_schedule_overtime_changed_v1'].includes(event.key)&&event.newValue)onHomeFormalNotice(JSON.parse(event.newValue));}catch(_){}});
 try{if(typeof root.BroadcastChannel==='function'){
  const channel=new root.BroadcastChannel('p79-management-revision-v1');
  channel.onmessage=onHomeManagementNotice;
  root.addEventListener?.('pagehide',event=>{if(!event.persisted)channel.close();});
 }}catch(_){}
 root.document.addEventListener('visibilitychange',()=>{
  if(root.document.visibilityState==='hidden'){if(homeCountStartTimer||homeCountRetryTimer)stopHomeOvertimeCount(true); // A read already in flight may finish once; no duplicate restart.
  }
  else{showWhenAdmin();scheduleHomeOvertimeOrgRefresh();void checkHomeFormalVersion();if(homeRevisionDirty&&!homeRevisionRunning&&!homeRevisionTimer)homeRevisionTimer=root.setTimeout(runHomeFormalRefresh,350);}
 });
 root.addEventListener?.('pagehide',()=>{if(homeCountFrame||homeCountStartTimer||homeCountRetryTimer)stopHomeOvertimeCount(true);});
 root.addEventListener?.('online',()=>{if(homeCountBackoffUntil!==Infinity&&!homeCountFrame&&homeCountKey!==homeCountIdentity())startHomeOvertimeCount(true);});
 root.addEventListener?.('pageshow',event=>{if(event.persisted){startHomeOvertimeCount(true);void refreshImportedVessels();scheduleHomeOvertimeOrgRefresh();}});
 ensurePendingReview();
 statusText('p79DashMonthLabel',selectedMonthTitle());statusText('p79DashMonthLabel2',selectedMonthTitle());
 selector?.addEventListener('change',()=>{++attendanceRefreshEpoch;homeOfficialReads.clear();loadedKey='';reset();statusText('p79DashMessage','正在準備所選月份資料…');statusText('p79DashMonthLabel',selectedMonthTitle());statusText('p79DashMonthLabel2',selectedMonthTitle());showWhenAdmin()});
 $('p79DashRefresh')?.addEventListener('click',()=>{++attendanceRefreshEpoch;homeOfficialReads.clear();stopHomeOvertimeCount(true);startHomeOvertimeCount(true);loadedKey='';load(true).catch(e=>statusText('p79DashMessage',String(e?.message||e)))});
 const el=$('systems');if(el&&root.MutationObserver){const obs=new root.MutationObserver(showWhenAdmin);obs.observe(el,{attributes:true,attributeFilter:['class']})}
 showWhenAdmin();
}
if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(typeof window!=='undefined'?window:globalThis);
