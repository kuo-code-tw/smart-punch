'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
function fn(name){const a=html.indexOf('function '+name+'('),b=html.indexOf('\n    }',a);assert(a>=0&&b>a);return html.slice(a,b+6)}
const today='2026-12-01',prev='2026-11-30';
const employees=['E','M','N','R','U','P','Q','X','C'].map(id=>({id,name:'fixture-'+id,role:'AQC',group:'A組'}));
const data={E:{[today]:'早'},M:{[today]:'中'},N:{[today]:'晚'},R:{[today]:'休'},U:{[today]:'年'},P:{[today]:'病'},Q:{[today]:'例'},X:{[today]:'國'},C:{[today]:'早'}};
const meta={P:{[today]:{leaveOriginalShift:'中'}},C:{[today]:{overtime:true}}};
const leaves={E:{leaveType:'特休假'},M:{leaveType:'事假'},N:{leaveType:'病假'}};
const nodes=Object.fromEntries(['todayScheduleDate','todayScheduleSummary','todayScheduleCounts','todayScheduleDetail','todayScheduleLeaveSummary','p79RefLeaveCount'].map(k=>[k,{textContent:'',innerHTML:'',classList:{add(){},toggle(){}}}]));
let night=today,nightData=data,nightMeta=meta;
const ctx={Date,employees,monthlyScheduleData:data,monthlyScheduleMeta:meta,document:{getElementById:k=>nodes[k]},
 scheduleTaipeiTodayKey:()=>today,scheduleNightRosterDate:()=>night,scheduleNightRosterSource:()=>({data:nightData,meta:nightMeta}),
 applyScheduleAttendanceMonthScope:()=>true,scheduleEmployeeEligibleForMonth:()=>true,p79EmployeeDateEligible:()=>true,
 approvedLeaveForEmployee:(id,d)=>d===today?leaves[id]||null:id==='N'?{leaveType:'病假'}:null,
 scheduleLeaveTypeText:l=>l.leaveType,scheduleLeavePillClass:()=>'',scheduleEscapeHtml:String,p79ScheduleTitleLabel:String,
 scheduleDutyBadge:(s,id,inc,d)=>id==='C'?'[actual-punch]':'',todayScheduleExpanded:true,
 p79ScheduleAttendanceHasSynced:false,p79ScheduleAttendanceAuthExpired:false,p79ScheduleAttendanceLastSyncedAt:0,isScheduleEmployeeClockedIn:()=>false};
const render=new Function('ctx','with(ctx){'+fn('scheduleRosterLeaveLabel')+'\n'+fn('renderTodaySchedulePanel')+';return renderTodaySchedulePanel;}')(ctx);
const before=JSON.stringify([data,meta,leaves,employees]);
const block=(name)=>{const all=nodes.todayScheduleDetail.innerHTML;const p=all.indexOf('</i>'+name);assert(p>=0,name);const end=all.indexOf('class="today-shift-block',p);return all.slice(p,end===-1?all.length:end)};
const has=(name,value)=>assert(block(name).includes(value),name+' missing '+value);
render();
has('早班</span>','fixture-E');has('早班</span>','特休假');
has('中班</span>','fixture-M');has('中班</span>','fixture-P');has('中班</span>','病假');
has('晚班 ·','fixture-N');
for(const id of ['R','Q','X'])has('休假</span>','fixture-'+id);
for(const id of ['E','M','N','P','U'])assert(!block('休假</span>').includes('fixture-'+id),'incorrect rest placement '+id);
has('其他排班</span>','fixture-U');has('其他排班</span>','原班別待核');
assert.equal(nodes.p79RefLeaveCount.textContent,'8 人');
has('加班／代班</span>','fixture-C');has('早班</span>','[actual-punch]');
night=prev;nightData={N:{[prev]:'晚'},P:{[prev]:'年'}};nightMeta={P:{[prev]:{leaveOriginalShift:'晚'}}};render();
for(const v of ['2026/11/30（前一日跨日）','fixture-N','病假','fixture-P','年假'])has('晚班 ·',v);
assert.equal(JSON.stringify([data,meta,leaves,employees]),before,'view never mutates source records');
console.log('PASS daily original shifts, approved and manual leave, unknown original, rest separation, cross-month night, actual attendance, overtime and immutable data');
