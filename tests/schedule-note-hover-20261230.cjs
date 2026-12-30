'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const script=fs.readFileSync('assets/port79-compact-audit-ui.js','utf8'),html=fs.readFileSync('schedule/index.html','utf8');
const context={};vm.runInNewContext(script,context);
const notes=context.P79CompactAuditUI.scheduleNoteText;
assert.equal(notes({meta:{note:'  原始備註\n第二行  '},reports:[{report:{id:'r',note:'原始備註\n第二行'}},{report:{id:'s',code:'休24-08',planned:true,note:'<保留原文> & "標記"'}}],leave:{reason:'私密事由'},covers:[{data:{note:'正式代班安排'}}]}),'班表備註：原始備註\n第二行\n預排備註（休24-08）：<保留原文> & "標記"\n代班安排備註：正式代班安排');
assert.equal(notes({leave:{reason:'私密事由'},includeLeaveReason:true}),'請假事由：私密事由');
assert.equal(notes({reports:[{report:{note:'無原始ID'}}],meta:{note:'  '}}),'');
assert.match(html,/noteAccess=.*hasLocalScheduleSession\(\).*p79ScheduleHasOfficialData\(\)/);
assert.match(html,/leave:leaveNoteAccess\?ownApprovedLeave:null/);
assert.match(html,/reports:reportIndex\.get\(dayStr\)/);
assert.match(html,/data-p79-schedule-note=".*scheduleEscapeHtml\(emp.name/);
assert.match(html,/title="\$\{scheduleEscapeHtml\(cellTitle\)\}"\$\{noteAttribute\}/);
assert.match(html,/onclick="p79ShowCombinedShiftInfo\(this\)"/);
assert.match(script,/tip\.textContent=title/);
assert.match(script,/pointerover/);assert.match(script,/pointerout/);
assert.match(script,/position:fixed/);assert.match(script,/white-space:pre-wrap/);
assert.match(script,/!cell\.isConnected/);assert.match(script,/observer\?\.disconnect/);
assert.match(script,/e\.pointerType==='touch'/);
assert.match(script,/d\.addEventListener\('scroll',close,true\)/);
console.log('PASS saved notes, exact report associations, deduplication, special characters, authorized leave notes, delegated hover and existing edit/click paths');
// Exercise real delegated listeners with a minimal DOM, including disabled
// selectors, nested status controls, clipping boundaries and roster redraw.
const handlers={},globalHandlers={};
class Element{
 constructor(parent=null,attrs={}){this.parentElement=parent;this.attrs={...attrs};this.style={};this.isConnected=true;this.hidden=false;this.offsetWidth=310;this.offsetHeight=180;}
 getAttribute(k){return this.attrs[k]??null;}
 setAttribute(k,v){this.attrs[k]=v;}
 removeAttribute(k){delete this.attrs[k];}
 contains(el){for(let t=el;t;t=t.parentElement)if(t===this)return true;return false;}
 closest(selector){for(let t=this;t;t=t.parentElement)if(t.getAttribute(selector.slice(1,-1))!=null)return t;return null;}
 matches(s){return s===':focus-visible'||this.getAttribute(s.slice(1,-1))!=null;}
 getBoundingClientRect(){return {left:740,right:810,bottom:480,top:440};}
}
const body=new Element(),cell=new Element(body,{'data-p79-schedule-note':'原文\n第二行 <b>',title:'原提示'}),shift=new Element(cell,{title:'鎖定'}),status=new Element(cell,{title:'明細'}),outside=new Element(body);
let tip,observe,disconnected=0;
const dom={body,documentElement:{clientWidth:820,clientHeight:500},createElement:()=>tip=new Element(body),addEventListener:(k,v)=>handlers[k]=v};
body.appendChild=()=>{};
vm.runInNewContext(script,{document:dom,addEventListener:(k,v)=>globalHandlers[k]=v,MutationObserver:class{constructor(cb){observe=cb;}observe(){}disconnect(){disconnected++;}}});
const fire=(k,target,relatedTarget=null)=>handlers[k]({target,relatedTarget,pointerType:'mouse'});
fire('pointerover',shift);assert.equal(tip.hidden,false);assert.equal(tip.textContent,'原文\n第二行 <b>');assert.equal(shift.getAttribute('title'),'');
assert.equal(tip.style.left,'502px');assert.equal(tip.style.top,'254px');
fire('pointerout',shift,status);assert.equal(tip.hidden,false);fire('pointerover',status);assert.equal(status.getAttribute('title'),'');
fire('pointerout',status,outside);assert.equal(tip.hidden,true);assert.equal(shift.getAttribute('title'),'鎖定');assert.equal(status.getAttribute('title'),'明細');
fire('pointerover',outside);assert.equal(tip.hidden,true);
fire('pointerover',shift);fire('click',status);assert.equal(tip.hidden,true);assert.equal(cell.getAttribute('title'),'原提示');
fire('pointerover',shift);cell.isConnected=false;observe();assert.equal(tip.hidden,true);assert(disconnected>0);
console.log('PASS delegated hover lifecycle: nested control, viewport placement, title restore, no-note cell, click, rerender cleanup');
