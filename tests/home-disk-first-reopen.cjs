'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const dataSource=fs.readFileSync('assets/port79-data-cache.js','utf8');
const workSource=fs.readFileSync('assets/port79-workhours-cache.js','utf8');
const autoSource=fs.readFileSync('assets/port79-browser-auto-start.js','utf8');
const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit'}).format(new Date());
const endpoint='https://script.google.com/macros/s/FIXTURE/exec';
const scope=JSON.stringify([{}, {}, {}]), viewer='QA@superadmin';
const session={empId:'QA',adminRole:'superadmin'};
const systems=['leave','schedule','efficiency','hr','attendance','workhours'];
const copy=x=>JSON.parse(JSON.stringify(x));
const savedAt=Date.now()-4*86400000;
const row=(sys,data)=>({key:viewer+'|system|'+sys,system:sys,kind:'system',displayScope:scope,cacheEndpoint:endpoint,savedAt,data:{ok:true,...data}});
const fixtures=()=>new Map([
 ['leave',row('leave',{employees:[],leaveRecords:[],leaveCoverAssignments:[]})],
 ['schedule',row('schedule',{month,employees:[],schedules:[],leaveRecords:[],leaveCoverAssignments:[],revision:'1:2:3:'+month})],
 ['efficiency',row('efficiency',{month,records:[],shipMasters:[],groups:[],assignments:[],revision:'1'})],
 ['hr',row('hr',{employees:[]})],
 ['attendance',row('attendance',{fullDatabase:true,months:[month],monthStats:[{month,ok:true}],records:[],employees:[]})],
]);
function setup(rows,workDisk=new Map(),overrides={}){
 const ss=new Map([['port79_user_session',JSON.stringify(session)],['port79_user_token','TEST']]);
 const local=new Map(),calls=[],writes=[],progress=[];
 const storage=m=>({getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v))});
 const win={GAS_URL:endpoint,navigator:{onLine:true},addEventListener(){},setInterval:()=>1,clearInterval(){},fetch:async u=>{calls.push(new URL(u).searchParams.get('action'));throw Error('unexpected cloud read')}};
 const c={window:win,sessionStorage:storage(ss),localStorage:storage(local),document:{},location:{pathname:'/',href:'https://example.invalid/'},URL,URLSearchParams,Request,Response,Blob,AbortController,Date,Intl,JSON,Map,Set,Promise,console,setTimeout,clearTimeout,rows,workDisk,writes,month};
 win.sessionStorage=c.sessionStorage;
 vm.createContext(c);
 vm.runInContext(dataSource.replace('window.Port79DataCache={',`getSystemSnapshot=async sys=>rows.get(sys)||null;
 get=async key=>workDisk.has(key)?JSON.parse(JSON.stringify(workDisk.get(key))):null;
 put=async row=>{writes.push(row);return true};
 ymNow=()=>month;
 window.Port79DataCache={`),c);
 vm.runInContext(workSource,c);
 win.Port79DataCache.flushFolder=async()=>{};
 win.Port79DataCache.getFolderSyncStatus=async()=>({state:'idle'});
 vm.runInContext(autoSource,c);
 const api=win.Port79DataCache;
 const bundleKey=viewer+'|system|workhours|verified-v1|'+encodeURIComponent(endpoint)+'|'+month;
 const bundle={schema:1,attendanceSourcesVersion:7,month,viewer,url:endpoint,localScope:scope,version:'v1',meta:{version:'v1'},config:{ok:true,config:{}},roster:{ok:true,month,employees:[],schedules:[]},raw:Object.fromEntries(win.P79WorkhoursCache.monthsFor(month).map(m=>[m,{ok:true,month:m,records:[]}]))};
 if(overrides.bundle!==false&&!workDisk.has(bundleKey))workDisk.set(bundleKey,{key:bundleKey,kind:'system',system:'workhours',savedAt,displayScope:scope,cacheEndpoint:endpoint,data:bundle});
 const run=(only=systems,extra={})=>api.downloadAll((...args)=>progress.push(args),{quickFirst:true,resumeExisting:true,historyOnDemand:true,prepareWorkhours:true,automaticStartup:true,localFirst:true,preferLocalStartup:true,systems:only,...extra});
 return {win,api,ss,local,calls,writes,progress,run,bundleKey,workDisk};
}
test('six complete persistent snapshots: fresh homepage contexts do not read cloud or rewrite disk',async()=>{
 const rows=fixtures(),disk=new Map();
 for(let i=0;i<3;i++){
  const x=setup(rows,disk);
  await x.win.P79BrowserStartup.start('TEST');
  const p=JSON.parse(x.local.get('p79BrowserCacheProgressV1'));
  assert.equal(p.phase,'complete');assert.equal(p.operation,'local');assert.equal(p.completed,6);
  assert.deepEqual(Object.values(p.states),Array(6).fill('reused'));
  assert.deepEqual(x.calls,[]);assert.deepEqual(x.writes,[]);
  assert.equal(rows.get('attendance').savedAt,savedAt);
  assert.equal(x.win.P79WorkhoursCache.verifiedRawMonths(month,'TEST'),null);
 }
});
test('missing/partial/dirty/wrong-scope/wrong-endpoint attendance is deferred, not marked verified or scanned',async()=>{
 for(const variant of ['missing','partial','dirty','scope','endpoint']){
  const rows=fixtures(),a=rows.get('attendance');
  if(variant==='missing')rows.delete('attendance');
  if(variant==='partial')a.data.monthStats=[];
  if(variant==='scope')a.displayScope='other';
  if(variant==='endpoint')a.cacheEndpoint='other';
  const x=setup(rows);
  if(variant==='dirty')x.ss.set('port79_cache_mutated_at',String(Date.now()));
  const [result]=await x.run(['attendance']);
  assert.equal(result.deferred,true,variant);assert.equal(result.reused,undefined);
  assert.deepEqual(x.calls,[]);assert.deepEqual(x.writes,[]);
 }
});
test('missing or changed-scope workhours bundle defers without raw or metadata cloud calls',async()=>{
 for(const mode of ['missing','scope','mutation']){
  const x=setup(fixtures(),new Map(),{bundle:mode!=='missing'});
  if(mode==='scope')x.workDisk.get(x.bundleKey).data.localScope='other';
  if(mode==='mutation')x.ss.set('port79_cache_mutated_at',String(Date.now()));
  const [result]=await x.run(['workhours']);
  assert.equal(result.deferred,true);assert.deepEqual(x.calls,[]);assert.deepEqual(x.writes,[]);
 }
});
test('manual attendance check still takes the authoritative cloud path (not homepage local reuse)',async()=>{
 const x=setup(fixtures());
 // The local display check is deliberately bypassed for explicit synchronization.
 const [result]=await x.run(['attendance'],{automaticStartup:false});
 assert.equal(result.ok,false);assert(x.calls.includes('getSyncMeta'));
});
test('homepage opt-in does not relax ordinary changed-scope basic data reads',async()=>{
 const rows=fixtures();rows.get('hr').displayScope='other';
 const x=setup(rows);
 const [result]=await x.run(['hr']);
 assert.equal(result.ok,false);assert(x.calls.length>0);assert.deepEqual(x.writes,[]);
});
