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
g.P79CompactAuditUI={marker};
const d=g.document;if(!d)return;
let active=null,tip=null;
const selector='[data-p79-compact-tip]';
function close(){
 if(active&&active.getAttribute('aria-describedby')==='p79CompactAuditTooltip')active.removeAttribute('aria-describedby');
 active=null;if(tip)tip.hidden=true;
}
function show(el){
 const title=el.getAttribute('title');if(!title)return;
 close();active=el;
 if(!tip){
  tip=d.createElement('div');tip.id='p79CompactAuditTooltip';tip.setAttribute('role','tooltip');tip.hidden=true;
  tip.style.cssText='position:fixed;z-index:2147483646;max-width:min(340px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere;padding:9px 12px;border:1px solid #64748b;border-radius:8px;background:#172033;color:#fff;font:12px/1.55 system-ui,sans-serif;box-shadow:0 4px 16px #0004;box-sizing:border-box';
  d.body.appendChild(tip);
 }
 tip.textContent=title;tip.hidden=false;
 el.setAttribute('aria-describedby',tip.id);
 const r=el.getBoundingClientRect(),vw=d.documentElement.clientWidth,vh=d.documentElement.clientHeight;
 tip.style.left=Math.max(8,Math.min(r.left,vw-tip.offsetWidth-8))+'px';
 tip.style.top=Math.max(8,Math.min(r.bottom+6+tip.offsetHeight<=vh?r.bottom+6:r.top-tip.offsetHeight-6,vh-tip.offsetHeight-8))+'px';
}
d.addEventListener('click',e=>{
 const el=e.target.closest?.(selector);
 if(!el){close();return;}
 // Only the read-only marker or numeric summary is targeted; do not intercept shift selectors.
 show(el);
});
d.addEventListener('focusin',e=>{const el=e.target.closest?.(selector);if(el&&el.matches(':focus-visible'))show(el);else if(active!==el)close();});
d.addEventListener('focusout',e=>{if(e.target===active)close();});
d.addEventListener('keydown',e=>{if(e.key==='Escape')close();else if((e.key==='Enter'||e.key===' ')&&e.target.matches?.(selector)){e.preventDefault();show(e.target);}});
d.addEventListener('scroll',close,true);g.addEventListener('resize',close);
})(typeof window==='undefined'?globalThis:window);
