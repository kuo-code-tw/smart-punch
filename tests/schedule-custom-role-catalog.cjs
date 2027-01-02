'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const h=fs.readFileSync('schedule/index.html','utf8');
const a=h.indexOf('    function p79ScheduleValidCustomRole('),b=h.indexOf('    function p79ScheduleTitlePolicySignature(',a);
assert(a>=0&&b>a);
const month='2026-12',rows=[{empId:'A',month,role:'AQC',group:'A組',schedule:{'2026-12-01':'早',__meta:{'2026-12-01':{overtimeReport:{id:'OT'}}},__personnel:{role:'AQC',group:'A組'}}},{empId:'B',month,role:'領班',schedule:{'2026-12-01':'休'}}];
const ctx=new Function('rows','month','let p79ScheduleCloudRows=rows,p79ScheduleCanonicalOrg={jobTitles:["AQC","領班"]};const employees=[{role:"AQC"}],MAIN_ROLES=["AQC"],ALL_ROLE_ORDER=["領班","AQC"];const currentScheduleMonthKey=()=>month,p79ScheduleTitleHidden=()=>false,currentPort79SsoToken=()=>"T",p79ScheduleTitleKey=v=>String(v||"").trim().toUpperCase();let p79ScheduleRoleHistory=null;'+h.slice(a,b)+';return {valid:p79ScheduleValidCustomRole,attach:p79ScheduleAttachCustomRoles,read:p79ScheduleCustomRoles,view:p79ScheduleViewRoles,assign:p79ScheduleAssignableRoles,set:v=>p79ScheduleCloudRows=v,history:v=>p79ScheduleRoleHistory=v};')(rows,month);
const before=JSON.stringify(rows);
assert.equal(ctx.valid('組長'),'組長');assert.equal(ctx.valid('EMP_MGMT'),'');assert.equal(ctx.valid('<script>'),'');
const next=ctx.attach(rows,month,['組長','組長','副組長']);
assert.deepEqual(ctx.read(next,month),['組長','副組長']);assert.deepEqual(ctx.read(next,'2026-11'),[]);
assert.equal(JSON.stringify(rows),before);
assert.equal(next[0].schedule['2026-12-01'],'早');assert.equal(next[0].schedule.__meta['2026-12-01'].overtimeReport.id,'OT');assert.equal(next[0].schedule.__personnel.group,'A組');
ctx.set(next);assert(!ctx.view().includes('組長'),'empty roles do not create empty schedule tabs');assert(ctx.assign().includes('組長'));assert(ctx.assign().includes('副組長'));
ctx.set(rows);ctx.history({month,token:'T',roles:['組長','副組長']});
assert(ctx.assign().includes('組長'),'already populated month inherits cloud catalog as assignment options');
assert(ctx.assign().includes('副組長'),'zero-person title remains assignable');
ctx.history({month,token:'OTHER',roles:['組長']});assert(!ctx.assign().includes('組長'),'do not reuse another account catalog');
ctx.history({month:'2026-11',token:'T',roles:['組長']});assert(!ctx.assign().includes('組長'),'do not reuse another selected month catalog');
assert(h.includes('onclick="p79AddScheduleRole()"'));assert(h.includes('await p79ScheduleVerifyBeforeWrite(month,version,localSnapshot,baseRows)'));assert(h.includes('await p79ScheduleVerifyAfterWrite(month,schedules)'));
console.log('PASS month-scoped custom role persistence, zero-person choices, safe names, immutable roster and official write/read guards');
// A custom title with no assigned workers is already saved; repeated addition must not write again.
const start=h.indexOf('    async function p79AddScheduleRole('),end=h.indexOf('\n    }',start)+6;
let writes=0,notices=[];
const duplicate=new Function('env','with(env){'+h.slice(start,end)+';return p79AddScheduleRole} ')({
 p79ScheduleRoleAddBusy:false,requireScheduleEditLock:()=>true,currentScheduleMonthKey:()=>month,currentPort79SsoToken:()=> 'T',
 p79ScheduleHasOfficialData:()=>true,p79ScheduleSourceState:{kind:'live'},p79ScheduleCloudRows:next,
 prompt:()=> '組長',p79ScheduleValidCustomRole:ctx.valid,p79ScheduleTitleHidden:()=>false,p79ScheduleViewRoles:()=>['AQC'],
 p79ScheduleCurrentCustomRoles:()=>ctx.read(next,month),p79ScheduleTitleKey:v=>String(v).trim().toUpperCase(),
 alert:m=>notices.push(m),flushSchedulePendingWrites:async()=>{writes++;return true}
});
duplicate().then(result=>{assert.equal(result,false);assert.equal(writes,0);assert.match(notices[0],/已存在/);console.log('PASS duplicate empty custom role blocked before cloud writes');}).catch(e=>{console.error(e);process.exitCode=1});
