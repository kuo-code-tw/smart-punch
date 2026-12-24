'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(process.argv[2]||'work-hours/index.html','utf8'),core=fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8');
const start=html.indexOf('window.p79MonthlyRestContext={'),end=html.indexOf('\n};',start)+3;
const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date()).slice(0,7);
const [y,m]=month.split('-').map(Number),prev=new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7),next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,7),months=[prev,month];
const requests=[],people=[{empId:'A'}];let schedule=1,attendance=1,leave=1,identity='token',missingAdjacent=false,mutateOnMeta=false;
const view='admin';
const revisions=()=>({schema:'1',dualDate:'1',apiVersion:'1',month,viewer:view,scope:'scope',employees:'employees',attendance:String(attendance),attendanceDelta:String(attendance),schedule:String(schedule),leave:String(leave)});
const rev=mon=>[schedule,leave,'employees',mon].join(':');
const roster=mon=>({ok:true,month:mon,revision:rev(mon),schedules:[{empId:'A',month:mon,schedule:{[mon+'-01']:'早',__meta:{}}}],leaveRecords:[]});
const window={Port79DataCache:{viewerKey:()=>view+'@endpoint'},P79SchedulePunchRestore:{buildAttendanceShifts:()=>[],displayShiftFromClockIn:()=>''},P79ScheduleRestEvidence:{create:ctx=>({refresh:async()=>{await Promise.all(months.map(m=>ctx.read(m,identity)));return {complete:true,absenceAuditReady:true,days:{},absenceConfirmedDays:{}};}})}};
const ctx={window,Intl,Date,Map,Set,URL,AbortController,setTimeout,clearTimeout,currentPort79SsoToken:()=>identity,p79CanReportOvertime:()=>true,p79CanExportOvertimeApplication:()=>true,p79WorkhoursEligibleEmployees:()=>people,p79EmploymentStartDate:()=>'',p79SaveWorkOvertimeDraft:()=>{},p79WorkRestMonths:()=>months,getActiveGasUrl:()=> 'https://example.invalid/gas',p79WorkOvertimeMonths:new Map(),p79OvertimeCalculationCache:null,p79DirectAttendanceTimestamp:()=>0,p79WorkRestLeaveDates:()=>new Set(),mergeAttendanceRecordCollections:(a,b)=>a.concat(b),p79BuildWorkRestAttendance:()=>({employees:people,allowed:new Set(['A']),sessions:[],attendanceEvidence:{complete:true,days:{}},pairs:[]}),fetch:async url=>{
 const p=new URL(url).searchParams,action=p.get('action'),mon=p.get('month');requests.push(action+' '+mon);
 let data;
 if(action==='getOvertimeReportCacheMeta'){if(mutateOnMeta){attendance++;mutateOnMeta=false;}data={ok:true,cacheSchemaVersion:1,month,viewer:view,version:'v',revisions:revisions()};}
 else if(action==='getScheduleDataSecure'){data=roster(mon);if(missingAdjacent&&mon===next)data={ok:false,error:'missing adjacent'};}
 else if(['getAttendanceMonthRaw','getAttendanceMainDirect'].includes(action))data={ok:true,month:mon,records:[],revision:String(attendance),deltaSeq:String(attendance)};
 else throw Error(action);
 return {ok:true,json:async()=>data};
}};
vm.createContext(ctx);vm.runInContext(html.slice(start,end),ctx);
const snap=(prior,receiptRevision)=>window.p79MonthlyRestContext.snapshot(month,false,false,true,false,false,{capture:true,prior,receiptRevision});
(async()=>{
 let initial=await snap(null,null);assert(initial.preplanEvidence?.adjacentComplete);assert.equal(requests.length,9);
 let previous=initial;
 for(let n=0;n<50;n++){
  requests.length=0;schedule++;
  previous=await snap(previous.preplanEvidence,rev(month));
  assert.equal(previous.saveContext.cloud.revision,rev(month));assert(previous.preplanEvidence);
  assert.deepEqual(requests,['getScheduleDataSecure '+month,'getOvertimeReportCacheMeta '+month]);
 }
 requests.length=0;const stale=rev(month);schedule++;previous=await snap(previous.preplanEvidence,stale);assert(requests.includes('getScheduleDataSecure '+next));assert.equal(previous.saveContext.cloud.revision,rev(month));
 requests.length=0;schedule++;mutateOnMeta=true;previous=await snap(previous.preplanEvidence,rev(month));assert(requests.includes('getAttendanceMonthRaw '+month));assert(requests.includes('getAttendanceMainDirect '+month));
 requests.length=0;schedule++;leave++;previous=await snap(previous.preplanEvidence,rev(month));assert(requests.includes('getScheduleDataSecure '+next));
 requests.length=0;missingAdjacent=true;previous=await snap(previous.preplanEvidence,null);assert.equal(previous.preplanEvidence.adjacentComplete,false);
 requests.length=0;missingAdjacent=false;schedule++;previous=await snap(previous.preplanEvidence,rev(month));assert(requests.includes('getScheduleDataSecure '+next));
 requests.length=0;identity='new-token';schedule++;previous=await snap(previous.preplanEvidence,rev(month));assert(requests.includes('getAttendanceMonthRaw '+month));
 assert(core.includes("readPreplan(false,progress+'｜核對原申報編號與下一筆額度',latest,receiptRevision)"));
 assert(core.includes('report?.id!==r.id||report.planned!==true||report.category!==r.category'));
 assert(core.includes('monthlyQuotaWriteIssue(latest,emp,loadedMonth,r.category,r.date,r.id)'));
 assert(html.includes('preplanBaseRevision:cloud.revision'));
 console.log('PASS 50 verified readbacks: two GETs per record; changed/unknown source falls back; original ID, quota, scope and cloud confirmation retained');
})().catch(e=>{console.error(e);process.exitCode=1});
