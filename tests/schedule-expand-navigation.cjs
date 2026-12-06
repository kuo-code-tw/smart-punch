const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
const block=(a,b)=>{const p=html.indexOf(a);assert(p>=0,a);const q=html.indexOf(b,p);assert(q>p,b);return html.slice(p,q)};
const stored=new Map(),key='port79_schedule_role_collapse_v2';
const storage={getItem:k=>stored.get(k)||null,setItem(k,v){stored.set(k,v)},removeItem:k=>stored.delete(k)};
let renders=0;
const context=()=>({activeRoleTab:'ALL',activeGroupFilter:'ALL',MAIN_ROLES:['領班','指揮手','AQC','ARMG','F/L'],window:{},
 sessionStorage:{setItem(){}},localStorage:storage,console,
 p79ScheduleTitleHidden:role=>role==='HIDDEN',p79RefreshRoleTabColors(){},renderRoleScheduleView(){renders++},buildRoleTabsAndRender(){renders++}});
function load(){
 const c=context();vm.createContext(c);
 vm.runInContext(block('    const P79_ROLE_COLLAPSE_KEY','    // Frozen people pane'),c);
 vm.runInContext(block('    function switchRoleTab(','    function setGroupFilter('),c);
 return c;
}
let c=load();
assert.equal(c.isScheduleRoleRosterCollapsed('ALL'),false);
c.toggleScheduleRoleRosterCollapsed();assert.equal(c.isScheduleRoleRosterCollapsed('ALL'),true,'explicit collapse control collapses active role');
assert.equal(JSON.parse(stored.get(key)).ALL,true);
c.switchRoleTab('ALL');assert.equal(c.isScheduleRoleRosterCollapsed('ALL'),false,'repeat role click opens instead of hiding calendar');
c.setScheduleRoleRosterCollapsed(true,'AQC');c.switchRoleTab('AQC');assert.equal(c.isScheduleRoleRosterCollapsed('AQC'),false,'selecting a different role opens its roster');
c.setScheduleRoleRosterCollapsed(true,'F/L');c=load();assert.equal(c.isScheduleRoleRosterCollapsed('F/L'),true,'saved explicit collapse survives reload');
c.switchRoleTab('F/L');assert.equal(c.isScheduleRoleRosterCollapsed('F/L'),false);c.switchRoleTab('F/L');assert.equal(c.isScheduleRoleRosterCollapsed('F/L'),false);
c.switchRoleTab('HIDDEN');assert.equal(vm.runInContext('activeRoleTab',c),'F/L','hidden title cannot become active');
stored.set(key,'{invalid');c=load();assert.equal(c.isScheduleRoleRosterCollapsed('ALL'),false);assert(renders>=7);
console.log('PASS explicit collapse, role navigation always opens, hidden roles denied, saved preference and malformed storage');
