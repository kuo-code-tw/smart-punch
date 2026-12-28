'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const scripts=['terminal-ops','terminal-rod-overview','terminal-data-audit'].map(n=>fs.readFileSync('aqc-efficiency/'+n+'.js','utf8'));
const html=fs.readFileSync('aqc-efficiency/index.html','utf8');
for(const name of ['terminal-ops','terminal-rod-overview','terminal-data-audit'])assert(html.includes(name+'.js?v=20261208-vessel-reconcile-v1-20261228-fleet-81-actual-berths-v2'));
const month='2026-12',day=month+'-10';
const ship=(workingNo,wharf,totalContainers)=>({workingNo,wharf,lastDate:day,totalContainers,totalMoves:totalContainers+5,shiftMoves:5,hatches:2,workingSheetSource:{disc:totalContainers+2,load:0,bundleDeduct:2}});
const row=(id,workingNo,number,wharf,extra={})=>({id,workingNo,number,wharf,source:'working-report',workDate:day,disc:10,load:20,hatches:2,startTime:'08:00',endTime:'09:00',...extra});
const ships=[ship('79','79L',100),ship('80','80L',200),ship('81','81L',999),ship('82','82L',400)];
const rows=[...['7901','7902','7903','7905'].map((n,i)=>row('a'+i,'79',n,'79L')),
 ...['8001','8002','8003','8005'].map((n,i)=>row('b'+i,'80',n,'80L')),
 row('c1','81','8003','81L'),row('c2','81','AQC8005','81L'),row('c3','81','GC8006','81L'),row('c3','81','GC8006','81L'),
 row('c4','81','8006',''),row('conf','80','8006','81L'),row('cross','81','7901','81L'),row('foreign','82','8006','82L'),
 row('other','81','8006','81L',{workDate:'2026-11-30'}),row('new','81','8101','81L'),
 row('missing','UNKNOWN','8006',''),row('stop','81','8006','81L',{remark:'AQC故障',stopItem1:'機故',stopTime1:10})];
const nodes=new Map();
const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:'',dataset:{},value:id==='terminalMonth'?month:'',querySelector:()=>null});return nodes.get(id)};
node('terminalMonth').dataset.p79Year='2026';
let exported;
const ctx={window:{p79EnsureXlsx:async()=>{}},XLSX:{utils:{book_new:()=>({}),aoa_to_sheet:x=>x,book_append_sheet:(wb,x,n)=>wb[n]=x},writeFile:(wb,name)=>exported={wb,name}},document:{getElementById:id=>id==='terminalDayTableWrap'||id==='terminalShiftTableWrap'?null:node(id)},console:{warn(){}},getPort79Year:()=>2026,
 shipMasters:ships,records:rows,shipMasterDateMatchesMonth:(s,m)=>s.lastDate.startsWith(m),GC_FULL_READ_TIMEOUT_MS:90000,
 apiGetQuick:async(_a,q)=>({ok:true,shipMasters:q.month===month?ships:[],records:q.month===month?rows:[]})};
vm.createContext(ctx);for(const script of scripts)vm.runInContext(script,ctx);
const api=ctx.window.P79TerminalOps,rod=ctx.window.P79TerminalRodOverview;
const before=JSON.stringify([ships,rows]),scope=api.scopeToBerths(month,ships,rows);
assert.equal(scope.ships.length,3);assert.equal(scope.records.length,16);
assert.equal(scope.conflictingRecords,1);assert.equal(scope.excludedRecords,1);assert.equal(scope.unassignedRecords,1);
const stats=api.build(month,scope.ships,scope.records);stats.scope=scope;
const result=rod.calculate(stats),p79=result.ports['79'],p80=result.ports['80'],p81=result.ports['81'];
assert.equal(p79.recorded,4);assert.equal(p80.recorded,4);assert.equal(p81.recorded,5);
assert.equal(stats.vesselTotals.billed,1299);assert.equal(p80.billed,200);assert.equal(p81.billed,999);
assert.equal(p80.rodQuantity,120);assert.equal(p81.rodQuantity,240);
const last=p81.rods.find(r=>r.name==='AQC8006');assert.equal(last.records,4);assert.equal(last.quantity,120);assert.equal(last.hcValue,8);
assert.equal(p81.bundle,2);assert.equal(p81.shift,5);assert.equal(p81.hc,2);
assert.equal(stats.byPortDay.reduce((n,r)=>n+r.billed,0),stats.vesselTotals.billed);
assert.equal(stats.byPortShift.reduce((n,r)=>n+r.records,0),stats.records.length);
assert.equal(stats.byPortStop.reduce((n,r)=>n+r.events,0),stats.totalStopEvents);
const sheet=api.excelSheets(stats);assert.equal(sheet['碼頭彙總'].length,4);assert.equal(sheet['完工船舶'].length,4);assert.equal(sheet['逐桿作業'].slice(1).reduce((n,r)=>n+r[2],0),16);
assert.equal(sheet['碼頭彙總'].slice(1).reduce((n,r)=>n+r[5],0),1299);
assert.equal(sheet['每日完工'].slice(1).reduce((n,r)=>n+r[6],0),1299);
assert.equal(sheet['每日班別'].slice(1).reduce((n,r)=>n+r[3],0),16);
assert.equal(rod.craneOf({number:'7901 / 7902'}),'');assert.equal(rod.craneOf({number:'GC8006'}),'AQC8006');
assert.equal(JSON.stringify([ships,rows]),before);
const partial=api.scopeToBerths(month,ships,[row('missing','81','8006','81L',{load:null})]);
assert.equal(rod.calculate(api.build(month,partial.ships,partial.records)).ports['81'].rods[0].status,'review');
assert(ctx.window.P79TerminalDataAudit.audit(stats,scope).alerts.some(x=>x.code==='scope-conflict'));
(async()=>{api.render();assert(node('terminalRod81Body').innerHTML.includes('AQC8006'));assert(!node('terminalRod80Body').innerHTML.includes('AQC8006'));assert.equal(node('terminalPort81Total').textContent,'999');await assert.rejects(api.exportExcel(),/同步/);await api.load(true);await api.exportExcel();assert(exported.name.includes(month));assert.equal(exported.wb['逐桿作業'].slice(1).reduce((n,r)=>n+r[2],0),16);assert.equal(JSON.stringify([ships,rows]),before);console.log('PASS three actual berths, cross-berth cranes, dedup, month, source authority, unknown, partial, daily and Excel parity, local/cloud render, read only');})().catch(e=>{console.error(e);process.exitCode=1;});
