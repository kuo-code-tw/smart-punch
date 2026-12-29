'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('assets/port79-workhours-cache.js','utf8');
const month='2026-11';
async function run(changeAttendance){
 let metaReads=0;const calls=[],disk=new Map();
 const win={sessionStorage:{getItem:()=>''},Port79DataCache:{viewerKey:()=> 'A@admin',get:async k=>disk.get(k),put:async row=>{disk.set(row.key,row);return true;}},
 P79WorkhoursCacheContext:{token:()=> 'FIXTURE',url:()=> 'https://script.google.com/macros/s/FIXTURE/exec',canRead:()=>true}};
 win.fetch=async url=>{
  const u=new URL(url),action=u.searchParams.get('action'),m=u.searchParams.get('month');calls.push({action,m});
  const revisions=()=>({schema:1,dualDate:1,apiVersion:1,month,viewer:'A',scope:'all',employees:'E1',schedule:metaReads>=2?'S2':'S1',leave:'L1',attendance:changeAttendance&&metaReads>=2?'A2':'A1',attendanceDelta:changeAttendance&&metaReads>=2?'D2':'D1'});
  let result;
  if(action==='getOvertimeReportCacheMeta'){metaReads++;result={ok:true,month:m,viewer:'A',cacheSchemaVersion:1,version:metaReads>=2?'v2':'v1',revisions:revisions()};}
  else if(action==='getScheduleDataSecure'){const r=revisions();result={ok:true,month:m,revision:[r.schedule,r.leave,r.employees,m].join(':'),employees:[{empId:'A'}],schedules:[{empId:'A',month:m,schedule:{}}]};}
  else if(action==='getOvertimeConfig')result={ok:true,config:{}};
  else {const r=revisions();result={ok:true,month:m,revision:r.attendance,deltaSeq:r.attendanceDelta,records:[{id:m,empId:'A',timeStr:m.replace('-','/')+'/15 08:00:00'}]};}
  return {ok:true,json:async()=>result};
 };
 const ctx={window:win,URL,Date,Intl,Map,Set,Object,Array,JSON,String,Number,Promise,AbortController,setTimeout,clearTimeout};
 vm.createContext(ctx);vm.runInContext(src,ctx);
 const b=await win.P79WorkhoursCache.load(month);
 assert.equal(b.version,'v2');assert.equal(b.preview,false);assert.equal(disk.size,1);
 const months=win.P79WorkhoursCache.monthsFor(month).length;
 assert.equal(calls.filter(c=>c.action==='getScheduleDataSecure').length,2);
 assert.equal(calls.filter(c=>c.action==='getAttendanceMonthRaw').length,months*(changeAttendance?2:1));
 assert.equal(calls.filter(c=>c.action==='getOvertimeReportCacheMeta').length,3);
 return {calls:calls.length,months};
}
(async()=>{const schedule=await run(false),attendance=await run(true);
 console.log('PASS revision race: schedule-only '+schedule.calls+' GETs vs attendance changed '+attendance.calls+' GETs; no stale verification or writes to production');})().catch(e=>{console.error(e);process.exitCode=1});
