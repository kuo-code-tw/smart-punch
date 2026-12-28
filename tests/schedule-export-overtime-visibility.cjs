const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
const asset=fs.readFileSync('assets/port79-schedule-transfer-roles.js','utf8');
const start=html.indexOf('    function p79ScheduleExportCellCode(');
const end=html.indexOf('    function p79ScheduleOvertimeExportRows_(',start);
assert(start>=0&&end>start);
const c={};vm.createContext(c);vm.runInContext(html.slice(start,end),c);
const cases=[
 ['早＋延16-20','早','早','早'],['晚＋延04-08','晚','晚','晚'],
 ['延16-20','早','早','早'],['休08-16','早','休','休'],
 ['例08-16','例','例','例'],['國08-16','國','國','國'],
 ['休08-16','晚','晚','晚'],['休08-16','休08-16','休08-16','休'],
 ['代08-16','中','中','中'],['延16-20','延16-20','延16-20','待排班'],
 ['早','早','早','早'],['打卡待核','打卡待核','早','早'],
 ['年','年','早','年'],['','', '', ''],['颱08-16','颱','颱','颱']
];
for(const [visibleCode,shownShift,rosterShift,expected] of cases){
 const selected={visibleCode,shownShift,rosterShift};
 assert.equal(c.p79ScheduleExportCellCode(selected,false),expected);
 assert.equal(c.p79ScheduleExportCellCode(selected,true),visibleCode==='打卡待核'?rosterShift:visibleCode);
 assert.equal(c.p79ScheduleExportCellCode(selected),visibleCode==='打卡待核'?rosterShift:visibleCode);
}
// Complete and incomplete punches must not rewrite the stored roster in Excel.
for(const rosterShift of ['早','中','晚','休','例','國','年','颱','離職','待排班','打卡待核','']){
 const expected=rosterShift==='離職'?'離':!rosterShift||rosterShift==='打卡待核'?'待排班':rosterShift;
 const d=Object.freeze({visibleCode:'打卡待核',shownShift:'打卡待核',rosterShift,punchPending:true});
 for(const show of [true,false])assert.equal(c.p79ScheduleExportCellCode(d,show),expected);
}
const mixed={visibleCode:'打卡待核＋延16-20',shownShift:'打卡待核',rosterShift:'早',punchPending:true};
assert.equal(c.p79ScheduleExportCellCode(mixed,true),'早＋延16-20');
assert.equal(c.p79ScheduleExportCellCode(mixed,false),'早');
assert.equal(c.p79ScheduleExportCellCode({visibleCode:'打卡待核',rosterShift:'休',actualShift:'中'},true),'中');
assert.equal(c.p79ScheduleExportCellCode({visibleCode:'打卡待核',rosterShift:'早',approvedLeaveCode:'年'},true),'年');
assert.equal(c.p79ScheduleExportCellCode({visibleCode:'已出勤',rosterShift:'休'},true),'已出勤');
assert(asset.includes("mode==='export'&&includeOvertimeOption"));
assert(asset.includes('data-show-overtime checked'));
assert.equal((asset.match(/querySelectorAll\('\[data-role-index\]'\)/g)||[]).length,2);
assert(html.includes('row[String(d)]=p79ScheduleExportCellCode(selected,showOvertime)'));
assert(html.includes("'加班申報明細'")&&html.includes("'個人加班小計'"));
console.log('PASS: regular-only schedule export, full export, role selection isolation, report retention');
