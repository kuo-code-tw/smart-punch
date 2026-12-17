'use strict';
// Screenshot reference-match: visual presentation may relocate existing
// admin controls; it cannot write, delete, clone approvals or change cloud data.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('leave/index.html','utf8');
const js=fs.readFileSync('assets/port79-leave-exact-reference.js','utf8');
const css=fs.readFileSync('assets/port79-leave-exact-reference.css','utf8');
new vm.Script(js,{filename:'leave-exact-reference.js'});
assert.equal((css.match(/{/g)||[]).length,(css.match(/}/g)||[]).length);
assert.match(html,/port79-leave-exact-reference\.js\?v=20261116-reference-match-v3/);
assert.match(html,/port79-leave-exact-reference\.css\?v=20261116-reference-match-v4/);
const assetOrder=html.indexOf('port79-leave-exact-reference.css');
assert(assetOrder>html.indexOf('port79-management-workspace.css'),'reference rules run after shared workspace');
assert(assetOrder>html.indexOf('port79-leave-reference-visual.css'),'new rules override the older partial design');
const original=[
 'id="employeeMode"','id="adminMode"','id="leaveStickyTabs"','id="tabEmployee"',
 'id="tabAdmin"','id="adminCreateLeaveBtn"','id="adminBalancePanel"',
 'id="adminBalanceBody"','id="adminLeaveBody"','id="filterMonth"','id="filterDept"',
 'id="filterJob"','id="filterStatus"','id="globalStatus"',
 'id="adminLeaveSummary"','id="adminReadOnly"',
 'function leaveBalanceInfo(emp)','function renderAdmin(){',
 'function renderAdminBalances(){',"function switchMode(m)",
 'function leaveDays(l)', 'function renderAll(){',
 'async function submitLeave()', 'async function setLeaveStatus',
 'async function deleteLeave'
];
for(const x of original)assert(html.includes(x),'original business feature removed: '+x);
for(const bad of [
 /fetch\s*\(/,/XMLHttpRequest/,/postCloud\s*\(/,/localStorage/,
 /sessionStorage/,/deleteLeave\s*\(/,/submitLeave\s*\(/,
 /setLeaveStatus\s*\(/,/leaveRecords\s*=(?!=)/,
 /employees\s*=(?!=)/,/adminLeaveBody\.innerHTML\s*=/,
 /adminBalanceBody\.innerHTML\s*=/
])assert(!bad.test(js),'new overlay cannot change business data: '+bad);
assert(css.includes('Final specificity guard'),'final rules outrank original common workspace');
assert(css.includes('body.p79-workspace[data-p79-system="leave"] > header'),
 'single reference header replaces duplicate legacy management header');
assert(css.includes('html.p79-leave-pixel-admin body.p79-workspace[data-p79-system="leave"]'),
 'all brand/sidebar changes must be isolated to the leave manager');
assert(css.includes('grid-template-columns:minmax(0,1fr) 342px'),
 'screenshot shows left table plus right quota/calendar from the first KPI row');
assert(css.includes('#p79PixelFilterBar')&&css.includes('#p79PixelQuotaTable'));
assert(css.includes('#p79PixelPages')&&css.includes('.p79-leave-visual-calendar'));
assert(css.includes('#p79LeaveVisualStats')&&css.includes('repeat(5,minmax(0,1fr))'));
assert(js.includes('let pageSize=7,lastRowHeight=38'),'initial fallback is replaced by measured viewport capacity');
assert(js.includes("const createButton=document.getElementById('adminCreateLeaveBtn')"),
 'must reuse the real new-leave action');
assert(js.includes("filter.append(createButton)"),'must move existing real button, never clone');
assert(js.includes("for(const field of fields)filter.append(field)"),
 'must move original filters with existing handlers');
assert(js.includes("const rows=[\n    ['特休','annual']"),
 'right category table represents real data without sample quotas');
assert(js.includes("entitled.textContent='—';remaining.textContent='—';"),
 'unknown nonannual entitlements must not be fabricated');
assert(js.includes("if(kind==='annual')"),'annual entitlement uses original leaveBalanceInfo');
assert(js.includes("const entries=typeof leaveRecords"),'other usage comes from original record data');
assert(js.includes("const employeeTab=document.getElementById('tabEmployee')"),
 'original employee application tab preserved');
assert(js.includes("balanceTab.textContent='員工年假剩餘天數'"),
 'requested third annual balance tab retained');
assert(!js.includes('p79PixelHistoryTab'),'duplicate history tab must not be created');
assert(js.includes("adminTab.textContent='請假管理'"),'single management tab retains approval and record query');
assert.match(html,/id="tabAdmin"[^>]*onclick="switchMode\('admin'\)"/);
assert(js.includes("document.documentElement.classList.remove('p79-pixel-history-view');"),'obsolete history-only state cleared');
assert(js.includes(".filter(tr=>tr.cells.length>1)"),'empty table placeholder is not a record');
const visual=fs.readFileSync('assets/port79-leave-reference-visual.js','utf8');
const statsSource=visual.slice(visual.indexOf(' function updateStats('),visual.indexOf(' function updateCalendar('));
const filters={filterMonth:{value:'2026-12'},filterDept:{value:''},filterJob:{value:''}};
const statNodes=new Map();
const stats={querySelector:k=>{if(!statNodes.has(k))statNodes.set(k,{});return statNodes.get(k);},querySelectorAll:()=>Array.from(statNodes.values())};
const ctx={document:{getElementById:k=>filters[k]},stats,localMonth:()=> '2026-12',p79LeaveMatchesMonth:(r,m)=>!m||r.month===m,p79LeaveRecordUnit:r=>r.unit,p79LeaveJobForRecord:r=>r.job};
const updateStats=vm.runInNewContext(statsSource+';updateStats',ctx);
const records=[{month:'2026-11',status:'已駁回',unit:'A',job:'X',days:1},{month:'2026-12',status:'已核准',unit:'A',job:'X',days:2}];
const stat=k=>statNodes.get('[data-leave-visual-stat="'+k+'"]').textContent;
updateStats(records,'2026-12');assert.equal(stat('rejected'),'0');assert.equal(stat('approved'),'1');
filters.filterMonth.value='';updateStats(records,'2026-12');assert.equal(stat('rejected'),'1');
filters.filterDept.value='B';updateStats(records,'2026-12');assert.equal(stat('rejected'),'0');
filters.filterDept.value='A';filters.filterJob.value='Y';updateStats(records,'2026-12');assert.equal(stat('approved'),'0');
updateStats(records,'2026-12',true);assert.equal(stat('rejected'),'—');
assert(js.includes('tr.hidden=!keep.has(tr)'), 'pagination only toggles row visibility');
assert(js.includes("document.getElementById('p79LeaveVisualJob')"),'quota uses selected job in a separate dropdown');
assert(js.includes('p79LeaveUnitOfPerson(e)===unit'),'quota cannot show balances from another unit');
assert(js.includes("window.Port79JobTitleVisibility?.isVisible?.(job)===true"),'hidden job cannot show quota even through a stale employee ID');
assert(js.includes("getElementById('filterDept')?.addEventListener('change',updateQuota)"),'unit changes must immediately clear stale quota values');
assert(js.includes("getElementById('p79LeaveVisualJob')?.addEventListener('change',updateQuota)"),'job changes must immediately clear stale quota values');
assert(css.includes('.p79-leave-visual-person-filters'),'two-column job/name quota fields must be styled only in leave');
assert(!js.includes('p79PixelGroup'), 'removed duplicate header group dropdown must not be recreated');
assert(js.includes('headingRight.replaceChildren();headingRight.hidden=true;'), 'remove only duplicated in-page header controls');
assert(css.includes('/* 20261117 leave duplicate-header removal and compact vertical rhythm; admin only. */'), 'compact style must scope only to the leave admin');
assert(css.includes('#p79WorkspaceTopbar{') && css.includes('#p79WorkspaceStatus{'), 'original top tools and live status stay present');
assert(html.includes('compact=20261117-clean-header-v1'), 'new header resources must bypass browser cache');
console.log('PASS leave reference visual: header/nav/KPIs/records/quotas/calendar aligned, original operations and cloud data retained');


 // Simulate the first cloud-render microtask before the compact row CSS settles.
 // The screenshot shows five tall initial rows, then usable viewport space.
 const pagerCode=js.slice(js.indexOf(' let currentPage=1;'),js.indexOf(' // Right: show the actual'));
 const rows55=Array.from({length:55},(_,i)=>({hidden:false,cells:[{},{}],textContent:'worker-'+i,getBoundingClientRect:()=>({height:rowHeight})}));
 let rowHeight=80,hidden=false,top=150,viewport=630,footerHeight=46,scrollbar=15;
 const frames=[],observers=[],events={},paragraph={},buttons={children:[],replaceChildren(){this.children=[];},append(x){this.children.push(x);}};
 const listen=()=>{};
 const pagerContext={window:{innerHeight:viewport,requestAnimationFrame:fn=>{frames.push(fn);},addEventListener:(k,fn)=>events[k]=fn},
 document:{createElement:()=>({}),head:{append(){}},getElementById:()=>null},
 ResizeObserver:class{constructor(fn){observers.push(fn);}observe(){}},MutationObserver:class{constructor(fn){this.fn=fn;}observe(){}},
 table:{tHead:{getBoundingClientRect:()=>({bottom:top,height:40})},getBoundingClientRect:()=>({top:top-40}),getClientRects:()=>hidden?[]:[{}]},
 tableWrap:{get offsetHeight(){return 200+scrollbar},clientHeight:200},filter:{},footer:{getBoundingClientRect:()=>({height:footerHeight})},
 active:()=>true,body:{querySelectorAll:()=>rows55},search:{value:'',addEventListener:listen},searchButton:{addEventListener:listen},
 pagination:buttons,text:paragraph,make:(_tag,_cls,label)=>({label,addEventListener(_event,fn){this.click=fn;}}),
 admin:{},balanceMode:null,heading:{},tabs:{},Promise,Set};
 vm.createContext(pagerContext);vm.runInContext(pagerCode+';globalThis.pager={queueTableUpdate,updateTable};',pagerContext);
 const visibleCount=()=>rows55.filter(r=>!r.hidden).length;
 pagerContext.pager.updateTable();assert.equal(visibleCount(),5,'unstable initial row size yields only five visible records');
 pagerContext.pager.queueTableUpdate();
 rowHeight=38; // Delayed compact styles finish before the scheduled second frame.
 while(frames.length)frames.shift()();
 assert.equal(visibleCount(),10,'initial reload must refit to ten visible rows without a pagination click');
 assert.match(paragraph.textContent,/顯示 1–10 筆，共 55 筆/);
 // A layout observer also handles a later header/footer resize without user input.
 top=110;observers[0]();while(frames.length)frames.shift()();
 assert.equal(visibleCount(),11);
 hidden=true;top=0;pagerContext.pager.updateTable();assert.equal(visibleCount(),11,'hidden tabs cannot collapse page size');
 hidden=false;top=150;events.resize();while(frames.length)frames.shift()();
 assert.equal(visibleCount(),10);
 const page2=buttons.children.find(b=>b.label==='2');page2.click();assert.match(paragraph.textContent,/顯示 11–20 筆，共 55 筆/);
 assert.equal(rows55.length,55,'pagination never removes a source row');
 console.log('PASS delayed initial layout, no-click viewport refit, hidden tab, resize and page navigation');
