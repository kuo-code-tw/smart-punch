'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('schedule/index.html','utf8');
const start=html.indexOf('    async function p79OfficialRosterExportBridge()');
assert(start>=0,'production bridge exists');
const end=html.indexOf('\n    }',start);
assert(end>start);
const fn=html.slice(start,end+6);
const month='2026-10';
async function fixture(){
 let token='fixture-session',current=month,builds=0;
 const ctx={URLSearchParams,location:{search:'?month='+month},document:{getElementById:()=>({value:''})},
  consumePort79SsoHandoff:async()=>true,currentPort79SsoToken:()=>token,
  scheduleMonthBounds:()=>[month+'-01',month+'-31'],loadCloudData:async()=>{ctx.p79ScheduleSourceState={month,kind:'live',error:''};return true;},
  p79ScheduleReadHiddenJobTitles:async()=>true,window:{P79SpecialDaysEditor:{refresh:async()=>true}},
  p79ScheduleHasOfficialData:()=>true,p79ScheduleGroupHistoryUnverifiedMonth:'',
  p79TyphoonDates:()=>[],p79SpecialOvertimeRulesReady:true,scheduleTaipeiTodayKey:()=> '2026-11-01',
  p79ScheduleRestClient:()=>({refreshIfStale:async()=>{},status:()=>({evidence:{complete:true}})}),
  currentScheduleMonthKey:()=>current,employees:[{id:'AP1'},{id:'AN2'}],p79ScheduleCloudRows:[{empId:'AP1',month,schedule:{'2026-10-01':'早',__meta:{'2026-10-01':{note:'original'}}}},{empId:'AN2',month,schedule:{'2026-10-01':'晚'}}],
  p79BuildOfficialScheduleExport:(m,people,show)=>{builds++;assert.equal(m,month);assert.equal(show,true);return {exportHeaders:['工號'],exportRows:people.map(p=>({'工號':p.id})),exportTyphoonNotes:[]};}
 };
 vm.createContext(ctx);vm.runInContext(fn,ctx);
 const bridge=await ctx.p79OfficialRosterExportBridge();
 return {ctx,bridge,changeToken:()=>{token='another-session'},changeMonth:()=>{current='2026-11'},builds:()=>builds};
}
(async()=>{
 let f=await fixture();assert.equal(f.ctx.scheduleAccessLevel,'view');assert.deepEqual(Array.from(f.bridge.build(['ap1']).rows,r=>r['工號']),['AP1']);assert.equal(f.builds(),1);
 for(const change of [f=>f.changeToken(),f=>f.changeMonth(),f=>{f.ctx.p79ScheduleSourceState.month='2026-11'},f=>{f.ctx.p79ScheduleSourceState.kind='provisional'},f=>{f.ctx.p79ScheduleSourceState.error='network failure'}]){
  f=await fixture();change(f);assert.throws(()=>f.bridge.build(['AP1']),/排班登入、月份或正式資料狀態已變更/);assert.equal(f.builds(),0,'must not build a stale or unverified report');
 }
 f=await fixture();assert.throws(()=>f.bridge.build(null),/缺少考勤匯出人員範圍/);assert.equal(f.builds(),0);
 f=await fixture();const original=JSON.stringify(f.ctx.p79ScheduleCloudRows);
 f.ctx.p79ScheduleCloudRows.push({empId:'ap1',month,schedule:{__meta:{'2026-10-01':{note:'original'}},'2026-10-01':'早'}});
 assert.equal(f.bridge.build(['AP1']).rows.length,1,'identical duplicate with different property order does not duplicate person');
 assert.equal(JSON.stringify(f.ctx.p79ScheduleCloudRows.slice(0,2)),original,'source rows remain unchanged');
 f=await fixture();f.ctx.p79ScheduleCloudRows.push({empId:'AP1',month,schedule:{'2026-10-01':'中'}});
 assert.throws(()=>f.bridge.build(['AP1']),/不同版本/);assert.equal(f.builds(),0);
 f=await fixture();f.ctx.p79ScheduleCloudRows.push({empId:'AN2',month:'2026-11',schedule:{'2026-11-01':'晚'}});
 assert.throws(()=>f.bridge.build(['AP1']),/其他月份/);assert.equal(f.builds(),0);

 console.log('PASS official roster export bridge: read-only, allowed employees, session/month/source changes fail closed; no cloud writes');
})().catch(e=>{console.error(e);process.exitCode=1});
