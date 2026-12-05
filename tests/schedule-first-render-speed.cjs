const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
function fn(name){let a=html.indexOf('function '+name+'(');assert(a>=0,name);if(html.slice(a-6,a)==='async ')a-=6;return html.slice(a,html.indexOf('\n    }',a)+6)}
const events=[];
const c={Date,console,setTimeout,document:{getElementById:()=>({value:'2026-10'})},isGasUrlConfigured:()=>true,port79ScheduleAutoSyncBusy:false,port79ScheduleDirty:false,scheduleSaveTimer:null,personnelSaveTimer:null,port79ScheduleWriteInFlight:null,p79ScheduleProtectLocalUntil:0,port79ScheduleLastAutoSyncAt:0,loadCloudData:async()=>{events.push('cloud');return true},initDefaultScheduleData:()=>events.push('init'),buildRoleTabsAndRender:()=>events.push('render'),scheduleEditLockState:{mine:true},p79ApplyNoPunchRestFromOfficial:()=>{events.push('attendance');return Promise.resolve(2)},saveScheduleMonthToCloud:async()=>{events.push('save');return true},currentScheduleMonthKey:()=> '2026-10'};
vm.createContext(c);vm.runInContext('let p79ScheduleBackgroundFailureCount=0,p79ScheduleBackgroundRetryAt=0;const p79ScheduleNoPunchTasks=new Map();' +html.split('\n').find(line=>line.includes('function p79SchedulePassiveReason('))+'\n'+fn('p79QueueScheduleNoPunchReconcile')+';'+fn('loadScheduleCloudWithRetryOnce'),c);
(async()=>{
 for(const reason of ['login','manual']){
  events.length=0;
  assert.equal(await c.loadScheduleCloudWithRetryOnce(reason,1),true);
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(events,['cloud','render'],'display the official roster once without fabricating defaults or starting a passive write');
 }
 assert.equal(await c.p79QueueScheduleNoPunchReconcile('2026-10'),0,'the read-only guard suppresses background no-punch writes');
 assert(!events.includes('attendance')&&!events.includes('save'));
 const apply=fn('p79ApplyNoPunchRestFromOfficial');assert(apply.includes('requestMutationVersion!==p79ScheduleLocalMutationVersion'));assert(apply.includes('port79ScheduleWriteInFlight'));
 console.log('PASS login and manual roster render once, passive writes blocked, local edit guards preserved');
})().catch(e=>{console.error(e);process.exitCode=1});
