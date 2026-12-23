'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const html=fs.readFileSync(process.argv[2]||'work-hours/index.html','utf8');
const first=html.indexOf('async function p79EnsureDirectOvertimeConfig(');
const writer=html.indexOf('async function p79SaveWorkOvertimeDraft(',first);
assert(first>=0&&writer>first);
const end=html.indexOf('\n}\n',writer)+3;
assert(end>writer);
const date='2099-12-24',month=date.slice(0,7),emp='TEST';
const rows=['例','休','國'].map(c=>[c,c+'08-16',8,8,'','','08','16','full']);
const cfg={overtimeConversionRowsV1:rows};
const fixture=()=>({revision:'revision-current',schedules:[{empId:emp,schedule:{[date]:'早'}}],records:[],capabilities:{}});
async function run({config=cfg,existingConfig,category='國',changes={},switchUser=false,failRead=false,quotaIssue='',existingId=''}={}){
 const events=[],posts=[],window={P79MonthlyRest:{monthlyQuotaRequiresCheck:()=>true,monthlyQuotaWriteIssue:()=>quotaIssue}};
 let token='session';
 const ctx={window,Date,Intl,Map,Set,AbortController,setTimeout,clearTimeout,console,
  currentPort79SsoToken:()=>token,getActiveGasUrl:()=> 'https://example.invalid/gas',p79CanReportOvertime:()=>true,
  p79AssertDirectReportActive:()=>{},p79WorkhoursEligibleEmployees:()=>[{empId:emp}],buildDailyAttendanceRows:()=>[],
  fetch:async(url,opt)=>{
   if(opt.method==='POST'){const body=JSON.parse(opt.body);events.push('POST');posts.push(body);return {ok:false,json:async()=>({ok:false,error:'mock: no production write'})};}
   assert.match(String(url),/action=getOvertimeConfig/);events.push('GET');
   if(switchUser)token='changed';
   return {ok:!failRead,json:async()=>failRead?{ok:false,error:'unavailable'}:{ok:true,config}};
  }};
 vm.createContext(ctx);
 vm.runInContext(fs.readFileSync('assets/port79-overtime-report.js','utf8'),ctx);
 ctx.P79Overtime=window.P79Overtime;
 vm.runInContext(html.slice(first,end),ctx);
 const cloud=fixture();if(existingConfig!==undefined)cloud.config=existingConfig;
 if(existingId)cloud.schedules[0].schedule.__meta={[date]:{overtimeReport:{id:existingId,planned:true}}};
 const before=JSON.stringify(cloud);
 const draft={id:'R-'+category,empId:emp,date,rule:ctx.P79Overtime.report(rows.find(r=>r[0]===category)),manualPlan:true,monthlyRestEightHour:true,deferPreplanNotice:true,...changes};
 const snapshot={saveContext:{token,month,ready:true,cloud}};
 let error;try{await ctx.p79SaveWorkOvertimeDraft(draft,{...snapshot.saveContext,monthlyQuotaSnapshot:snapshot});}catch(e){error=e.message;}
 assert.equal(JSON.stringify(cloud),before,'do not mutate audited snapshot');
 return {events,posts,error};
}
(async()=>{
 for(const category of ['例','休','國','國','休','例','國']){
  const r=await run({category});assert.deepEqual(r.events,['GET','POST'],r.error);assert.equal(r.posts[0].category,category);
  assert.equal(r.posts[0].expectedRevision,'revision-current');assert.equal(r.posts[0].planned,true);assert.equal(r.posts[0].attendanceInId,'');assert.equal(r.posts[0].id,'R-'+category);
 }
 let r=await run({existingConfig:cfg});assert.deepEqual(r.events,['POST'],r.error);
 r=await run({config:{}});assert.deepEqual(r.events,['GET']);assert.match(r.error,/未完整讀回/);
 r=await run({failRead:true});assert.deepEqual(r.events,['GET']);assert.match(r.error,/unavailable/);
 r=await run({switchUser:true});assert.deepEqual(r.events,['GET']);assert.match(r.error,/登入、權限或資料來源已變更/);
 r=await run({config:{overtimeConversionRowsV1:[]}});assert.deepEqual(r.events,['GET']);assert.match(r.error,/正式加班選項已變更/);
 r=await run({existingConfig:{overtimeConversionRowsV1:[]}});assert.deepEqual(r.events,[]);assert.match(r.error,/正式加班選項已變更/);
 r=await run({config:{overtimeConversionRowsV1:rows.map(row=>row[0]==='國'?[...row.slice(0,3),9,...row.slice(4)]:row)}});assert.deepEqual(r.events,['GET']);assert.match(r.error,/正式加班選項已變更/);
 r=await run({quotaIssue:'剩餘額度不足'});assert.deepEqual(r.events,[]);assert.match(r.error,/剩餘額度不足/);
 r=await run({existingId:'OTHER'});assert.deepEqual(r.events,[]);assert.match(r.error,/原紀錄|原申報|不能覆蓋/);
 console.log('PASS: seven planned rows, official config hydration, intact revision and IDs, no fallback to local rules, fail-closed on changed/empty/unavailable config, scope, quota, duplicate protection');
})().catch(e=>{console.error(e);process.exitCode=1;});
