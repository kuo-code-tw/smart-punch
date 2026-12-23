'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const src=fs.readFileSync('assets/port79-data-cache.js','utf8');
const a=src.indexOf('function localFirstCandidate('),b=src.indexOf('let lastAllDownload=null;',a);
assert(a>=0&&b>a);
function setup(){
 let calls=[],valid=true,revision='r1',scheduleRevision='10',delta=null,stamp=0,rows=new Map();
 const scope='scope',endpoint='https://script.google.com/macros/s/TEST/exec',month='2026-12';
 const make=(sys,data,extra={})=>({kind:'system',system:sys,displayScope:scope,cacheEndpoint:endpoint,savedAt:Date.now()-60*86400000,data:{ok:true,...data},...extra});
 const ctx={scope,endpoint,month,viewer:'U@admin',token:'T',get stamp(){return stamp},same:()=>valid};
 rows.set('leave',make('leave',{employees:[],leaveRecords:[],leaveCoverAssignments:[]}));
 rows.set('hr',make('hr',{employees:[]}));
 rows.set('schedule',make('schedule',{month,revision:'10:20:30:'+month,employees:[],schedules:[],leaveRecords:[],leaveCoverAssignments:[]}));
 rows.set('efficiency',make('efficiency',{revision:'r1',records:[],shipMasters:[],groups:[],assignments:[]},{month}));
 const c={Date,Array,Object,Number,String,Error,getSystemSnapshot:async sys=>rows.get(sys),fetchJson:async action=>{calls.push(action);return action==='getScheduleSyncMeta'&&scheduleRevision!==null?{ok:true,action,month,scheduleRevision,leaveRevision:'20',employeeRevision:'30'}:{ok:true,revision}},readMonthDelta:async()=>{calls.push('delta');return delta},storeSchedulePreview:async()=>{calls.push('preview');return true},saveSystemSnapshot:async()=>{calls.push('save');return true}};
 vm.createContext(c);vm.runInContext(src.slice(a,b),c);
 return {rows,calls,ctx,make,run:sys=>c.reuseLocalFirstSystem(sys,{},ctx),candidate:(row,sys)=>c.localFirstCandidate(row,sys,ctx),change:()=>{valid=false},revision:v=>{revision=v},scheduleRevision:v=>{scheduleRevision=v},delta:v=>{delta=v},mutate:()=>{stamp=Date.now()}};
}
test('60-day-old HR and leave snapshots reuse local data without network',async()=>{const x=setup();assert((await x.run('hr')).reused);assert((await x.run('leave')).reused);assert.deepEqual(x.calls,[])});
test('efficiency only checks revision; changed revision requires current month',async()=>{const x=setup();assert((await x.run('efficiency')).reused);assert.deepEqual(x.calls,['gcGetSyncMeta']);x.revision('r2');assert.equal(await x.run('efficiency'),null)});
test('same roster version reuses local data; changed version uses delta; unsupported metadata preserves fallback',async()=>{const x=setup();assert((await x.run('schedule')).reused);assert.deepEqual(x.calls,['getScheduleSyncMeta']);x.scheduleRevision('11');assert.equal(await x.run('schedule'),null);assert.deepEqual(x.calls,['getScheduleSyncMeta','getScheduleSyncMeta','delta']);x.delta({...x.rows.get('schedule').data,revision:'11:20:30:'+x.ctx.month});assert.equal((await x.run('schedule')).reused,false);assert.deepEqual(x.calls,['getScheduleSyncMeta','getScheduleSyncMeta','delta','getScheduleSyncMeta','delta','preview','save']);const legacy=setup();legacy.scheduleRevision(null);assert((await legacy.run('schedule')).reused);assert.deepEqual(legacy.calls,['getScheduleSyncMeta','delta']);});
test('wrong scope, endpoint, month, partial data and local mutations cannot silently reuse',async()=>{const x=setup(),row=x.rows.get('hr');for(const patch of [{displayScope:'other'},{cacheEndpoint:'other'},{data:{ok:true}},{data:{ok:true,employees:[],provisional:true}}]){x.rows.set('hr',{...row,...patch});assert.equal(await x.run('hr'),null)}x.rows.set('hr',row);x.mutate();assert.equal(await x.run('hr'),null);x.rows.get('efficiency').month='2026-11';assert.equal(await x.run('efficiency'),null);x.change();await assert.rejects(x.run('hr'),/登入/)});
test('complete attendance eligible even when old, incomplete month is not',()=>{const x=setup(),row=x.make('attendance',{fullDatabase:true,months:['2026-11'],monthStats:[{month:'2026-11',ok:true}],records:[],employees:[]});assert(x.candidate(row,'attendance'));row.data.monthStats[0].ok=false;assert(!x.candidate(row,'attendance'))});
