'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const page=fs.readFileSync('work-hours/index.html','utf8'),a=page.indexOf('        async function p79ConfirmPlannedOvertimeCandidate('),b=page.indexOf('        async function p79BatchConfirmPlannedOvertime(',a);
const date='2026-12-06',old=['延','延16-20',4,6.02,'08','16','16','20','after','平日延時加班'],fresh=['延','延12-16',4,6.02,'16','24','12','16','before','平日延時加班'];
const report=r=>({category:r[0],code:r[1],declaredHours:r[2],convertedHours:r[3],normalStart:r[4],normalEnd:r[5],overtimeStart:r[6],overtimeEnd:r[7],position:r[8]});
const interval=(date,a,b)=>{const base=Date.parse(date+'T00:00:00+08:00'),s=Number(a),e=Number(b);return [base+s*3600000,base+(s+(e-s+24)%24)*3600000];};
const start=Date.parse(date+'T11:50:00+08:00'),end=Date.parse('2026-12-07T00:02:00+08:00');
async function check({shift='中',allow=true,complete=true,rules=[old,fresh],manual=false,coverage=false,approved=false,sync=false,full=false,rounded=false,selected=false,out='20:02:00'}={}){
 const saved={id:'ORIG',planned:true,category:'延',code:old[1],leaveId:'L',forEmpId:'C',coverDate:date,overtimeDate:date,...(approved?{approvedBy:'manager'}:{})};
 const writes=[],prompts=[];
 const actualStart=full?Date.parse(date+'T07:34:00+08:00'):start,actualEnd=full?Date.parse(date+'T'+out+'+08:00'):end;
 const api={report,activeReportRows:()=>rules,prepareSaveValidation:async()=>({rules:{rows:rules,config:{}},cloud:{capabilities:{manualOvertimeCoverageV1:manual,adjustedRosterSyncV1:sync,roundedManualCoverageV1:rounded,manualAdjustedPeriodV1:selected},schedules:[{empId:'W',schedule:{[date]:shift,__meta:{[date]:{overtimeReport:saved}}}}],records:[]}}),interval,
 reportAttendancePairs:(records,id,date,rule,builder)=>{assert.equal(typeof builder,'function');return complete?[{start:actualStart,end:actualEnd}]:[];},manualAdjustedPeriodOverlaps:(a,b)=>a<Date.parse(date+'T16:00:00+08:00')&&b>Date.parse(date+'T16:00:00+08:00'),manualPlannedReviewCovers:(a,b,d,r,round=true)=>coverage&&(!full||b>=Date.parse(date+'T20:00:00+08:00')||round&&b>=Date.parse(date+'T19:45:00+08:00')),declarationEnd:e=>Math.floor(e/3600000)*3600000+(e%3600000>=45*60000?3600000:0),ruleAttendanceIssue:()=>'',verifySavedReport:(d,r)=>assert.equal(d.id,r.id)};
 const c={currentPort79SsoToken:()=> 'fixture-token',getActiveGasUrl:()=> 'https://fixture.invalid',p79CanReportOvertime:()=>true,window:{P79Overtime:api,confirm:s=>{prompts.push(s);return allow;}},buildDailyAttendanceRows:()=>[],p79AssertDirectReportActive:()=>{},p79SaveWorkOvertimeDraft:async d=>{writes.push(d);return {ok:true,directOvertimeSaved:true,id:d.id,report:{planned:false}};}};
 vm.createContext(c);vm.runInContext(page.slice(a,b),c);
 let error;try{await c.p79ConfirmPlannedOvertimeCandidate({row:{empId:'W',name:'測試'},date,report:saved,rule:old,start:actualStart,end:actualEnd});}catch(e){error=e;}
 return {writes,prompts,error};
}
(async()=>{
 let r=await check();assert.equal(r.error,undefined);assert.equal(r.writes.length,1);assert.equal(r.writes[0].rule.code,fresh[1]);assert.equal(r.writes[0].id,'ORIG');assert.equal(r.writes[0].leaveHandoffId,'L');assert.equal(r.prompts.length,1);
 for(const opts of [{complete:false},{allow:false},{shift:''},{rules:[old]},{rules:[old,fresh,[...fresh.slice(0,3),7,...fresh.slice(4)]]}]){r=await check(opts);assert(r.error);assert.equal(r.writes.length,0);}
 r=await check({shift:'早'});assert.equal(r.writes.length,1);assert.equal(r.prompts.length,0);
 r=await check({manual:true,coverage:true});assert.equal(r.error,undefined);assert.equal(r.writes[0].rule.code,old[1]);assert.equal(r.writes[0].manualReviewCoverage,true);assert.equal(r.writes[0].id,'ORIG');assert.equal(r.writes[0].leaveHandoffId,'L');
 for(const opts of [{manual:true,coverage:true,allow:false},{manual:true,coverage:false,rules:[old]},{manual:false,coverage:true,rules:[old]},{manual:true,coverage:true,complete:false},{manual:true,coverage:true,approved:true,rules:[old]}]){r=await check(opts);assert(r.error);assert.equal(r.writes.length,0);}
 r=await check({manual:true,coverage:true,sync:true,full:true});assert.equal(r.error,undefined);assert.equal(r.writes[0].adjustedRosterShift.from,'中');assert.equal(r.writes[0].adjustedRosterShift.to,'早');
 r=await check({manual:true,coverage:true,sync:false,full:true});assert.equal(r.error,undefined);assert.equal(r.writes[0].adjustedRosterShift,undefined);
 r=await check({manual:true,coverage:true,sync:true,full:false});assert.equal(r.error,undefined);assert.equal(r.writes[0].adjustedRosterShift,undefined);
 r=await check({manual:true,coverage:true,sync:true,full:true,rounded:true,out:'19:45:00'});assert.equal(r.error,undefined);assert.equal(r.writes[0].adjustedRosterShift.to,'早');
 r=await check({manual:true,coverage:true,sync:true,full:true,rounded:false,out:'19:45:00'});assert(r.error);assert.equal(r.writes.length,0);
 r=await check({manual:true,coverage:true,sync:true,full:true,rounded:true,out:'19:44:59'});assert(r.error);assert.equal(r.writes.length,0);
 for(const out of ['19:30:00','19:44:59','19:45:00']){r=await check({manual:true,sync:true,full:true,selected:true,out});assert.equal(r.error,undefined);assert.equal(r.writes[0].rule.code,old[1]);assert.equal(r.writes[0].adjustedRosterShift.to,'早');assert.equal(r.writes[0].manualAdjustedPeriod,true);}
 for(const opts of [{allow:false},{complete:false},{approved:true},{out:'16:00:00'}]){r=await check({manual:true,sync:true,full:true,selected:true,rules:[old],...opts});assert(r.error);assert.equal(r.writes.length,0);}
 console.log('PASS adjusted shift: explicit covered original period, same punch pairing, capability, approval and no-write guards');
})().catch(e=>{console.error(e);process.exitCode=1;});
