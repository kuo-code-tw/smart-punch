'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('assets/port79-monthly-dashboard.js','utf8');
const attendance=require('../assets/port79-monthly-dashboard.js');
const engine=require('../attendance/v6-engine.js');
const alert=require('../assets/port79-home-early-punch-alert.js');
globalThis.P79AttendanceV6=engine;
const month='2026-12',employee={empId:'FIXTURE-A',attNo:'801',name:'測試甲',schedule:{'2026-12-28':'早'}};
const inPunch={id:'IN-1',empId:employee.empId,attNo:'801',name:employee.name,status:'上班簽到',timeStr:'2026/12/28 08:00:00'};
const outPunch={...inPunch,id:'OUT-1',status:'下班簽退',timeStr:'2026/12/28 16:05:00'};
const now=Date.parse('2026-12-29T09:30:00+08:00'),roster={schedules:[employee]},leaveData={leaveRecords:[]};
const calls=[];let formal=[inPunch],raw=[inPunch],when='2026-12-29',rejectMonth='',hold=null;
const c={Date,Map,Promise,JSON,Number,String,Error,Array,attendanceDate:attendance.attendanceDate,first:(r,keys)=>keys.map(k=>r[k]).find(Boolean),homeCountIdentity:()=> 'fixture-token-scope',
 attendanceRefreshEpoch:0,taipeiDay:()=>when,requestOfficialAttendanceAudit:async (action,m,token)=>{
  calls.push({action,m,token});if(hold)await hold;if(m===rejectMonth)throw Error('fixture unavailable');
  return {month:m,records:action==='getAttendanceMainDirect'?formal:raw};
 }};
vm.createContext(c);vm.runInContext(source.slice(source.indexOf('const homeOfficialReads='),source.indexOf('async function verifyAttendancePendingWithOfficial')),c);
(async()=>{
 const before=await c.requestHomeAttendance(month,'TEST');
 assert.equal(attendance.analyzeAttendance(before,month,null,{now,scheduleData:roster}).pendingShifts,1);
 assert.equal(alert.analyze(before,roster,month,{now,leaveData}).count,1);
 assert.equal(calls.length,2);
 // A second consumer reuses the exact formal reads rather than a history snapshot.
 await c.requestHomeAttendance(month,'TEST');assert.equal(calls.length,2);
 // Simulate the acknowledged 12/29补登, while the raw feed still has the old row.
 formal=[inPunch,outPunch];c.attendanceRefreshEpoch++;
 const after=await c.requestHomeAttendance(month,'TEST');
 assert.equal(after.records.length,2);assert.equal(calls.length,4);
 assert.equal(attendance.analyzeAttendance(after,month,null,{now,scheduleData:roster}).pendingShifts,0);
 assert.equal(alert.analyze(after,roster,month,{now,leaveData}).count,0);
 // Same-ID edit in the formal master wins over an older raw value.
 const corrected={...outPunch,timeStr:'2026/12/28 16:10:00'};
 formal=[inPunch,corrected];raw=[inPunch,outPunch];c.attendanceRefreshEpoch++;
 const updated=await c.requestHomeAttendance(month,'TEST');
 assert.equal(updated.records.find(x=>x.id==='OUT-1').timeStr,corrected.timeStr);
 // Delayed response from before a confirmed edit must be rejected.
 let release;hold=new Promise(r=>release=r);c.attendanceRefreshEpoch++;
 const stale=c.requestHomeAttendance(month,'TEST');c.attendanceRefreshEpoch++;release();hold=null;
 await assert.rejects(stale,/資料版本或登入範圍已變更/);
 // Historical month-end late shift is paired using the next physical month.
 when='2027-01-02';c.attendanceRefreshEpoch++;
 const lateIn={...inPunch,id:'N-IN',timeStr:'2026/12/31 23:45:00'};
 const lateOut={...outPunch,id:'N-OUT',timeStr:'2027/01/01 08:02:00'};
 c.requestOfficialAttendanceAudit=async(action,m)=>({month:m,records:m===month?[lateIn]:[lateOut]});
 const cross=await c.requestHomeAttendance(month,'TEST');
 const nr={schedules:[{...employee,schedule:{'2026-12-31':'晚'}}]};
 assert.equal(cross.boundaryRecords.length,1);
 assert.equal(alert.analyze(cross,nr,month,{now:Date.parse('2027-01-02T09:30:00+08:00'),leaveData}).count,0);
 c.attendanceRefreshEpoch++;
 c.requestOfficialAttendanceAudit=async(action,m)=>{if(m==='2027-01')throw Error('fixture unavailable');return {month:m,records:[lateIn]};};
 const incomplete=await c.requestHomeAttendance(month,'TEST');assert.match(incomplete.boundaryError,/2027-01/);
 assert(source.includes("port79_attendance_sync_notice_v1")&&source.includes("p79_schedule_overtime_changed_v1"));
 assert(source.includes('attendanceEpoch===attendanceRefreshEpoch'));
 // Event coalescing, deduplication across both transport channels, and month filtering.
 const updates=[],timers=[];
 const notices={Date,Number,String,Array,Set,Math,month:()=>month,offsetHomeMonth:c.offsetHomeMonth,
  queueHomeFormalRefresh:()=>updates.push('refresh'),onHomeOvertimeOrganizationChange:()=>{},root:{setTimeout(fn){timers.push(fn)}}};
 vm.createContext(notices);vm.runInContext(source.slice(source.indexOf('function onHomeFormalNotice'),source.indexOf('function onHomeVesselImportComplete')),notices);
 const evt={v:1,id:'confirmed-1',at:Date.now(),topics:['attendance']};
 notices.onHomeManagementNotice(evt);notices.onHomeManagementNotice({data:evt});
 notices.onHomeFormalNotice({at:Date.now(),month:'2026-09'});
 notices.onHomeFormalNotice({at:Date.now(),month:'2026-12'});
 assert.deepEqual(updates,['refresh','refresh']);
 const status=fs.readFileSync('assets/port79-overtime-status.js','utf8'),notified=[];
 const notifyCtx={Date,JSON,String,g:{sessionStorage:{setItem:(key,value)=>notified.push({key,value})},localStorage:{setItem:(key,value)=>notified.push({key,value})}}};
 vm.createContext(notifyCtx);vm.runInContext(status.slice(status.indexOf('function notifyConfirmedRevocationReceipts'),status.indexOf('function open(options=')),notifyCtx);
 notifyCtx.notifyConfirmedRevocationReceipts(new Set());assert.equal(notified.length,0,'no ACK means no invalidation');
 notifyCtx.notifyConfirmedRevocationReceipts(new Set([month]));assert.equal(notified.length,2);
 assert.equal(notified[0].key,'port79_cache_mutated_at');assert.equal(notified[1].key,'p79_schedule_overtime_changed_v1');
 assert.equal(JSON.parse(notified[1].value).month,month);
 assert(status.indexOf('acknowledgedMonths.add(current.date.slice(0,7))')<status.indexOf("updateProgress(label+'｜已取得回條，正在讀回核對')"));
 assert(status.includes('if(!notified)notifyConfirmedRevocationReceipts(acknowledgedMonths)'));
 console.log('PASS 12/28 missing checkout -> 12/29 confirmed supplement, formal source priority, shared read, stale generation rejection, cross-month, notification dedup and month filtering');
})().catch(e=>{console.error(e);process.exitCode=1});
