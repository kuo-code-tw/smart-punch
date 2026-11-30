'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const page=fs.readFileSync('work-hours/index.html','utf8');
const begin=page.indexOf('        function p79MixedRestExtensionPreview('),end=page.indexOf('        function p79WorkMixedRestExtensionPreview(',begin);
assert(begin>=0&&end>begin);
const config={overtimeConversionRowsV1:[
 ['休','休24-08',8,12.7,'','','24','08','full'],
 ['休','休08-16',8,12.7,'','','08','16','full'],
 ['休','休08-20',8,12.7,'','','08','20','full'],
 ['休','休16-24',8,12.7,'','','16','24','full'],
 ['延','延20-08',4,6.02,'24','08','20','24','before','平日延時加班'],
 ['延','延16-20',4,6.02,'08','16','16','20','after','平日延時加班']
]};
const window={p79OvertimeContext:{config:()=>config}};
for(const p of ['assets/port79-overtime-report.js','assets/port79-overtime-shift-match.js'])
 vm.runInNewContext(fs.readFileSync(p,'utf8'),{window,Date,Intl,Set,Map});
const api=window.P79Overtime,matcher=window.P79OvertimeShiftMatch;
const preview=new Function(page.slice(begin,end)+';return p79MixedRestExtensionPreview;')();
const date='2026-11-29',H=3600000,base=Date.parse(date+'T00:00:00+08:00'),rules=api.activeReportRules();
const run=(code,s,e,extra={})=>preview({date,start:base+s*H,end:base+e*H,
 report:{...api.report(rules.find(r=>r[1]===code)),id:'P',planned:true},
 rules,api,matcher,...extra});
const night=run('休24-08',19.75,31+49/60),day=run('休08-16',7+35/60,19+47/60);
assert.equal(night.position,'before');assert.equal(night.code,'延20-24');
const moved=run('休16-24',7+35/60,19+47/60);
assert.equal(moved.attendanceCode,'休08-20');assert.equal(moved.restCode,'休08-16');assert.equal(moved.total,12);assert.equal(moved.restChanged,true);
const old={...api.report(rules.find(r=>r[1]==='休16-24')),id:'P',planned:false};
assert.equal(run('休16-24',7+35/60,19+47/60,{report:old}),null);
assert.equal(run('休16-24',7+35/60,19+47/60,{report:{...old,planned:true,approvedBy:'A'}}),null);
assert.equal(day.position,'after');assert.equal(day.code,'延16-20');
assert.equal(night.attendanceCode,'休20-08');assert.equal(day.attendanceCode,'休08-20');
assert.equal(run('休08-20',7+35/60,19+47/60).attendanceCode,'休08-20');
for(const result of [night,day]){
 assert.equal(result.total,12);assert.equal(result.restHours,8);assert.equal(result.hours,4);
 assert.equal(result.convertedTotal,18.72);
 assert(result.restSpan[1]===result.extensionSpan[0]||result.extensionSpan[1]===result.restSpan[0]);
}
assert.equal(run('休08-20',7+35/60,19+47/60).restCode,'休08-16');
assert.equal(run('休08-16',7+35/60,19+44/60),null);
assert.equal(run('休08-16',7+35/60,19+47/60,{special:true}),null);
assert.equal(run('休08-16',7+35/60,19+47/60,{rules:rules.filter(r=>r[0]!=='延')}),null);
assert.equal(run('休08-16',7+35/60,19+47/60,{rosters:[{overtimeReport:{id:'OTHER',category:'休',overtimeStart:'08',overtimeEnd:'16'}}]}),null);
assert.equal(run('休24-08',19.75,31+49/60,{rosters:[{}, {overtimeReport:{id:'NEXT',category:'休',overtimeStart:'16',overtimeEnd:'24'}}]}).total,12);
console.log('PASS V168 mixed review before/after, conversion, legacy, missing rule, short punches, special date and duplicate guard');
