const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../work-hours/index.html'),'utf8');
const begin=html.indexOf('  const batchRosterRefused='),end=html.indexOf('  if(!response.ok||result.ok!==true',begin);
assert(begin>0&&end>begin);
const block=html.slice(begin,end);
async function exercise(result,{retry=0,auth=true,ok=true,batchReview=true}={}){
 const delays=[],calls=[],draft={id:'ORIGINAL-ID',batchReview,onProgress:()=>{}};
 const c={draft,result,response:{ok},lockRetry:retry,token:'T',url:'U',currentPort79SsoToken:()=>auth?'T':'OTHER',getActiveGasUrl:()=> 'U',p79CanReportOvertime:()=>true,p79AssertDirectReportActive:()=>{},setTimeout:(fn,ms)=>{delays.push(ms);fn();},p79SaveWorkOvertimeDraft:(...args)=>{calls.push(args);return 'retried';}};
 vm.createContext(c);
 let error;try{await vm.runInContext('(async()=>{'+block+'})()',c);}catch(e){error=e.message;}
 return {delays,calls,error,draft};
}
(async()=>{
 const roster={ok:false,error:'班表正在編輯，請待儲存完成後再申報'},busy={ok:false,retryable:true,error:'雲端目前正在處理其他資料',retryAfterMs:8000};
 for(const response of [roster,busy]){
  const x=await exercise(response);assert.equal(x.calls.length,1);assert.equal(x.calls[0][0].id,'ORIGINAL-ID');assert.equal(x.calls[0][1],null);assert.equal(x.calls[0][2],1);assert(x.delays[0]>=3000);
  const stop=await exercise(response,{retry:4});assert.equal(stop.calls.length,0);assert.match(stop.error,/保留/);
  const auth=await exercise(response,{auth:false});assert.equal(auth.calls.length,0);assert.match(auth.error,/登入/);
 }
 assert.equal((await exercise(busy)).delays[0],8000);
 for(const result of [{ok:true},{ok:false,error:'寫入結果尚未確認'},{...roster,queued:true},{...busy,localOnly:true}])assert.equal((await exercise(result)).calls.length,0);
 assert.equal((await exercise(roster,{ok:false})).calls.length,0);
 const main=html.slice(html.indexOf('async function p79ReportAllFilteredOvertime('),html.indexOf('function p79ReportWorkOvertimeRow('));
 assert.match(main,/if\(done>0&&currentPort79SsoToken\(\)===token[\s\S]*?source\.value='pending';overtimeCurrentPage=1;/);
 const start=html.indexOf('        function p79WorkOvertimeIsUnconfirmedPlan('),finish=html.indexOf('        function p79WorkOvertimeScopedPunches(',start);
 const c={};vm.createContext(c);vm.runInContext(html.slice(start,finish),c);
 const pending={reportVerified:true,overtimeReport:{planned:true}},filed={reportVerified:true,overtimeReport:{planned:false}};
 assert(c.p79OvertimeSourceMatches(pending,'pending'));assert(!c.p79OvertimeSourceMatches(filed,'pending'));assert(c.p79OvertimeSourceMatches(filed,'arranged'));assert(c.p79OvertimeSourceMatches(filed,'ALL'));
 console.log('PASS: explicit lock refusals, bounded retry, stable ID, authorization, uncertain-write exclusion, verified-only pending filter and history.');
})().catch(e=>{console.error(e);process.exitCode=1;});
