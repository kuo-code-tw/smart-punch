'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const css=fs.readFileSync('assets/port79-schedule-two-line-toolbar.css','utf8');
const html=fs.readFileSync('schedule/index.html','utf8');
const js=fs.readFileSync('assets/port79-schedule-two-line-toolbar.js','utf8');
const marker='/* One actual command strip';
const start=css.lastIndexOf(marker);
assert(start>0,'single row overrides must be after earlier responsive styles');
const fix=css.slice(start);
assert(html.includes('port79-schedule-two-line-toolbar.css?v=20261206-single-row-v4'),'updated cache-safe stylesheet used');
const command=fix.slice(0,fix.indexOf('/* A single native year/month control'));
for(const id of ['p79ScheduleQuickBar','p79ScheduleCommandStrip','p79ScheduleCompactDropdowns','month-picker']){
 assert(fix.includes('#'+id),'live control has final override: '+id);
}
for(const id of ['p79ScheduleCompactSecondRow','p79ScheduleCompactFilter','main-role-tabs-container','p79ScheduleCompactStatus','scheduleActiveEditorBanner','scheduleEditLockStatus','p79ScheduleDataSource']){
 assert(css.includes('#'+id),'existing status/role group preserved: '+id);
}
for(const pattern of [/flex-flow:row nowrap!important/,/overflow-x:auto!important/,/width:max-content!important/,/overflow:visible!important/]){
 assert(pattern.test(command),'single-row behavior present: '+pattern);
}
assert(/font-size:13px!important/.test(fix),'readable month selector');
assert(/min-height:34px!important/.test(fix),'consistent control height');
assert(!/font-size:(?:9|10|11)px!important/.test(fix),'no tiny control text in final overrides');
assert(!/flex-(?:flow|wrap):[^;]*\bwrap!important/.test(command),'commands never wrap');
assert(!/@media\s*\(max-width:/.test(command),'no responsive command-row splitting');
assert(css.includes('display:block!important; /* keep the full warning accessible'));
for(const businessWrite of ['saveCurrentTabSchedule(', 'manualRefreshSchedule(',
 'cloudPost(', 'localStorage.', 'sessionStorage.', 'innerHTML=', 'fetch(']){
 assert(!fix.includes(businessWrite),'only CSS, no business logic: '+businessWrite);
}
for(const marker of ['appendChild(roles)','status.appendChild(editor)',
 'status.appendChild(legend)','status.appendChild(source)',
 'popups.appendChild(details)']){
 assert(js.includes(marker),'existing live controls preserved: '+marker);
}
assert(html.includes('id="p79MonthlyPageLink"') && html.includes('排班表編輯'),
 'original page editor remains available');
console.log('PASS readable single row, direct month selector, status accessible, live DOM/edit locks retained');
