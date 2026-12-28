'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('aqc-efficiency/index.html','utf8');
const from=html.indexOf('function p79RouteServiceCode(');
const to=html.indexOf('function parseWorkingSheetSummary(book){',from);
assert(from>=0&&to>from,'production route code exists');
const eventNode=()=>({dataset:{},innerHTML:'',textContent:'',hidden:false,value:'',
 handlers:{},setAttribute(k,v){this[k]=v;},addEventListener(k,fn){this.handlers[k]=fn;},
 querySelectorAll(){return[];},querySelector(){return null;}});
const tabs=['basic','vessels','trend','history'].map(rmTab=>({...eventNode(),dataset:{rmTab}}));
const sideTabs=eventNode();
let nudges=0;
const nodes={
 routeSearch:{value:''},
 routeMonthFilter:{value:'2026-11',dataset:{p79Year:'2026'},innerHTML:''},
 routeCardsGrid:{innerHTML:''},
 routeDataCount:{textContent:''},
 routeMonthStatus:{dataset:{},textContent:''},
 routeStatsWarning:{textContent:''},
 routeDetailPanel:{classList:{toggle(){}},},
 routeDetailTitle:{textContent:''},
 routeDetailBody:{innerHTML:''},
 routeSummaryTableBody:{innerHTML:''},
 routeSummaryTableFoot:{innerHTML:''},
 routeManagerTableBody:eventNode(),routeManagerTableFoot:eventNode(),
 routeManagerDetailPanel:{...eventNode(),querySelector:()=>sideTabs,querySelectorAll:()=>tabs},
 routeManagerDetailCode:eventNode(),routeManagerDetailName:eventNode(),routeManagerDetailBody:eventNode(),
 routeManagerDetailCollapse:eventNode(),routeManagerDetailHeading:{scrollIntoView(){nudges++;}},
 routeTypeFilter:eventNode(),routeManagerTableSection:eventNode(),routeManagerGridShell:eventNode()
};
const fixture=(no,date,serviceI,serviceE,disc,load)=>({
 workingNo:no,firstDate:date,lastDate:date,vessel:no,serviceI,serviceE,
 workingSheetSource:{disc,load}
});
const local=[
 fixture('11A','2026-11-03','FOC','JTT',10,20),
 fixture('10A','2026-10-05','CIX','CIX',100,150),
 fixture('09A','2026-09-05','HPH','HPH',17,18)
];
const remote={
 '2026-11':[fixture('11A','2026-11-03','FOC','JTT',10,20),fixture('11B','2026-11-06','FOC','FOC',5,7)],
 '2026-10':[fixture('10A','2026-10-05','CIX','CIX',100,150)]
};
const calls=[];
const ctx={
 Map,Set,String,Number,Math,Date,console,
 document:{getElementById:id=>nodes[id],readyState:'complete',querySelectorAll:q=>q==='[data-rm-tab]'?tabs:[]},
 getPort79Year:()=>2026,
 shipMasters:local,
 shipMasterDateMatchesMonth:(s,m)=>String(s._cloudLastDate||s.lastDate||s.firstDate||'').slice(0,7)===m,
 mergeShipMasterOne:(a,b)=>({...a,...b,serviceI:b.serviceI||a.serviceI,serviceE:b.serviceE||a.serviceE}),
 esc:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),
 GC_FULL_READ_TIMEOUT_MS:90000,
 apiGetQuick:async(action,args,budget)=>{
   calls.push({action,args,budget});
   assert.equal(action,'gcGetData');
   assert.deepEqual(Object.keys(args),['month'],'No year or full-year scope allowed');
   return {ok:true,shipMasters:remote[args.month]||[]};
 }
};
ctx.window=ctx;
vm.createContext(ctx);
vm.runInContext(html.slice(from,to),ctx);
vm.runInContext(fs.readFileSync('aqc-efficiency/route-management-dashboard.js','utf8'),ctx);
const activeTab=()=>tabs.find(t=>t['aria-selected']==='true')?.dataset.rmTab;
function clickCard(route){
 const tag=[...nodes.routeCardsGrid.innerHTML.matchAll(/<button[^>]*class="p79-route-detail-button"[^>]*>/g)]
   .map(x=>x[0]).find(x=>x.includes('data-route="'+route+'"'));
 assert(tag,'rendered card action must identify '+route+' by stable SERVICE code');
 const code=tag.match(/onclick="([^"]+)"/)[1];
 vm.runInContext('(function(){'+code+'}).call({dataset:{route:'+JSON.stringify(route)+'}})',ctx);
}
function clickTable(route){
 nodes.routeManagerTableBody.handlers.click({target:{closest:()=>({dataset:{selectRoute:route}})}});
}
(async()=>{
  assert.equal(await ctx.p79LoadRouteMonth(true),true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0])),{action:'gcGetData',args:{month:'2026-11'},budget:90000});
  assert.equal(ctx.routeDataRows().length,2);
  assert(nodes.routeCardsGrid.innerHTML.includes('FOC'));
  assert(nodes.routeCardsGrid.innerHTML.includes('JTT'));
  assert(!nodes.routeCardsGrid.innerHTML.includes('CIX'));
  assert(nodes.routeCardsGrid.innerHTML.includes('p79-route-card'));
  assert(nodes.routeCardsGrid.innerHTML.includes('日本關東－泰國航線'));
  assert(nodes.routeSummaryTableBody.innerHTML.includes('福州－廈門－台灣航線'));
  assert(nodes.routeSummaryTableBody.innerHTML.includes('日本關東－泰國航線'));
  assert(nodes.routeSummaryTableFoot.innerHTML.includes('當月合計'));
  const chineseNames=vm.runInContext("Object.entries(P79_ROUTE_CHINESE_NAMES)",ctx);
  assert(chineseNames.length>=15,'existing verified routes retained; catalogue may grow');
  assert.equal(vm.runInContext("p79RouteChineseName('TPI')",ctx),'台灣－中國大陸－印尼航線');
  assert.equal(vm.runInContext("p79RouteChineseName('CI5')",ctx),'中國－印度五線');
  for(const [code,name] of chineseNames){assert(code&&name&&!name.includes('待補'));}
  assert.equal(vm.runInContext("p79RouteChineseName('OTHER')",ctx),'OTHER');
  for(const [code,expected] of Object.entries({"JSH":"日本－華南－越南航線","JTS":"日本關東－東南亞航線","KVS":"韓國－越南－東南亞航線","NT2":"華北－台灣二線","TPS":"台灣－菲律賓航線"})){
    assert.equal(vm.runInContext("p79RouteChineseName("+JSON.stringify(code)+")",ctx),expected);
  }
  assert(nodes.routeCardsGrid.innerHTML.includes('--route-accent:'));
  assert(nodes.routeCardsGrid.innerHTML.includes('進口艘次'));
  assert(nodes.routeCardsGrid.innerHTML.includes('總櫃數'));
  assert.equal(nodes.routeMonthStatus.dataset.state,'cloud');
  // Integration regression: execute the actual card's onclick and the
  // real table delegated listener against the production main + side module.
  assert.equal(nodes.routeManagerDetailCode.textContent,'FOC');
  assert.equal(activeTab(),'basic');
  ctx.P79RouteManager.setView('grid');
  clickCard('JTT');
  assert.equal(nodes.routeManagerDetailCode.textContent,'JTT');
  assert.equal(activeTab(),'vessels');
  assert(nodes.routeManagerDetailBody.innerHTML.includes('11A'));
  assert(!nodes.routeManagerDetailBody.innerHTML.includes('11B'));
  assert(nodes.routeManagerDetailBody.innerHTML.includes('2026-11 裝船 20'));
  assert(nudges>0,'explicit click brings right-hand heading into view');
  clickCard('JTT');
  assert.equal(activeTab(),'vessels','repeated click is idempotent');
  assert.equal(nodes.routeManagerDetailCode.textContent,'JTT');
  nodes.routeManagerDetailCollapse.handlers.click();
  assert(nodes.routeManagerDetailBody.hidden);
  clickCard('FOC');
  assert.equal(nodes.routeManagerDetailCode.textContent,'FOC');
  assert.equal(activeTab(),'vessels');
  assert(!nodes.routeManagerDetailBody.hidden,'click opens collapsed right-hand detail');
  assert(nodes.routeManagerDetailBody.innerHTML.includes('11B'));
  tabs[0].handlers.click();
  assert(nodes.routeManagerDetailBody.innerHTML.includes('福州－廈門－台灣航線'));
  tabs[3].handlers.click();
  assert(nodes.routeManagerDetailBody.innerHTML.includes('2026-11'));
  assert(nodes.routeManagerDetailBody.innerHTML.includes('2026-11 卸船 15'));
  ctx.P79RouteManager.setType('import');
  clickCard('JTT'); // export-only route; current card must not select FOC instead
  assert.equal(nodes.routeTypeFilter.value,'all');
  assert.equal(nodes.routeManagerDetailCode.textContent,'JTT');
  assert.equal(activeTab(),'vessels');
  ctx.P79RouteManager.setView('table');
  clickTable('FOC');
  assert.equal(nodes.routeManagerDetailCode.textContent,'FOC');
  assert.equal(activeTab(),'vessels');
  ctx.renderRouteData(); // ordinary month/name/cloud rerender is not a new click
  assert.equal(nodes.routeManagerDetailCode.textContent,'FOC');
  assert.equal(activeTab(),'vessels');
  const selected=vm.runInContext('p79RouteSummaryCache.findIndex(row=>row.route==="FOC")',ctx);
  ctx.p79SelectRoute(selected);
  assert(nodes.routeDetailTitle.textContent.includes('2026-11'));
  assert(nodes.routeDetailBody.innerHTML.includes('11A'));
  nodes.routeSearch.value='日本關東';
  ctx.renderRouteData();
  assert(nodes.routeCardsGrid.innerHTML.includes('JTT'));
  assert(!nodes.routeCardsGrid.innerHTML.includes('FOC'));
  assert(nodes.routeSummaryTableBody.innerHTML.includes('日本關東－泰國航線'));
  nodes.routeSearch.value='';
  ctx.renderRouteData();
  assert(!nodes.routeDetailBody.innerHTML.includes('10A'));
  nodes.routeMonthFilter.value='2026-10';
  assert.equal(await ctx.p79LoadRouteMonth(true),true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[1])),{action:'gcGetData',args:{month:'2026-10'},budget:90000});
  assert.equal(ctx.routeDataRows().length,1);
  assert(nodes.routeCardsGrid.innerHTML.includes('CIX'));
  assert(nodes.routeSummaryTableBody.innerHTML.includes('中國－印度快線'));
  assert(!nodes.routeSummaryTableBody.innerHTML.includes('日本關東－泰國航線'));
  assert(!nodes.routeCardsGrid.innerHTML.includes('FOC'));
  clickCard('CIX');
  assert.equal(nodes.routeManagerDetailCode.textContent,'CIX');
  assert.equal(activeTab(),'vessels');
  assert(nodes.routeManagerDetailBody.innerHTML.includes('10A'));
  assert(!nodes.routeManagerDetailBody.innerHTML.includes('11A'));
  assert(nodes.routeDetailPanel.classList);
  nodes.routeMonthFilter.value='2026-09';
  ctx.apiGetQuick=async()=>{throw Error('伺服器無法連線')};
  assert.equal(await ctx.p79LoadRouteMonth(true),false);
  assert.equal(nodes.routeMonthStatus.dataset.state,'local');
  assert(nodes.routeMonthStatus.textContent.includes('當月本機快取'));
  assert(nodes.routeCardsGrid.innerHTML.includes('HPH'));
  assert(!nodes.routeCardsGrid.innerHTML.includes('CIX'));
  let resolveFirst,resolveLast;
  ctx.apiGetQuick=(action,args)=>new Promise(resolve=>{
    if(args.month==='2026-08')resolveFirst=resolve;
    if(args.month==='2026-07')resolveLast=resolve;
  });
  nodes.routeMonthFilter.value='2026-08';
  const first=ctx.p79LoadRouteMonth(true);
  nodes.routeMonthFilter.value='2026-07';
  const last=ctx.p79LoadRouteMonth(true);
  resolveLast({ok:true,shipMasters:[fixture('07A','2026-07-03','JST','JST',8,9)]});
  await last;
  resolveFirst({ok:true,shipMasters:[fixture('08A','2026-08-03','JSV','JSV',9,10)]});
  await first;
  assert.equal(vm.runInContext('p79RouteMonthLoadedKey',ctx),'2026-07','slow earlier response must not overwrite newest month');
  assert(nodes.routeCardsGrid.innerHTML.includes('JST'));
  assert(!nodes.routeCardsGrid.innerHTML.includes('JSV'));
  clickCard('JST');
  assert.equal(nodes.routeManagerDetailCode.textContent,'JST');
  assert.equal(activeTab(),'vessels');
  assert(nodes.routeManagerDetailBody.innerHTML.includes('07A'));
  assert(!nodes.routeManagerDetailBody.innerHTML.includes('08A'));
  nodes.routeMonthFilter.value='2026-06';
  ctx.apiGetQuick=async()=>({ok:true,shipMasters:[
    fixture('CI5-ONLY','2026-06-03','CI5','CI5',31,32),
    fixture('TVS-ONLY','2026-06-04','TVS','TVS',71,72)
  ]});
  await ctx.p79LoadRouteMonth(true);
  clickCard('CI5');
  assert.equal(nodes.routeManagerDetailCode.textContent,'CI5');
  assert(nodes.routeManagerDetailBody.innerHTML.includes('CI5-ONLY'));
  clickCard('TVS');
  assert.equal(nodes.routeManagerDetailCode.textContent,'TVS');
  assert.equal(activeTab(),'vessels');
  assert(nodes.routeManagerDetailBody.innerHTML.includes('TVS-ONLY'));
  assert(!nodes.routeManagerDetailBody.innerHTML.includes('CI5-ONLY'));
  tabs[2].handlers.click();
  assert(nodes.routeManagerDetailBody.innerHTML.includes('2026-06 卸船 71'));
  tabs[3].handlers.click();
  assert(nodes.routeManagerDetailBody.innerHTML.includes('2026-06'));
  assert(nodes.routeManagerDetailBody.innerHTML.includes('143'));
  assert(html.includes('grid-template-columns:repeat(3,minmax(0,1fr))'));
  assert(html.includes('@media(max-width:670px)'));
  assert(!html.includes('id="routeDataBody"'));
  console.log('PASS route monthly scope, actual card/table click + right panel, same route repeat, collapsed open, type filter, tabs/history, rerender, search and out-of-order month safety');
})().catch(error=>{console.error(error);process.exitCode=1;});
