'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const page=fs.readFileSync('work-hours/index.html','utf8');
const asset=fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8');
assert(page.includes('mixedRestReport:primary,'),'aggregate must preserve its authoritative rest segment');
const guard=asset.slice(asset.indexOf('function monthlyRestHoursIssue('),asset.indexOf('function fullDayRule('));
const alert=page.slice(page.indexOf('        function p79OvertimeEightHourAlertRows('),page.indexOf('        function p79RenderOvertimeEightHourAlert('));
const run=new Function('window',guard+alert+'\nwindow.P79MonthlyRest={monthlyRestHoursIssue,monthlyRestReportApplies:()=>true};return p79OvertimeEightHourAlertRows;')({});
function row(start,end,hours=8,mixed=true){
 const rest={id:'TEST',category:'休',code:'休'+start+'-'+end,declaredHours:hours,overtimeStart:start,overtimeEnd:end,planned:false};
 return {empId:'E',dateKey:'2026-11-29',reportVerified:true,monthlyRestEightHour:true,mixedOfficial:mixed,mixedRestReport:rest,overtimeReport:mixed?{...rest,declaredHours:hours+4}:rest};
}
assert.equal(run([row('24','08')]).length,0,'night 8+4');
assert.equal(run([row('08','16')]).length,0,'day 8+4');
assert.equal(run([row('08','14',6)]).length,1,'short mixed rest');
assert.equal(run([row('08','16',12)]).length,1,'invalid declared rest hours');
assert.equal(run([row('08','16',8,false)]).length,0,'ordinary eight hours');
assert.equal(run([row('08','20',12,false)]).length,1,'ordinary twelve hours');
assert.equal(run([{...row('08','16'),mixedRestReport:null}]).length,1,'missing authoritative segment fails closed');
assert.equal(run([{...row('08','16'),mixedRestReport:{...row('08','16').mixedRestReport,id:'OTHER'}}]).length,1,'mismatched original fails closed');
console.log('PASS mixed rest alert validates original segment, not display total');
