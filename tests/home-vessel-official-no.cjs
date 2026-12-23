'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const model=require('../assets/port79-monthly-dashboard.js');
const ref=fs.readFileSync('assets/port79-reference-dashboard.js','utf8');
const monthly=fs.readFileSync('assets/port79-monthly-dashboard.js','utf8');
const html=fs.readFileSync('index.html','utf8'),css=fs.readFileSync('assets/port79-reference-dashboard.css','utf8');
const shipMasters=[
 {workingNo:'0008123-A',vesselName:'FIRST',lashingDateTime:'2026-12-22T14:15:00',totalMoves:100,gph:22,wharf:'79L'},
 {workingNo:'0190123',vesselName:'SECOND',lashingDateTime:'2026-12-20T18:50:00',totalMoves:900,gph:23,wharf:'81L'},
 {workingNo:'X<&',vesselName:'ESCAPED',lashingDateTime:'2026-12-19T12:00:00',totalMoves:50,gph:20,wharf:'80L'},
 {workingNo:'',vesselName:'UNKNOWN',lashingDateTime:'2026-12-18T12:00:00',totalMoves:50,gph:20,wharf:'80L'},
 {workingNo:'DELETED',vesselName:'DELETED',lashingDateTime:'2026-12-23T12:00:00',deleted:true}
];
const report=model.analyzeVessels({shipMasters,records:[]});
const vessels=report.vessels;assert(vessels.some(v=>v.workingNo==='0008123-A'));
const table={innerHTML:''},escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ctx=vm.createContext({$:id=>id==='p79DashShipRanking'?table:null,esc:escape,fmt:v=>v??'—',g:{P79MonthlyDashboard:model,P79EfficiencyPager:{active:true}},model,renderPeople(){},p79ImportedChineseShipName(){return ''},lastVesselsForChineseNames:null,peopleReport:null});
vm.runInContext(ref.slice(ref.indexOf('function vessels(v){'),ref.indexOf('function attendance(a,ym)')),ctx);
ctx.vessels(report);
function verify(markup){
 const rows=[...markup.matchAll(/<tr[^>]*><td[^>]*>([^<]*)<\/td>/g)].map(x=>x[1]);assert.deepEqual(rows,['0190123','0008123-A','X&lt;&amp;','—'],'official No. descending, no local rank, no fabricated missing ID');
 assert(!markup.includes('rank-1'));assert(!markup.includes('DELETED'));assert(markup.includes('79L'));
}
verify(table.innerHTML);
const serials=['5260315','5260314','5260312','5260313','5260311','5260309','5260310','9','10',''];
const sample=serials.map((workingNo,i)=>({workingNo,name:'ship'+i,completedAt:'2026-12-'+String(23-i).padStart(2,'0')+'T12:00:00'}));
assert.deepEqual(model.completedVesselsByNo(sample,99).map(s=>s.workingNo),['5260315','5260314','5260313','5260312','5260311','5260310','5260309','10','9','']);
assert.deepEqual(model.completedVesselsByNo(sample,2).map(s=>s.workingNo),['5260315','5260314']);
assert.deepEqual(sample.map(s=>s.workingNo),serials,'original data unchanged');
vm.runInContext(monthly.slice(monthly.indexOf('function vesselTable(v){'),monthly.indexOf('function peopleTable(v){')),ctx);ctx.completedVesselsByNo=model.completedVesselsByNo;ctx.vesselTable(report);verify(table.innerHTML);
assert(html.includes('<th>No.</th><th>船名（中文）</th>'));assert(css.includes('#p79RankingView table td:nth-child(1){width:15%!important;}'));
console.log('PASS: exact vessel management workingNo, leading zero, suffix, missing/escaped ID, descending No. ordering, both renderers');
