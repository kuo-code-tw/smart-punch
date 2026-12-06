'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/port79-org-context.js','utf8');
const rows=[{empId:'A',name:'A',jobTitle:'領班',group:'甲'},{empId:'B',name:'B',jobTitle:'組長',group:'乙'},{empId:'C',name:'C',jobTitle:'Ｆ／Ｌ',group:'甲'}];
const original=JSON.stringify(rows);
class Node{
 constructor(){this.children=[];this.dataset={};this.listeners={};this.value='';}
 append(...nodes){this.children.push(...nodes)} prepend(...nodes){this.children.unshift(...nodes)}
 replaceChildren(...nodes){this.children=nodes} setAttribute(){} addEventListener(k,f){this.listeners[k]=f}
 querySelectorAll(q){let out=[];for(const c of this.children){if(q==='[data-org-level]'&&c.dataset.orgLevel)out.push(c);out.push(...c.querySelectorAll(q))}return out}
 querySelector(q){const m=q.match(/data-org-level="([^"]+)"/);if(m)return this.querySelectorAll('[data-org-level]').find(c=>c.dataset.orgLevel===m[1]);if(q==='[data-org-summary]'){if('orgSummary'in this.dataset)return this;for(const c of this.children){const n=c.querySelector(q);if(n)return n}}return null}
}
const host=new Node(),events={},store={'port79_user_session':JSON.stringify({empId:'M',adminRole:'superadmin'}),'port79_user_token':'test-token'};
const document={visibilityState:'visible',readyState:'complete',createElement:()=>new Node(),querySelector:()=>host,addEventListener(){}};
const window={addEventListener:(k,f)=>events[k]=f,dispatchEvent(){}};
let config={hrOrgOptionsV1:{jobTitles:['領班','組長','新職稱','F/L']},hrOrgOptionsV2:{hiddenJobTitles:['領班','F/L']}},requestCount=0,ok=true;
const ctx={window,document,sessionStorage:{getItem:k=>store[k]??null},URL,AbortController,CustomEvent:class{},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){},fetch:async()=>{requestCount++;return {ok,json:async()=>({ok:true,config})}}};
vm.runInNewContext(source,ctx);
const api=window.Port79OrgContext,scope=api.configure({system:'attendance',people:()=>rows,catalogRequest:()=>({gasUrl:'https://example.invalid/',token:store.port79_user_token}),render(){}});
const values=(kind)=>host.querySelector('[data-org-level="'+kind+'"]').children.map(c=>c.value);
const check=(a,b)=>assert.deepEqual(Array.from(a).sort(),Array.from(b).sort());
(async()=>{
 await scope.refreshJobTitles();
 assert.equal(scope.jobTitlePolicyReady(),true);
 check(scope.jobTitleChoices(rows,true),['組長','新職稱']);
 check(values('jobTitles'),['','組長','新職稱']);
 check(values('person'),['','A','B','C']);
 assert.equal(scope.filter(rows).length,3);
 const job=host.querySelector('[data-org-level="jobTitles"]');job.value='組長';job.listeners.change();
 assert.equal(scope.filter(rows).length,1);
 config={...config,hrOrgOptionsV2:{hiddenJobTitles:['組長']}};
 await scope.refreshJobTitles(true);
 check(values('jobTitles'),['','領班','新職稱','F/L','Ｆ／Ｌ']);
 assert.equal(scope.selection().jobTitles,'');
 assert.equal(scope.filter(rows).length,3);
 ok=false;await scope.refreshJobTitles(true);assert.equal(scope.isJobTitleVisible('組長'),false);
 assert.equal(JSON.stringify(rows),original);
 assert(requestCount>=3);
 console.log('PASS HR hide, restore, new title, stale selected filter, authorized person preservation, failed refresh');
})().catch(e=>{console.error(e);process.exitCode=1});
