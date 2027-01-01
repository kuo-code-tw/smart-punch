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
const query='input[type="month"][id],'+SELECT_IDS.map(id=>'select#'+id).join(',')+',#periodDate';
const states=new Map(),inputOptions=new WeakMap();
const path=g.location.pathname;
const aqc=path.includes('/aqc-efficiency/');
const memoryKey=el=>'port79_ym_filter_v1:'+path.replace(/index\.html$/,'')+':'+el.id;
const standalone=()=>!g.top||g.top===g;
const rememberable=el=>standalone()&&REMEMBER.has(el.id)&&!el.closest('dialog')&&(!aqc||el.id==='filterMonth');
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
  const keys=opts.filter(o=>!o.disabled).map(o=>monthKey(o.value)).filter(Boolean);
  const all=opts.find(o=>!o.disabled&&!monthKey(o.value)&&(/全部/.test(o.textContent)||o.value==='ALL'));
  return {keys:[...new Set(keys)],all:all?all.value:null,allLabel:all?all.textContent:'全部年月'};
 }
 const current=Number(today().slice(0,4)), value=Number((el.value||'').slice(0,4))||current;
 const min=monthKey(el.min?.slice(0,7)),max=monthKey(el.max?.slice(0,7));
 const first=Math.max(1,Math.min(min?Number(min.slice(0,4)):1900,value));
 const last=Math.min(9999,Math.max(max?Number(max.slice(0,4)):current+10,value));
 const cacheKey=[first,last,min,max].join("|"),cached=inputOptions.get(el);
 if(cached?.cacheKey===cacheKey)return cached.info;
 const keys=[];
 for(let y=first;y<=last;y++)for(let m=1;m<=12;m++){
  const k=String(y).padStart(4,'0')+'-'+pad(m);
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
 if(el.id==='periodDate'&&!gate)return;
 if(el.tagName==='SELECT'&&!optionsFor(el).keys.length)return;
 if(el.type!=='month'&&el.tagName!=='SELECT'&&!gate)return;
 const host=d.createElement('span');host.className='p79-ym-pair';host.dataset.p79YmUi='1';
 host.dataset.p79YmFor=el.id;host.setAttribute('role','group');host.setAttribute('aria-label',(el.getAttribute('aria-label')||'查詢年月'));
 const year=d.createElement('select'),month=d.createElement('select');
 year.className='p79-ym-year';year.setAttribute('aria-label','年份');
 month.className='p79-ym-month';month.setAttribute('aria-label','月份');
 host.append(year,month);el.insertAdjacentElement('afterend',host);
 if(!gate){el.setAttribute('data-p79-ym-source','1');el.setAttribute('aria-hidden','true');el.tabIndex=-1;}
 const s={el,host,year,month,gate,signature:'',info:optionsFor(el),restored:false,originalTabIndex:el.tabIndex};
 states.set(el,s);
 year.addEventListener('change',()=>{
  if(year.value==='__all__'){setOriginal(s,s.info.all);return;}
  const preferred=monthKey(el.value.slice(0,7))?el.value.slice(5,7):today().slice(5,7);
  const next=chooseForYear(s.info.keys,year.value,preferred);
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
 for(const el of d.querySelectorAll(query))mount(el);
 refresh();
}
function refresh(){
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
 g.addEventListener('load',schedule,{once:true});
 d.addEventListener('visibilitychange',()=>{if(!d.hidden)schedule();});
 g.setInterval(()=>{if(!d.hidden)refresh();},1000);
}
g.Port79YearMonthPicker={sync:scan};
 if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',start,{once:true});else start();
})(window);
