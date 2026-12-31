'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('assets/port79-shift-reminder.js','utf8');
function fixture({fail=false,enabled=true}={}){
 let now=Date.parse('2026-12-31T16:30:00+08:00'),calls=0;const timers=[],intervals=[],nodes=new Map(),emp={empId:'E1',name:'測試',attNo:'1'};
 class Clock extends Date{static now(){return now;}}
 const el=()=>({id:'',textContent:'',children:[],setAttribute(){},addEventListener(){},appendChild(n){this.children.push(n);if(n.id)nodes.set(n.id,n);},insertAdjacentElement(_,n){nodes.set(n.id,n);},remove(){nodes.delete(this.id);}});
 const doc={hidden:false,body:el(),createElement:el,getElementById:id=>nodes.get(id)||null,addEventListener(){}};nodes.set('empExtraInfoDisplay',el());
 const base={day:'2026-12-31',empId:'E1',ok:true,complete:true,settings:{enabled},previousRecords:[],periods:[{id:'s',date:'2026-12-31',label:'早班',channel:'REGULAR',start:Date.parse('2026-12-31T08:00:00+08:00'),end:Date.parse('2026-12-31T16:00:00+08:00')}]};
 const publicRoot={document:doc,setTimeout:(f,ms)=>{timers.push({f,ms});return timers.length},setInterval:(f,ms)=>{intervals.push({f,ms});return intervals.length},addEventListener(){}};
 const c={window:publicRoot,document:doc,currentEmp:emp,p79IsPunchEntryMode:()=>true,p79MobileHasOfficial:()=>true,p79MobileOfficial:{verifiedAt:now,rows:[]},navigator:{onLine:true},sessionStorage:{getItem:()=> 'fixture-token'},Date:Clock,URL,AbortController,console:{warn(){}},setTimeout:publicRoot.setTimeout,clearTimeout(){},getActiveGasUrl:()=> 'https://script.google.com/macros/s/test/exec',fetch:async()=>{calls++;return {ok:true,json:async()=>fail?{ok:false,error:'本人提醒資料尚未讀齊'}:base}},getPunchChannel:()=> 'REGULAR',getPunchTypeFromStatus:r=>r,getAttendanceTimestamp:r=>r.ts,buildDailyAttendanceRows:rows=>rows.length?[{clockIn:rows.find(x=>x.status==='IN'),clockOut:rows.find(x=>x.status==='OUT')}]:[]};
 vm.runInNewContext(source,c);return {c,api:publicRoot.P79ShiftReminder,timers,intervals,nodes,base,calls:()=>calls,advance:ms=>{now+=ms;c.p79MobileOfficial.verifiedAt=now},get now(){return now}};
}
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const a=fixture();a.c.p79MobileOfficial.rows=[{id:'in',empId:'E1',status:'IN',ts:a.base.periods[0].start}];a.timers[0].f();await flush();
 assert.equal(a.api.getStatus().code,'missing');assert(a.nodes.has('p79ShiftReminderDialog'));assert.equal(a.calls(),1);
 // The next verified official snapshot clears a resolved gap without a second plan request.
 a.advance(1000);a.c.p79MobileOfficial.rows.push({id:'out',empId:'E1',status:'OUT',ts:a.base.periods[0].end});a.intervals.find(x=>x.ms===1000).f();await flush();
 assert.equal(a.api.getStatus().code,'ready');assert(!a.nodes.has('p79ShiftReminderDialog'));assert.equal(a.calls(),1);
 const b=fixture({fail:true});b.timers[0].f();await flush();assert.equal(b.api.getStatus().code,'plan-error');assert.match(b.nodes.get('p79ShiftReminderStatus').textContent,/雲端.*核對未完成/);assert(!b.nodes.has('p79ShiftReminderDialog'));
 const d=fixture({enabled:false});d.timers[0].f();await flush();assert.equal(d.api.getStatus().code,'disabled');assert(!d.nodes.has('p79ShiftReminderDialog'));
 const e=fixture();e.c.p79MobileOfficial.verifiedAt=0;e.timers[0].f();await flush();assert.equal(e.api.getStatus().code,'attendance');assert.equal(e.calls(),0);
 console.log('PASS runtime: missing warning, resolved on fresh snapshot with no new plan request, explicit failure/offline-ready/disabled state, no false alert');
})().catch(e=>{console.error(e);process.exitCode=1});
