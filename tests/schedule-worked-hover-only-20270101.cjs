'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('schedule/index.html','utf8');
const source=fs.readFileSync('assets/port79-compact-audit-ui.js','utf8');
const g={};vm.runInNewContext(source,g);
assert.equal(g.P79CompactAuditUI.marker({state:'worked'}).text,'勤','underlying audit remains available');
const a=html.indexOf('          const showWorkedHover='),b=html.indexOf('          cellsHtml +=',a);
assert(a>0&&b>a);
const snippet=html.slice(a,b);
function rendered(audit,{pending=false,absence=false,rest=false,note=''}={}){
 const context={selected:{normalShiftAudit:audit,punchPending:pending,normalAbsence:absence},noteText:note,compactTitle:'正式出勤｜已核對',cellTitle:'正式出勤｜已核對',emp:{name:'測試'},dayStr:'2026-12-31',window:g,visibleSubstituteLabel:'',earlyExtensionWithRegularShift:false,statusLabels:[],resolvedRest:rest,scheduleEscapeHtml:s=>s};
 return vm.runInNewContext(snippet+';({noteAttribute,compactAuditMarker})',context);
}
const worked=rendered({state:'worked'});
assert.equal(worked.compactAuditMarker,'');
assert.match(worked.noteAttribute,/data-p79-schedule-note=[\s\S]*正式出勤｜已核對/);
const p=rendered({state:'worked'},{pending:true});
assert.match(p.compactAuditMarker,/data-tone="pending"/);
assert.equal(p.noteAttribute,'');
assert.match(rendered({state:'worked'},{note:'原始備註'}).noteAttribute,/原始備註/);
assert.match(html,/title="\$\{scheduleEscapeHtml\(cellTitle\)\}"\$\{noteAttribute\}/);
console.log('PASS worked audit hover only, pending marker and original audit/notes preserved');
