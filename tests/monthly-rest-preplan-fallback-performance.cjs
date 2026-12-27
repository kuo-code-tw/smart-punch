'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(process.argv[2]||'work-hours/index.html','utf8'),core=fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8');
const start=html.indexOf('window.p79MonthlyRestContext={'),end=html.indexOf('\n};',start)+3;
const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date()).slice(0,7);
const [y,m]=month.split('-').map(Number),prev=new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7),next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,7),months=[prev,month];
const requests=[],people=[{empId:'A'}];let schedule=1,attendance=1,leave=1,identity='token',missingAdjacent=false,mutateOnMeta=false,metaCalls=0,changeAtMeta=0,invalidBundle=null,activeReads=0,maxReads=0;
const view='admin',combined=process.env.P79_COMBINED==='1';
const revisions=()=>({schema:'1',dualDate:'1',apiVersion:'1',month,viewer:view,scope:'scope',employees:'employees',attendance:String(attendance),attendanceDelta:String(attendance),schedule:String(schedule),leave:String(leave)});
const rev=mon=>[schedule,leave,'employees',mon].join(':');
const roster=mon=>({ok:true,month:mon,revision:rev(mon),schedules:[{empId:'A',month:mon,schedule:{[mon+'-01']:'早',__meta:{}}}],leaveRecords:[]});
const window={Port79DataCache:{viewerKey:()=>view+'@endpoint'},P79SchedulePunchRestore:{buildAttendanceShifts:()=>[],displayShiftFromClockIn:()=>''},P79ScheduleRestEvidence:{create:ctx=>({refresh:async()=>{await Promise.all(months.map(m=>ctx.read(m,identity)));return {complete:true,absenceAuditReady:true,days:{},absenceConfirmedDays:{}};}})}};
const ctx={window,Intl,Date,Map,Set,URL,AbortController,setTimeout,clearTimeout,currentPort79SsoToken:()=>identity,p79CanReportOvertime:()=>true,p79CanExportOvertimeApplication:()=>true,p79WorkhoursEligibleEmployees:()=>people,p79EmploymentStartDate:()=>'',p79SaveWorkOvertimeDraft:()=>{},p79WorkRestMonths:()=>months,getActiveGasUrl:()=> 'https://example.invalid/gas',p79WorkOvertimeMonths:new Map(),p79OvertimeCalculationCache:null,p79DirectAttendanceTimestamp:()=>0,p79WorkRestLeaveDates:()=>new Set(),mergeAttendanceRecordCollections:(a,b)=>a.concat(b),p79BuildWorkRestAttendance:()=>({employees:people,allowed:new Set(['A']),sessions:[],attendanceEvidence:{complete:true,days:{}},pairs:[]}),fetch:async url=>{
 const p=new URL(url).searchParams,action=p.get('action'),mon=p.get('month');requests.push(action+' '+mon);
 let data;
 if(action==='getOvertimeReportCacheMeta'){if(++metaCalls===changeAtMeta)schedule++;if(mutateOnMeta){attendance++;mutateOnMeta=false;}data={ok:true,cacheSchemaVersion:1,month,viewer:view,version:'v',revisions:revisions()};}
 else if(action==='getScheduleDataSecure'){data=roster(mon);if(combined&&p.get('preplanReadbackMeta')==='1'){if(++metaCalls===changeAtMeta)schedule++;data.preplanReadbackMetaVersion=1;data.preplanReadbackMeta={ok:true,cacheSchemaVersion:1,month,viewer:view,version:'v',revisions:revisions()};if(invalidBundle==='viewer')data.preplanReadbackMeta.viewer='other';if(invalidBundle==='revision')data.preplanReadbackMeta.revisions.schedule='stale';}if(missingAdjacent&&mon===next)data={ok:false,error:'missing adjacent'};}
 else if(['getAttendanceMonthRaw','getAttendanceMainDirect'].includes(action))data={ok:true,month:mon,records:[],revision:String(attendance),deltaSeq:String(attendance)};
 else throw Error(action);
 return {ok:true,json:async()=>data};
}};
// Exercise the actual production serialization lane, not only a textual check.
window.setTimeout=setTimeout;
new Function('window',fs.readFileSync('assets/port79-overtime-status.js','utf8'))(window);
const mockFetch=ctx.fetch;
ctx.fetch=async url=>{activeReads++;maxReads=Math.max(maxReads,activeReads);try{await Promise.resolve();return await mockFetch(url);}finally{activeReads--;}};
vm.createContext(ctx);vm.runInContext(html.slice(start,end),ctx);
const progress=[],timings=[];
const snap=(prior,receiptRevision)=>window.p79MonthlyRestContext.snapshot(month,false,false,true,false,false,{capture:true,prior,receiptRevision,onProgress:x=>progress.push(x),onReadTiming:x=>timings.push(x)});
(async()=>{
 // The exact same production snapshot function is exercised using fake
 // responses, including attendance changes during another worker's write.
 const legacy=process.env.P79_MEASURE_BASELINE==='1';
 const count=(action)=>requests.filter(x=>x===action+' '+month).length;
 const round=async(n,change)=>{
  let previous=await snap(null,null),total=0;
  assert(previous.preplanEvidence?.adjacentComplete);
  for(let i=0;i<n;i++){
   requests.length=0;timings.length=0;progress.length=0;schedule++;
   const receipt=rev(month);
   if(change==='attendance')attendance++;
   if(change==='leave')leave++;
   const expected=rev(month);
   previous=await snap(previous.preplanEvidence,receipt);
   assert.equal(previous.saveContext.cloud.revision,expected);
   assert(previous.preplanEvidence);
   if(!legacy){
    assert.equal(count('getScheduleDataSecure'),1,'never re-read a matching live roster');
    assert.equal(count('getOvertimeReportCacheMeta'),(change==='stable'?1:2)-(combined?1:0),'fallback requires end revision check');
    assert.equal(timings.length,requests.length);
    assert(timings.every(t=>Object.keys(t).sort().join(',')==='action,elapsedMs'));
    assert(progress.length>0);
   }
   if(change==='attendance'){
    assert(requests.includes('getAttendanceMonthRaw '+month));
    assert(requests.includes('getAttendanceMainDirect '+month));
   }
   if(change==='leave')assert(requests.includes('getScheduleDataSecure '+next));
   total+=requests.length;
  }
  console.log(JSON.stringify({rows:n,scenario:change,readbackGETs:total,GETsPerRow:total/n}));
 };
 for(const n of [7,25,50])for(const change of ['stable','attendance','leave'])await round(n,change);
 // If the roster changes AFTER the initial matching probe, do a full fresh
 // audit rather than trust the probed roster or issue another write.
 let previous=await snap(null,null);requests.length=0;schedule++;attendance++;
 changeAtMeta=metaCalls+2;
 previous=await snap(previous.preplanEvidence,rev(month));
 assert.equal(previous.saveContext.cloud.revision,rev(month));
 assert(requests.filter(x=>x==='getScheduleDataSecure '+month).length>=2);
 if(!legacy)assert(progress.some(x=>x.includes('重新取得正式來源')));
 console.log('PASS: changed version during fallback forces a fresh audit; no write performed');
 if(combined){
  changeAtMeta=0;
  for(const invalid of ['viewer','revision']){
   invalidBundle=invalid;
   let prior=await snap(null,null);requests.length=0;schedule++;
   prior=await snap(prior.preplanEvidence,rev(month));
   assert.equal(prior.saveContext.cloud.revision,rev(month));
   assert.equal(count('getOvertimeReportCacheMeta'),1,'invalid bundled metadata must use independently authenticated metadata');
   assert.equal(count('getScheduleDataSecure'),1);
  }
  invalidBundle=null;
  console.log('PASS: invalid bundled viewer or revision falls back to independent metadata');
 }
 assert.equal(maxReads,1,'all snapshot GETs must remain in the serialized GAS read lane');
})().catch(e=>{console.error(e);process.exitCode=1});
