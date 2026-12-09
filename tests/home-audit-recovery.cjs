'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
async function run(source,html,assert){
 const a=source.indexOf('function homeAuditTransient('),b=source.indexOf('async function load(',a);
 const api=new Function(source.slice(a,b)+';return {homeAuditTransient,retryHomeAuditRead,observeHomeAuditCompletion}')();
 let attempts=0,valid=true,waits=0;
 const wait=async()=>{waits++};
 const value=await api.retryHomeAuditRead(async()=>{if(++attempts===1)throw Error('雲端目前正在更新資料，請稍後自動重試');return 'verified';},()=>valid,wait);
 assert.equal(value,'verified');assert.equal(attempts,2);assert.equal(waits,1);
 attempts=0;try{await api.retryHomeAuditRead(async()=>{attempts++;throw Error('權限不足');},()=>valid,wait);}catch(e){assert.equal(e.message,'權限不足')}assert.equal(attempts,1);
 attempts=0;try{await api.retryHomeAuditRead(async()=>{attempts++;throw Error('雲端忙碌');},()=>valid,wait);}catch(e){assert.equal(e.message,'雲端忙碌')}assert.equal(attempts,2);
 const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};
 const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
 const fixture=()=>{const final=deferred(),first=deferred(),events=[];api.observeHomeAuditCompletion(final.promise,first.promise,()=>valid,r=>events.push(r),()=>events.push('checking'),()=>events.push('error'));return {final,first,events}};
 let f=fixture();f.first.resolve(null);await flush();assert.equal(f.events.join(','),'checking');f.final.resolve('official');await flush();assert.equal(f.events.join(','),'checking,official');
 f=fixture();f.final.resolve('official');await flush();f.first.resolve(null);await flush();assert.equal(f.events.join(','),'official');
 f=fixture();f.first.resolve('official');f.final.resolve('official');await flush();assert.equal(f.events.join(','),'official');
 f=fixture();f.first.resolve(null);await flush();valid=false;f.final.resolve('other account');await flush();assert.equal(f.events.join(','),'checking');valid=true;
 assert(source.includes("preview:provisional"));assert(source.includes("preview:!leave"));assert(source.includes("核准請假資料未完成核對"));
 assert(html.includes('auditRecovery=20261209-v1'));
 return 8;
}
if(require.main===module)run(fs.readFileSync('assets/port79-monthly-dashboard.js','utf8'),fs.readFileSync('index.html','utf8'),assert).then(n=>console.log('PASS '+n+' home audit recovery scenarios')).catch(e=>{console.error(e);process.exitCode=1});
module.exports=run;
