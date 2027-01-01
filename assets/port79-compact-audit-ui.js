/* Read-only compact audit presentation; no attendance or payroll writes. */
(function(g){
'use strict';
function marker(audit,absence=false,pending=false){
 if(absence||pending)return {text:'待',tone:'pending'};
 if(!audit)return null;
 switch(audit.state){
  case 'worked':return {text:'勤',tone:'worked'};
  case 'exempt':return {text:['例','休','國'].includes(audit.restKind)?audit.restKind:'休',tone:'rest'};
  case 'scheduledExempt':return {text:'休待',tone:'pending'};
  case 'open':return {text:'未',tone:'pending'};
  default:return {text:'待',tone:'pending'};
 }
}
// Only notes from the displayed employee/date and already indexed reports.
function scheduleNoteText({meta={},reports=[],leave=null,covers=[],includeLeaveReason=false}={}){
 const lines=[],seen=new Set();
 const add=(label,value)=>{
  if(typeof value!=='string'||!value.trim())return;
  const note=value.trim();
  if(seen.has(note))return;
  seen.add(note);lines.push(label+'：'+note);
 };
 const fields=(label,record)=>{add(label,record?.note);add(label,record?.remark);};
 fields('班表備註',meta);
 for(const {report:r} of reports)if(r?.id)fields((r.planned===true?'預排':'申報')+'備註'+(r.code?'（'+r.code+'）':''),r);
 if(leave){fields('請假備註',leave);if(includeLeaveReason)add('請假事由',leave.reason);}
 for(const {data} of covers)fields('代班安排備註',data);
 return lines.join('\n');
}
g.P79CompactAuditUI={marker,scheduleNoteText};
const d=g.document;if(!d)return;
let active=null,tip=null,hoverCell=null,observer=null,suspendedTitles=[];
const selector='[data-p79-compact-tip]',noteSelector='[data-p79-schedule-note]';
function close(){
 if(active&&active.getAttribute('aria-describedby')==='p79CompactAuditTooltip')active.removeAttribute('aria-describedby');
 active=null;hoverCell=null;if(tip)tip.hidden=true;
 observer?.disconnect();observer=null;
 for(const [el,title] of suspendedTitles)if(el.isConnected&&el.getAttribute('title')==='')el.setAttribute('title',title);
 suspendedTitles=[];

}
function show(el,text){
 const title=text||el.getAttribute('title');if(!title)return;
 close();active=el;
 if(!tip){
  tip=d.createElement('div');tip.id='p79CompactAuditTooltip';tip.setAttribute('role','tooltip');tip.hidden=true;
  tip.style.cssText='position:fixed;z-index:2147483646;max-width:min(340px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere;padding:9px 12px;border:1px solid #64748b;border-radius:8px;background:#172033;color:#fff;font:12px/1.55 system-ui,sans-serif;box-shadow:0 4px 16px #0004;box-sizing:border-box';
  d.body.appendChild(tip);
 }
 tip.textContent=title;
 if(/^(?:班表|申報|預排|請假|代班安排).*備註|^請假事由：|^(?:請假人員|代班人員|代班對象／請假人員)：/m.test(title)){
 tip.replaceChildren();
 // Preserve untrusted notes as text; highlight only existing note/relationship lines.
 for(const [i,line] of String(title).split('\n').entries()){
  if(i)tip.appendChild(d.createTextNode('\n'));
  const span=d.createElement('span');span.textContent=line;
  if(/^(?:班表|申報|預排|請假|代班安排).*備註|^請假事由：/.test(line)){span.style.color='#fde68a';span.style.fontWeight='800';}
  else if(/^(?:請假人員|代班人員|代班對象／請假人員)：/.test(line)){span.style.color='#fda4af';span.style.fontWeight='800';}
  tip.appendChild(span);
 }
 }
 tip.hidden=false;
 el.setAttribute('aria-describedby',tip.id);
 const r=el.getBoundingClientRect(),vw=d.documentElement.clientWidth,vh=d.documentElement.clientHeight;
 tip.style.left=Math.max(8,Math.min(r.left,vw-tip.offsetWidth-8))+'px';
 tip.style.top=Math.max(8,Math.min(r.bottom+6+tip.offsetHeight<=vh?r.bottom+6:r.top-tip.offsetHeight-6,vh-tip.offsetHeight-8))+'px';
}
function suspendNativeTitle(target,cell){
 // Prevent a second browser tooltip over the custom one. Restore the original
 // title on exit, without overwriting title changes made by the editor.
 for(let el=target;el&&cell.contains(el);el=el.parentElement){
  const title=el.getAttribute?.('title');
  if(title){suspendedTitles.push([el,title]);el.setAttribute('title','');}
  if(el===cell)break;
 }
}
function showNote(cell,target){
 const text=cell.getAttribute('data-p79-schedule-note');if(!text)return;
 if(hoverCell!==cell){
  show(cell,text);hoverCell=cell;
  if(g.MutationObserver){
   observer=new g.MutationObserver(()=>{if(!cell.isConnected||cell.getAttribute('data-p79-schedule-note')!==text)close();});
   observer.observe(d.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-p79-schedule-note']});
  }
 }
 suspendNativeTitle(target,cell);
}
d.addEventListener('pointerover',e=>{
 if(e.pointerType==='touch')return;
 const cell=e.target.closest?.(noteSelector);
 if(cell)showNote(cell,e.target);
});
d.addEventListener('pointerout',e=>{
 if(hoverCell&& !hoverCell.contains(e.relatedTarget))close();
});
d.addEventListener('pointercancel',close);
g.addEventListener('blur',close);
d.addEventListener('click',e=>{
 const noteCell=e.target.closest?.(noteSelector);
 const el=e.target.closest?.(selector);
 if(noteCell){if(el)showNote(noteCell,e.target);else close();return;}
 if(!el){close();return;}
 // Only the read-only marker or numeric summary is targeted; do not intercept shift selectors.
 show(el);
});
d.addEventListener('focusin',e=>{const cell=e.target.closest?.(noteSelector);if(cell&&e.target.matches(':focus-visible')){showNote(cell,e.target);return;}const el=e.target.closest?.(selector);if(el&&el.matches(':focus-visible'))show(el);else if(active!==el)close();});
d.addEventListener('focusout',e=>{if(e.target===active||hoverCell?.contains(e.target))close();});
d.addEventListener('keydown',e=>{if(e.key==='Escape')close();else if((e.key==='Enter'||e.key===' ')&&e.target.matches?.(selector)){e.preventDefault();show(e.target);}});
d.addEventListener('scroll',close,true);g.addEventListener('resize',close);
})(typeof window==='undefined'?globalThis:window);
