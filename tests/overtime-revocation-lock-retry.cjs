'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const page=fs.readFileSync('work-hours/index.html','utf8');const start=page.indexOf('  const rpc=async(action,payload=null)=>',page.indexOf('window.p79OvertimeStatusContext=')),end=page.indexOf('\n  let acquired=false;try{',start);assert(start>=0&&end>start);const rpc=page.slice(start,end),check=(v,m)=>assert.ok(v,m);
(async()=>{
const build=new Function('env','with(env){'+rpc+';return rpc;}');
const busy={ok:false,retryable:true,rejectedBeforeWrite:true,retryAfterMs:1500,error:'busy'},ok={ok:true,revocationVerified:true};
async function checkCase(responses,expected,success,action='deleteOvertimeAssignment'){
 let calls=[],delays=[],progress=[],receipt;
 const env={token:'token',clientId:'client',month:'2026-11',row:{onRevocationProgress:s=>progress.push(s)},currentPort79SsoToken:()=> 'token',p79CanDeleteOvertime:()=>true,getActiveGasUrl:()=> 'https://example.invalid/api',URL:class{constructor(s){this.s=s}toString(){return this.s}},AbortController:class{abort(){}},
 setTimeout:(fn,ms)=>{if(ms!==60000){delays.push(ms);fn()}return 1},clearTimeout(){},
 P79OvertimeStatus:{fetch:async(url,opts)=>{calls.push(opts.body||url);const r=responses[calls.length-1];if(r instanceof Error)throw r;return {ok:r.http!==false,json:async()=>r}}}};
 try{receipt=await build(env)(action,{expectedReportId:'R',expectedRevision:'rev'});}catch(e){}
 check(calls.length===expected,'attempt count '+calls.length);
 check(Boolean(receipt)===success,'result');
 check(calls.every(c=>c===calls[0]),'same exact request identity and revision');
 check(delays.length===expected-1,'bounded waits');
 check(progress.length===expected-1,'visible retry progress');
}
await checkCase([busy,ok],2,true);
await checkCase([busy,busy,busy,busy],4,false);
await checkCase([new Error('timeout')],1,false);
await checkCase([{ok:false,retryable:true}],1,false);
await checkCase([{ok:false,retryable:true,rejectedBeforeWrite:true,queued:true}],1,false);
await checkCase([{...busy,http:false}],1,false);
await checkCase([busy,ok],2,true,'scheduleAcquireEditLock');

console.log('PASS revocation explicit pre-write lock retries');
})().catch(e=>{console.error(e);process.exitCode=1});
