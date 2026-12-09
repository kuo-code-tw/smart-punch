const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync('attendance/index.html','utf8'),a=html.indexOf('  async function syncMonth(month, options={}){'),b=html.indexOf('\n  async function startup(',a),source=html.slice(a,b);
const sourceA=html.indexOf('  async function fetchCurrentMonthSources(month){'),sourceB=html.indexOf('\n  async function fetchBoundaryMonth(',sourceA),sourceReader=html.slice(sourceA,sourceB);
const {productionFunction}=require('./helpers/schedule-functions.cjs');
const monthGuards=['p79MonthWriteBusy','p79CancelMonthReadRetry','p79ScheduleMonthReadRetry'].map(name=>productionFunction(html,name)).join('\n');
function setup(){
 const calls=[],messages=[];
 const c={window:{},authToken:()=>'synthetic-token',setTimeout:()=>1,clearTimeout(){},Date,Promise,Array,console:{warn(){},info(){}},navigator:{onLine:true},records:[{id:'local-pending'}],lastAttendanceCloudRevision:'',validMonth:()=>true,selectedMonth:()=> '2026-10',monthNow:()=> '2026-10',shiftAttendanceMonthKey:(m,d)=>d<0?'2026-09':'2026-11',V2:{busy:new Map(),lastSyncAt:new Map(),lastSourceCounts:{totalMonth:1}},setCloudSyncStatus:(...x)=>messages.push(x),showToast:(...x)=>messages.push(x),fetchCurrentMonthSources:async()=>({rows:[{id:'cloud'}],counts:{},availableMonths:[],revision:'new'}),applyMonth:(month,rows)=>{c.records.push(...rows);},p79RenderOnlyVisibleAttendanceView(){},fetchBoundaryMonth:async month=>{calls.push(month);throw Error('archive offline');}};
 vm.createContext(c);vm.runInContext(monthGuards+'\n'+source,c);return {c,calls,messages};
}
(async()=>{
 const sourceCalls=[];const sourceContext={window:{},Promise,Date,console:{debug(){}},readApi:async action=>{sourceCalls.push(action);throw Error('Failed to fetch token=private')},normRows:()=>[],attendanceRecordMonthKey:()=> '2026-10'};vm.createContext(sourceContext);vm.runInContext(monthGuards+'\n'+sourceReader,sourceContext);await assert.rejects(sourceContext.fetchCurrentMonthSources('2026-10'),e=>e.message.includes('原始全量：Failed to fetch')&&e.message.includes('主表直讀：Failed to fetch')&&e.message.includes('月份相容資料：Failed to fetch')&&e.message.includes('月份核心資料：Failed to fetch')&&!e.message.includes('private'));assert.deepEqual(sourceCalls,['getAttendanceMonthRaw','getAttendanceMainDirect','getAttendanceMonthData','getAttendanceCoreData']);
 let {c,calls,messages}=setup();assert.equal(await c.syncMonth('2026-10',{showMessage:true}),true);assert.deepEqual(calls,['2026-09']);assert(c.records.some(r=>r.id==='cloud'));assert(c.records.some(r=>r.id==='local-pending'));assert(messages.some(x=>String(x[0]).includes('尚未')));assert(!messages.some(x=>x[1]==='success'));assert.equal(c.V2.busy.size,0);
 ({c,calls,messages}=setup());c.fetchCurrentMonthSources=async()=>{throw Error('main offline')};assert.equal(await c.syncMonth('2026-10',{showMessage:true}),false);assert.equal(c.records.length,1);assert.equal(calls.length,0);assert.equal(c.V2.busy.size,0);
 ({c,calls}=setup());
 c.fetchCurrentMonthSources=async()=>({rows:[],counts:{},availableMonths:[],revision:'empty'});
 assert.equal(await c.syncMonth('2026-10',{boundary:false}),true);
 assert.deepEqual(c.records,[{id:'local-pending'}],'successful empty result cannot clear prior local records');
 assert.deepEqual(calls,[]);
 ({c,calls}=setup());
 c.window.p79V5GetStatus=()=>({writing:true});
 c.fetchCurrentMonthSources=async()=>assert.fail('a busy writer must prevent the source request');
 assert.equal(await c.syncMonth('2026-10'),false);
 assert.deepEqual(c.records,[{id:'local-pending'}]);
 assert.deepEqual(calls,[]);
 console.log('PASS month pull retains pending rows, skips future archive, reports partial boundary separately, real main failure stays failure, busy lock released');
})().catch(e=>{console.error(e);process.exitCode=1});
