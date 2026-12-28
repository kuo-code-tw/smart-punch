'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const scripts=['terminal-ops','terminal-rod-overview','terminal-data-audit'].map(n=>fs.readFileSync('aqc-efficiency/'+n+'.js','utf8'));
const html=fs.readFileSync('aqc-efficiency/index.html','utf8');
for(const name of ['terminal-ops','terminal-rod-overview','terminal-data-audit'])assert(html.includes(name+'.js?v=20261208-vessel-reconcile-v1-20261228-fleet-81'));
const month='2026-12',day=month+'-10';
const ship=(workingNo,wharf,totalContainers)=>({workingNo,wharf,lastDate:day,totalContainers,totalMoves:totalContainers,shiftMoves:0,hatches:0,workingSheetSource:{disc:totalContainers,load:0,bundleDeduct:0}});
const row=(id,workingNo,number,wharf,extra={})=>({id,workingNo,number,wharf,source:'working-report',workDate:day,disc:10,load:20,hatches:2,startTime:'08:00',endTime:'09:00',...extra});
const ships=[ship('79','79L',100),ship('80','80L',200),ship('81','81L',999),ship('82','82L',400)];
const rows=[...['7901','7902','7903','7905'].map((n,i)=>row('a'+i,'79',n,'79L')),
 ...['8001','8002','8003','8005'].map((n,i)=>row('b'+i,'80',n,'80L')),
 row('c1','81','8003','81L'),row('c2','81','AQC8005','81L'),row('c3','81','GC8006','81L'),row('c3','81','GC8006','81L'),
 row('c4','81','8006',''), // authoritative ship master supplies berth
 row('conf','80','8006','81L'),row('wrong','81','7901','81L'),row('foreign','82','8006','82L'),
 row('other','81','8006','81L',{workDate:'2026-11-30'}),row('unknown','81','8101','81L')];
const nodes=new Map();
const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:'',dataset:{},value:id==='terminalMonth'?month:'',querySelector:()=>null});return nodes.get(id)};
node('terminalMonth').dataset.p79Year='2026';
const ctx={window:{},document:{getElementById:id=>id==='terminalDayTableWrap'||id==='terminalShiftTableWrap'?null:node(id)},console:{warn(){}},getPort79Year:()=>2026,
 shipMasters:ships,records:rows,shipMasterDateMatchesMonth:(s,m)=>s.lastDate.startsWith(m),GC_FULL_READ_TIMEOUT_MS:90000,
 apiGetQuick:async(_a,q)=>({ok:true,shipMasters:q.month===month?ships:[],records:q.month===month?rows:[]})};
vm.createContext(ctx);for(const script of scripts)vm.runInContext(script,ctx);
const api=ctx.window.P79TerminalOps,rod=ctx.window.P79TerminalRodOverview;
const before=JSON.stringify([ships,rows]),scope=api.scopeTo79and80(month,ships,rows);
assert.equal(scope.ships.length,2);assert.equal(scope.records.length,8);assert.equal(scope.supportRecords.length,4);
assert.equal(scope.conflictingRecords,1);assert.equal(scope.excludedRecords,3);
const stats=api.build(month,scope.ships,scope.records);stats.scope=scope;
const result=rod.calculate(stats),p79=result.ports['79'],p80=result.ports['80'];
assert.equal(p79.recorded,4);assert.equal(p80.recorded,5);assert.equal(p79.supportRecords,0);assert.equal(p80.supportRecords,4);
assert.equal(stats.vesselTotals.billed,300,'physical vessel KPIs must remain 79/80 only');
assert.equal(p80.billed,200,'81 vessel totals must not be reclassified as 80');
assert.equal(p80.rodQuantity,240,'80 fleet total includes each verified support row exactly once');
const last=p80.rods.find(r=>r.name==='AQC8006');assert.equal(last.records,2);assert.equal(last.supportRecords,2);assert.equal(last.quantity,60);assert.equal(last.hcValue,4);assert.equal(last.status,'reported');
const notes=ctx.window.P79TerminalDataAudit.audit(stats,scope).notes;assert(notes.some(n=>n.includes('81 碼頭 4 筆')&&n.includes('不計入 80 碼頭船舶總量')));
assert.equal(JSON.stringify([ships,rows]),before,'read-only analytics must never edit source records');
const partial=api.scopeTo79and80(month,ships,[row('missing','81','8006','81L',{load:null})]);
const partialStats=api.build(month,partial.ships,partial.records);partialStats.scope=partial;
assert.equal(rod.calculate(partialStats).ports['80'].rods.find(r=>r.name==='AQC8006').status,'review');
(async()=>{api.render();assert(node('terminalRod80Body').innerHTML.includes('含 81 碼頭 2 筆'));assert(node('terminalRod80Foot').innerHTML.includes('含81碼頭'));assert.equal(node('terminalPort80Total').textContent,'200');await api.load(true);assert(node('terminalRod80Body').innerHTML.includes('含 81 碼頭 2 筆'));assert(node('terminalDataStatus').textContent.includes('4 筆 80 系吊桿於 81 碼頭作業'));assert.equal(JSON.stringify([ships,rows]),before);console.log('PASS 79/80 all nine cranes, 81 support, dedup, source authority, month, unknown/conflicting berths, partial values, local/cloud render, unchanged physical totals');})().catch(e=>{console.error(e);process.exitCode=1;});
