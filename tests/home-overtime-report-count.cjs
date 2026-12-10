'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('assets/port79-monthly-dashboard.js','utf8');
const html=fs.readFileSync('index.html','utf8');
const api=require('../assets/port79-monthly-dashboard.js');
const fields={},ctx={statusText:(id,value)=>{fields[id]=value},homeOvertimeAllowed:()=>true,permissions:()=>({schedule:true}),Number};
const start=src.indexOf('function setHomeOvertimeReportCount('),end=src.indexOf('function showOvertime(',start);
assert(start>=0&&end>start);
vm.runInNewContext(src.slice(start,end),ctx);
const set=ctx.setHomeOvertimeReportCount,count=()=>fields.p79HomeOvertimeReportCount;
const schedules=[{empId:'E1',schedule:{__meta:{
 '2026-12-01':{overtimeReport:{id:'A',declaredHours:4}},
 '2026-12-02':{overtimeReport:{id:'B',declaredHours:8,planned:true}},
 '2026-12-03':{overtimeReport:{id:'A',declaredHours:4}},
 '2026-12-04':{overtimeReport:{id:'C',declaredHours:8,revoked:true}}
}}}];
const report=api.analyzeOvertime({schedules},'2026-12');
assert.equal(report.officialCount,1);
set('ready',report);assert.equal(count(),'1 筆');
set('ready',api.analyzeOvertime({schedules:[]},'2026-12'));assert.equal(count(),'0 筆');
set('ready',{officialCount:0,sourceWarning:'live unavailable'});assert.equal(count(),'待核對');
set('ready',{});assert.equal(count(),'待核對');
set('loading');assert.equal(count(),'讀取中');
set('updating');assert.equal(count(),'更新中');
set('error');assert.equal(count(),'讀取失敗');
ctx.permissions=()=>({schedule:false});set('ready',report);assert.equal(count(),'無統計權限');
ctx.permissions=()=>({schedule:true});ctx.homeOvertimeAllowed=()=>false;set('ready',report);assert.equal(count(),'無統計權限');
assert(html.includes('id="p79HomeOvertimeReportCount"'));
assert(html.includes('reportCount=20261210-v1'));
assert(src.includes("setHomeOvertimeReportCount('ready',report)"));
new vm.Script(src);
console.log('PASS home overtime formal report count: dedupe, planned/revoked excluded, verified zero, provisional/error/permission states');
