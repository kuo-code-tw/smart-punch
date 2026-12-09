'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
async function run(source,assert){
 const nodes=new Map(),calls=[],rows=Array.from({length:12},(_,i)=>({id:'fixture-'+i,empId:'FIXTURE1',name:'測試人員',workDate:'2026-'+String(i+1).padStart(2,'0')+'-01',source:'working-report',containers:10,hc:1,hours:2,disc:6,load:4}));
 const el=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:'',value:'',disabled:false,querySelectorAll:()=>[],replaceChildren(...items){this.options=items}});return nodes.get(id);};
 const window={addEventListener(){}},person={empId:'FIXTURE1',name:'測試人員',group:'A組',rows,hours:24,containers:120,hc:12,eff:5.5};
 const ctx={window,document:{getElementById:el,querySelector:()=>null},Option:class{constructor(text,value){this.text=text;this.value=value}},gcToken:'FIXTURE-TOKEN',getPort79Year:()=>2026,requireEfficiencyAccess:()=>true,GC_FULL_READ_TIMEOUT_MS:20000,apiGetQuick:async(action,params)=>{calls.push([action,params]);return {records:rows,shipMasters:[]}},isoTodayLocal:()=> '2026-12-09',canonicalOperationalRecords:r=>r,ensureOperationScheduleGroups(){},p79VerifiedAqcReportView:()=>({verified:true,persons:[person]}),operationGroupForRecord:()=> 'A組',normalizePersonName:v=>v,displayPersonName:v=>v,operationScheduleReads:new Map()};
 new Function('ctx','with(ctx){'+source+'}')(ctx);
 const render=()=>window.P79PersonnelReference.render({sourceRows:rows,persons:[person],rosterVerified:true,rosterCount:1,metrics:r=>r,groupCode:g=>g[0]});
 render();assert.match(el('p79prDailyChart').innerHTML,/正在讀取/);
 for(let i=0;i<30;i++)await Promise.resolve();
 assert.equal(calls.length,1);assert.equal(calls[0][0],'gcGetData');assert.equal(calls[0][1].year,'2026');
 const chart=el('p79prDailyChart').innerHTML;
 assert.match(chart,/<svg/);assert.match(chart,/測試人員/);assert.equal((chart.match(/<rect /g)||[]).length,12);assert.match(el('p79prTrendStatus').textContent,/12 個月有作業/);
 assert.equal(el('p79prTrendPerson').disabled,false);
 ctx.gcToken='';render();
 assert.match(el('p79prDailyChart').innerHTML,/尚未取得年度資料查閱權限/);assert.equal(el('p79prTrendPerson').disabled,true);assert.equal(el('p79prCount').textContent,'12');assert.equal(el('p79prContainers').textContent,'120');
 return 1;
}
if(require.main===module)run(fs.readFileSync('aqc-efficiency/personnel-reference-dashboard.js','utf8'),assert).then(()=>console.log('PASS authenticated annual chart and signout isolation')).catch(e=>{console.error(e);process.exitCode=1});
module.exports=run;
