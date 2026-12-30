'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
const block=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j);};
const month='2027-01',existing=month+'-05',imported=month+'-06',changed=month+'-07';
const report={id:'FORMAL-ORIGINAL',category:'延',planned:false,declaredHours:4};
const oldMeta={type:'overtime',overtime:true,overtimeType:'extended',overtimeOriginalShift:'早',overtimeAssignedShift:'早',overtimeStart:'16:00',overtimeEnd:'20:00',overtimeReport:report};
// Historical metadata need not pass a new-form validation if it is unchanged.
const historical={...oldMeta,overtimeStart:'16',overtimeEnd:'20'};
const base=[{empId:'FIXTURE',name:'Test',month,schedule:{[existing]:'早',[imported]:'休',[changed]:'早',__meta:{[existing]:historical}}}];
const copy=x=>JSON.parse(JSON.stringify(x));
async function run(intent,modified){
 let posts=[],validation=0,readbacks=0,preflights=0,alerts=[];
 const c={console:{error(){},warn(){}},lastScheduleCloudError:'',document:{getElementById:()=>({value:month})},
  requireScheduleEditLock:()=>true,p79ScheduleSourceState:{month},p79ScheduleGroupHistoryUnverifiedMonth:'',
  scheduleEditLockState:{mine:true},p79ApplyNoPunchRestFromOfficial:async()=>{},p79ApplyAutomaticRestMetadata(){},
  p79ScheduleLocalMutationVersion:9,p79ScheduleEditBaseRows:copy(base),p79ScheduleCloudRows:copy(base),
  employees:[{id:'FIXTURE',name:'Test',role:'AQC',group:'A',lockType:'ROTATION',order:1}],
  monthlyScheduleData:{FIXTURE:{[existing]:'早',[imported]:'中',[changed]:'早'}},
  monthlyScheduleMeta:{FIXTURE:{[existing]:copy(historical),...(modified?{[changed]:{...oldMeta,overtimeReport:undefined,overtimeStart:modified==='invalid'?'oops':'16:00'}}:{})}},
  schedulePersonnelOverrides:{[month]:{}},scheduleRoleGroupList:()=>['A'],scheduleOrderNumber:x=>x,
  p79ScheduleWriteScope:()=>({token:'test',source:'offline',epoch:1,client:'test'}),approvedLeaveForEmployee:()=>null,p79LeaveCoverOnDay:()=>[],
  p79ScheduleBulkOverwriteStats:()=>({dangerous:false}),
  p79ScheduleVerifyBeforeWrite:async(m,v,rows,b)=>{preflights++;assert.equal(m,month);assert.equal(v,9);assert.deepEqual(copy(b),base);return {rows,revision:'fresh',digest:'a'.repeat(64)}},
  p79CreateScheduleSaveRequestId:()=> 'fixture-request',cloudPost:async x=>{posts.push(copy(x));return {ok:true}},
  p79ScheduleVerifyAfterWrite:async(m,rows)=>{readbacks++;return {rows}},p79ScheduleAcceptMergedSave:()=>true,
  p79ScheduleGroupHistoryCache:new Map(),localStorage:{setItem(){}},sessionStorage:{getItem:()=>null},P79Overtime:{KEY:'fixture'},
  window:{P79ScheduleRestSummary:{acceptRows(){}}},p79RefreshScheduleRestCounts(){},p79ScheduleRestClient:()=>({refresh(){}}),
  alert:x=>alerts.push(x),p79PendingOvertimeReport:null};
 vm.createContext(c);
 for(const [a,b] of [
  ['    function p79PreserveLinkedScheduleDays(','    function p79ApplySchedulePayload('],
  ['    function p79ScheduleStableObject(','    function p79ScheduleBulkOverwriteStats('],
  ['    function p79BuildScheduleOvertimeMeta(','    let p79PendingOvertimeReport='],
  ['    function p79ScheduleBuildLocalRows(','    async function saveScheduleEmployeesToCloud(']
 ])vm.runInContext(block(a,b),c);
 const real=c.p79BuildScheduleOvertimeMeta;c.p79BuildScheduleOvertimeMeta=(...args)=>{validation++;return real(...args)};
 const ok=await c.saveScheduleMonthToCloud(false,intent);
 return {ok,c,posts,validation,readbacks,preflights};
}
(async()=>{
 for(const intent of ['background','manual']){
  let r=await run(intent,null);assert.equal(r.ok,true,r.c.lastScheduleCloudError);assert.equal(r.validation,0,'unchanged historical overtime never revalidated');assert.equal(r.preflights,1);assert.equal(r.posts.length,1);assert.equal(r.readbacks,1);
  assert.equal(r.posts[0].schedules[0].schedule[imported],'中');assert.deepEqual(r.posts[0].schedules[0].schedule.__meta[existing],historical);assert.equal(r.posts[0].expectedRosterRevision,'fresh');assert.deepEqual(r.c.p79ScheduleEditBaseRows,base);
  r=await run(intent,'valid');assert.equal(r.ok,true,r.c.lastScheduleCloudError);assert.equal(r.validation,1);assert.equal(r.posts.length,1);assert.equal(r.posts[0].schedules[0].schedule.__meta[existing].overtimeReport.id,report.id);
  r=await run(intent,'invalid');assert.equal(r.ok,false);assert.equal(r.validation,1);assert.equal(r.preflights,0);assert.equal(r.posts.length,0);assert.match(r.c.lastScheduleCloudError,/請填有效且不同的加班開始、結束時間/);
 }
 console.log('PASS 2027-01 monthly save: manual/background existing report ID preserved, valid changed overtime validated, invalid blocked before POST; no real cloud writes');
})().catch(e=>{console.error(e);process.exitCode=1;});
