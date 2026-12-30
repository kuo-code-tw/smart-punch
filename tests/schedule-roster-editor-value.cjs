'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('schedule/index.html','utf8');
const start=html.indexOf('    function p79ApplyRosterEditorValue(');
const end=html.indexOf('    function applyScheduleAccessUi(',start);
assert(start>=0&&end>start);
const ctx={};vm.createContext(ctx);vm.runInContext(html.slice(start,end),ctx);
const apply=ctx.p79ApplyRosterEditorValue;
function cell(roster,visible){return {dataset:{p79RosterValue:roster},value:visible,options:['早','中','晚','休','例','國','__display__','__overtime__'].map(value=>({value,disabled:value==='__display__'}))};}
for(const [roster,visible] of [['中','休'],['休','__display__'],['晚','__overtime__'],['中','早']]){
 const el=cell(roster,visible);apply(el,false);assert.equal(el.value,visible);
 apply(el,true);assert.equal(el.value,roster);el.value='早';apply(el,true);assert.equal(el.value,'早','heartbeat does not reset pending selection');
 apply(el,false);assert.equal(el.value,visible);
}
const pending=cell('待排班','__display__');apply(pending,true);assert.equal(pending.value,'__display__');
const edited=cell('中','休');apply(edited,true);assert.equal(edited.value,'中','after a redraw, saved middle shift remains selected even when evidence displays rest');
assert(html.includes('data-p79-roster-value='));
assert(html.includes('if(!personnelChange)p79ApplyRosterEditorValue(el,editable)'));
assert(html.includes("const previewDifference=showRosterDifference?'原排：'+editorRosterValue+'｜目前：'+selected.visibleCode:'';"));
assert(html.includes("const cellTitle=[p79ShortScheduleDayTitle(selected,"));
assert(html.includes('p79-cell-status no-print'));
assert(html.includes('onclick="p79ShowCombinedShiftInfo(this)"'));
const markerStart=html.indexOf('          const combinedMarker=statusLabels.length?');
const markerEnd=html.indexOf('          const compactAudit=',markerStart);
assert(markerStart>=0&&markerEnd>markerStart);
const renderMarker=vm.runInNewContext('(statusLabels,emp,dayStr,compactTitle,scheduleEscapeHtml)=>{'+html.slice(markerStart,markerEnd)+';return combinedMarker;}');
const titleStart=html.indexOf('    function p79ShortScheduleDayTitle(');
const titleEnd=html.indexOf('    function scheduleEscapeHtml(',titleStart);
assert(titleStart>=0&&titleEnd>titleStart);
const title=vm.runInNewContext('('+html.slice(titleStart,titleEnd).trim()+')');
assert.equal(title({rosterShift:'中',visibleCode:'休'}),'班別：休｜原排：中');
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
for(const label of ['預排中｜休','預排中｜休16-24','預排早｜晚']){
 const marker=renderMarker(['待核對','代班'],{id:'E1'},'2026-12-25',label,esc);
 assert.match(marker,/p79-cell-status-list/);
 assert(marker.includes('title="'+label+'"'));
 assert(marker.includes('>待核對</button>'));assert(marker.includes('>代班</button>'));
 assert.doesNotMatch(marker,/●/);
}
assert.equal(renderMarker([],{id:'E1'},'2026-12-25','',esc),'');

for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g))if(!/\bsrc=|application\/json|importmap/.test(m[1]))new vm.Script(m[2]);
console.log('PASS separate stored roster edit selection, rest/attendance/overtime display, redraw, lock mode, and heartbeat');
