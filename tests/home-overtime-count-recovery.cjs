'use strict';
const fs=require('node:fs'),vm=require('node:vm'),a=require('node:assert/strict');
const home=fs.readFileSync('assets/port79-monthly-dashboard.js','utf8'),work=fs.readFileSync('work-hours/index.html','utf8'),cache=fs.readFileSync('assets/port79-workhours-cache.js','utf8');
function fixture(){
 let now=0,seq=0,actor='A',token='T',month='2026-12',role='superadmin',allowed=true,frames=[],statuses=[],timers=new Map();
 const root={sessionStorage:{getItem:k=>k==='port79_gas_url'?'https://script.google.com/macros/s/FIXTURE/exec':token},location:{origin:'https://fixture.invalid'},
  document:{visibilityState:'visible',body:{appendChild(f){frames.push(f)}},createElement:()=>({style:{},contentWindow:{},setAttribute(){},remove(){this.removed=true}})},
  setTimeout(fn,ms){timers.set(++seq,{fn,at:now+ms});return seq;},clearTimeout(id){timers.delete(id);}};
 const ctx={root,$:()=>null,session:()=>({empId:actor,role,systemPermissions:{workhours:'manage'},dataScope:{unit:actor}}),homeOvertimeToken:()=>token,month:()=>month,homeOvertimeAllowed:()=>allowed,loading:false,Date:{now:()=>now},setHomeOvertimeReportCount:(state,data)=>statuses.push({state,...data})};
 vm.createContext(ctx);vm.runInContext(home.slice(home.indexOf('let homeCountFrame=null'),home.indexOf('function openHomeOvertime()')),ctx);
 const tick=ms=>{const end=now+ms;while(true){const next=[...timers].sort((x,y)=>x[1].at-y[1].at)[0];if(!next||next[1].at>end)break;now=next[1].at;timers.delete(next[0]);next[1].fn();}now=end;};
 const send=(state,extra={},frame=frames.at(-1),origin=root.location.origin)=>{const ended=ctx.receiveHomeOvertimeCount({origin,source:frame.contentWindow,data:{type:'p79-home-overtime-count',month,state,...extra}},frame);if(ended&&!frame.removed)ctx.stopHomeOvertimeCount();return ended;};
 return {ctx,root,frames,statuses,tick,send,timers,change:(id,t,m)=>{actor=id;token=t;month=m;},deny:()=>{allowed=false;}};
}
(async()=>{
 let t=fixture();t.ctx.startHomeOvertimeCount(true);a.equal(t.frames.length,1);
 // The exact failure reported by the user: timed out iframe, same account/month.
 t.tick(180000);a.equal(t.frames[0].removed,true);a.equal(t.statuses.at(-1).state,'updating');
 for(let i=0;i<100;i++)t.ctx.startHomeOvertimeCount();a.equal(t.frames.length,1);
 t.tick(5000);a.equal(t.frames.length,2);t.send('error',{stage:'attendance',retryable:true});t.tick(15000);a.equal(t.frames.length,3);
 t.send('ready',{eligibleCount:6});a.equal(t.statuses.at(-1).eligibleCount,6);a.equal(t.timers.size,0);
 t.ctx.startHomeOvertimeCount(true);t.send('error',{stage:'roster',retryable:true});a.equal(t.statuses.at(-1).previousCount,6);
 const old=t.frames.at(-1);t.change('B','T2','2026-12');t.ctx.startHomeOvertimeCount(false);t.tick(2500);
 a.equal(t.statuses.at(-1).previousCount,undefined,'old count cannot follow another account/scope');a.equal(old.removed,true);
 a.equal(t.send('ready',{eligibleCount:99},t.frames.at(-1),'https://evil.invalid'),false);
 t.send('error',{stage:'auth',retryable:false});t.tick(600000);a.equal(t.frames.length,5,'auth failures stop retries');
 t=fixture();t.ctx.startHomeOvertimeCount(true);t.send('error',{stage:'network'});t.tick(5000);t.send('error',{stage:'network'});t.tick(15000);t.send('error',{stage:'network'});
 t.tick(600000);a.equal(t.frames.length,3,'bounded automatic retries, no perpetual loop');
 t.ctx.startHomeOvertimeCount();t.tick(2500);a.equal(t.frames.length,4,'same identity may recover after backoff');
 t.deny();t.ctx.startHomeOvertimeCount();a.equal(t.frames.at(-1).removed,true);a.equal(t.statuses.at(-1).state,'denied');
 // Individual GET retry: only the failed source is submitted again, no write.
 const calls=[],scope={URL,Date,AbortController,Error,Object,String,assert(){},setTimeout:(fn,ms)=>ms===2000?(queueMicrotask(fn),0):setTimeout(fn,ms),clearTimeout,g:{P79HomeOvertimeCountOnly:true,fetch:async(url,opts)=>{calls.push({url,opts});return calls.length===1?{ok:false,status:503}:{ok:true,json:async()=>({ok:true,records:[]})};}}};
 vm.createContext(scope);vm.runInContext(cache.slice(cache.indexOf('async function request('),cache.indexOf('// Keep the raw API revision')),scope);
 const s={url:'https://script.google.com/macros/s/FIXTURE/exec',token:'T'};
 await scope.request(s,'getAttendanceMonthRaw','2026-12');a.equal(calls.length,2);a(calls.every(c=>new URL(c.url).searchParams.get('action')==='getAttendanceMonthRaw'&&!c.opts.method));
 calls.length=0;scope.g.fetch=async()=>{calls.push({});return {ok:false,status:403};};await a.rejects(scope.request(s,'getAttendanceMonthRaw','2026-12'),e=>e.code==='P79_PERMISSION');a.equal(calls.length,1);
 a(work.includes('if(window.P79HomeOvertimeCountOnly){\n                const requested='));
 a(work.includes('window.P79HomeOvertimeCountOnly||!window.P79OtGroup'));
 a(work.includes('stage=\'quota\';retryable=true;'));
 a(cache.includes('if(!g.P79HomeOvertimeCountOnly)void Promise.resolve'));
 console.log('PASS same-month timeout recovery, bounded retries, last verified scoped count, permission rejection, read-only source retry and count-only fast rendering');
})().catch(e=>{console.error(e);process.exitCode=1;});
