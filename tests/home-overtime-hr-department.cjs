'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const source=fs.readFileSync('assets/port79-monthly-dashboard.js','utf8');
const api=require('../assets/port79-monthly-dashboard.js');
const month='2026-12',report=(id)=>({id,declaredHours:4,convertedHours:6.02});
const schedule=(id,extra={})=>({empId:id,dept:'舊班表部門',name:'同名',jobTitle:'F/L',schedule:{__meta:{[month+'-19']:{overtimeReport:report(id)}}},...extra});
const people=[
 {empId:'A1',name:'同名',dept:'',headquarters:'甲公司',division:'第二事業部',office:'第二事業處',section:'甲作業課',jobTitle:'F/L'},
 {empId:'B1',name:'同名',dept:'舊事業處',organization:{office:'第一事業處',division:'第一事業部',section:'乙作業課'},jobTitle:'AQC'},
 {empId:'C1',name:'沒有職稱',dept:'',office:'第三事業處'},
 {empId:'D1',name:'舊資料',dept:'舊部門'},
 {empId:'E1',name:'未設定',dept:'',office:'',division:'',section:''},
 {empId:'F1',name:'只有單位',section:'乙組'},
];
test('department uses current HR hierarchy for all normalized employee IDs, including employees with no job title',()=>{
 const snapshot={employees:people,schedules:people.map(e=>schedule(e.empId.toLowerCase()))};
 const before=JSON.stringify(snapshot);
 const result=api.analyzeOvertime(snapshot,month),dept=Object.fromEntries(result.details.map(r=>[r.empId,r.dept]));
 assert.deepEqual(dept,{A1:'第二事業處',B1:'第一事業處',C1:'第三事業處',D1:'舊部門',E1:'',F1:'乙組'});
 assert.equal(result.count,6);assert.equal(result.convertedHours,6*6.02);assert.equal(JSON.stringify(snapshot),before);
});
test('fresh HR master overrides historical department, without adding non-report people or using same name',()=>{
 const data={employees:people,schedules:[schedule('A1'),schedule('B1'),schedule('E1')],
  currentEmployees:[{...people[0],office:'調動後事業處'},{...people[4],office:''},{empId:'OUTSIDE',name:'同名',office:'不應顯示'}],
  supplementalEmployees:[{empId:'B1',name:'同名',dept:'較舊請假部門'}]};
 const result=api.analyzeOvertime(data,month);
 assert.equal(result.details.find(r=>r.empId==='A1').dept,'調動後事業處');
 assert.equal(result.details.find(r=>r.empId==='B1').dept,'第一事業處');
 assert.equal(result.details.find(r=>r.empId==='E1').dept,'');
 assert.equal(result.details.length,3);assert(!result.details.some(r=>r.empId==='OUTSIDE'));
});
test('ambiguous master ID cannot overwrite existing authorized roster; no name-based matching',()=>{
 const data={employees:[people[0],people[1]],schedules:[schedule('A1'),schedule('UNKNOWN',{dept:''})],
  currentEmployees:[{...people[0],office:'甲'},{...people[0],office:'乙'},{empId:'OTHER',name:'同名',office:'錯誤'}]};
 const result=api.analyzeOvertime(data,month);
 assert.equal(result.details.find(r=>r.empId==='A1').dept,'第二事業處');
 assert.equal(result.details.find(r=>r.empId==='UNKNOWN').dept,'');
});
function harness(){
 let token='TEST',role='superadmin',scope={},currentMonth=month,reads=[],paint=[],calls=[],resolveRead,hold=false;
 const ss={getItem:k=>k==='port79_gas_url'?'https://script.google.com/macros/s/TEST/exec':k==='port79_user_token'?token:''};
 const root={sessionStorage:ss,document:{visibilityState:'visible'},setTimeout,clearTimeout,fetch:async u=>{
  calls.push(new URL(u).searchParams.get('action'));
  if(hold)await new Promise(resolve=>{resolveRead=resolve});
  return {ok:true,json:async()=>({ok:true,employees:reads})};
 }};
 const c={root,URL,AbortController,Date,Set,Map,JSON,Array,Error,String,Number,session:()=>({empId:'MANAGER',adminRole:role,systemPermissions:role==='superadmin'?{}:{schedule:'view'},dataScope:scope}),
 permissions:()=>({schedule:true}),$:()=>({classList:{contains:()=>true}}),month:()=>currentMonth,homeOvertimeToken:()=>token,
 taipeiDay:()=>month+'-27',analyzeOvertime:api.analyzeOvertime,showOvertime:r=>{c.lastOvertimeData=r;paint.push(r)},lastOvertimeData:null,
 requestHomeCurrentSchedule:async()=>{calls.push('getScheduleDataSecure');return {employees:reads}}};
 vm.createContext(c);
 const helpers=source.slice(source.indexOf('function homeOvertimeDepartment('),source.indexOf('function analyzeOvertime('));
 const start=source.indexOf('function homeOvertimeOrganizationIdentity('),end=source.indexOf('async function refreshHomeOvertimeAfterSave(',start);
 vm.runInContext('let homeOvertimeOrgSource=null,homeOvertimeOrgTimer=0,homeOvertimeOrgFlight=null,homeOvertimeOrgDirty=false,homeOvertimeOrgGeneration=0;const homeOvertimeOrgEvents=new Set();'+helpers+source.slice(start,end),c);
 return {c,paint,calls,read:v=>reads=v,token:v=>token=v,scope:v=>scope=v,role:v=>role=v,hold:()=>hold=true,release:()=>resolveRead?.(),
 publish:(data={employees:people,schedules:[schedule('A1')],p79HomeScheduleSource:'live'})=>c.publishHomeOvertimeSource(data,currentMonth,token),
 signal:(id,topics=['people'])=>c.onHomeOvertimeOrganizationChange({data:{v:1,id,at:Date.now(),topics}})};
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('confirmed HR event updates only master once; duplicate broadcast/storage does not reread, unrelated events ignored',async()=>{
 const h=harness();h.publish();assert.equal(h.calls.length,0);
 h.read([{...people[0],office:'新事業處'}]);h.signal('HR-1');h.signal('HR-1');h.signal('OT-1',['overtime']);
 await wait(350);
 assert.deepEqual(h.calls,['hrGetEmployees']);
 assert.equal(h.paint.at(-1).details[0].dept,'新事業處');
 assert.equal(h.paint.at(-1).count,1);
});
test('old in-flight HR read cannot render after scope or token changes',async()=>{
 const h=harness();h.publish();h.hold();h.read([{...people[0],office:'不應顯示'}]);h.signal('HR-2');
 await wait(280);h.scope({history:'other'});h.token('OTHER');h.release();await wait(50);
 assert.equal(h.paint.at(-1).details[0].dept,'第二事業處');assert.equal(h.paint.length,1);
});
test('manager with no HR permission uses authorized schedule employee master, not an HR request',async()=>{
 const h=harness();h.role('admin');h.publish();h.read([{...people[0],office:'管理範圍內事業處'}]);h.signal('HR-3');
 await wait(350);assert.deepEqual(h.calls,['getScheduleDataSecure']);assert.equal(h.paint.at(-1).details[0].dept,'管理範圍內事業處');
});
test('a missing department triggers only one narrow master read and late supplemental data cannot undo it',async()=>{
 const h=harness(),data={employees:[{empId:'A1',name:'同名',jobTitle:'F/L',dept:''}],schedules:[schedule('A1')],p79HomeScheduleSource:'live'};
 h.read([{...people[0]}]);h.publish(data);
 await wait(350);assert.deepEqual(h.calls,['hrGetEmployees']);assert.equal(h.paint.at(-1).details[0].dept,'第二事業處');
 h.publish(data);await wait(300);
 assert.deepEqual(h.calls,['hrGetEmployees']);assert.equal(h.paint.at(-1).details[0].dept,'第二事業處');
});
test('home detail cells show the resolved department safely as text',()=>{
 const data=api.analyzeOvertime({employees:[people[0]],schedules:[schedule('A1')]},month);
 const nodes={p79DashOvertimeRecords:{children:[],replaceChildren(){this.children=[]},append(x){this.children.push(x)}},p79DashOvertimeList:{}};
 const createElement=()=>({children:[],append(x){this.children.push(x)},textContent:''});
 const c={root:{document:{createElement}},$:id=>nodes[id],permissions:()=>({schedule:true}),statusText(){},fmt:n=>String(n)};
 const start=source.indexOf('function renderHomeOvertimeList('),end=source.indexOf('\n}',start)+2;
 vm.createContext(c);vm.runInContext(source.slice(start,end),c);c.renderHomeOvertimeList(data);
 assert.equal(nodes.p79DashOvertimeRecords.children[0].children[2].textContent,'第二事業處');
});
