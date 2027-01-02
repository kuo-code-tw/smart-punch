const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const {webcrypto,createHash}=require('node:crypto');
const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value!==null&&typeof value==='object'?'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}':JSON.stringify(value);
const hash=rows=>createHash('sha256').update(canonical(rows)).digest('base64url');
const source=fs.readFileSync(require('path').join(__dirname,'../assets/port79-data-cache.js'),'utf8');
function setup(override, delta){
 const calls=[],snapshots=[],applied=[],checkpoints=new Map();const values=new Map([['port79_user_token','private-test-token'],['port79_user_session',JSON.stringify({empId:'QA',adminRole:'admin'})]]);
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,String(v))};
 const fixture=(action,month)=>action==='getSyncMeta'?{ok:true,revision:'R1'}:action==='getAttendanceMonths'?{ok:true,months:['2026-09','2026-10']}:action==='getAttendanceEmployeeMaster'?{ok:true,employees:[{empId:'QA'}]}:{ok:true,records:[{id:month+'-base'},...(action==='getAttendanceMainDirect'?[{id:month+'-direct'}]:[])]};
 const ctx={URL,URLSearchParams,Request,Response,Blob,AbortController,Date,JSON,Map,Set,Promise,console,setTimeout,clearTimeout,document:{},sessionStorage:storage,localStorage:storage,location:{pathname:'/smart-punch/hr/',href:'https://example.invalid/smart-punch/hr/'},snapshots,applied,checkpoints,cachedFullRow:null,window:{GAS_URL:'https://script.google.com/macros/s/TEST/exec',fetch:async(input,init)=>{if(init?.method==='POST'&&delta)return new Response(JSON.stringify(delta(JSON.parse(init.body))));const u=new URL(input),a=u.searchParams.get('action'),m=u.searchParams.get('month');calls.push(u);const d=u.searchParams.get('token')!=='private-test-token'?{ok:false,error:'未登入'}:override?.(a,m)??fixture(a,m);return new Response(JSON.stringify(d),{status:200})}}};
 vm.createContext(ctx);vm.runInContext(source.replace('window.Port79DataCache={','storeApi=async()=>{};get=async key=>checkpoints.get(key)||null;put=async row=>checkpoints.set(row.key,row);getDisplaySnapshot=async()=>cachedFullRow;saveSystemSnapshot=async(sys,data)=>{snapshots.push({sys,data});if(sys==="attendance")cachedFullRow={data,cacheEndpoint:gasUrl(),displayScope:displayScope()};return data};applyAttendanceSnapshotToPage=async(data)=>applied.push(data);window.Port79DataCache={testBuildUrl:buildUrl,'),ctx);
 return {api:ctx.window.Port79DataCache,calls,snapshots,applied,ctx};
}
let passed=0;async function test(name,f){await f();passed++;console.log('PASS '+name)}
(async()=>{
 await test('all full download requests carry login credentials, both snapshots saved only after completion',async()=>{const x=setup();const d=await x.api.downloadSystem('attendance');assert.equal(d.recordCount,4);assert.equal(d.employeeCount,1);assert.equal(x.calls.length,8);assert(x.calls.every(u=>u.searchParams.get('token')==='private-test-token'));assert.deepEqual(x.snapshots.map(x=>x.sys),['attendance','workhours']);assert.equal(x.applied.length,1)});
 await test('workhours uses the same authenticated downloader and populates both cards',async()=>{const x=setup();await x.api.downloadSystem('workhours');assert.equal(x.snapshots.length,2);assert.equal(x.applied.length,1)});
 await test('failed month preserves old complete snapshots and reports actual month and reason',async()=>{const x=setup((a,m)=>a==='getAttendanceMonthData'&&m==='2026-09'?{ok:false,error:'月份讀取逾時'}:null);await assert.rejects(x.api.downloadSystem('attendance'),/月份讀取逾時/);assert.equal(x.snapshots.length,0);assert.equal(x.applied.length,0);assert(x.calls.some(u=>u.searchParams.get('month')==='2026-09'&&u.searchParams.get('action')==='getAttendanceMonthData'))});
 await test('failed main direct source cannot be presented as a complete download',async()=>{const x=setup(a=>a==='getAttendanceMainDirect'?{ok:false,error:'主表無法讀取'}:null);await assert.rejects(x.api.downloadSystem('workhours'),/主表無法讀取/);assert.equal(x.snapshots.length,0)});
 await test('malformed catalog, master or month payload does not turn into empty success',async()=>{for(const action of ['getAttendanceMonths','getAttendanceEmployeeMaster','getAttendanceMonthData','getAttendanceMainDirect']){const x=setup(a=>a===action?{ok:true}:null);await assert.rejects(x.api.downloadSystem('attendance'),/格式不正確/);assert.equal(x.snapshots.length,0)}});
 await test('legitimately empty month remains a valid download',async()=>{const x=setup(a=>['getAttendanceMonthData','getAttendanceMainDirect'].includes(a)?{ok:true,records:[]}:null);const d=await x.api.downloadSystem('attendance');assert.equal(d.recordCount,0);assert.equal(x.snapshots.length,2)});
 await test('default auth injection preserves explicit credentials and does not leak to other origins',()=>{const x=setup(),url=p=>new URL(x.api.testBuildUrl('getAttendanceMonths',p));assert.equal(url({}).searchParams.get('token'),'private-test-token');assert.equal(url({gcToken:'explicit'}).searchParams.has('token'),false);x.ctx.window.GAS_URL='https://other.invalid/api';assert.equal(url({}).searchParams.has('token'),false)});
 await test('shared full-download failure is not retried for the second card and later systems continue',async()=>{const x=setup(a=>a==='getAttendanceMonths'?{ok:false,error:'未授權'}:null);const r=await x.api.downloadAll();assert.equal(x.calls.filter(u=>u.searchParams.get('action')==='getAttendanceMonths').length,1);assert.equal(r[0].ok,false);assert.equal(r[1].ok,false);assert(r.some(x=>x.system==='hr'&&x.ok));assert.equal(x.snapshots.length,0)});
 await test('an unchanged cloud revision reuses the complete database without downloading months again',async()=>{
  const x=setup(a=>a==='getSyncMeta'?{ok:true,revision:'R1'}:null);await x.api.downloadSystem('attendance');const count=x.calls.length;
  const d=await x.api.downloadSystem('attendance');assert.equal(d.reusedCache,true);assert.equal(x.calls.length-count,4);
  assert.equal(x.calls.filter(u=>u.searchParams.get('action')==='getAttendanceMonthData').length,2);
  assert.equal(x.snapshots.length,4,'verified unchanged cache renews both local snapshots');
 });
 await test('changed revisions and changed employee scope trigger a full read',async()=>{
  let revision='R1';const x=setup(a=>a==='getSyncMeta'?{ok:true,revision}:null);await x.api.downloadSystem('attendance');revision='R2';
  const d=await x.api.downloadSystem('attendance');assert(!d.reusedCache);assert.equal(x.calls.filter(u=>u.searchParams.get('action')==='getAttendanceMonthData').length,4);
  x.ctx.sessionStorage.setItem('port79_user_session',JSON.stringify({empId:'QA',adminRole:'admin',dataScope:{attendance:['D']}}));
  assert(!(await x.api.downloadSystem('attendance')).reusedCache);
 });
 await test('automatic startup applies row deltas to its saved database without GET month downloads',async()=>{
  let revision='R1';
  const deltaCalls=[];
  const x=setup((action,month)=>{
   if(action==='getSyncMeta')return {ok:true,revision};
   if(action==='getAttendanceMonthData')return {ok:true,records:[{id:month,timeStr:month+'-10 08:00'}]};
   if(action==='getAttendanceMainDirect')return {ok:true,records:[{id:month+'-direct',timeStr:month+'-10 17:00'}]};
  },data=>{
   deltaCalls.push(data);
   assert.equal(data.token,'private-test-token');
   if(data.read==='getAttendanceMonthVersions'){deltaCalls.pop();return {ok:true,attendanceMonthVersions:1,versions:{'2026-09':{history:hash([{id:'updated',timeStr:'2026-09-10 08:00'}]),direct:hash([{id:'2026-09-direct',timeStr:'2026-09-10 17:00'}])},'2026-10':{history:hash([{id:'2026-10',timeStr:'2026-10-10 08:00'}]),direct:hash([{id:'2026-10-direct',timeStr:'2026-10-10 17:00'}])}}};}
   assert(data.manifest.records.length>0);
   const records=data.read==='getAttendanceMainDirect'?[-1]:
    data.month==='2026-09'?[{id:'updated',timeStr:'2026-09-10 08:00'}]:[-2];
   return {ok:true,month:data.month,rowDelta:{version:1,changes:{records}}};
  });
  await x.api.downloadSystem('attendance');
  const fullReads=x.calls.filter(u=>['getAttendanceMonthData','getAttendanceMainDirect'].includes(u.searchParams.get('action'))).length;
  revision='R2';
  Object.assign(x.ctx,{TextEncoder,btoa});x.ctx.window.crypto=webcrypto;
  const result=await x.api.downloadAll(null,{automaticStartup:true,systems:['attendance']});
  assert.equal(result[0].ok,true);
  assert.equal(result[0].deferred,undefined);
  assert.equal(deltaCalls.length,2,'only changed month reads both authoritative sources');
  const current=x.snapshots.filter(row=>row.sys==='attendance').at(-1).data;
  assert.equal(current.sourceRevision,'R2');
  assert.equal(current.records.map(row=>row.id).join(','),'updated,2026-09-direct,2026-10,2026-10-direct');
  assert.equal(x.calls.filter(u=>['getAttendanceMonthData','getAttendanceMainDirect'].includes(u.searchParams.get('action'))).length,fullReads);
 });
 await test('previously empty direct source can receive a new punch without GET fallback',async()=>{
  let revision='R1';const post=[];
  const oldHistory=m=>[{id:m,timeStr:m+'-10 08:00'}],newDirect=[{id:'NEW-DIRECT',timeStr:'2026-09-10 17:00'}];
  const x=setup((action,m)=>action==='getSyncMeta'?{ok:true,revision}:action==='getAttendanceMonthData'?{ok:true,records:oldHistory(m)}:action==='getAttendanceMainDirect'?{ok:true,records:[]}:null,data=>{
   post.push(data.read+'|'+data.month);
   if(data.read==='getAttendanceMonthVersions')return {ok:true,attendanceMonthVersions:1,versions:{'2026-09':{history:hash(oldHistory('2026-09')),direct:hash(newDirect)},'2026-10':{history:hash(oldHistory('2026-10')),direct:hash([])}}};
   if(data.read==='getAttendanceMainDirect'){assert.deepEqual(data.manifest,{});return {ok:true,month:data.month,records:newDirect,rowDelta:{version:1,changes:{}}};}
   return {ok:true,month:data.month,rowDelta:{version:1,changes:{records:[-1]}}};
  });
  await x.api.downloadSystem('attendance');const before=x.calls.filter(u=>['getAttendanceMonthData','getAttendanceMainDirect'].includes(u.searchParams.get('action'))).length;
  revision='R2';Object.assign(x.ctx,{TextEncoder,btoa});x.ctx.window.crypto=webcrypto;
  const result=await x.api.downloadAll(null,{automaticStartup:true,systems:['attendance']});
  assert.equal(result[0].ok,true);assert(!result[0].deferred);
  const latest=x.snapshots.filter(x=>x.sys==='attendance').at(-1).data;
  assert.equal(latest.sourceRevision,'R2');assert(latest.records.some(r=>r.id==='NEW-DIRECT'));assert.equal(post.length,3,'one manifest plus two changed-month sources');
  assert.equal(x.calls.filter(u=>['getAttendanceMonthData','getAttendanceMainDirect'].includes(u.searchParams.get('action'))).length,before);
 });
 await test('missing or changing metadata never validates the complete cache',async()=>{
  const x=setup(a=>a==='getSyncMeta'?{ok:true}:null);assert((await x.api.downloadSystem('attendance')).deferred);assert.equal(x.snapshots.length,0);
  let n=0;const y=setup(a=>a==='getSyncMeta'?{ok:true,revision:'R'+(++n)}:null);assert((await y.api.downloadSystem('attendance')).deferred);assert.equal(y.snapshots.length,0);
 });
 await test('two simultaneous attendance/workhours download actions share one full read',async()=>{
  const x=setup();await Promise.all([x.api.downloadSystem('attendance'),x.api.downloadSystem('workhours')]);assert.equal(x.calls.filter(u=>u.searchParams.get('action')==='getAttendanceMonths').length,1);
 });
 console.log(JSON.stringify({passed,scope:'Authenticated download and incomplete-data regression; no live cloud calls'}));
})().catch(e=>{console.error(e);process.exitCode=1});
