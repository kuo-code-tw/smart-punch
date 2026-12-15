'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/port79-overtime-group.js','utf8');
async function scenario(mode){
 const items=[1,2,3].map(i=>({empId:'E'+i,date:'2026-12-15',kind:'new'}));
 const window={P79Overtime:{loadRules:async()=>({})}},calls=[],writes=[];
 let valid=true,gets=0,posts=0;
 const fetch=async(url,opt)=>{
  if(opt.method==='POST'){posts++;if(mode==='uncertain')throw Error('ambiguous');return {ok:true,json:async()=>({ok:true,results:items.map(i=>({ok:true,id:i.empId}))})};}
  gets++;
  if(mode==='offline')throw Error('network');
  if(mode==='guard'){valid=false;throw Error('network');}
  const data=mode==='retryable'?{ok:false,retryable:true}:mode==='short'?{ok:true,contexts:[{}]}:mode==='legacy'?{ok:true,schedules:[]}:mode==='denied'?{ok:false,error:'denied'}:{ok:true,contexts:items.map(i=>({ok:true,empId:i.empId,date:i.date,revision:1}))};
  return {ok:true,json:async()=>data};
 };
 vm.runInNewContext(source,{window,fetch,AbortController,URLSearchParams,performance:{now:()=>0},console:{info(){}},setTimeout:(fn,ms)=>{if(ms<1000)fn();return 1},clearTimeout:()=>{}});
 let error='';
 try{await window.P79OtGroup.run(items,async(i,ch)=>{calls.push([i.empId,!!ch]);if(ch)await ch.post({id:i.empId,empId:i.empId,date:i.date});writes.push(i.empId)},()=>valid,'https://fixture.invalid','token')}catch(e){error=e.message}
 if(['offline','retryable','short','legacy'].includes(mode)){
  assert.equal(calls.length,3,mode);assert(calls.every(c=>!c[1]));assert.equal(posts,0);assert.equal(writes.length,3);assert.equal(error,'');
 }else if(['denied','guard'].includes(mode)){
  assert.equal(calls.length,0);assert.equal(posts,0);assert(error);
 }else if(mode==='normal'){
  assert.equal(posts,1);assert.equal(writes.length,3);assert.equal(error,'');
 }else{
  assert.equal(posts,1);assert.equal(calls.length,3);assert(calls.every(c=>c[1]));assert(error);
 }
 console.log('PASS '+mode+' GET='+gets+' POST='+posts);
}
(async()=>{for(const mode of ['offline','retryable','short','legacy','denied','guard','normal','uncertain'])await scenario(mode)})().catch(e=>{console.error(e);process.exitCode=1});
