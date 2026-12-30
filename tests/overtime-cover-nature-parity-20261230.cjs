const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const h=fs.readFileSync('work-hours/index.html','utf8'),suggest=fs.readFileSync('assets/port79-leave-cover-suggest.js','utf8');
function extract(n){const a=h.indexOf('        function '+n+'(');assert(a>=0,n);return h.slice(a,h.indexOf('\n        }',a)+10)}
const c={window:{}};vm.createContext(c);
vm.runInContext(suggest+'\n'+['p79WorkOvertimeOfficialReport','p79OvertimeCoverRelations','p79OvertimeCoverNameHint','p79OvertimeNature'].map(extract).join('\n'),c);
const date='2026-12-25',next='2026-12-26',month=date.slice(0,7);
const people=[{empId:'W',name:'代班員工'},{empId:'L',name:'請假員工'}],report={id:'ORIGINAL-REST-REPORT',category:'休',code:'休24-08',declaredHours:8,overtimeStart:'24',overtimeEnd:'08'};
const row={empId:'W',rosterDate:date,dateKey:date,reportVerified:true,overtimeReport:report};
const leave={id:'L-1',empId:'L',startDate:date,endDate:date,leaveType:'特休',status:'核准'};
const assignment={leaveId:'L-1',leaveEmpId:'L',workerIds:['W'],startDate:date,endDate:date,mode:'one'};
function data(covers=[assignment],leaveRecords=[leave],meta={overtimeReport:report},workShift='休'){
return new Map([[month,{rows:[{empId:'W',schedule:{[date]:workShift,[next]:'早',__meta:{[date]:meta}}},{empId:'L',schedule:{[date]:'晚'}}],covers,leaveRecords}]]);
}
const verified=m=>m===month,api=c.window.P79LeaveCoverSuggest;
const relations=(r,months,p=people,v=verified)=>c.p79OvertimeCoverRelations(r,p,months,v,api);
const m=data(),before=JSON.stringify([...m]),rBefore=JSON.stringify(row),linked=relations(row,m);
assert.equal(linked.length,1);assert.equal(linked[0].source,'assignment');
assert.match(c.p79OvertimeCoverNameHint(row,people,m,verified,api),/請假員工/);
assert.equal(c.p79OvertimeNature(row,null,null,linked),'cover','legacy report with missing foreign keys follows the official leave assignment');
assert.equal(c.p79OvertimeNature(row,null,null,relations(row,data([]))),'rest');
assert.equal(relations(row,data([{...assignment,revoked:true}])).length,0);
assert.equal(relations(row,data([assignment],[{...leave,status:'已撤銷'}])).length,0);
assert.equal(relations(row,m,people.slice(0,1)).length,0);
assert.equal(relations(row,m,people,()=>false).length,0);
assert.equal(c.p79OvertimeNature({...row,collapsedOvertimeReports:[report,{id:'SIBLING',category:'休'}]},null,null,linked),'other','ambiguous siblings cannot be included under a single nature');
assert.equal(c.p79OvertimeNature({...row,splitHasMultipleReports:true},null,null,linked),'other');
assert.equal(c.p79OvertimeNature({...row,overtimeReport:{...report,mixedLeaveCoverWork:[{date}]}},null,null,linked),'other');
const night={...assignment,mode:'two',workerIds:['X','W'],periodMode:'legacy'};
assert.equal(relations(row,data([night])).length,0,'cross-day leave assignment is not attributed to the wrong work date');
assert.equal(relations({...row,rosterDate:next,dateKey:next},data([night])).length,1);
assert.equal(JSON.stringify([...m]),before);assert.equal(JSON.stringify(row),rBefore);
assert(h.includes('p79OvertimeNature(row,candidateRules.get(row),roster,relations)'));
assert(h.includes('p79OvertimeCoverNameCell(row,coverHintPeople,coverRelationsByRow.get(row)||[])'));
assert(h.includes('coverMonthCache=new Map(),coverWorkdayCache=new Map()'));
console.log('PASS shared leave association for legacy filed rest report, same day/next day, revoked and cancelled links, mixed siblings, permission, read-only IDs and one indexed lookup per workday');
