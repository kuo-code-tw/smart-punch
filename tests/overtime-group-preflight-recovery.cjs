'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/port79-overtime-group.js','utf8');
const html=fs.readFileSync('work-hours/index.html','utf8');
const begin=html.indexOf('function p79BatchPrewriteRefusal('),end=html.indexOf('function p79BatchPrewriteError(',begin);
const prewriteRefusal=new Function(html.slice(begin,end)+'return p79BatchPrewriteRefusal;')();
async function scenario(mode){
 const items=Array.from({length:8},(_,i)=>({empId:'E'+i,date:'2026-12-15',kind:'new'}));
 const window={P79Overtime:{loadRules:async()=>({})}},calls=[],writes=[];
 let valid=true,gets=0,posts=0;
 const fetch=async(url,opt)=>{
  if(opt.method==='POST'){posts++;if(mode==='uncertain')throw Error('ambiguous');if(mode==='revision')return {ok:true,json:async()=>({ok:false,error:'班表或請假資料已更新，請重新讀取再申報'})};return {ok:true,json:async()=>({ok:true,results:items.map(i=>({ok:true,id:i.empId}))})};}
  gets++;
  if(mode==='offline')throw Error('network');
  if(mode==='guard'){valid=false;throw Error('network');}
  const data=mode==='retryable'?{ok:false,retryable:true}:mode==='short'?{ok:true,contexts:[{}]}:mode==='legacy'?{ok:true,schedules:[]}:mode==='denied'?{ok:false,error:'denied'}:{ok:true,contexts:items.map(i=>({ok:true,empId:i.empId,date:i.date,revision:1}))};
  return {ok:true,json:async()=>data};
 };
 vm.runInNewContext(source,{window,fetch,AbortController,URLSearchParams,performance:{now:()=>0},console:{info(){}},setTimeout:(fn,ms)=>{if(ms<1000)fn();return 1},clearTimeout:()=>{}});
 let error='';
 try{await window.P79OtGroup.run(items,async(i,ch)=>{calls.push([i.empId,!!ch]);if(ch){let reply;try{reply=await ch.post({id:i.empId,empId:i.empId,date:i.date});}
  catch(e){if(mode==='uncertain'){assert.equal(ch.readback?.empId,i.empId);assert.equal(ch.readback?.date,i.date);}throw e;}if(prewriteRefusal({ok:true},reply)){writes.push(prewriteRefusal({ok:true},reply));return;}}writes.push(i.empId)},()=>valid,'https://fixture.invalid','token',undefined,prewriteRefusal)}catch(e){error=e.message}
 if(['offline','retryable','short','legacy'].includes(mode)){
  assert.equal(calls.length,items.length,mode);assert(calls.every(c=>!c[1]));assert.equal(posts,0);assert.equal(writes.length,items.length);assert.equal(error,'');
 }else if(['denied','guard'].includes(mode)){
  assert.equal(calls.length,0);assert.equal(posts,0);assert(error);
 }else if(mode==='revision'){
  assert.equal(posts,1);assert.equal(gets,1);assert.deepEqual(writes,items.map(()=> 'revision'));assert.equal(error,'');
 }else if(mode==='normal'){
  assert.equal(posts,1);assert.equal(writes.length,items.length);assert.equal(error,'');
 }else{
  assert.equal(posts,1);assert.equal(calls.length,items.length);assert(calls.every(c=>c[1]));assert(error);
 }
 console.log('PASS '+mode+' GET='+gets+' POST='+posts);
}
(async()=>{for(const mode of ['offline','retryable','short','legacy','denied','guard','normal','revision','uncertain'])await scenario(mode)})().catch(e=>{console.error(e);process.exitCode=1});
