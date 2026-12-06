'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync('schedule/index.html','utf8');
const controller=html.match(/<script id="p79-schedule-two-page-controller">([\s\S]*?)<\/script>/)[1];
const a=html.indexOf('async function onScheduleMonthPickerChange('),b=html.indexOf('    async function onScheduleDateRangeChange(',a);
const c=html.indexOf('async function p79QuickScheduleMonth('),d=html.indexOf('\ndocument.addEventListener',c);
assert(a>=0&&b>a&&c>=0&&d>c);
function harness(){
 const picker={value:'2026-12'},workspace={innerHTML:'',setAttribute(){}},status={textContent:''},note={textContent:''},range={from:{},to:{}};
 const state={role:'',group:'ALL',dirty:false,saveOK:false,reads:[],syncs:0,aborts:0,scope:0,renders:0,disposed:0};
 const dataset={p79SchedulePage:'daily'},storage=new Map(),map={ALL:true,AQC:true};
 const source={month:'2026-12',kind:'live'};
 const location={href:'https://example.test/schedule/?view=daily',search:'?view=daily',hash:''};
 const nav=(s,t,url)=>{location.href=new URL(url,location.href).href;location.search=new URL(location.href).search};
 const ctx={URL,URLSearchParams,Date,console,location,history:{pushState:nav,replaceState:nav},
 document:{documentElement:{dataset},getElementById:id=>({'month-picker':picker,p79QuickMonthStatus:status,p79SchedulePageNotice:note,'app-main-container':workspace,scheduleDateFrom:range.from,scheduleDateTo:range.to})[id]||null,addEventListener(){}},
 window:{Port79CalendarRange:{syncAll(){state.syncs++}},addEventListener(){},dispatchEvent(){}},Event:class{},requestAnimationFrame:f=>f(),
 get activeRoleTab(){return state.role},set activeRoleTab(v){state.role=v},get activeGroupFilter(){return state.group},set activeGroupFilter(v){state.group=v},
 MAIN_ROLES:['AQC','ARMG'],p79ScheduleViewRoles:()=>['AQC','ARMG'],p79ScheduleTitleHidden:()=>false,
 readScheduleRoleCollapseMap:()=>map,P79_ROLE_COLLAPSE_KEY:'collapse',localStorage:{setItem:(k,v)=>storage.set(k,v)},sessionStorage:{setItem:(k,v)=>storage.set(k,v)},
 p79QuickMonthBusy:false,get port79ScheduleDirty(){return state.dirty},scheduleSaveTimer:null,personnelSaveTimer:null,port79ScheduleWriteInFlight:null,
 p79ScheduleSourceState:source,p79ScheduleCloudReadController:{abort(){state.aborts++}},p79ScheduleAttendanceViewVersion:0,p79ScheduleAttendanceHasSynced:true,
 scheduleTaipeiTodayKey:()=> '2026-12-01',currentScheduleMonthKey:()=>picker.value,
 flushSchedulePendingWrites:async()=>{if(state.saveOK)state.dirty=false;return state.saveOK},
 showScheduleNotice:()=>{},applyScheduleAttendanceMonthScope(){state.scope++},scheduleMonthBounds:m=>[m+'-01',m+(m==='2026-11'?'-30':'-31')],
 applySchedulePersonnelOverrides(){},p79DisposeRosterScroll(){state.disposed++},p79ScheduleLastRenderedEvidence:'old',p79StartSchedulePreview(m){source.month=m;source.kind='loading'},
 p79ScheduleReadCanonicalTitlePolicy:async()=>true,
 loadScheduleCloudWithRetry:async()=>{state.reads.push(picker.value);source.kind='live';return true},
 scheduleCanShowLiveAttendance:()=>picker.value==='2026-12',refreshScheduleAttendanceState(){},renderTodaySchedulePanel(){state.renders++},buildRoleTabsAndRender(){},renderRoleScheduleView(){state.renders++},
 todayScheduleExpanded:false};
 const api=new Function('ctx','with(ctx){'+controller+'\n'+html.slice(a,b)+'\n'+html.slice(c,d)+'\nreturn {onScheduleMonthPickerChange,p79QuickScheduleMonth,p79SelectSchedulePage};}')(ctx);
 return {api,state,picker,dataset,location,workspace,range,map};
}
async function run(){
 let x=harness();await x.api.p79QuickScheduleMonth(-1);assert.equal(x.picker.value,'2026-11');assert.equal(x.dataset.p79SchedulePage,'month');assert.equal(x.state.role,'ALL');assert.equal(x.state.disposed,1);assert.equal(x.map.ALL,false);assert.equal(x.range.to.value,'2026-11-30');assert.deepEqual(x.state.reads,['2026-11']);assert.equal(x.location.search,'?view=month');
 x.state.role='AQC';x.state.group='B組';await x.api.p79QuickScheduleMonth(-1);assert.equal(x.state.role,'AQC');assert.equal(x.state.group,'B組');assert.equal(x.map.AQC,false);assert.equal(x.picker.value,'2026-10');
 await x.api.p79SelectSchedulePage('daily');assert.equal(x.picker.value,'2026-12');assert.equal(x.dataset.p79SchedulePage,'daily');assert.equal(x.location.search,'?view=daily');assert.equal(x.state.reads.at(-1),'2026-12');
 await x.api.p79QuickScheduleMonth(0);assert.equal(x.dataset.p79SchedulePage,'month','same-month button must still open roster');
 x=harness();x.picker.value='2026-11';await x.api.onScheduleMonthPickerChange();assert.equal(x.dataset.p79SchedulePage,'month');assert.equal(x.picker.value,'2026-11');
 x=harness();x.state.dirty=true;x.picker.value='2026-11';assert.equal(await x.api.onScheduleMonthPickerChange(),false);assert.equal(x.picker.value,'2026-12');assert.equal(x.dataset.p79SchedulePage,'daily');assert.deepEqual(x.state.reads,[]);
 x=harness();x.state.role='EMP_MGMT';x.picker.value='2026-11';await x.api.onScheduleMonthPickerChange();assert.equal(x.state.role,'ALL');
 console.log('PASS month and page navigation, same month, daily return, group preservation, dirty protection, full-month bounds');
}
run().catch(e=>{console.error(e);process.exitCode=1});
