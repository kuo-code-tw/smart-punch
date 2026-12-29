'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
const a=html.indexOf('    function p79ScheduleRestCountCells('),b=html.indexOf('    function p79RefreshScheduleRestCounts(',a);
assert(a>=0&&b>a);
const month='2026-12',date=n=>month+'-'+String(n).padStart(2,'0');
const quota={例:4,休:4,國:1},ids=['AQC','ARMG','F/L','領班','組長','指揮手'];
let confirmed=[],auditDates=[],electionBlocked=new Set();
const c={p79RestQuota:()=>({counts:quota}),p79ScheduleRestLeaveDates:()=>[],p79ScheduleRestClient:()=>({status:()=>({evidence:null})}),p79RestElectionQuotaExcluded:d=>electionBlocked.has(d),scheduleEscapeHtml:s=>String(s).replace(/"/g,'&quot;'),monthlyScheduleData:{},monthlyScheduleMeta:{},window:{P79ScheduleRestSummary:{confirmedDates:(_emp,_month,category)=>category==='休'?confirmed:[]},P79NormalShiftAudit:{monthly:(dates)=>{auditDates.push([...dates]);return {worked:0,noWork:0,pending:dates.length}}}},p79EmployeeDateEligible:()=>true};
vm.createContext(c);vm.runInContext(html.slice(a,b),c);
const ledger={quota:{...quota},off:{例:4,休:2,國:0},reserved:{例:0,休:1,國:0},reported:{例:0,休:1,國:1},remaining:{例:0,休:0,國:0},ledger:[{date:date(5),category:'休',kind:'off'},{date:date(13),category:'休',kind:'reported'},{date:date(20),category:'休',kind:'reserved'},{date:date(22),category:'休',kind:'off'}]};
const visible={例:[6,12,19,26].map(date),休:[5,13,20,22,25].map(date),國:[27].map(date)};
const extract=s=>Object.fromEntries([...s.matchAll(/data-rest-category="([^"]+)"[^>]*><span>([^<]+)<\/span>/g)].map(m=>[m[1],m[2]]));
function render(emp,dates=visible,l=ledger,typhoon=[]){auditDates=[];return c.p79ScheduleRestCountCells(emp,month,null,typhoon,[],dates,{typhoon:false,election:false},l);}
const original=JSON.stringify({ledger,visible});
for(let i=0;i<96;i++){
 const emp={id:'E'+i,jobTitle:ids[i%ids.length],group:['A','B','C','D'][i%4]};
 const h=render(emp);
 assert.deepEqual(extract(h),{例:'4/0',休:'5/0',國:'1/0'});
 assert(h.includes('超出額度 1 日'));
 assert(auditDates[1].includes(date(25)),'overquota date is included in audit');
}
const emp={id:'E'};
assert.deepEqual(extract(render(emp,{...visible,休:[...visible.休,date(28)],國:[...visible.國,date(29)]})),{例:'4/0',休:'6/0',國:'2/0'});
// Duplicate visible/formal dates do not inflate the numerator.
confirmed=[date(13),date(13)];assert.equal(extract(render(emp)).休,'5/0');
confirmed=[date(28)];assert.equal(extract(render(emp)).休,'6/0');confirmed=[];
assert.equal(extract(render(emp,{...visible,休:[...visible.休,date(25)]})).休,'5/0');
assert.equal(extract(render(emp,{...visible,休:[date(5)]})).休,'4/0','hidden verified quota usage is retained');
assert.equal(extract(render(emp,visible,{...ledger,remaining:null})).休,'5/0','pending formal verification cannot hide visible overquota');
assert.equal(extract(render(emp,visible,ledger,[date(25)])).休,'4/0','typhoon exclusion is preserved');
electionBlocked=new Set([date(25)]);assert.equal(extract(render(emp)).休,'4/0');electionBlocked.clear();
assert.equal(extract(render(emp,visible,{...ledger,quota:{...quota,國:0}})).國,'0/0','existing zero-national-quota guard remains');
assert.equal(JSON.stringify({ledger,visible}),original,'display cannot mutate quota, report or roster data');
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
console.log('PASS 96 staff across roles/groups: 4/5/1 visible counts, overquota, confirmed dedup, hidden quota, pending verification, special dates, immutable data and JS syntax');
