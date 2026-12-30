'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const page=fs.readFileSync('work-hours/index.html','utf8');
const start=page.indexOf('        function p79OvertimeVisibleMainRows(');
const end=page.indexOf('        function buildOvertimeStatisticsRows(',start);
assert(start>0&&end>start,'main overtime ledger merger should exist');
const candidate=page.slice(start,end);
const isPlanned=row=>row?.planned===true||row?.overtimeReport?.planned===true;
const isOfficial=row=>!!String(row?.id||'').trim();
const fn=vm.runInNewContext('(function(){'+candidate+'return {merge:p79OvertimeMainLedgerRows,visible:p79OvertimeVisibleMainRows,source:p79OvertimeSourceMatches}})()',{
 p79WorkOvertimeIsUnconfirmedPlan:isPlanned,p79WorkOvertimeOfficialReport:isOfficial,
 p79MainBulkReportCandidate:()=>null,p79OvertimeCoverDateWarning:()=>null,p79WorkOvertimePeriodReview:()=>null
});
const item=(emp,date,id,planned,verified=true)=>({
 empId:emp,dateKey:date,rosterDate:date,sortTime:Date.parse(date),planned,
 reportVerified:verified,overtimeReport:id?{id,planned}:null
});
const official=[item('A','2026-11-02','one',false),item('B','2026-11-03','two',false)];
const planned=[
 item('C','2026-11-04','three',true),item('D','2026-11-07','four',true),
 item('B','2026-11-03','two',false),item('E','2026-11-08','',true),
 item('F','2026-11-09','invalid',true,false)
];
const result=fn.merge(official,planned);
assert.equal(result.length,4,'shared data retains two completed and two saved plans');
assert.deepEqual(Array.from(fn.visible(result),r=>r.empId),['B','A'],'main ledger never displays unworked planned rows');
assert.equal(fn.visible([planned[0],{...official[0],overtimeReport:{id:'one',planned:true}}]).length,0,'both planned flags excluded');
assert(page.includes('p79RenderOvertimePlannedRows(allOvertimeRows,month,dept,jobTitle,employeeId)'),'all saved plans remain available in the dialog');
assert(page.includes('const scopedRows = p79OvertimeVisibleMainRows(allOvertimeRows).filter(row =>'),'main filters and export share the non-plan list');
assert.equal(result.filter(r=>r.overtimeReport?.id==='two').length,1,'duplicate report ID must not appear twice');
assert(result.some(r=>r.empId==='C'&&isPlanned(r)),'saved planned report must be visible');
assert(result.some(r=>r.empId==='D'&&isPlanned(r)),'future plan with cloud ID must be visible');
assert(!result.some(r=>r.empId==='E'||r.empId==='F'),'unverified or ID-less plan must not be mistaken for filed');
assert(page.includes('const allOvertimeRows=p79OvertimeMainLedgerRows(formalRows,plannedRows)'),'main table consumes both datasets');
assert(page.includes('const completedJobRows=jobTitleRows.filter(row=>!p79WorkOvertimeIsUnconfirmedPlan(row))'),'completed totals exclude saved plans');
assert(page.includes('const completedRows=rows.filter(row=>!p79WorkOvertimeIsUnconfirmedPlan(row))'),'filtered completed totals exclude saved plans');
assert(page.includes("const savedPlan=p79WorkOvertimeIsUnconfirmedPlan(row)"),'rows carry visible planned status');
assert(page.includes("已儲存申報｜預排未出勤"),'saved future plans explicitly labeled');
assert(page.includes('p79OpenMainPlannedOvertimeRow('),'saved plan buttons route into existing management');
assert(fn.source({...official[0],clockIn:{},clockOut:{}},'arranged'),'confirmed report remains in arranged');
const actual={...planned[0],clockIn:{},clockOut:{},totalMinutes:735};
assert.equal(fn.visible([actual]).length,1,'completed planned attendance must be visible for review');
assert(fn.source(actual,'pending'),'completed plan appears in attendance pending');
assert(fn.source({coverCandidate:true,reportVerified:false},'pending'),'cover without official report is pending');
assert(!fn.source({coverCandidate:true,reportVerified:false},'arranged'),'cover proposal is not a confirmed report');
assert(page.includes('row.reportVerified||row.coverCandidate||row.coverAlreadyArranged'),'existing delete action is preserved');
const scripts=[...page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(m=>! /\bsrc=|application\/json|importmap/.test(m[1]));
for(const script of scripts)new vm.Script(script[2]);
console.log('PASS saved plans retained in dialog, main list and metrics exclude plans, report ID dedup and no approval gate');
