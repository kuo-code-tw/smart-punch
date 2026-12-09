'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {createHash,webcrypto}=require('node:crypto');
const source=fs.readFileSync('assets/port79-data-cache.js','utf8');
const start=source.indexOf('function monthRowCanonical(');
const canonical=source.slice(start,source.indexOf('const monthDeltaUnsupported',start));
const core=source.slice(source.indexOf('function attendanceRecordStableKey('),source.indexOf('// Browser/WebView2 quick warm-up'));
const months=Array.from({length:22},(_,i)=>(2024+Math.floor(i/12))+'-'+String(i%12+1).padStart(2,'0'));
const employees=[{empId:'TEST'}],endpoint='https://example.invalid/test',changed=months[17];
const fixture=months.map(month=>({month,history:[{id:month+'-old',timeStr:month+'-01 08:00'}],direct:[]}));
const key=m=>'fixture|system|attendance|checkpoint|'+m;
async function verify({unavailable=false,shiftDuringRead=false,change=true,priority=false}={}){
 const emptyFuture='2027-01', newer=months.at(-1), catalog=priority?[...months,emptyFuture]:months;
 const checkpoints=new Map(fixture.map(data=>[key(data.month),{key:key(data.month),kind:'system',system:'attendance',displayScope:'scope',cacheEndpoint:endpoint,
  savedAt:Date.now(),data:{...data,checkpointSchema:3,readAt:Date.now(),masterSignature:JSON.stringify(employees),sourceRevision:'OLD'}}]));
 const originalCheckpoints=new Map(checkpoints);
 const snapshots=[],reads=[],progress=[],applied=[];
 const old={cacheEndpoint:endpoint,displayScope:'scope',data:{fullDatabase:true,sourceRevision:'OLD',records:fixture.flatMap(p=>p.history),months,employees}};
 const live=Object.fromEntries(fixture.map(p=>[p.month,change&&(p.month===changed||priority&&p.month===newer)?{...p,history:[{id:p.month+'-new',timeStr:p.month+'-01 09:00'}]}:p]));
 if(priority)live[emptyFuture]={history:[],direct:[]};
 let meta=0,versionReads=0;
 const ctx=vm.createContext({
  window:{crypto:webcrypto},TextEncoder,btoa,AbortController,Date,Response,setTimeout,clearTimeout,console,
  token:()=> 'test',viewerKey:()=> 'fixture',displayScope:()=> 'scope',mutationStamp:()=>0,gasUrl:()=>endpoint,
  ymNow:()=> '2026-12',systemKey:s=>'fixture|system|'+s,currentViewerRow:r=>r.key.startsWith('fixture|'),get:async k=>checkpoints.get(k),
  put:async row=>{checkpoints.set(row.key,row);},safeSize:()=>0,
  getDisplaySnapshot:async()=>old,getSystemSnapshot:async()=>old,
  fetchJson:async action=>{
   if(action==='getSyncMeta')return {revision:shiftDuringRead&&meta++===0?'R1':'R2'};
   if(action==='getAttendanceMonths')return {months:catalog};
   if(action==='getAttendanceEmployeeMaster')return {employees};
   assert.fail('must not fetch full month: '+action);
  },
  rawFetch:async(url,opts)=>{
   assert.equal(url,endpoint);
   const body=JSON.parse(opts.body);assert.deepEqual(body.months,catalog);versionReads++;
   if(unavailable)return new Response('{}',{status:501});
   const digest=rows=>createHash('sha256').update(ctx.monthRowCanonical(rows)).digest('base64url');
   return new Response(JSON.stringify({ok:true,attendanceMonthVersions:1,versions:Object.fromEntries(catalog.map(m=>[m,{history:digest(live[m].history),direct:digest(live[m].direct)}]))}));
  },
  readMonthDelta:async(action,month)=>{
   reads.push([action,month]);
   return {ok:true,month,records:live[month][action==='getAttendanceMainDirect'?'direct':'history']};
  },
  saveSystemSnapshot:async(sys,data)=>snapshots.push([sys,data])
 });
 ctx.window.p79ApplyAttendanceFullCache=async data=>applied.push(data);
 vm.runInContext(canonical+'\n'+core,ctx);
 const result=await ctx.readAttendanceDatabase('attendance',(...args)=>progress.push(args),{checkOnly:true,resumeExisting:true});
 if(unavailable){
  assert.equal(result.monthVersionsUnavailable,true);assert.equal(snapshots.length,0);assert.equal(applied.length,0);assert.deepEqual(reads,[]);assert.deepEqual(checkpoints,originalCheckpoints);return;
 }
 assert.equal(result.sourceRevision,'R2');
 assert.equal(result.records.length,22);assert.equal(snapshots.length,2);assert.equal(applied.length,1);
 const expectedMonths=priority?[newer,changed]:change?[changed]:[];
 assert.deepEqual(reads,expectedMonths.flatMap(m=>[['getAttendanceMonthData',m],['getAttendanceMainDirect',m]]));
 for(const month of months.filter(m=>!expectedMonths.includes(m))){
  assert.strictEqual(checkpoints.get(key(month)),originalCheckpoints.get(key(month)),'unchanged month checkpoint is reused without rewriting');
 }
 assert.equal(versionReads,shiftDuringRead?2:1);
 const monthsRead=progress.filter(p=>p[3]==='month');
 assert.equal(monthsRead.length,expectedMonths.length);
 if(priority){assert.equal(result.monthStats.at(-1).count,0);assert(progress.some(p=>p[4]?.includes('略過 1 個未來空月份')));}
 if(change){assert.equal(monthsRead[0][2],expectedMonths.length);assert(result.records.some(r=>r.id===changed+'-new'));assert(!result.records.some(r=>r.id===changed+'-old'));}
 assert(old.data.records.some(r=>r.id===changed+'-old'));
}
(async()=>{
 await verify({change:false});await verify({shiftDuringRead:true});await verify({unavailable:true});await verify({priority:true});
 console.log('PASS attendance resume: 22 unchanged months make no detail requests, one change syncs once across a revision change, unavailable manifest preserves cache, newest changed month first, future empty tab ignored');
})().catch(e=>{console.error(e);process.exitCode=1;});
