// node scripts/test-ot-group-gas.cjs ORIGINAL.gs PATCHED.gs
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const date='2026-12-10',month=date.slice(0,7),lock={hasLock:()=>true},ss={getSheetByName:()=>null};
const rule=['延','TEST',2,2,'08:00','16:00','16:00','18:00','after','測試'];
function fixture(n,file){
 const gas={};vm.runInNewContext(fs.readFileSync(file,'utf8'),gas);
 const people=Array.from({length:n},(_,i)=>({empId:'E'+i,company:'A',unit:'1'}));
 let rows=people.map(({empId})=>({empId,schedule:{[date]:'早'}})),revision=1,writes=0;
 const punches=people.flatMap(({empId})=>['IN','OUT'].map((type,i)=>({id:empId+type,empId,type,t:Date.parse(date+(i?'T18:00':'T08:00')+':00+08:00')})));
 const before=JSON.stringify(punches);
 Object.assign(gas,{
  Utilities:{formatDate:()=> '2026-12-14'},getSpreadsheet_:()=>ss,
  gcRequireActionPermission_:(s,t)=>{if(t!=='test')throw Error('denied');return {empId:'TEST'};},
  p79GetEmployeeMasterCached_:()=>people,p79CanReadScopedEmployee_:(s,w,e)=>e.company==='A'&&e.unit==='1',
  readScheduleMonthOnly_:(_,m)=>m===month?structuredClone(rows):[],
  getScheduleSyncRevision_:()=>revision,getEmployeeAuthRevision_:()=>1,getLeaveSyncRevision_:()=>1,touchScheduleSyncRevision_:()=>++revision,
  getSystemConfig_:()=>({}),p79ConfiguredOvertimeRowsV109_:()=>[rule],p79SpecialDaysReadFromSheet_:()=>({rows:[]}),
  attendanceCurrentMonthKey_:()=> '2027-01',getDeletedRecordIds_:()=>({}),getAttendanceMonthlySheet_:()=>({}),readRecords_:()=>punches,
  p79OvertimePunchEpochV1_:r=>r.t,attendanceRecordTypeCode_:r=>r.type,p79ReadLeaveCoverAssignments_:()=>[],
  PropertiesService:{getScriptProperties:()=>({setProperty(){}})},SpreadsheetApp:{flush(){}},
  syncSchedules_:(_,data)=>{writes++;rows=structuredClone(data.schedules);}
 });
 const item=i=>({id:'OT-'+i,empId:'E'+i,category:rule[0],code:rule[1],date,workDate:date,overtimeDate:date,planned:false,attendanceInId:'E'+i+'IN',attendanceOutId:'E'+i+'OUT',expectedRevision:revision+':1:1:'+month});
 const batch=(otGroup,l=lock)=>gas.p79GroupWrite_(ss,{token:'test',date,otGroup},l).results;
 return {people,batch,item,gas,get writes(){return writes;},verify(){
  assert.equal(before,JSON.stringify(punches));
  assert.equal(rows.reduce((sum,r)=>sum+r.schedule.__meta[date].overtimeReport.declaredHours,0),n*2);
  rows.forEach((r,i)=>{assert.equal(r.schedule[date],'早');assert.equal(r.schedule.__meta[date].overtimeReport.attendanceInId,'E'+i+'IN');});
 }};
}
function run(n,grouped){
 const f=fixture(n,process.argv[grouped?3:2]),start=performance.now();
 for(let i=0;i<n;i+=grouped?40:1){
  if(grouped){
   const results=f.batch(Array.from({length:Math.min(40,n-i)},(_,k)=>f.item(i+k)));
   results.forEach(r=>assert.equal(r.ok,true,r.error));
  }else{
   const r=f.gas.p79SaveDirectOvertimeReport_(ss,{token:'test',...f.item(i)},lock);assert.ok(r.ok);f.gas.touchScheduleSyncRevision_();
  }
 }
 const ms=performance.now()-start;f.verify();assert.equal(f.writes,grouped?Math.ceil(n/40):n);
 return [ms.toFixed(1),f.writes];
}
if(!process.env.QUICK)for(const n of [1,14,50,100,500])console.log(n,run(n,false),run(n,true));
const f=fixture(5,process.argv[3]);
f.people[2].company='B';f.people[3].unit='2';
const a=f.item(0),stale=f.item(1);
assert.throws(()=>f.batch([a],{hasLock:()=>false}));
const result=f.batch([a,a,f.item(2),f.item(3),{...f.item(4),attendanceInId:'invalid'}]);
assert.equal(result.map(x=>Number(x.ok)).join(''),'10000');
assert.match(f.batch([stale])[0].error,/更新/);
assert.equal(f.batch([a])[0].duplicate,true);
assert.equal(f.writes,1);
assert.ok(f.batch([f.item(1)])[0].ok);
console.log('PASS partial failure, scope, missing punch, duplicate, lock, competing revision, totals');
async function integration(mode){
 const f=fixture(14,process.argv[3]),url='https://fixture.invalid',token='test';
 const html=fs.readFileSync('work-hours/index.html','utf8'),asset=fs.readFileSync('assets/port79-overtime-report.js','utf8');
 const slice=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
 const storage=new Map(),localStorage={get length(){return storage.size;},key:i=>[...storage.keys()][i],setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k),removeItem:k=>storage.delete(k)};
 let posts=0,gets=0,done,rendered=0,act=0,max=0;
 const ctx={URLSearchParams,crypto,TextEncoder,localStorage,performance,setTimeout,clearTimeout,AbortController,TypeError,console:{info(){}},
  p79OvertimeContext:{token:()=>token,gasUrl:()=>url},saveValidationContexts:new WeakMap(),
  currentPort79SsoToken:()=>token,p79CanReportOvertime:()=>true,getActiveGasUrl:()=>url,
  p79WorkOvertimeMonths:new Map(),p79PlannedBulkBusy:false,p79OvertimeWritePriority:0,p79AssertDirectReportActive(){},
  p79OvertimeAttendanceIssue:()=>false,buildDailyAttendanceRows(){},confirm:()=>true,
  p79OvertimeSourceMatches:()=>true,p79RefreshMainBulkReport(){},renderOvertimeStats(){rendered++;},
  document:{body:{},getElementById:()=>null},P79MonthlyRest:{showPreplanProgress:()=>({update(){},finish(n,err){done={n,err};}})},
  fetch:async(u,opts)=>{
   let reply;
   if(opts.method==='POST'){
    posts++;const body=JSON.parse(opts.body);
    if(mode==='busy'&&posts===1)return {ok:true,json:async()=>({ok:false,retryable:true,error:'雲端目前正在處理其他資料'})};
    if(mode==='partial')body.otGroup[4].attendanceInId='INVALID';
    if(mode==='timeout')throw Object.assign(Error('lost'),{name:'AbortError'});
    reply=f.gas.p79GroupWrite_(ss,body,lock);
    if(mode==='lost')throw new TypeError('lost');
   }else{
    gets++;const params=Object.fromEntries(new URL(u).searchParams);
    act++;max=Math.max(max,act);await new Promise(r=>setImmediate(r));act--;
    reply=params.otGroup?f.gas.p79GroupRead_(params):f.gas.p79GetOvertimeReportContext_(params);
   }
   return {ok:true,json:async()=>JSON.parse(JSON.stringify(reply))};
  }
 };
 ctx.window=ctx.global=ctx;vm.createContext(ctx);
 vm.runInContext(fs.readFileSync('assets/port79-overtime-group.js','utf8')+
 slice(asset,'function auth()','// Read-only cloud')+slice(asset,'async function prepareSaveValidation','// Background queue')+
 slice(asset,'function takeSaveContext','// Show each rule')+slice(asset,'function verifySavedReport','function interval(')+
 slice(html,'async function p79ReportAllFilteredOvertime','function p79ReportWorkOvertimeRow')+
 slice(html,'function p79BatchPrewriteRefusal','async function p79RunPlannedBatchPass')+
 slice(html,'async function p79SaveWorkOvertimeDraft','window.p79OvertimeContext={uploadIdentity'),ctx);
 const items=f.people.map(({empId})=>({kind:'new',empId,date,overtimeDate:date,rule,start:Date.parse(date+'T08:00:00+08:00'),end:Date.parse(date+'T18:00:00+08:00'),row:{empId,clockIn:{id:empId+'IN'},clockOut:{id:empId+'OUT'}}}));
 ctx.p79WorkOvertimeFilteredRows=items.map(i=>i.row);
 ctx.p79MainBulkReportItems=()=>items;ctx.p79MainBulkReportCandidate=row=>items.find(i=>i.empId===row.empId);
 ctx.P79Overtime={prepareSaveValidation:ctx.prepareSaveValidation,verifySavedReport:ctx.verifySavedReport,takeSaveContext:ctx.takeSaveContext,
 loadRules:async()=>({rows:[rule],config:{}}),activeReportRows:x=>x,isElectionRule:()=>false,ruleAttendanceIssue:()=>false,
 reportAttendancePairs:(raw,id)=>items.filter(i=>i.empId===id),
 report:r=>({category:r[0],code:r[1],declaredHours:r[2],convertedHours:r[3],normalStart:r[4],normalEnd:r[5],overtimeStart:r[6],overtimeEnd:r[7],position:r[8],typeName:r[9]})};
 await ctx.p79ReportAllFilteredOvertime();
 assert.equal(done.n,mode==='timeout'?0:mode==='partial'?13:14,done.err.slice(0,250));
 assert.equal(posts,mode==='busy'?2:1);assert.equal(rendered,1);assert.ok(max<=3);
 if(mode==='timeout'){
  assert.equal(f.writes,0);assert.equal(storage.size,14);
  const original=await ctx.P79OtGroup.pendingId(items[0],url);
  vm.runInContext(fs.readFileSync('assets/port79-overtime-group.js','utf8'),ctx);
  assert.equal((await ctx.P79OtGroup.pendingId(items[0],url)).id,original.id);
  assert.equal((await ctx.P79OtGroup.reconcile(month,[],url,()=>true)).remaining,14);
  assert.ok(f.batch([{...f.item(0),id:original.id}])[0].ok);
  const roster=f.gas.readScheduleMonthOnly_(ss,month);
  assert.equal(await ctx.P79OtGroup.reconcile(month,roster,'different',()=>true),undefined);
  const recovery=await ctx.P79OtGroup.reconcile(month,roster,url,()=>true);
  assert.equal(recovery.confirmed,1);assert.equal(recovery.remaining,13);
 }else if(mode==='partial'){
  assert.equal(f.writes,1);assert.match(done.err,/指定簽到簽退/);
  assert.equal(f.gas.readScheduleMonthOnly_(ss,month).filter(x=>x.schedule.__meta?.[date]?.overtimeReport).length,13);
 }else{f.verify();assert.equal(f.writes,1);assert.equal(ctx.p79WorkOvertimeMonths.get(month).rows.length,14);}
 console.log('PASS',mode,{gets,posts,max,confirmed:done.n});
}
(async()=>{for(const mode of ['normal','lost','timeout','partial','busy'])await integration(mode);})().catch(e=>{console.error(e);process.exitCode=1;});

async function concurrent(){
 const shared=fixture(4,process.argv[3]),requests=[shared.item(0),shared.item(1)];
 const results=await Promise.all(requests.map(async item=>{
  await new Promise(r=>setImmediate(r));
  return shared.batch([item])[0];
 }));
 assert.equal(results.filter(r=>r.ok).length,1);
 const rejected=results.findIndex(r=>!r.ok);
 assert.match(results[rejected].error,/更新/);
 assert.equal(shared.batch([shared.item(rejected)])[0].ok,true);
 const rows=shared.gas.readScheduleMonthOnly_(ss,month);
 assert.equal(rows[0].schedule.__meta[date].overtimeReport.id,'OT-0');
 assert.equal(rows[1].schedule.__meta[date].overtimeReport.id,'OT-1');
 assert.equal(rows[2].schedule.__meta,undefined);
 assert.equal(shared.writes,2);
 console.log('PASS two concurrent clients, stale revision rejected and refreshed');
}
concurrent().catch(e=>{console.error(e);process.exitCode=1;});
