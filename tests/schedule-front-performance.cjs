const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const html=read('schedule/index.html'),evidence=read('assets/port79-schedule-rest-evidence.js'),cache=read('assets/port79-data-cache.js');
async function verify(){
  const pick=(s,start,end)=>{const a=s.indexOf(start),b=s.indexOf(end,a);assert.ok(a>=0&&b>a);return s.slice(a,b);};
  const delayCode=pick(html,'    function scheduleEditLockNextDelay()','    function scheduleNextEditLockPoll(');
  const delay=new Function('document','scheduleEditLockState','scheduleManualEditIntent','scheduleLockFailureCount','SCHEDULE_LOCK_HEARTBEAT_MS','SCHEDULE_LOCK_HIDDEN_POLL_MS','SCHEDULE_LOCK_WATCH_OTHER_MS','SCHEDULE_LOCK_FREE_POLL_MS',delayCode+';return scheduleEditLockNextDelay();');
  for(const [visibility,state,intent,failures,expected] of [
    ['visible',{},false,0,30000],['visible',{locked:true},false,0,10000],
    ['hidden',{mine:true},true,4,20000],['visible',{mine:true},true,4,20000],
    ['visible',{},false,4,120000],['visible',{locked:true},false,1,15000],
    ['hidden',{},false,0,30000],['visible',{},false,1,30000]
  ])assert.equal(delay({visibilityState:visibility},state,intent,failures,20000,30000,10000,30000),expected);
  assert.match(html,/SCHEDULE_LOCK_STATUS_TIMEOUT_MS = 12000/);
  assert.match(html,/scroll-snap-type:none/);
  assert.match(html,/main\.addEventListener\('scroll',queueViewport,\{passive:true\}\)/);
  assert.match(html,/cancelAnimationFrame\(scrollFrame\)/);
  assert.match(html,/cancelAnimationFrame\(geometryFrame\)/);
  assert.match(html,/p79ScheduleGroupHistoryCache\.size>6/);
  const geometry=pick(html,'      let geometryFrame=0','        pairs.length=0;');
  assert.ok(geometry.indexOf('const widths=')<geometry.indexOf("setStyle(fixed,'width'"));
  const folderCode=pick(cache,'function rememberFolderPayload(key,entry)','\n}',)+ '\n}';
  const folders=new Map();
  const add=new Function('window','folderKnownPayload',folderCode+';return rememberFolderPayload;')({P79ScheduleMemoryBudget:true},folders);
  for(let i=0;i<9;i++)add('k'+i,{data:'a'.repeat(10),savedAt:i});
  assert.equal(folders.size,6);assert.equal(folders.has('k0'),false);
  add('oversize',{data:'x'.repeat(1024*1024+1)});
  assert.equal(folders.has('oversize'),false);
  for(let i=0;i<5;i++)add('big'+i,{data:'x'.repeat(400000)});
  assert.ok([...folders.values()].reduce((n,e)=>n+2*e.data.length,0)<=2*1024*1024);
  const win={};new Function('window',evidence)(win);
  let month='2026-01',token='user-a',calls=0;
  const ctx={now:()=>Date.UTC(2026,11,6),token:()=>token,isCurrentMonth:m=>m===month,schedules:()=>[],employees:()=>[],leaveDates:()=>[],timestamp:()=>0,buildShifts:()=>({}),read:async m=>{calls++;return {ok:true,month:m,records:[]}},update:()=>{}};
  const client=win.P79ScheduleRestEvidence.create(ctx);
  for(let i=1;i<=8;i++){month='2026-'+String(i).padStart(2,'0');await client.refresh(month);}
  assert.equal(client.status('2026-01').token,undefined);
  assert.equal(client.status('2026-08').token,'user-a');
  assert.equal(client.status('2026-08').pending,false);
  assert.equal(client.status('2026-08').promise,null);
  assert.ok(calls<24);
  token='user-b';await client.refresh(month);
  assert.equal(client.status('2026-07').token,undefined);
  assert.equal(client.status(month).token,'user-b');
  console.log('Schedule frontend performance checks passed');
}
verify().catch(error=>{console.error(error);process.exitCode=1;});
