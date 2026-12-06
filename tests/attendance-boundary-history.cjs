const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync('attendance/index.html','utf8');
const start=html.indexOf('  function p79BoundaryArchiveSupplement(');
const end=html.indexOf('\n  async function syncMonth(',start);
assert(start>=0&&end>start,'load the actual center-aware boundary reader');
const source=html.slice(start,end);
const entryStart=html.indexOf('  try{loadAttendanceBoundaryMonthsFromCloud=async (month)=>{'),entryEnd=html.indexOf('\n  };}catch(e){}',entryStart);
assert(entryStart>=0&&entryEnd>entryStart,'load the actual legacy boundary entry point');
const engine=require('../attendance/v6-engine.js');
(async()=>{
 const primary={id:'1',empId:'E1',attNo:'1',timeStr:'2026/09/30 23:33',status:'上班簽到'};
 let raw=[],history=[primary,{...primary,id:'OLD',timeStr:'2026/09/01 07:35'}],failHistory=false;
 const calls=[];const c={Date,Promise,Set,String,Error,p79AttendancePreciseVersion:(a,b)=> !/\d:\d/.test(a.timeStr)&&/\d:\d/.test(b.timeStr)&&a.id===b.id?b:null,selectedMonth:()=> '2026-10',normRows:r=>r||[],getAttendanceDateKey:v=>String(v||'').slice(0,10),stableAliasKeys:r=>['ID:'+r.id+'|'+r.status,'EVENT:'+r.empId+'|'+r.timeStr+'|'+r.status],isLocallyDeletedAttendanceRecord:()=>false,isManuallyEditedAttendanceRecord:r=>!!r.manuallyEdited,readApi:async(action,params)=>{calls.push([action,params]);if(failHistory)throw Error('offline');return {ok:true,records:action==='historyGetMonthData'?history:raw}}};
 // Load the actual production merge, not a fake merge that could mask a data safety regression.
 const mergeStart=html.indexOf('  function normRows(rows){'),mergeEnd=html.indexOf('  let p79V2PersistTimer=',mergeStart);
 const preciseStart=html.indexOf('        function p79AttendancePreciseVersion('),preciseEnd=html.indexOf('\n        }',preciseStart)+10;
 assert(mergeStart>=0&&mergeEnd>mergeStart&&preciseStart>=0&&preciseEnd>preciseStart);
 Object.assign(c,{normalizeAttendanceRecordIdentifiers:r=>r,getAttendanceRecordType:r=>String(r.status).includes('上班')?'IN':'OUT',
  normalizeImportedAttendanceTime:v=>/\d{1,2}:\d{2}/.test(String(v||''))?String(v):'',
  getAttendanceImportEventKey:r=>r.sourceEventKey||'',stripManualPairSuffixFromEventKey:v=>v});
 vm.createContext(c);vm.runInContext(html.slice(preciseStart,preciseEnd)+'\n'+html.slice(mergeStart,mergeEnd)+'\n'+source,c);
 const requested=[],applied=[];const entry={validMonth:()=>true,selectedMonth:()=> '2026-10',shiftAttendanceMonthKey:(_m,n)=>n<0?'2026-09':'2026-11',fetchBoundaryMonth:async (edge,center)=>{requested.push([edge,center]);return [{id:edge}]},applyMonth:(month,rows)=>applied.push([month,rows.length])};
 vm.createContext(entry);vm.runInContext(html.slice(entryStart,entryEnd)+'\n  };}catch(e){}',entry);
 await entry.loadAttendanceBoundaryMonthsFromCloud('2026-10');
 assert.deepEqual(requested,[['2026-09','2026-10'],['2026-11','2026-10']],'both legacy entry reads receive selected center month');
 assert.deepEqual(applied,[['2026-09',1],['2026-11',1]]);
 console.log('PASS center month supplied to both legacy boundary reads');
 let rows=await c.fetchBoundaryMonth('2026-09','2026-10');assert.equal(rows.length,1);assert.equal(rows[0].timeStr,primary.timeStr);assert(calls.some(x=>x[0]==='historyGetMonthData'&&x[1].type==='attendance'));
 const pair=engine.buildShifts([...rows,{id:'2',empId:'E1',attNo:'1',timeStr:'2026/10/01 07:49',status:'下班簽退'}]);assert.equal(pair.length,1);assert(pair[0].clockIn&&pair[0].clockOut);assert.equal(pair[0].clockOut.timeStr,'2026/10/01 07:49:00');
 raw=[{...primary,timeStr:'2026/09/30'}];history=[primary];rows=await c.fetchBoundaryMonth('2026-09','2026-10');assert.equal(rows[0].timeStr,primary.timeStr,'archive may restore only missing time precision for same event');
 raw=[{...primary,note:'official',sourceEventKey:'verified-source-event'}];history=[{...primary,sourceEventKey:'verified-source-event',timeStr:'2026/09/30 22:00',manuallyEdited:true}];rows=await c.fetchBoundaryMonth('2026-09','2026-10');assert.equal(rows.length,1);assert.equal(rows[0].note,'official','archived version of a proven identical source event cannot override official row');
 assert.equal(rows[0].timeStr,primary.timeStr);
 raw=[{...primary,note:'official'}];history=[{...primary,timeStr:'2026/09/30 22:00',manuallyEdited:true}];rows=await c.fetchBoundaryMonth('2026-09','2026-10');assert.equal(rows.length,2,'reused ID without shared source evidence cannot erase a distinct timed event');
 raw=[primary,{...primary,id:'3',status:'下班簽退',timeStr:'2026/09/30 23:59'}];history=[];assert.equal((await c.fetchBoundaryMonth('2026-09','2026-10')).length,2);
 raw=[];failHistory=true;await assert.rejects(c.fetchBoundaryMonth('2026-09','2026-10'),/尚未完整讀取|尚未讀取完成/);
 failHistory=false;history=[{...primary,timeStr:'2026/11/01 07:49'},{...primary,id:'N2',timeStr:'2026/11/02 07:49'}];assert.equal((await c.fetchBoundaryMonth('2026-11','2026-10')).length,2,'center-aware reader intentionally keeps the two edge days');
 history.push({...primary,id:'N3',timeStr:'2026/11/03 07:49'});assert.equal((await c.fetchBoundaryMonth('2026-11','2026-10')).length,2,'third day excluded');
 console.log('PASS empty-success archive fallback, midnight cross-month pairing, official priority, both sides retained, failure not success, bounded dates; no writes');
})().catch(e=>{console.error(e);process.exitCode=1});
