const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync('leave/index.html','utf8');
const helpers=source.slice(source.indexOf('function p79LeaveIsTransientReadFailure('),source.indexOf('// Share only active, equivalent reads'));
const auth=source.match(/function p79LeaveAuthError\(message\)\{[^\n]+\}/)[0];
const scripts=[...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
for(const [,code] of scripts)if(code.trim())new Function(code);
function fixture(responses){
 let calls=0,clock=0,current=true;const delays=[],retry=[];
 const api=new Function('jsonFetch','GAS_URL','Date','setTimeout',auth+'\n'+helpers+'\nreturn p79ReadOfficialLeaveWithRetry;')(
  async(url,opt)=>{assert.match(url,/action=getLeaveData/);assert.equal(opt.method,undefined);const x=responses[calls++];if(x instanceof Error)throw x;return x;},
  'https://example.invalid/gas',{now:()=>clock},(fn,delay)=>{clock+=delay;delays.push(delay);fn();});
 return {run:(onRetry)=>api('test',{fresh:true,deadlineMs:60000,isCurrent:()=>current,onRetry:n=>{retry.push(n);onRetry?.(n);}}),calls:()=>calls,delays,retry,close:()=>{current=false;}};
}
const busy={ok:false,error:'雲端目前正在更新資料，請稍後自動重試',retryAfterMs:2300};
const success={ok:true,leaveRecords:[],leaveCoverAssignments:[]};
(async()=>{
 let f=fixture([busy,busy,success]);assert.deepEqual(await f.run(),success);assert.equal(f.calls(),3);assert.deepEqual(f.retry,[1,2]);assert.deepEqual(f.delays,[2300,3000],'respect server retry-after and increasing V206 backoff without extra requests');
 f=fixture([busy,busy,busy]);await assert.rejects(f.run(),/暫時未完成/);assert.equal(f.calls(),3);
 f=fixture([{ok:false,error:'登入已失效，請重新登入',retryable:true},success]);assert.equal((await f.run()).ok,false);assert.equal(f.calls(),1);
 f=fixture([{ok:false,error:'沒有操作權限'},success]);assert.equal((await f.run()).ok,false);assert.equal(f.calls(),1);
 f=fixture([busy,success]);await assert.rejects(f.run(()=>f.close()),/明細已關閉/);assert.equal(f.calls(),1);
 f=fixture([new Error('Failed to fetch'),success]);assert.deepEqual(await f.run(),success);
 const detail=source.slice(source.indexOf('async function p79ReportSavedLeaveCover('),source.indexOf('async function p79BuildLeaveCoverWorkdayEntries('));
 assert.match(detail,/const fresh=await p79ReadOfficialLeaveWithRetry\(token/);
 assert.match(detail,/const current=await p79ReadOfficialLeaveWithRetry\(token/);
 assert.match(detail,/isCurrent:\(\)=>active\(\)&&leaveRequestToken\(\)===token&&leaveAccess==='manage'/);
 assert.match(detail,/!Array\.isArray\(fresh\.leaveRecords\)\|\|!Array\.isArray\(fresh\.leaveCoverAssignments\)/);
 console.log('PASS leave cover detail: cloud busy retry, retry-after, exhaustion, auth/permission, close cancellation, transport and authoritative reads');
})().catch(e=>{console.error(e);process.exitCode=1;});
