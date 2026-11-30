'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const ui=fs.readFileSync('assets/port79-overtime-status.js','utf8'),page=fs.readFileSync('work-hours/index.html','utf8');const source=ui.slice(ui.indexOf('async function retryRevocationPreflight'),ui.indexOf('function selectableQuotaRow'));const check=(v,m)=>assert.ok(v,m);
assert(page.includes('error.revocationPreflightRevisionConflict=true'));assert(ui.includes('notifySource=loaded;'));assert(ui.includes('syncRepairRoster?.(q(\'#osMonth\').value,notifySource)'));assert(ui.includes('if(receipt===null)'));
(async()=>{
const retry=new Function(source+';return retryRevocationPreflight')();
const conflict=()=>Object.assign(Error('revision'),{revocationPreflightRevisionConflict:true});
async function scenario(seq,expected,reads,ok){let calls=0,reloads=0,notices=0,result,error;try{result=await retry(async()=>{const x=seq[calls++];if(x instanceof Error)throw x;return x;},async()=>{reloads++},()=>{notices++});}catch(e){error=e;}check(calls===expected,'call count');check(reloads===reads&&notices===reads,'refresh count');check(!error===ok,'success state');}
await scenario([conflict(),{ok:true}],2,1,true);
await scenario([conflict(),conflict(),{ok:true}],3,2,true);
await scenario([conflict(),conflict(),conflict()],3,2,false);
await scenario([Error('unknown write result')],1,0,false);
await scenario([conflict(),Error('report changed')],2,1,false);
await scenario([conflict(),null],2,1,true);

console.log('PASS revision recovery and deferred batch notification');
})().catch(e=>{console.error(e);process.exitCode=1});
