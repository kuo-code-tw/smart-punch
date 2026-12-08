'use strict';
const fs=require('fs'),assert=require('node:assert/strict'),{test}=require('node:test');
const html=fs.readFileSync('work-hours/index.html','utf8');
const start=html.indexOf('function p79BatchPrewriteRefusal('),end=html.indexOf('async function p79BatchConfirmPlannedOvertime()',start);
const api=new Function(html.slice(start,end)+'return {p79BatchPrewriteRefusal,p79BatchPrewriteError,p79RunPlannedBatchPass};')();
test('only exact explicit prewrite refusal can be retried',()=>{
 assert.equal(api.p79BatchPrewriteRefusal({ok:true},{ok:false,error:'班表或請假資料已更新，請重新讀取再申報'}),'revision');
 assert.equal(api.p79BatchPrewriteRefusal({ok:true},{ok:false,retryable:true,error:'雲端目前正在處理其他資料'}),'lock');
 assert.equal(api.p79BatchPrewriteRefusal({ok:true},{ok:false,queued:true,error:'班表或請假資料已更新，請重新讀取再申報'}),'');
 assert.equal(api.p79BatchPrewriteRefusal({ok:true},{ok:false,error:'加班寫入結果尚未確認'}),'');
});
test('mixed failures retry only explicitly refused reports and never successful or uncertain writes',async()=>{
 const calls=[];const result=await api.p79RunPlannedBatchPass(['ok','lock','revision','unknown'],async(item,round)=>{
 calls.push([item,round]);if(item==='unknown')throw Error('uncertain');if(item!=='ok'&&round===0)throw api.p79BatchPrewriteError('refused',item);
 },()=>true,async()=>{});
 assert.deepEqual(result.confirmed,['ok','lock','revision']);assert.equal(result.failed.size,1);assert.deepEqual(calls,[['ok',0],['lock',0],['revision',0],['unknown',0],['lock',1],['revision',1]]);
});
test('scope changed during wait stops any further attempt',async()=>{
 let active=true,calls=0;await api.p79RunPlannedBatchPass(['lock'],async()=>{calls++;throw api.p79BatchPrewriteError('lock','lock')},()=>active,async()=>{active=false});assert.equal(calls,1);
});
test('report progress is confirmed success, not attempted count',()=>{
 const source=fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8'),a=source.indexOf('function showPreplanProgress('),b=source.indexOf('\nasync function open(',a);
 const nodes=new Map(),node=()=>({textContent:'',style:{},setAttribute(){},focus(){}}),dialog={...node(),dataset:{},querySelector:k=>{if(!nodes.has(k))nodes.set(k,node());return nodes.get(k)},addEventListener(){},showModal(){}};
 const ui=new Function('document',source.slice(a,b)+'return showPreplanProgress;')({createElement:()=>dialog})({appendChild(){}},5,'report');
 ui.update('處理',3,5);ui.finish(3,'2 failed');assert.equal(nodes.get('[data-percent]').textContent,'60%');assert.equal(nodes.get('[data-count]').textContent,'雲端已確認 3／5 筆');
});
