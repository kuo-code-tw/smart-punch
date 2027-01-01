'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),script=fs.readFileSync(path.join(root,'assets/port79-year-month-picker.js'),'utf8');
class E{
 constructor(tag,id='',value=''){this.tagName=tag.toUpperCase();this.id=id;this._value=value;this.type=tag==='input'?'month':'';this.children=[];this.dataset={};this.attrs={};this.handlers={};this.hidden=false;this.disabled=false;this.isConnected=true;this.tabIndex=0;this.classList={contains:()=>false};this.textContent='';}
 get options(){return this.children;}
 get value(){return this._value;}
 set value(v){this._value=String(v??'');}
 append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
 replaceChildren(){this.children=[];this._value='';}
 setAttribute(k,v){this.attrs[k]=v;}
 getAttribute(k){return this.attrs[k]??null;}
 removeAttribute(k){delete this.attrs[k];}
 toggleAttribute(k,on){if(on)this.attrs[k]='';else delete this.attrs[k];}
 addEventListener(k,fn){(this.handlers[k]||=[]).push(fn);}
 dispatchEvent(e){for(const fn of this.handlers[e.type]||[])fn(e);return true;}
 insertAdjacentElement(_,host){this.nextElementSibling=host;host.isConnected=true;}
 closest(){return null;}
 getClientRects(){return this.hidden?[]:[{width:100}];}
 remove(){this.isConnected=false;}
}
function sourceSelect(id,value,opts){const e=new E('select',id,value);for(const [v,t,disabled] of opts){const o=new E('option');o.value=v;o.textContent=t;o.disabled=!!disabled;e.append(o);}return e;}
function fixture(pathname,els,storage=new Map(),query='',clock='2027-01'){
 const byId=new Map(els.map(e=>[e.id,e]));
 const d={readyState:'complete',head:new E('head'),body:new E('body'),hidden:false,createElement:t=>new E(t),getElementById:id=>byId.get(id)||null,querySelectorAll:()=>els.filter(e=>e.isConnected&&e.type!=='date'||e.id==='periodDate'),addEventListener(){}};
 const context={document:d,location:{pathname,search:query},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},getComputedStyle:e=>({display:e.hidden?'none':'block'}),requestAnimationFrame:fn=>fn(),setInterval:fn=>{context.tick=fn;},addEventListener(){},Intl:{DateTimeFormat:function(){return {format:()=>clock};}},URLSearchParams,Date,Event:class{constructor(type){this.type=type;}},MutationObserver:class{observe(){}},console};
 context.window=context;vm.runInNewContext(script,context);return {context,d,els,byId,sync:()=>context.Port79YearMonthPicker.sync()};
}
function controls(el){return el.nextElementSibling.children;}
const mem=new Map(),main=new E('input','month-picker','2027-01');
const ot=sourceSelect('overtimeMonthFilter','2027-01',[['ALL','全部月份'],['2026-12','2026年12月'],['2027-01','2027年1月'],['2026-10','2026年10月']]);
const daily=new E('input','daily','2027-01-01');daily.type='date';
let calls=[];main.addEventListener('change',()=>calls.push(main.value));
const a=fixture('/smart-punch/schedule/',[main,ot,daily],mem);
const [year,month]=controls(main),[oy,om]=controls(ot);
assert.equal(year.value,'2027');assert.equal(month.value,'01');
assert.deepEqual(year.options.map(o=>o.value),['2027','2026'],'only known historical and current years');
assert.deepEqual(om.options.map(o=>o.value),Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0')));
assert.deepEqual(oy.options.map(o=>o.value),['__all__','2027','2026']);
year.value='2026';year.dispatchEvent({type:'change'});month.value='12';month.dispatchEvent({type:'change'});
assert.equal(main.value,'2026-12');assert.deepEqual(calls,['2026-12'],'history year selects the known December without a redundant January read');
oy.value='2026';oy.dispatchEvent({type:'change'});assert.equal(ot.value,'2026-12');assert.equal(om.options.find(o=>o.value==='11').disabled,true);
om.value='10';om.dispatchEvent({type:'change'});assert.equal(ot.value,'2026-10');
oy.value='__all__';oy.dispatchEvent({type:'change'});assert.equal(ot.value,'ALL');assert.equal(om.disabled,true);
main.value='2027-02';a.sync();assert.equal(year.value,'2027');assert.equal(month.value,'02');
main.disabled=true;a.sync();assert.equal(year.disabled,true);assert.equal(month.disabled,true);
main.disabled=false;main.hidden=true;a.sync();assert.equal(main.nextElementSibling.hidden,true);
assert.equal(daily.nextElementSibling,undefined,'daily inputs unchanged');
const dynamic=new E('input','mrMonth','2026-12');a.els.push(dynamic);a.sync();assert.equal(controls(dynamic)[1].value,'12');dynamic.isConnected=false;a.sync();assert.equal(dynamic.nextElementSibling.isConnected,false);
const b=new E('input','month-picker','2027-01');fixture('/smart-punch/work-hours/',[b],mem);assert.equal(b.value,'2027-01');
const c=new E('input','month-picker','2027-01');fixture('/smart-punch/schedule/',[c],mem);assert.equal(c.value,'2027-01','schedule startup must not auto-switch to a historical month');
const explicit=new E('input','month-picker','2027-01');fixture('/smart-punch/schedule/',[explicit],mem,'?month=2027-01');assert.equal(explicit.value,'2027-01');
const cur=new E('input','month-picker','2026-12'),m2=new Map();fixture('/smart-punch/schedule/',[cur],m2,'','2026-12');
m2.set('port79_ym_filter_v1:/smart-punch/schedule/:month-picker',JSON.stringify({value:'2026-12',at:'2026-12'}));
const jan=new E('input','month-picker','2027-01');fixture('/smart-punch/schedule/',[jan],m2);assert.equal(jan.value,'2027-01');
const sy=sourceSelect('efficiencySharedYear','2027',[['2027','2027年']]);
const aq=sourceSelect('filterMonth','2027-01',[['','全部月份'],['2027-01','2027年1月'],['2027-02','2027年2月']]);
fixture('/smart-punch/aqc-efficiency/',[sy,aq]);assert.equal(controls(aq)[0].hidden,true);assert.equal(controls(aq)[1].value,'01');
const older=sourceSelect('filterMonthSelect','2027-01',[['2027-01','本月'],['2025-10','歷史'],['2028-01','未來']]);
const historical=new E('input','attendanceStatsMonth','2027-01');
const af=fixture('/smart-punch/attendance/',[older,historical]);
assert.deepEqual(controls(older)[0].options.map(o=>o.value),['2027','2025']);
assert.deepEqual(controls(historical)[0].options.map(o=>o.value),['2027','2026','2025']);
const backup=new E('input','historyDriveYear','2027');backup.type='number';
const bf=fixture('/smart-punch/history-data/',[backup]);
assert.deepEqual(controls(backup)[0].options.map(o=>o.value),['2027','2026']);
assert.equal(controls(backup)[1].hidden,true);
controls(backup)[0].value='2026';controls(backup)[0].dispatchEvent({type:'change'});assert.equal(backup.value,'2026');
const gate=new E('input','periodDate','2027-01-31');gate.type='date';
const monthBtn=new E('button','modeMonth');monthBtn.setAttribute('aria-pressed','true');const yearBtn=new E('button','modeYear');yearBtn.setAttribute('aria-pressed','false');
const gt=fixture('/smart-punch/gate-dashboard/',[gate,monthBtn,yearBtn]);controls(gate)[1].value='02';controls(gate)[1].dispatchEvent({type:'change'});assert.equal(gate.value,'2027-02-28');
monthBtn.setAttribute('aria-pressed','false');gt.sync();assert.equal(gate.nextElementSibling.hidden,true);
for(const page of ['index.html','attendance/index.html','schedule/index.html','leave/index.html','work-hours/index.html','aqc-efficiency/index.html','history-data/index.html','gate-import/index.html','gate-dashboard/index.html','yard-dashboard/index.html','hr/index.html']){
 const html=fs.readFileSync(path.join(root,page),'utf8');assert.equal((html.match(/port79-year-month-picker\.js\?v=20270101-independent-ym-v2/g)||[]).length,1,page);
}
assert.doesNotMatch(script,/\bfetch\s*\(|XMLHttpRequest|google\.script/);
console.log('PASS: 2027 crossover, separate controls, chronological choices, ALL and disabled options, one change event, dynamic dialog, hidden/disabled controls, independent per-system memory, URL precedence, AQC shared year, Gate calendar and 11 page registrations; attendance/schedule do not restore old filter automatically; no cloud calls.');
