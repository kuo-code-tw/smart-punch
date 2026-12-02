'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync('assets/port79-attendance-core.js','utf8');
function fn(name){let a=source.indexOf('function '+name+'(');assert.ok(a>=0);if(source.slice(a-6,a)==='async ')a-=6;return source.slice(a,source.indexOf('\n}',a)+2)}
const msg='雲端目前正在處理其他資料，請稍後自動重試';
const payload={action:'updateRecord',originalTimeStr:'2026/12/01 23:30:00',record:{id:'test',timeStr:'2026/12/01 23:33:00',empId:'TEST',attNo:'000',status:'IN'}};
const names=['p79ExplicitPrewriteBusy','p79TransientAttendanceError','p79AttendanceRetryDelay','p79TrackAttendanceCloudFailure','p79PauseAttendanceWrite','p79PunchUploadPriority','p79OrderedReadyQueue'];
const policy=Function(names.map(fn).join('\n')+';return {p79ExplicitPrewriteBusy,p79AttendanceRetryDelay,p79TrackAttendanceCloudFailure,p79PauseAttendanceWrite,p79OrderedReadyQueue}')();
async function main(){
 let mode='readBusy',posts=0;
 const send=Function('gasUrl','token','p79ReadAttendanceEditCloud','payloadRecordId','p79AttendanceEditAlreadySaved','normalizeCompareValue','getAttendanceRecordType','fetch','AbortController','setTimeout','clearTimeout',fn('send')+';return send')(
 ()=> 'https://example.invalid',()=> 'test-token',async()=>{if(mode==='readBusy')throw Error(msg);if(mode==='readConflict')throw Object.assign(Error('TIME_CONFLICT'),{retryable:false});return {...payload.record,timeStr:payload.originalTimeStr,p79IdenticalDuplicateCount:mode==='duplicate'?2:0}},p=>p.record.id,()=>false,String,r=>r.status,async()=>{posts++;return {text:async()=>JSON.stringify({ok:false,error:mode==='duplicate'?'未知操作':msg})}},AbortController,()=>1,()=>{});
 const fail=async()=>{try{await send(payload);throw Error('expected rejection')}catch(e){return e}};
 const read=await fail();assert.equal(read.attendancePreflightBusy,true);assert.equal(posts,0);
 assert.equal(policy.p79ExplicitPrewriteBusy(read),false);
 const item={payload,cloudFailureStreak:5,retryHold:false};
 for(let i=0;i<12;i++){assert.equal(policy.p79TrackAttendanceCloudFailure(item,read),false);assert.equal(policy.p79PauseAttendanceWrite(payload,read,6+i),false)}
 assert.equal(item.cloudFailureStreak,5);
 assert.equal(policy.p79AttendanceRetryDelay(payload,9,read),60000);
 mode='postBusy';const post=await fail();assert.equal(posts,1);assert.equal(post.attendancePreflightBusy,undefined);
 assert.equal(policy.p79TrackAttendanceCloudFailure(item,post),true);
 mode='duplicate';const dup=await fail();assert.equal(posts,2);assert.equal(dup.retryable,false);assert.ok(dup.message.includes('尚未部署'));assert.equal(policy.p79PauseAttendanceWrite(payload,dup,1),true);
 mode='readConflict';const conflict=await fail();assert.equal(posts,2);assert.equal(conflict.retryable,false);assert.equal(conflict.attendancePreflightBusy,undefined);
 assert.equal(policy.p79AttendanceRetryDelay({action:'deleteRecord'},2,post),600000);
 assert.equal(policy.p79OrderedReadyQueue([{key:'a',payload,prewriteBusyUntil:5000},{key:'b',payload}],true,1000).length,0);
 assert.equal(policy.p79OrderedReadyQueue([{key:'a',payload,prewriteBusyUntil:5000},{key:'b',payload}],true,5001).length,2);
 assert.equal((source.match(/prewriteBusyUntil=\(p79ExplicitPrewriteBusy\(err\)\|\|err\?\.attendancePreflightBusy===true\)\?/g)||[]).length,3);
 console.log('PASS: read-only busy never sends POST or increments write failure streak; bounded cooldown; ambiguous POST, duplicate and deletion guards unchanged.');
}
module.exports=main().catch(e=>{console.error(e);if(typeof process!=='undefined')process.exitCode=1;throw e;});
