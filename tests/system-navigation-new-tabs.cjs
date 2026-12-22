'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const workspace=fs.readFileSync('assets/port79-management-workspace.js','utf8');
const core=workspace.slice(0,workspace.indexOf('/* PORT79 IDLE-LOGOUT SHARED LOADER'));
const home=fs.readFileSync('index.html','utf8'),settings=fs.readFileSync('settings/index.html','utf8');
function storage(values={}){
 const m=new Map(Object.entries(values));
 return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),clear:()=>m.clear(),snapshot:()=>Object.fromEntries(m)};
}
function harness(path='/smart-punch/leave/',pref=null,blocked=false,native=false){
 const local=storage(pref===null?{}:{port79_system_new_tab_v1:pref});
 const parent=storage({port79_user_token:'test-token',port79_user_session:'test-session',port79_leave_overtime_handoff_v1:'unsaved-draft',port79_schedule_client_id:'lock-id',port79_idle_last_activity_v1:'42'});
 const childStorage=storage(parent.snapshot()),calls=[],alerts=[],listeners={};
 const child={sessionStorage:childStorage,opener:{},location:{replace:x=>calls.push(x)},close:()=>calls.push('close')};
 const origin=native?'https://port79assets.example':'https://example.test',location={href:origin+path,origin,pathname:path};
 const document={currentScript:{src:origin+'/smart-punch/assets/port79-management-workspace.js'},addEventListener:(n,fn)=>listeners[n]=fn};
 const window={chrome:native?{webview:{postMessage(){}}}:undefined,open:(url,target)=>{calls.push([url,target]);return blocked?null:child;}};
 vm.runInNewContext(core,{window,document,location,localStorage:local,sessionStorage:parent,alert:x=>alerts.push(x),URL});
 return {nav:window.P79SystemNavigation,local,parent,childStorage,child,calls,alerts,listeners,origin};
}
function eventFor(h,extra={}){
 return {button:0,target:{closest:()=>({href:h.origin+'/smart-punch/hr/',hasAttribute:()=>false,target:'',dataset:{}})},preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra};
}
const x=harness();
assert.equal(x.nav.enabled(),true);
assert.equal(x.nav.open('../schedule/'),true);
assert.equal(x.calls[1],x.origin+'/smart-punch/schedule/');
assert.equal(x.child.opener,null);
assert.equal(x.childStorage.getItem('port79_user_token'),'test-token');
assert.equal(x.childStorage.getItem('port79_idle_last_activity_v1'),'42');
assert.equal(x.childStorage.getItem('port79_leave_overtime_handoff_v1'),null);
assert.equal(x.childStorage.getItem('port79_schedule_client_id'),null);
assert.equal(x.parent.getItem('port79_leave_overtime_handoff_v1'),'unsaved-draft');
x.local.setItem('port79_system_new_tab_v1','0');
assert.equal(x.nav.open('../hr/'),false);
x.local.setItem('port79_system_new_tab_v1','1');
for(const href of ['https://other.test/smart-punch/hr/','../leave/#same','../?logout=1','../assets/x.js'])assert.equal(x.nav.open(href),false,href);
for(const module of ['attendance','schedule','leave','hr','work-hours','aqc-efficiency','history-data','settings','yard-dashboard']){
 const root=harness('/smart-punch/');
 assert.equal(root.nav.open('./'+module+'/'),true,module);
}
const blocked=harness('/smart-punch/settings/','1',true);
assert.equal(blocked.nav.open('../hr/'),true);
assert.equal(blocked.alerts.length,1);
assert.equal(harness('/smart-punch/leave/','1',false,true).nav.open('../hr/'),false);
const evt=eventFor(x);x.listeners.click(evt);assert.equal(evt.prevented,true);assert.equal(evt.stopped,true);
const modifier=eventFor(x,{ctrlKey:true});x.listeners.click(modifier);assert.equal(modifier.prevented,undefined);
const homepage=harness('/smart-punch/'),homeEvt=eventFor(homepage);homepage.listeners.click(homeEvt);assert.equal(homeEvt.prevented,undefined);
assert(home.includes('if(window.P79SystemNavigation?.open(url))return;'));
assert(settings.includes('id="systemNewTab" checked'));
assert(settings.includes("saveLocal('port79_system_new_tab_v1',this.checked?'1':'0')"));
assert(settings.includes('data-p79-navigation-only="1"'));
console.log('PASS: configurable new system tabs, original session and drafts preserved, popup, navigation and permission boundaries');
