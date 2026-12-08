'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const src=fs.readFileSync('assets/port79-data-cache.js','utf8');
const a=src.indexOf('function backgroundDownloadContextFailure('),b=src.indexOf('async function downloadAllWithAutoResume(',a);
const ctx={};vm.createContext(ctx);vm.runInContext(src.slice(a,b),ctx);
test('typed schedule transport errors are resumed even if message differs',()=>{assert(ctx.backgroundDownloadRetryable({ok:false,code:'P79_TRANSPORT',error:'雲端增量同步連線未完成，已保留原有快取'}));assert(ctx.backgroundDownloadRetryable({ok:false,code:'P79_CLOUD',retryable:true,error:'服務暫不可用'}));});
test('permission and nonretryable HTTP errors are never resumed',()=>{for(const row of [{code:'P79_AUTH',retryable:true},{code:'P79_PERMISSION',retryable:true},{code:'P79_TRANSPORT',retryable:false,error:'HTTP 403'},{retryable:true,error:'沒有查看權限'}])assert(!ctx.backgroundDownloadRetryable({ok:false,...row}));});
const work=fs.readFileSync('assets/port79-workhours-cache.js','utf8');
const wa=work.indexOf('async function request('),wb=work.indexOf('// Keep the raw API revision',wa);
function fixture(response){const c={URL,Date,AbortController,setTimeout,clearTimeout,Error,Object,String,assert(){},g:{fetch:async()=>response}};vm.createContext(c);vm.runInContext(work.slice(wa,wb),c);return ()=>c.request({url:'https://script.google.com/macros/s/TEST/exec',token:'T'},'getOvertimeReportCacheMeta','2026-12');}
test('workhours preserves server retryable status and identifies source/month',async()=>{await assert.rejects(fixture({ok:true,json:async()=>({ok:false,retryable:true,error:'暫不可用'})}),e=>e.retryable===true&&e.code==='P79_CLOUD'&&e.message.includes('2026-12'));});
test('workhours HTTP 503 retries, HTTP 403 does not',async()=>{await assert.rejects(fixture({ok:false,status:503}),e=>e.retryable===true&&e.code==='P79_TRANSPORT');await assert.rejects(fixture({ok:false,status:403}),e=>e.retryable===false&&e.code==='P79_PERMISSION');});
