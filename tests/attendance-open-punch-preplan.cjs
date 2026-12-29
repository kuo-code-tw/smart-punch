'use strict';
const fs=require('node:fs'),vm=require('node:vm'),a=require('node:assert/strict');
const date='2026-12-29',at=(d,t)=>Date.parse(d+'T'+t+':00+08:00');
class Clock extends Date{static now(){return at('2026-12-29','20:00');}}
const person={empId:'TEST-1'},input={id:'I',empId:person.empId,at:at(date,'07:40')},output={id:'O',empId:person.empId,at:at(date,'16:15')};
const rule=['休','休08-16',8,8,'','','08','16','full'];
const roster={[date]:'休',__meta:{}},cloud={ok:true,revision:'R1',records:[input],schedules:[{empId:person.empId,schedule:roster}]};
let out=null,clockIn=input,permission=true,token='T',reads=0;const writes=[],shown=[],notices=[],store=new Map();
const c={Date:Clock,Intl,Map,Set,JSON,URL,URLSearchParams,AbortController,setTimeout,clearTimeout,console,sysConfig:{},
getActiveGasUrl:()=> 'https://test.invalid',getAttendanceEmployeeMasterToken:()=>token,p79CanReportOvertime:()=>permission,p79CanManageOvertime:()=>permission,
getAdminVisibleEmployees:()=>[person],saveConfig(){},getAttendanceTimestamp:r=>r?.at,
buildDailyAttendanceRows:records=>records.some(r=>r.id===clockIn?.id)?[{clockIn,clockOut:out,accountingDateKey:date}]:[],
showToast:m=>notices.push(m),p79AttendanceOvertimeMonths:new Map(),localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},renderAdminRecordsTable(){},document:{getElementById:()=>null},
fetch:async(url,opts)=>{
 const body=opts?.body?JSON.parse(opts.body):null,action=body?.action||new URL(url).searchParams.get('action');
 if(action==='getScheduleSpecialDays')return {ok:true,json:async()=>({ok:true,source:'cloud',schemaVersion:1,revision:'DATES1',rows:[]})};
 if(action==='getOvertimeConfig')return{ok:true,json:async()=>({ok:true,config:{overtimeConversionRowsV1:[rule]}})};
 if(action==='getOvertimeReportContext'){reads++;return{ok:true,json:async()=>cloud};}
 if(action==='saveOvertimeReportDirect'){
  writes.push(body);const report={...c.P79Overtime.report(rule),id:body.id,planned:body.planned,note:body.note};
  roster.__meta[date]={overtimeReport:report};return{ok:true,json:async()=>({ok:true,directOvertimeSaved:true,id:body.id,report})};
 }throw Error('unexpected '+action);
}};
c.window=c;vm.createContext(c);
for(const path of ['assets/port79-rest-attendance.js','assets/port79-special-overtime.js','assets/port79-overtime-report.js','assets/port79-overtime-shift-match.js','assets/port79-monthly-rest-overtime.js','assets/port79-attendance-overtime.js'])vm.runInContext(fs.readFileSync(path,'utf8'),c);
c.P79Overtime.showReportLoading=()=>({close(){},remove(){}});
c.P79Overtime.openReport=async x=>shown.push(x);
(async()=>{
 const api=c.P79AttendanceOvertime,row={clockIn:input};
 await api.open({row,employee:person,date});a.equal(shown.length,1);a.equal(shown[0].manualPlan,true);a.equal(shown[0].attendanceOpenPlan,true);a.equal(shown[0].attendance,undefined,'do not invent OUT');a.equal(shown[0].expectedInId,'I');
 const draft={id:'PLAN',empId:person.empId,date,rule:c.P79Overtime.report(rule),manualPlan:true,attendanceOpenPlan:true,expectedInId:'I',expectedPunchStart:input.at};
 await a.rejects(api.save({...draft,expectedInId:'wrong'}),/正式簽到/);a.equal(writes.length,0);
 permission=false;await a.rejects(api.save(draft),/權限/);permission=true;
 await api.save(draft);a.equal(writes.length,1);a.equal(writes[0].planned,true);a.equal(writes[0].attendanceOutId,'');a.equal(writes[0].attendanceInId,'');
 await api.save(draft);a.equal(writes.length,1,'same confirmed plan not written twice');
 await a.rejects(api.save({...draft,id:'OTHER'}),/已有有效/);
 a.equal(c.p79AttendanceOvertimeMonths.size,0,'scoped context is not promoted to a complete month');
 out=output;cloud.records=[input,output];
 const plan=roster.__meta[date].overtimeReport;
 for(const key of ['approvalStatus','approvedBy','approvedAt','reviewedBy','reviewedAt'])a.equal(api.singlePlan({overtimeReport:{...plan,[key]:'verified'}}),null);
 const complete={clockIn:input,clockOut:output};
 const before=reads;const check=api.completedPlanCheck({row:complete,employee:person,date,plan});
 a.equal(check,api.completedPlanCheck({row:complete,employee:person,date,plan}));
 await new Promise(r=>setTimeout(r,20));a.equal(check.status,'ready');a.equal(reads,before+1);a.equal(writes.length,1,'automatic review is read only');
 await api.open({row:complete,employee:person,date,plan});a.equal(shown.at(-1).reportId,'PLAN');a.equal(shown.at(-1).plannedReview,true);
 const review={...draft,manualPlan:false,attendanceOpenPlan:false,attendancePlanReview:true,plannedReview:true,expectedOriginalCode:rule[1],expectedOriginalCategory:rule[0],expectedPunchEnd:output.at,expectedOutId:'O'};
 await a.rejects(api.save({...review,expectedPunchEnd:output.at-60000}),/實際打卡已變更/);
 await api.save(review);a.equal(writes.length,2);a.equal(writes[1].planned,false);a.equal(writes[1].id,'PLAN');a.equal(writes[1].replaceReportId,'PLAN');a.equal(writes[1].attendanceOutId,'O');
 await api.save(review);a.equal(writes.length,2,'formal same-ID receipt recovers without a second write');
 roster.__meta[date]={overtimeRevocations:[{confirmed:true,reportId:'PLAN'}]};
 await a.rejects(api.save(draft),/已撤回/);await a.rejects(api.save({...draft,id:'OTHER'}),/正式簽到/);a.equal(writes.length,2);
 console.log('PASS official IN-only plan, permission, stale IN/OUT, read-only deduplicated review, same report ID, revoked report, no partial month promotion');
})().catch(e=>{console.error(e);process.exitCode=1});
