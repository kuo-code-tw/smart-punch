'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('gate-dashboard/index.html','utf8'),js=fs.readFileSync('gate-dashboard/gate-dashboard.js','utf8'),css=fs.readFileSync('gate-dashboard/gate-dashboard.css','utf8');
const keys=['DeliverEmpty','PickupEmpty','DeliverLoaded','PickupLoaded'];
for(const k of keys){assert(html.includes('id="kpi'+k+'"'));assert(html.includes('id="ratio'+k+'"'))}
assert.equal((html.match(/<article class="metric(?: |")/g)||[]).length,8);
assert(css.includes('grid-template-columns:repeat(4,minmax(0,1fr))'));
function fn(name){const a=js.indexOf('function '+name+'(');assert(a>=0);let b=js.indexOf('\nfunction ',a+1);assert(b>a);return js.slice(a,b)}
const nodes={},net={classList:{toggle(){}}};
const api=new Function('nodes','net','var keys=["deliverEmpty","pickupEmpty","deliverLoaded","pickupLoaded","truckEntries"],cache=new Map(),mode="day";const show=(k,v)=>nodes[k]=v,fmt=n=>String(n),$=()=>net,comparison=()=>null,comparisonNode=()=>{};'+['getRows','sum','pct','setMetric'].map(fn).join('\n')+';return {sum,setMetric,cache};')(nodes,net);
api.cache.set('2026',[{date:'2026-11-01',deliverEmpty:10,pickupEmpty:20,deliverLoaded:30,pickupLoaded:40,truckEntries:99},{date:'2026-12-01',deliverEmpty:1,pickupEmpty:2,deliverLoaded:3,pickupLoaded:4,truckEntries:50}]);
let s=api.sum({start:'2026-11-01',end:'2026-11-30'});api.setMetric(s,null);
assert.deepEqual(keys.map(k=>nodes['kpi'+k]),['10','20','30','40']);assert.deepEqual(keys.map(k=>nodes['ratio'+k]),['占比 10.0%','占比 20.0%','占比 30.0%','占比 40.0%']);assert.equal(nodes.kpiTotal,'100');assert.equal(nodes.kpiIn,'40');assert.equal(nodes.kpiOut,'60');assert.equal(nodes.kpiNet,'-20');
s=api.sum({start:'2026-01-01',end:'2026-12-31'});api.setMetric(s,null);assert.equal(nodes.kpiTotal,'110');assert.equal(nodes.kpiPickupLoaded,'44');
s=api.sum({start:'2026-12-01',end:'2026-12-01'});api.setMetric(s,null);assert.equal(nodes.kpiDeliverLoaded,'3');
api.setMetric(null,null);for(const k of keys){assert.equal(nodes['kpi'+k],'—');assert.equal(nodes['ratio'+k],'占比 —')}
console.log('PASS Gate four movement quantities, daily/month/year sums, total denominator, missing data, truck exclusion and responsive layout');
