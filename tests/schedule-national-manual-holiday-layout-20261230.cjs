'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const month='2026-12',d=n=>month+'-'+String(n).padStart(2,'0'),emp={empId:'SYNTHETIC',id:'SYNTHETIC'};
const g={console,Intl,Date};g.window=g;vm.createContext(g);
for(const asset of ['rest-allocation','rest-attendance','overtime-reason','monthly-rest-overtime']){
 vm.runInContext(fs.readFileSync('assets/port79-'+asset+'.js','utf8'),g);
}
const fixture=()=>{const roster=Object.fromEntries(Array.from({length:31},(_,i)=>[d(i+1),'早']));
 roster.__meta={};for(const n of [5,11,12,18,19,25,31]){roster[d(n)]='休';roster.__meta[d(n)]={manualRosterShift:'休'};}
 roster.__meta[d(25)]={manualRosterShift:'例',restCategory:'例',restAllocationSource:'manual'};
 return roster;};
let r=fixture(),before=JSON.stringify(r),a=g.p79AllocateRestMonth(r,r.__meta,month);
assert.equal(a.meta[d(25)].restCategory,'國');
assert.equal(a.meta[d(25)].restSourceDate,d(25));
assert.equal(a.meta[d(25)].manualRosterShift,'例','preserve original manual selection');
assert.equal(JSON.stringify(r),before);
assert.deepEqual(JSON.parse(JSON.stringify(g.p79AllocateRestMonth(r,a.meta,month).meta)),JSON.parse(JSON.stringify(a.meta)));
// A locked selection, verified work, leave, or formal national filing must not be overwritten.
for(const lock of ['restCategoryLocked','restAllocationLocked']){
 r=fixture();r.__meta[d(25)][lock]=true;a=g.p79AllocateRestMonth(r,r.__meta,month);assert.equal(a.meta[d(25)].restCategory,'例');
}
r=fixture();a=g.p79AllocateRestMonth(r,r.__meta,month,[d(25)]);assert.notEqual(a.meta[d(25)].restCategory,'國');
r=fixture();r.__meta[d(27)]={overtimeReport:{id:'SYNTHETIC-R',category:'國',planned:false}};
a=g.p79AllocateRestMonth(r,r.__meta,month);assert.equal(a.meta[d(27)].overtimeReport.id,'SYNTHETIC-R');assert.notEqual(a.meta[d(25)].restCategory,'國');
r=fixture();r.__meta[d(12)]={restCategory:'國',restCategoryLocked:true,restSourceDate:d(25)};
a=g.p79AllocateRestMonth(r,r.__meta,month);assert.equal(a.meta[d(12)].restCategory,'國');assert.notEqual(a.meta[d(25)].restCategory,'國');
r=fixture();r.__meta[d(25)]={manualRosterShift:'休',restCategory:'例',restAllocationSource:'auto-v1'};
a=g.p79AllocateRestMonth(r,r.__meta,month);assert.equal(a.meta[d(25)].restCategory,'國');
// Alternate dates use an existing source quota only after weekly slots;
// with too few eligible off-days there is still an unresolved quota.
r=fixture();r[d(25)]='早';delete r.__meta[d(25)];a=g.p79AllocateRestMonth(r,r.__meta,month);assert(a.unresolved.some(x=>x.category==='國'));
const html=fs.readFileSync('schedule/index.html','utf8');
assert(html.includes("clone.appendChild(stats);")&&html.includes("clone.appendChild(handle);"));
assert(html.includes("const headerText=['姓名',...statCells.map(c=>c.dataset.restCategory),''];"));
assert(html.includes('p79-shift-label-wrapped')&&html.includes('overflow-wrap:anywhere'));
assert(html.includes('font-size:10px!important;letter-spacing:-.35px!important'));
const resolved=html.match(/const resolvedRest=([\s\S]*?);/)[1];
const isResolved=new Function('shownShift','selected','unworkedOvertime','rosterShift','return '+resolved);
assert(isResolved('休',{verifiedNoWork:true},false,'中'));
assert(isResolved('國',{verifiedNoWork:true},false,'休'));
assert(!isResolved('休',{verifiedNoWork:true,punchPending:true},false,'中'));
assert(!isResolved('休',{verifiedNoWork:true},true,'中'));
assert(html.includes('!resolvedRest&&((showRosterDifference'));
assert(html.includes('||unworkedOvertime||'));
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))if(!/\bsrc=/.test(m[1])&&!/type=["'](?:application\/json|module)/.test(m[1]))new Function(m[2]);
console.log('PASS actual holiday overrides unprotected legacy example; confirmed reports/locks preserved; frozen name/count/handle order, timed labels and confirmed rest warning');
