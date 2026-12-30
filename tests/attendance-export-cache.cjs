const fs=require('fs'),vm=require('vm'),a=require('assert/strict'),engine=require('../attendance/v6-engine.js');
const html=fs.readFileSync('attendance/index.html','utf8');
function fn(name){let i=html.indexOf('function '+name+'(');a(i>=0,name);if(html.slice(i-6,i)==='async ')i-=6;return html.slice(i,html.indexOf('\n        }',i)+10);}
const fixtures={'2026-09':[{id:'i',empId:'E',status:'上班簽到',timeStr:'2026/09/30 23:35'}],'2026-10':[{id:'o',empId:'E',status:'下班簽退',timeStr:'2026/10/01 07:45'},{id:'i2',empId:'E',status:'上班簽到',timeStr:'2026/10/15 08:00'},{id:'o2',empId:'E',status:'下班簽退',timeStr:'2026/10/15 16:00'},{id:'i3',empId:'E',status:'上班簽到',timeStr:'2026/10/31 23:35'}],'2026-11':[{id:'o3',empId:'E',status:'下班簽退',timeStr:'2026/11/01 07:45'}]};
function setup(){let token='T',viewer='A@admin',network=0,deltas=0,builds=0;const saved=[],hits=new Map(Object.entries(fixtures).map(([month,records])=>[month,{data:{ok:true,month,records},savedAt:1234}]));
 const cache={viewerKey:()=>viewer,getExportSnapshot:async(action,month,options)=>{a.equal(options.versionCheckOnly,true);return action==='getAttendanceMonthRaw'?hits.get(month)||null:null},readMonthDelta:async(action,month,prior,options)=>{deltas++;a.equal(action,'getAttendanceMonthRaw');a.equal(options.credential,'T');return {ok:true,month,records:fixtures[month]||[]}},storeExportSnapshot:async(...args)=>saved.push(args)};
 const c={Date,Intl,URL,console,window:{Port79DataCache:cache,P79AttendanceV6:{buildShifts:rows=>{builds++;return engine.buildShifts(rows)}}},getActiveGasUrl:()=> 'https://example.invalid/',getAttendanceEmployeeMasterToken:()=>token,getTodayAttendanceIso:()=> '2026-12-01',normalizeAttendanceRecordIdentifiers:r=>r,getAttendanceDateKey:t=>engine.normalizeTime(t).split(' ')[0],shiftAttendanceMonthKey:(m,n)=>{const d=new Date(Number(m.slice(0,4)),Number(m.slice(5))-1+n,1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')},fetchGasJsonWithRetry:async url=>{network++;const month=new URL(url).searchParams.get('month');return {ok:true,month,records:fixtures[month]||[]}}};
 vm.createContext(c);for(const name of ['p79ReadAttendanceExportSource','p79ReadAttendanceExportMonth','p79ReadAttendanceExportScope','p79SelectAttendanceExportShifts'])vm.runInContext(fn(name),c);
 return {c,hits,saved,cache,network:()=>network,deltas:()=>deltas,builds:()=>builds,change:()=>{token='OTHER';viewer='B@admin'}};
}
(async()=>{
 let x=setup(),sources=[];const scope=await x.c.p79ReadAttendanceExportScope('2026-10',{preferCache:true,sources});a.equal(x.network(),0,'no full month download when delta succeeds');a.equal(x.deltas(),3,'every required cached month is verified live');a.equal(x.builds(),1);a.equal(sources.length,3);a(sources.every(s=>s.source==='雲端增量核對'&&s.cacheSavedAt===1234&&s.savedAt>=1234));
 const selected=x.c.p79SelectAttendanceExportShifts(scope.source,'2026-10','2026-10-01','2026-10-31',scope.shifts);a.deepEqual(Array.from(selected,r=>r.id).sort(),['i2','i3','o2','o3']);a.equal(x.builds(),1,'date filtering does not rebuild attendance pairs');
 x=setup();x.hits.delete('2026-11');await x.c.p79ReadAttendanceExportScope('2026-10',{preferCache:true});a.equal(x.network(),1,'only missing boundary month fetched');a.equal(x.saved.length,3);a.equal(x.deltas(),2);
 x=setup();await x.c.p79ReadAttendanceExportScope('2026-10',{preferCache:false});a.equal(x.network(),3,'latest cloud option bypasses all cache');a.equal(x.deltas(),0);
 x=setup();const narrow=await x.c.p79ReadAttendanceExportScope('2026-10',{preferCache:false,start:'2026-10-15',end:'2026-10-15'});a.equal(x.network(),1,'middle-of-month range does not download adjacent months');a.deepEqual(Array.from(x.c.p79SelectAttendanceExportShifts(narrow.source,'2026-10','2026-10-15','2026-10-15',narrow.shifts),r=>r.id),['i2','o2']);
 x=setup();const original=x.cache.getExportSnapshot;x.cache.getExportSnapshot=async(...args)=>{const result=await original(...args);x.change();return result};await a.rejects(x.c.p79ReadAttendanceExportMonth('2026-10',{preferCache:true}),/登入狀態/);
 x=setup();x.hits.clear();x.c.fetchGasJsonWithRetry=async()=>{throw Error('offline')};await a.rejects(x.c.p79ReadAttendanceExportScope('2026-10',{preferCache:true}),/offline/);
 // Reproduce the reported December export: baseline stops at the 28th;
 // the 29th/30th must be acquired even when the prior month has some punches.
 x=setup();const month='2026-12',punch=(id,d,status,time)=>({id,empId:'E',status,timeStr:'2026/12/'+d+' '+time});
 const stale=[punch('28i',28,'上班簽到','07:40'),punch('28o',28,'下班簽退','15:45'),punch('deleted',28,'下班簽退','16:00')];
 const verified=[stale[0],{...stale[1],timeStr:'2026/12/28 15:50'},punch('29i',29,'上班簽到','07:40'),punch('29o',29,'下班簽退','15:45'),punch('30i',30,'上班簽到','07:40')];
 x.hits.set(month,{data:{ok:true,month,records:stale},savedAt:1234});
 x.cache.readMonthDelta=async(action,m,prior)=>{a.equal(m,month);a.equal(prior.records,stale);return {ok:true,month,records:verified};};
 const december=await x.c.p79ReadAttendanceExportScope(month,{preferCache:true,start:month+'-28',end:month+'-30'});
 a.equal(x.network(),0);a.deepEqual(Array.from(december.records,r=>r.id).sort(),['28i','28o','29i','29o','30i']);a.equal(december.records.find(r=>r.id==='28o').timeStr,'2026/12/28 15:50:00');
 a.equal(stale.length,3);a.equal(stale[1].timeStr,'2026/12/28 15:45');
 x=setup();x.cache.readMonthDelta=async()=>null;await x.c.p79ReadAttendanceExportMonth('2026-10',{preferCache:true});a.equal(x.network(),1,'legacy server fallback is one fresh GET');
 x=setup();x.cache.readMonthDelta=async()=>{throw Error('quota/timeout')};await a.rejects(x.c.p79ReadAttendanceExportMonth('2026-10',{preferCache:true}),/quota\/timeout/);a.equal(x.network(),0);a.equal(x.saved.length,0,'no stale export or re-download upon a failed verification');
 x=setup();x.cache.readMonthDelta=async()=>({ok:true,month:'2026-10',records:[],complete:false});await a.rejects(x.c.p79ReadAttendanceExportMonth('2026-10',{preferCache:true}),/核對未完成/);
 x=setup();x.cache.readMonthDelta=async()=>{x.change();return {ok:true,month:'2026-10',records:[]}};await a.rejects(x.c.p79ReadAttendanceExportMonth('2026-10',{preferCache:true}),/登入狀態/);
 x=setup();x.cache.readMonthDelta=async()=>({ok:true,month:'2026-10',records:[]});const empty=await x.c.p79ReadAttendanceExportMonth('2026-10',{preferCache:true});a.equal(empty.length,0);a.equal(x.network(),0,'confirmed empty is not stale');
 a(html.includes('id="exportPreferCache" type="checkbox" checked'));a(html.includes("'資料來源與快取時間'"));
 console.log('PASS export uses live row deltas, latest dates, edits/deletions, boundary months, legacy fallback, account changes and failed verification');
})().catch(e=>{console.error(e);process.exitCode=1});
