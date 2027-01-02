const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../work-hours/index.html'),'utf8');
const begin=html.indexOf('  const batchRefusal=draft.batchReview===true?'),end=html.indexOf('  if(!response.ok||result.ok!==true',begin);
assert(begin>0&&end>begin);
const block=html.slice(begin,end);
async function exercise(result,{retry=0,auth=true,ok=true,batchReview=true}={}){
 const delays=[],calls=[],draft={id:'ORIGINAL-ID',batchReview,onProgress:()=>{}};
 const c={draft,result,response:{ok},lockRetry:retry,token:'T',url:'U',currentPort79SsoToken:()=>auth?'T':'OTHER',getActiveGasUrl:()=> 'U',p79CanReportOvertime:()=>true,p79AssertDirectReportActive:()=>{},setTimeout:(fn,ms)=>{delays.push(ms);fn();},p79SaveWorkOvertimeDraft:(...args)=>{calls.push(args);return 'retried';}};
 vm.createContext(c);
 const helpers=html.slice(html.indexOf('        function p79BatchPrewriteRefusal('),html.indexOf('        async function p79BatchConfirmPlannedOvertime('));vm.runInContext(helpers,c);
 let error,kind;try{await vm.runInContext('(async()=>{'+block+'})()',c);}catch(e){error=e.message;kind=e.p79BatchPrewriteRefusal;}
 return {delays,calls,error,kind,draft,c};
}
(async()=>{
 const roster={ok:false,error:'班表正在編輯，請待儲存完成後再申報'},busy={ok:false,retryable:true,error:'雲端目前正在處理其他資料',retryAfterMs:8000};
 for(const response of [roster,busy]){
  const x=await exercise(response);assert.equal(x.calls.length,0,'batch refusal is delegated to coordinated pass');assert.equal(x.kind,'lock');assert.equal(x.draft.id,'ORIGINAL-ID');
  const attempts=[],waits=[];
  const result=await x.c.p79RunPlannedBatchPass([x.draft],async(item,round)=>{attempts.push([item.id,round]);if(!round)throw x.c.p79BatchPrewriteError(response.error,'lock',response.retryAfterMs);},()=>true,async list=>waits.push(list.length));
  assert.equal(result.confirmed.length,1);assert.deepEqual(attempts,[['ORIGINAL-ID',0],['ORIGINAL-ID',1]]);assert.deepEqual(waits,[1]);
  const stopped=await x.c.p79RunPlannedBatchPass([x.draft],async()=>{throw x.c.p79BatchPrewriteError(response.error,'lock')},()=>true,async()=>{});
  assert.equal(stopped.confirmed.length,0);assert.equal(stopped.failed.size,1);
  const auth=await x.c.p79RunPlannedBatchPass([x.draft],async()=>{throw Error('登入已變更')},()=>true,async()=>{throw Error('must not retry auth');});assert.equal(auth.failed.size,1);
 }
 assert.equal((await exercise(busy,{batchReview:false})).delays[0],750);
 assert.match((await exercise(busy,{batchReview:false,retry:2})).error,/保留/);
 assert.match((await exercise(busy,{batchReview:false,auth:false})).error,/登入/);
 for(const result of [{ok:true},{ok:false,error:'寫入結果尚未確認'},{...roster,queued:true},{...busy,localOnly:true}])assert.equal((await exercise(result)).calls.length,0);
 assert.equal((await exercise(roster,{ok:false})).calls.length,0);
 const main=html.slice(html.indexOf('async function p79ReportAllFilteredOvertime('),html.indexOf('function p79ReportWorkOvertimeRow('));
 assert.match(main,/if\(done>0&&currentPort79SsoToken\(\)===token[\s\S]*?source\.value='pending';overtimeCurrentPage=1;/);
 const start=html.indexOf('        function p79WorkOvertimeIsUnconfirmedPlan('),finish=html.indexOf('        function p79WorkOvertimeScopedPunches(',start);
 const c={};vm.createContext(c);vm.runInContext(html.slice(start,finish),c);
 const pending={reportVerified:true,overtimeReport:{planned:true}},filed={reportVerified:true,overtimeReport:{planned:false}};
 assert(c.p79OvertimeSourceMatches(pending,'pending','check'));assert(!c.p79OvertimeSourceMatches(filed,'pending','arranged'));assert(c.p79OvertimeSourceMatches(filed,'arranged','arranged'));assert(c.p79OvertimeSourceMatches(filed,'ALL'));assert(c.p79OvertimeSourceMatches({},'pending','ready'));assert(c.p79OvertimeSourceMatches({},'check','review'));
 console.log('PASS: explicit lock refusals, bounded retry, stable ID, authorization, uncertain-write exclusion, verified-only pending filter and history.');
})().catch(e=>{console.error(e);process.exitCode=1;});
