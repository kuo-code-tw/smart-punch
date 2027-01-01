/* Separate year/month selectors. Existing YYYY-MM controls remain the sole data/query authority. */
(function(g){
'use strict';
if(g.Port79YearMonthPicker||!g.document)return;
// The homepage's hidden import frame has no interactive year/month filter.
// Do not mount controls or observers while the original importer initializes.
if(new URLSearchParams(g.location.search).get('homeImport')==='1')return;
const d=g.document, pad=n=>String(n).padStart(2,'0');
const monthKey=v=>/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v||''))?String(v):'';
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit'}).format(new Date());
const SELECT_IDS=['filterMonthSelect','overtimeMonthFilter','attendanceAuditMonthFilter','empScheduleMonthSelect','filterMonth','routeTopMonthFilter','routeMonthFilter','terminalMonth','weeklyMonthFilter','personStatMonth','monthlyCompareMonth','yardMonth'];
const AQC_SHARED=new Set(['filterMonth','routeTopMonthFilter','routeMonthFilter','terminalMonth','weeklyMonthFilter','personStatMonth','monthlyCompareMonth']);
const REMEMBER=new Set(['p79DashMonth','filterMonthSelect','overtimeMonthFilter','attendanceStatsMonth','attendanceAuditMonthFilter','month-picker','filterMonth','gateLiveMonth','yardMonth','month']);
const query='input[type="month"][id],'+SELECT_IDS.map(id=>'select#'+id).join(',')+',#periodDate,#historyDriveYear';
const states=new Map(),inputOptions=new WeakMap();
const path=g.location.pathname;
const aqc=path.includes('/aqc-efficiency/');
const currentYear=()=>today().slice(0,4);
// December 2026 is a verified historical system month. Older years may be discovered.
// Extend only from existing authorized month catalogs/options, not a guessed year range.
const archiveYears=new Set(['2026']),archiveMonths=new Set(['2026-12']);
const allowedYear=y=>/^\d{4}$/.test(String(y))&&String(y)<=currentYear();
function addMonths(rows){
 for(const row of Array.isArray(rows)?rows:[]){
  const key=monthKey(typeof row==='string'?row:row?.month);
  if(key&&allowedYear(key.slice(0,4))){archiveYears.add(key.slice(0,4));archiveMonths.add(key);}
 }
}
function knownYears(){return [...new Set([currentYear(),...archiveYears])].filter(allowedYear).sort((a,b)=>Number(b)-Number(a));}
function collectExistingOptions(){
 for(const id of SELECT_IDS){
  const el=d.getElementById(id);if(el?.tagName==='SELECT')addMonths(Array.from(el.options).filter(o=>!o.disabled).map(o=>o.value));
 }
 // AQC's year list is computed from its loaded business records.
 const el=d.getElementById('efficiencySharedYear');
 if(el?.tagName==='SELECT')for(const o of el.options)if(!o.disabled&&allowedYear(o.value))archiveYears.add(o.value);
}
let catalogReadStarted=false;
function readLocalCatalog(){
 const cache=g.Port79DataCache;
 if(catalogReadStarted||!cache?.getDisplaySnapshot)return;
 catalogReadStarted=true;
 // Existing scoped local snapshot only. Never create a cloud request or a storage write.
 Promise.resolve(cache.getDisplaySnapshot('history')).then(row=>{
  if(row?.data?.ok!==true)return;
  for(const key of ['months','availableMonths','attendanceMonths','scheduleMonths','leaveMonths','vesselMonths','efficiencyMonths'])addMonths(row.data[key]);
  refresh();
 }).catch(()=>{});
}

const memoryKey=el=>'port79_ym_filter_v1:'+path.replace(/index\.html$/,'')+':'+el.id;
const standalone=()=>!g.top||g.top===g;
const rememberable=el=>standalone()&&!/\/(schedule|attendance)\//.test(path)&&REMEMBER.has(el.id)&&!el.closest('dialog')&&(!aqc||el.id==='filterMonth');
const getMode=()=>d.getElementById('modeYear')?.getAttribute('aria-pressed')==='true'?'year':d.getElementById('modeMonth')?.getAttribute('aria-pressed')==='true'?'month':'day';
function saved(el){
 if(!rememberable(el))return '';
 try{
  const v=JSON.parse(g.localStorage.getItem(memoryKey(el))||'null');
  return v&&monthKey(v.value)&&!(v.value===v.at&&v.at!==today())?v.value:'';
 }catch(_){return '';}
}
function remember(el){
 if(!rememberable(el))return;
 try{
  if(monthKey(el.value))g.localStorage.setItem(memoryKey(el),JSON.stringify({value:el.value,at:today()}));
  else g.localStorage.removeItem(memoryKey(el));
 }catch(_){}
}
function yearLabel(y){
 try{if(g.localStorage.getItem('port79_year_mode')==='roc'&&Number(y)>1911)return '民國 '+(Number(y)-1911)+' 年';}catch(_){}
 return y+' 年';
}
function optionsFor(el){
 if(el.tagName==='SELECT'){
  const opts=Array.from(el.options);
  const keys=opts.filter(o=>!o.disabled).map(o=>monthKey(o.value)).filter(k=>k&&allowedYear(k.slice(0,4)));
  const all=opts.find(o=>!o.disabled&&!monthKey(o.value)&&(/全部/.test(o.textContent)||o.value==='ALL'));
  return {keys:[...new Set(keys)],all:all?all.value:null,allLabel:all?all.textContent:'全部年月'};
 }
 const min=monthKey(el.min?.slice(0,7)),max=monthKey(el.max?.slice(0,7));
 const years=knownYears();
 // An existing out-of-policy selected date may be displayed, but never offered
 // as another selectable year. New selections use only known data years.
 const cacheKey=[years.join(','),min,max].join("|"),cached=inputOptions.get(el);
 if(cached?.cacheKey===cacheKey)return cached.info;
 const keys=[];
 for(const y of years)for(let m=1;m<=12;m++){
  const k=y+'-'+pad(m);
  if((!min||k>=min)&&(!max||k<=max))keys.push(k);
 }
 const info={keys,all:null,allLabel:'',signature:cacheKey};
 inputOptions.set(el,{cacheKey,info});return info;
}

function opt(select,value,label,disabled=false){
 const o=d.createElement('option');o.value=value;o.textContent=label;o.disabled=disabled;select.append(o);
}
function chooseForYear(keys,y,preferred){
 const months=keys.filter(k=>k.startsWith(y+'-')).sort();
 const wanted=y+'-'+preferred;
 return months.includes(wanted)?wanted:(months.at(-1)||'');
}
function setOriginal(s,key,save=true){
 const el=s.el;
 if(el.disabled||key===null||(!key&&s.info.all!=='')||(!s.info.keys.includes(key)&&key!==s.info.all))return;
 let value=key;
 if(s.gate&&key){
  const y=Number(key.slice(0,4)),m=Number(key.slice(5,7));
  value=key+'-'+pad(Math.min(Number(el.value.slice(8,10))||1,new Date(Date.UTC(y,m,0)).getUTCDate()));
 }
 if(el.value===value)return;
 el.value=value;
 if(el.value!==value)return;
 // Exactly one existing handler invocation; never write or fetch directly.
 el.dispatchEvent(new Event('change',{bubbles:true}));
 if(save){s.restored=true;remember(el);}
 sync(s,true);
}
function sync(s,force=false){
 const {el,host,year,month}=s;
 if(s.yearOnly){
  const hidden=el.hidden||el.classList.contains('hidden')||g.getComputedStyle(el).display==='none';
  host.hidden=hidden;if(hidden)return;
  const years=knownYears(),raw=el.value,signature=[raw,years.join(','),el.disabled].join('|');
  if(!force&&signature===s.signature)return;s.signature=signature;
  year.replaceChildren();
  if(raw&&!years.includes(raw))opt(year,raw,yearLabel(raw),true);
  for(const y of years)opt(year,y,yearLabel(y));
  year.value=raw;year.disabled=el.disabled;month.hidden=true;return;
 }
 if(!el.isConnected||!host.isConnected)return;
 const mode=s.gate?getMode():'month';
 const hidden=el.hidden||el.classList.contains('hidden')||g.getComputedStyle(el).display==='none'||(s.gate&&mode==='day');
 host.hidden=hidden;
 if(s.gate){
  el.toggleAttribute('data-p79-ym-source',mode!=='day');
  if(mode==='day'){el.removeAttribute('aria-hidden');el.tabIndex=s.originalTabIndex;}
  else{el.setAttribute('aria-hidden','true');el.tabIndex=-1;}
 }
 if(hidden)return;
 const raw=el.value||'', key=monthKey(s.gate?raw.slice(0,7):raw);
 const isSelect=el.tagName==='SELECT';
 const info=optionsFor(el);
 s.info=info;
 const sharedYear=d.getElementById('efficiencySharedYear')?.value;
 const shared=aqc&&isSelect&&AQC_SHARED.has(el.id)&&!!sharedYear&&info.keys.every(k=>k.startsWith(sharedYear+'-'));
 const years=[...new Set(info.keys.map(k=>k.slice(0,4)))].sort((a,b)=>Number(b)-Number(a));
 const all=info.all!==null&&raw===info.all&&!key;
 const selectedYear=key?key.slice(0,4):shared?d.getElementById('efficiencySharedYear')?.value||years[0]:'';
 const roc=yearLabel('2027');
 const signature=[raw,info.signature||info.keys.join(','),info.all,info.allLabel,selectedYear,el.disabled,shared,mode,roc].join('|');
 if(!force&&signature===s.signature)return;
 s.signature=signature;
 year.hidden=shared;month.hidden=mode==='year';
 year.disabled=el.disabled||years.length===0;
 month.disabled=el.disabled||(!selectedYear&&!shared)||mode==='year';
 year.replaceChildren();
 if(info.all!==null)opt(year,'__all__','全部年份');
 if(!all&&!selectedYear)opt(year,'','選擇年份',true);
 if(selectedYear&&!years.includes(selectedYear))opt(year,selectedYear,yearLabel(selectedYear),true);
 for(const y of years)opt(year,y,yearLabel(y));
 year.value=all?'__all__':selectedYear;
 month.replaceChildren();
 if(shared&&info.all!==null)opt(month,'__all__',info.allLabel.includes('全部')?'全部月份':info.allLabel);
 else if(all||!selectedYear)opt(month,'','全部月份',true);
 else if(!key)opt(month,'','選擇月份',true);
 for(let m=1;m<=12;m++){
  const v=pad(m);
  opt(month,v,m+' 月',!selectedYear||!info.keys.includes(selectedYear+'-'+v));
 }
 month.value=key?key.slice(5,7):shared&&all?'__all__':'';
}
function mount(el){
 if(states.has(el)||!el.id||el.closest('[data-p79-ym-ui]'))return;
 const gate=el.id==='periodDate'&&path.includes('/gate-dashboard/');
 const yearOnly=el.id==='historyDriveYear';
 if(el.id==='periodDate'&&!gate)return;
 if(el.tagName==='SELECT'&&!optionsFor(el).keys.length)return;
 if(el.type!=='month'&&el.tagName!=='SELECT'&&!gate&&!yearOnly)return;
 const host=d.createElement('span');host.className='p79-ym-pair';host.dataset.p79YmUi='1';
 host.dataset.p79YmFor=el.id;host.setAttribute('role','group');host.setAttribute('aria-label',(el.getAttribute('aria-label')||'查詢年月'));
 const year=d.createElement('select'),month=d.createElement('select');
 year.className='p79-ym-year';year.setAttribute('aria-label','年份');
 month.className='p79-ym-month';month.setAttribute('aria-label','月份');
 host.append(year,month);el.insertAdjacentElement('afterend',host);
 if(!gate){el.setAttribute('data-p79-ym-source','1');el.setAttribute('aria-hidden','true');el.tabIndex=-1;}
 const s={el,host,year,month,gate,yearOnly,signature:'',info:optionsFor(el),restored:false,originalTabIndex:el.tabIndex};
 states.set(el,s);
 year.addEventListener('change',()=>{
  if(yearOnly){
   if(!el.disabled&&knownYears().includes(year.value)&&el.value!==year.value){el.value=year.value;el.dispatchEvent(new Event('change',{bubbles:true}));sync(s,true);}
   return;
  }
  if(year.value==='__all__'){setOriginal(s,s.info.all);return;}
  const preferred=monthKey(el.value.slice(0,7))?el.value.slice(5,7):today().slice(5,7);
  // A year change to history initially shows a real known month, not an
  // invented January read. Native select options are already authoritative.
  const months=el.tagName!=='SELECT'&&year.value<currentYear()
   ?s.info.keys.filter(k=>archiveMonths.has(k)&&k.startsWith(year.value+'-')):s.info.keys;
  const next=chooseForYear(months.length?months:s.info.keys,year.value,preferred);
  if(next)setOriginal(s,next);
 });
 month.addEventListener('change',()=>{
  if(month.value==='__all__'){setOriginal(s,s.info.all);return;}
  const y=year.hidden?(d.getElementById('efficiencySharedYear')?.value||el.value.slice(0,4)):year.value;
  if(y&&month.value)setOriginal(s,y+'-'+month.value);
 });
 el.addEventListener('change',()=>sync(s,true));
 sync(s,true);
}
function scan(){
 collectExistingOptions();
 for(const el of d.querySelectorAll(query))mount(el);
 refresh();
}
function refresh(){
 collectExistingOptions();
 for(const [el,s] of states){
  if(!el.isConnected){states.delete(el);s.host.remove();continue;}
  // Existing compact month-previous/next labels must not be duplicated.
  // The original value and change handler still serve those systems.
  if(el.dataset.p79MonthMounted==='1'){
   const legacy=el.nextElementSibling===s.host?s.host.nextElementSibling:el.nextElementSibling;
   if(legacy?.classList?.contains('p79-umnav'))legacy.setAttribute('data-p79-ym-legacy','1');
  }
  // A renderer can replace/move a toolbar while keeping the original input.
  if(el.nextElementSibling!==s.host)el.insertAdjacentElement('afterend',s.host);
  sync(s);
  // Restore only established, visible main filters, once, and never override
  // explicit navigation or transactional/import dialog defaults.
  if(!s.restored&&standalone()&&d.readyState==='complete'&&!s.host.hidden&&s.host.getClientRects().length&&monthKey(el.value)){
   s.restored=true;
   const explicit=[...new URLSearchParams(g.location.search).keys()].some(k=>/(?:month|year|date)$|^(ym|from|to|start|end)$/i.test(k));
   const value=explicit?'':saved(el);
   if(value&&s.info.keys.includes(value)&&value!==el.value)setOriginal(s,value,false);
  }
 }
}
function start(){
 const style=d.createElement('style');style.id='p79-year-month-picker-style';
 style.textContent=`
 [data-p79-ym-source]{position:absolute!important;inset:auto!important;opacity:0!important;pointer-events:none!important;clip-path:inset(50%)!important;width:1px!important;min-width:0!important;max-width:1px!important;height:1px!important;min-height:0!important;padding:0!important;margin:0!important;border:0!important;overflow:hidden!important}
 .p79-ym-pair{display:inline-flex;align-items:center;gap:5px;min-width:0;max-width:100%;flex-wrap:wrap;vertical-align:middle}
 [data-p79-ym-legacy],.p79-ym-pair[hidden],.p79-ym-pair select[hidden]{display:none!important}
 .p79-ym-pair>select{appearance:auto!important;display:block!important;width:auto!important;min-width:0!important;max-width:100%!important;padding:4px 5px!important;min-height:30px!important;border:1px solid #cbd5e1!important;border-radius:7px;background:#fff!important;color:#18344c!important;font:inherit!important;line-height:1.25!important;margin:0!important}
 .p79-ym-pair>select[hidden]{display:none!important}
 html.dark .p79-ym-pair>select,body.dark .p79-ym-pair>select{background:#1e293b!important;color:#e2e8f0!important;border-color:#475569!important}
 body.port79-employee-only [data-p79-ym-for="filterMonthSelect"],body.port79-employee-only [data-p79-ym-for="overtimeMonthFilter"],body.port79-employee-only [data-p79-ym-for="attendanceAuditMonthFilter"]{display:none!important}
 @media print{[data-p79-ym-source]{display:none!important}}
 `;
 d.head.append(style);
 scan();
 // Dynamic dialogs/options and existing programmatic month changes are
 // reflected locally. No cloud polling, no observer of business records.
 let queued=false;
 const schedule=()=>{if(queued)return;queued=true;g.requestAnimationFrame(()=>{queued=false;scan();});};
 new MutationObserver(records=>{
  if(records.some(r=>!r.target.closest?.('[data-p79-ym-ui]')&&(r.target.matches?.(query)||r.target.id==='modeMonth'||r.target.id==='modeYear'||r.addedNodes&&[...r.addedNodes].some(n=>n.nodeType===1&&(n.matches?.(query)||n.querySelector?.(query))))))schedule();
 }).observe(d.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','hidden','aria-pressed','class','min','max']});
 g.addEventListener('load',()=>{schedule();readLocalCatalog();},{once:true});
 readLocalCatalog();
 d.addEventListener('visibilitychange',()=>{if(!d.hidden)schedule();});
 g.setInterval(()=>{if(!d.hidden)refresh();},1000);
}
g.Port79YearMonthPicker={sync:scan,knownYears};
 if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',start,{once:true});else start();
})(window);
