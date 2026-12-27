const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
require('../assets/port79-normal-shift-audit.js');
const api=globalThis.P79NormalShiftAudit;
const date='2026-12-20', at=s=>Date.parse(s+'+08:00');
const pair={start:at(date+'T19:32:00'),end:at(date+'T23:47:00'),workDate:date};
const now=at('2026-12-22T12:00:00');
const meta={overtimeReport:{id:'test',category:'延',code:'延20-24',planned:false}};
test('20-24 paired overtime never proves 24-08 normal work or authorized rest',()=>{
 const r=api.classify({date,shift:'晚',meta,pairs:[pair],now,complete:true});
 assert.equal(r.state,'unverified');assert.equal(r.overtime,'延20-24');assert.equal(r.restKind,'');
});
test('explicit original rest is separate from the paired overtime',()=>{
 const r=api.classify({date,shift:'晚',meta:{...meta,reportOriginalShift:'休'},pairs:[pair],now,complete:true});
 assert.equal(r.state,'exempt');assert.equal(r.restKind,'休');
});
test('normal shift pair on next physical date takes precedence',()=>{
 const r=api.classify({date,shift:'晚',meta,pairs:[pair,{start:at('2026-12-21T00:00:00'),end:at('2026-12-21T08:00:00'),workDate:date}],now,complete:true});
 assert.equal(r.state,'worked');
});
test('single punch, open shift and approved leave are not rest guesses',()=>{
 assert.equal(api.classify({date,shift:'晚',meta,pairs:[pair],now,pending:true}).state,'pending');
 assert.equal(api.classify({date,shift:'晚',meta,pairs:[pair],now:at('2026-12-21T02:00:00')}).state,'open');
 assert.equal(api.classify({date,shift:'晚',meta,pairs:[pair],now,approvedLeave:true}),null);
 assert.equal(api.classify({date,shift:'晚',meta,pairs:[],now}),null);
});
test('after shift and before shift apply to all standard shifts',()=>{
 for(const [shift,begin,end] of [['早','16:00','20:00'],['中','12:00','16:00']]){
  const r=api.classify({date,shift,pairs:[{start:at(date+'T'+begin+':00'),end:at(date+'T'+end+':00'),workDate:date}],now});
  assert.equal(r.state,'unverified');
 }
});
test('cross year late shift, another workdate and revoked report',()=>{
 const d='2026-12-31',w=api.windowFor(d,'晚');
 assert.equal(w.start,at('2027-01-01T00:00:00'));assert.equal(w.end,at('2027-01-01T08:00:00'));
 assert.equal(api.classify({date,shift:'晚',meta,pairs:[{...pair,workDate:'2026-12-19'}],now}),null);
 assert.equal(api.restKind('晚',{...meta,reportOriginalShift:'休',overtimeRevocations:[{confirmed:true,reportId:'test'}]}),'');
});
test('monthly evidence deduplicates dates and never treats unknown as rest',()=>{
 assert.deepEqual(api.monthly(['a','a','b','c'],d=>d==='a'?'worked':d==='b'?'rest':'unknown'),{worked:1,noWork:1,pending:1});
});
test('both pages use common audit and only verified no-work candidates can count as inferred rest',()=>{
 const schedule=fs.readFileSync(path.join(root,'schedule/index.html'),'utf8'),attendance=fs.readFileSync(path.join(root,'attendance/index.html'),'utf8'),ledger=fs.readFileSync(path.join(root,'assets/port79-monthly-rest-overtime.js'),'utf8');
 for(const s of [schedule,attendance]){assert.match(s,/port79-normal-shift-audit\.js/);assert.match(s,/P79NormalShiftAudit\?\.classify/);assert.match(s,/P79NormalShiftAudit\?\.monthly/);}
 assert.match(ledger,/kind:'attendancePending'/);
 assert.match(ledger,/verifiedNoWorkRest:true/);
 assert.match(ledger,/inferredRestCandidate/);
});
