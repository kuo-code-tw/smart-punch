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
assert(html.includes('port79-schedule-two-line-toolbar.css?v=20261207-inline-status-v6'),'updated cache-safe stylesheet used');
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
const status=css.slice(css.lastIndexOf('/* Concise status strip'));
const inline=css.slice(css.lastIndexOf('/* 2026-12-07: put the live status'));
assert(inline.includes('flex-flow:row nowrap!important'),'role and status groups share one row');
assert(inline.includes('overflow-x:auto!important'),'narrow screens scroll the combined row');
assert(inline.includes('#p79ScheduleCompactSecondRow>#p79ScheduleCompactStatus'),'status stays immediately after the role filter');
assert(inline.includes('overflow:visible!important'),'status itself does not create a nested scroller');
assert(status.includes('clip:rect(0,0,0,0)!important'),'full warning available to assistive technology');
assert(status.includes('#scheduleActiveEditorBanner[data-state]) #scheduleEditLockStatus'),'duplicate badge suppressed only with banner');
assert(html.includes('banner.title=t.replace'),'full details retained in tooltip');
const labelCode=html.slice(html.indexOf('    function p79CompactScheduleLockLabel('),html.indexOf('    function updateScheduleActiveEditorBanner()'));
const label=new Function('scheduleEscapeHtml',labelCode+';return p79CompactScheduleLockLabel;')(x=>x);
assert.equal(label('free','','','',false,{}),'查看模式｜無人編輯');
assert.equal(label('busy','','','timeout',false,{}),'鎖定待確認｜暫停修改');
assert.equal(label('mine','','','timeout',true,{}),'編輯中｜連線待確認');
assert.equal(label('other','王員','','',false,{}),'王員 編輯中｜唯讀');
assert.equal(label('view','','','',false,{mine:true}),'查看模式｜舊鎖未解除');
assert.equal(label('view','','','',false,{}),'查看模式｜唯讀');
assert(html.includes('manualRetryScheduleEditLock()')&&html.includes('forceTakeoverScheduleEditLock()'),'existing recovery actions preserved');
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
