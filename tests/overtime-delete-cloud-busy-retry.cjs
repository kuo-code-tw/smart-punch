'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('work-hours/index.html','utf8');
const start=html.indexOf('        function p79AcceptConfirmedDeleteRoster(month,fresh,token){'),end=html.indexOf('\nasync function p79ComparisonOutput(',start);assert(start>=0&&end>start);
async function run(fn,mode){
 const date='2026-11-27',month='2026-11',row={empId:'E1',name:'fixture',rosterDate:date,reportVerified:true,overtimeReport:{id:'REPORT-1'}},button={disabled:false,textContent:'刪除加班'};
 const calls=[],alerts=[],broadcast=[],delays=[];let deleted=false,attempts=0,reads=0;
 const busy={ok:false,retryable:true,rejectedBeforeWrite:true,retryAfterMs:1500,error:'雲端目前正在處理其他資料，請稍後自動重試'};
 const state=new Map(),snapshot=()=>({ok:true,revision:'R1',overtimeLinkedDelete:true,schedules:[{empId:'E1',schedule:{__meta:{[date]:deleted?{}:{overtimeReport:{id:mode==='replaced'?'OTHER':'REPORT-1'}}}}}]});
 const env={p79CanDeleteOvertime:()=>true,p79PlannedBulkBusy:false,p79CanExcludeOvertimeEstimate:()=>false,p79WorkOvertimeIsUnconfirmedPlan:()=>false,confirm:()=>true,alert:s=>alerts.push(s),currentPort79SsoToken:()=> 'T',crypto:{randomUUID:()=> 'C'},getActiveGasUrl:()=> 'https://fixture.invalid',AbortController:class{abort(){}},setTimeout:(f,ms)=>{if(ms<10000){delays.push(ms);f()}return 1},clearTimeout(){},localStorage:{setItem:(...a)=>broadcast.push(a)},schedules:[],records:[],p79WorkOvertimeMonths:state,p79OvertimeCalculationCache:null,p79LoadWorkOvertimeMonths:()=>state.set(month,{ready:true,promise:Promise.resolve()}),renderOvertimeStats(){},fetch:async(url,opts)=>{
  let data;if(opts.method==='POST'){
   const body=JSON.parse(opts.body);calls.push(body);
   if(body.action==='scheduleAcquireEditLock'){data={ok:true,mine:true};}
   else if(body.action==='scheduleReleaseEditLock'){data={ok:true};}
   else if(body.action==='deleteOvertimeAssignment'){
    attempts++;
    if(mode==='timeout')throw new TypeError('Failed to fetch');
    if(mode==='queued')data={...busy,queued:true};
    else if(mode==='unmarked')data={ok:false,retryable:true,error:'busy'};
    else if(mode==='exhaust'||mode==='retry'&&attempts<3)data=busy;
    else{deleted=true;data={ok:true,affectedEmployeeIds:['E1']};}
   }
  }else{reads++;data=mode==='readbusy'&&reads===1?busy:snapshot();}
  return {ok:true,json:async()=>data};
 }};
 const f=new Function('env','with(env){'+fn+';return p79DeleteOvertimeRecord;}')(env);
 await f(row,button);
 return {calls,alerts,broadcast,attempts,delays,button,reads};
}
async function check(fn,assert){
 const retry=await run(fn,'retry');assert(retry.attempts===3,'three safe delete attempts');assert(retry.broadcast.length===1,'one confirmed broadcast');assert(retry.calls.filter(x=>x.action==='deleteOvertimeAssignment').every(x=>x.expectedRevision==='R1'&&x.expectedReportId==='REPORT-1'&&x.scheduleClientId==='overtime-delete-C'),'identical target and revision');assert(retry.alerts.at(-1).includes('加班已刪除'),'success');
 for(const mode of ['timeout','queued','unmarked','exhaust','replaced']){
  const r=await run(fn,mode);assert(r.attempts===(mode==='exhaust'?6:mode==='replaced'?0:1),mode+' attempts');assert(r.broadcast.length===0,mode+' not confirmed');assert(r.alerts.at(-1).includes('刪除未確認'),mode+' warning');assert(!r.button.disabled,mode+' button reset');
 }
 const read=await run(fn,'readbusy');assert(read.attempts===1&&read.reads===3&&read.broadcast.length===1,'read retry before one write');
}
check(html.slice(start,end),assert).then(()=>console.log('PASS normal overtime deletion retries only explicit no-write refusals; unknown results and replacement protected')).catch(e=>{console.error(e);process.exitCode=1});
