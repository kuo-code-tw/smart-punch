'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const date='2026-12-13',credit='2026-12-12';
const rule={category:'延',code:'延04-08',declaredHours:4,convertedHours:6.02,normalStart:'08',normalEnd:'16',overtimeStart:'04',overtimeEnd:'08',position:'before',typeName:'平日延時加班'};
const draft={id:'NEW',empId:'E1',date,workDate:date,overtimeDate:credit,coverDate:credit,forEmpId:'L1',leaveHandoffId:'LEAVE1',note:'',rule};
async function fixture(page,mode){
 const existing={id:'ORIGINAL',planned:mode==='plan',category:'延',code:'延20-24',overtimeStart:'20',overtimeEnd:'24'};
 const meta={overtimeReport:existing},roster={[date]:'早',__meta:{[date]:meta}};
 const cloud={ok:true,revision:'REV1',empId:'E1',date,records:[{empId:'E1'}],schedules:[{empId:'E1',schedule:roster}],capabilities:{nightCoverOvertimeAccountingV1:true,sameDaySegmentsV1:mode!=='unsupported'}};
 let sent=null;
 const c={Date,Intl,AbortController,TypeError,console,setTimeout:()=>1,clearTimeout(){},GAS_URL:'https://fixture.invalid',
  leaveRequestToken:()=> 'TOKEN',currentPort79SsoToken:()=> 'TOKEN',p79CanReportOvertime:()=>true,canManageSchedule:()=>true,getScheduleClientId:()=> 'CLIENT',
  p79ScheduleOvertimeConfig:{},P79AttendanceV6:{buildShifts(){}},buildDailyAttendanceRows(){},
  P79Overtime:{takeSaveContext:()=>cloud,reportAttendancePairs:()=>[{row:{clockIn:{id:'IN'},clockOut:{id:'OUT'}},start:1,end:2}],activeReportRows:()=>[],specialSplit:()=>[],ruleAttendanceIssue:()=>'',verifySavedReport(d,r){assert.equal(r.report.id,d.id);assert.equal(r.report.code,d.rule.code);}},
  fetch:async(url,opts)=>{assert.equal(opts.method,'POST');sent=JSON.parse(opts.body);return {ok:true,json:async()=>mode==='overlap'?{ok:false,error:'加班時段重疊'}:{ok:true,directOvertimeSaved:true,id:'NEW',report:{...rule,id:'NEW',planned:false,workDate:date,overtimeDate:credit}}};}};
 const html=fs.readFileSync(page+'/index.html','utf8'),name=page==='leave'?'p79SaveWorkOvertimeDraft':'p79SaveScheduleOvertimeDraft';
 const a=html.indexOf('async function '+name+'('),b=html.indexOf(page==='leave'?'let p79LeaveOvertimeConfig=':'    async function p79OpenScheduleOvertimeOptions',a);
 assert(a>=0&&b>a);vm.createContext(c);vm.runInContext(html.slice(a,b),c);
 if(mode==='unsupported'){await assert.rejects(c[name](draft),/sameDaySegmentsV1/);assert.equal(sent,null);return;}
 if(mode==='overlap')await assert.rejects(c[name](draft),/加班時段重疊/);
 else assert.equal((await c[name](draft)).id,'NEW');
 assert(sent);assert.equal(sent.replaceReportId,'');assert.equal(sent.orphanPlannedReportId,'');assert.equal(sent.expectedRevision,'REV1');
 assert.equal(sent.workDate,date);assert.equal(sent.overtimeDate,credit);assert.equal(sent.coverDate,credit);assert.equal(sent.leaveHandoffId,'LEAVE1');assert.equal(sent.planned,false);
 assert.equal(meta.overtimeReport.id,'ORIGINAL');
}
(async()=>{for(const page of ['leave','schedule'])for(const mode of ['formal','plan','unsupported','overlap'])await fixture(page,mode);console.log('PASS both leave and schedule adapters preserve primary report, pass V168 interval validation and fail closed without capability');})().catch(e=>{console.error(e);process.exitCode=1;});
