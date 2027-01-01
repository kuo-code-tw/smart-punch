'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('assets/port79-org-context.js','utf8');
const html=fs.readFileSync('attendance/index.html','utf8');
const people=[{empId:'A',jobTitle:'AQC',section:'甲單位',name:'Test A'},{empId:'B',jobTitle:'F/L',section:'乙單位',name:'Test B'}];
function fixture(){
 let nodes=0,mounts=0,reads=0;
 function node(){return {children:[],dataset:{},setAttribute(){},addEventListener(){},append(...xs){this.children.push(...xs)},prepend(x){this.children.unshift(x);mounts++},querySelector(sel){
  const all=this.children.flatMap(x=>[x,...(x.children||[]),...(x.children||[]).flatMap(y=>y.children||[])]);
  const m=sel.match(/data-org-level="([^"]+)"/);
  return all.find(x=>m?x.dataset.orgLevel===m[1]:Object.hasOwn(x.dataset,'orgSummary'));
 },replaceChildren(...xs){this.children=xs}}}
 const host=node();
 const context={window:null,document:{createElement(){nodes++;return node()},querySelector:()=>host,readyState:'complete',visibilityState:'visible'},sessionStorage:{getItem:k=>k==='port79_user_session'?JSON.stringify({empId:'ADMIN',adminRole:'superadmin'}):k==='port79_user_token'?'fixture':null},setInterval:()=>1,clearInterval(){},setTimeout,clearTimeout,AbortController,URL,fetch:()=>{reads++;throw Error('unexpected I/O')},addEventListener(){},dispatchEvent(){},CustomEvent:class{},console};
 context.window=context;vm.createContext(context);vm.runInContext(source,context);
 return {context,host,counts:()=>({nodes,mounts,reads})};
}
(async()=>{
 const f=fixture(),config=html.match(/Port79OrgContext\.configure\(\{system:'attendance',toolbar:false,[^\n]+/);
 assert(config,'attendance explicitly disables the redundant toolbar');
 const context=f.context.Port79OrgContext.configure({system:'attendance',toolbar:false,container:()=>f.host,people:()=>people,catalogRequest:()=>({gasUrl:'https://offline.invalid',token:'fixture'})});
 context.sync();await context.refreshJobTitles(true);
 assert.deepEqual(f.counts(),{nodes:0,mounts:0,reads:0});
 assert(context.matches({empId:'A'}));assert(context.matches({empId:'B'}));assert.equal(context.value({empId:'A'},'sections'),'甲單位');
 assert.deepEqual(Array.from(context.jobTitleChoices(['ADMIN','F/L','AQC','AQC'])),['AQC','F/L']);
 assert(Object.values(context.selection()).every(v=>v===''));
 const other=fixture();other.context.Port79OrgContext.configure({system:'schedule',container:()=>other.host,people:()=>people});
 assert.equal(other.counts().mounts,1,'other modules keep toolbar');assert.equal(other.host.children[0].id,'p79OrganizationScope');
 for(const id of ['filterMonthSelect','recordDateFilter','recordDateEndFilter','recordDeptFilter','recordJobTitleFilter','recordNameFilter','recordStatusFilter'])assert(html.includes('id="'+id+'"'),id);
 assert(html.includes('employees.filter(canCurrentAdminViewEmployee)'),'independent permission enforcement retained');
 assert(html.includes('port79-year-month-picker.js?v=20270101-independent-ym-v2'),'independent year/month picker retained');
 console.log('PASS attendance toolbar not created or hidden, no extra catalog reads, existing filters and authorization preserved; default module mounts toolbar');
})().catch(e=>{console.error(e);process.exitCode=1});
