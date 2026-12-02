'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('aqc-efficiency/index.html','utf8');
function fn(name){let i=html.indexOf('function '+name+'(');assert.ok(i>=0);if(html.slice(i-6,i)==='async ')i-=6;return html.slice(i,html.indexOf('\n}',i)+2);}
async function main(){
 let pending=[{id:'Q'}],calls=0,readFinished=false;
 const lane=Promise.resolve().then(()=>{readFinished=true});
 const drain=Function('readQueue','cloudStatus','p79EfficiencyCloudReadPromise','flushQueue','setTimeout','console',fn('p79HomeDrainVesselQueue')+';return p79HomeDrainVesselQueue')(()=>pending,()=>{},lane,async()=>{assert.ok(readFinished);calls++;if(calls===2){pending=[];return {ok:true}}return {ok:false,error:'busy'}},f=>f(),console);
 assert.equal((await drain()).ok,true);assert.equal(calls,2);
 pending=[{id:'Q'}];calls=0;
 const blocked=Function('readQueue','cloudStatus','p79EfficiencyCloudReadPromise','flushQueue','setTimeout','console',fn('p79HomeDrainVesselQueue')+';return p79HomeDrainVesselQueue')(()=>pending,()=>{},null,async()=>{calls++;return {ok:false,error:'上次寫入尚未確認'}},f=>f(),console);
 const result=await blocked();assert.equal(result.ok,false);assert.equal(result.error,'上次寫入尚未確認');assert.equal(calls,4);assert.equal(pending.length,1);
 const transport=Function('getGasUrl','gcToken','AbortController','fetch','setTimeout','clearTimeout','GC_WRITE_TIMEOUT_MS',fn('apiPost')+';return apiPost');
 for(const body of ['<html>gateway error</html>','{}']){
   const post=transport(()=> 'https://test.invalid','test',class{constructor(){this.signal={}}abort(){}},async()=>({ok:true,text:async()=>body}),()=>1,()=>{},90000);
   let caught;try{await post('gcSyncAll',{})}catch(e){caught=e}
   assert.equal(caught?.writeOutcomeUnknown,true,'malformed response is not proof of failure');
 }
 assert.ok(html.includes("readSnapshot||await p79ReadFullVesselData('gcGetData',{})"));
 assert.ok(html.includes('e?.writeOutcomeUnknown===true||/逾時'));
 assert.ok(html.includes("cloudIssue='資料已保留於本機；'+drained.error"));
 console.log('PASS: joins existing read, reports real pending cause, retains queue, guards ambiguous responses and uses full readback.');
}
module.exports=main().catch(e=>{console.error(e);if(typeof process!=='undefined')process.exitCode=1;throw e;});
