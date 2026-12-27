'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const page=fs.readFileSync(path.resolve(__dirname,'../schedule/index.html'),'utf8');
const start=page.indexOf('    function p79ScheduleRestCountCells('),end=page.indexOf('    function p79RefreshScheduleRestCounts(',start);
const month='2026-12',d=month+'-26',emp={id:'E1'};
let ledger,meta={};const ctx={
 p79RestQuota:()=>({counts:{例:4,休:4,國:1}}),p79ScheduleRestBalance:()=>ledger,
 p79ScheduleRestLeaveDates:()=>[],p79ScheduleRestClient:()=>({status:()=>({evidence:{complete:false}})}),
 p79RestElectionQuotaExcluded:()=>false,p79TyphoonDates:()=>[],p79EmployeeDateEligible:()=>true,
 monthlyScheduleData:{E1:{}},monthlyScheduleMeta:{E1:meta},p79ScheduleHasOfficialData:()=>true,port79ScheduleDirty:false,
 scheduleEscapeHtml:s=>String(s).replaceAll('"','&quot;'),window:{P79ScheduleRestSummary:{confirmedDates:()=>[]},P79MonthlyRest:{leaveOverlapQuotaState:()=>''}},
};
vm.createContext(ctx);vm.runInContext(page.slice(start,end),ctx);
const display=()=>ctx.p79ScheduleRestCountCells(emp,month,null,[],[],{例:['2026-12-06','2026-12-13','2026-12-20','2026-12-27'],休:[],國:[]},{typhoon:false,election:false});
function balance({nationalReserved=1,nationalReported=0,nationalRemaining=0}={}){
 return {quota:{例:4,休:4,國:1},off:{例:4,休:4,國:0},reserved:{例:0,休:0,國:nationalReserved},reported:{例:0,休:0,國:nationalReported},remaining:{例:0,休:0,國:nationalRemaining},
 ledger:nationalReserved?[{date:d,kind:'reportedPendingAttendance',category:'國',statusNote:'正式預排已占額度，待考勤核對'}]:nationalReported?[{date:d,kind:'reported',category:'國'}]:[]};
}
const national=html=>html.match(/data-rest-category="國"[^>]*><span>([^<]+)<\/span>/)?.[1];
test('confirmed preplan reserves quota immediately even when calendar shows no label',()=>{
 ledger=balance();assert.equal(national(display()),'1/0');assert.match(display(),/已儲存加班預排/);
});
test('formal conversion not double count; failed/cancelled drafts do not occupy',()=>{
 ledger=balance({nationalReserved:0,nationalReported:1});assert.equal(national(display()),'1/0');
 ledger=balance({nationalReserved:0,nationalReported:0,nationalRemaining:1});assert.equal(national(display()),'0/1');
});
test('blocked proposal is not falsely filled when remaining is suppressed',()=>{
 ledger=balance({nationalReserved:0,nationalReported:0,nationalRemaining:0});assert.equal(national(display()),'0/1');assert.match(display(),/目前可新增申報 0 日/);
});
test('month change notification uses event payload without rereading the last unrelated month',()=>{
 assert.match(page,/refreshChangedOvertime\(event\.newValue\)/);
});
