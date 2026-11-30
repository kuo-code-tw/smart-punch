'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const livePath = process.argv[2];
assert(livePath, 'Pass the full Apps Script source');
const live = fs.readFileSync(livePath, 'utf8');
const mixed = fs.readFileSync('backend/overtime-mixed-rest-extension.gs', 'utf8');
if (live.includes('function p79MixedMonthlyRestQuota_(')) {
    assert(live.endsWith(mixed), 'Full source contains the tested mixed module');
    assert.match(live, /mixedRestExtensionV1:true,mixedMonthlyRestQuotaV1:true/);
}
// Load only the pure functions exercised here. No GAS service or credentials
// are available in this fixture, and no Apps Script action is executed.
function extract(name) {
    const start = live.indexOf('function ' + name + '(');
    assert(start >= 0, name);
    const next = live.indexOf('\n}', start);
    assert(next >= 0, name);
    return live.slice(start, next + 2);
}
const helpers = [
    'p79DirectMinute_', 'p79DirectInterval_', 'p79DirectRuleEnvelope_', 'p79DirectResolvedRule_',
    'p79V145SpecialExtension_', 'p79AssertElectionNoOverlapV140_', 'p79DirectConversionReceipt_',
    'p79OtAutoApproved_', 'p79PlannedRestOriginalForAuto_', 'p79AssertPlannedEditV1_',
    'p79DirectCoverDateV107_', 'p79DirectCoverShiftV107_', 'p79DirectDatesV108_', 'p79IsElectionRuleV140_',
    'p79DirectReportSameRequest_', 'p79PlanDirectReport_', 'p79AssertOvertimeReportNotRevoked_'
];
const ctx = vm.createContext({
    normalizeEmpId_: value => String(value || '').toUpperCase(),
    p79DateOnly_: value => String(value || '').slice(0,10).replaceAll('/','-'),
    normalizeId_: value => String(value || '').trim()
});
vm.runInContext(helpers.map(extract).join('\n') + '\n' + mixed, ctx);
const date = '2026-11-29', empId = 'SYNTHETIC';
const midnight = Date.parse(date + 'T00:00:00+08:00');
const epoch = (hours, minutes = 0) => midnight + (hours * 60 + minutes) * 60000;
const rules = [
    ['休','休08-16',8,12.7,'','','08','16','full'],
    ['休','休16-24',8,12.7,'','','16','24','full'],
    ['休','休24-08',8,12.7,'','','24','08','full'],
    ['延','延16-20',4,6.02,'08','16','16','20','after'],
    ['延','延20-08',4,6.02,'24','08','20','24','before']
];
function fixture(index, start, end) {
    const rule = rules[index];
    const overtimeReport = {
        id:'SYNTHETIC-PLAN', code:rule[1], category:'休', declaredHours:8, planned:true,
        status:'預排待出勤', overtimeStart:rule[6], overtimeEnd:rule[7], note:'合成備註'
    };
    const meta = {overtimeReport, reportOriginalShift:'休'};
    const rows = [{empId, schedule:{[date]:'早', __meta:{[date]:meta}}}];
    const request = {date, empId, id:overtimeReport.id, replaceReportId:overtimeReport.id,
        expectedOriginalCode:overtimeReport.code, rules};
    const attendance = {start, end, inId:'SYN-IN', outId:'SYN-OUT'};
    const plan = (guardRows = rows, specialDays = []) =>
        ctx.p79PlanMixedOvertime_(rows, guardRows, request, attendance, [], [], specialDays);
    return {plan, request, attendance, meta, rows};
}
for (const example of [
    fixture(0, epoch(7,35), epoch(19,47)),
    fixture(1, epoch(7,35), epoch(19,47)),
    fixture(2, epoch(19,45), epoch(31,49))
]) {
    const {request, attendance, meta, rows, plan} = example;
    const before = JSON.stringify(rows);
    const result = plan();
    const saved = result.rows[0].schedule.__meta[date];
    const receipt = ctx.p79MixedOvertimeReceipt_(saved, request, result, attendance);
    assert.equal(receipt[0].id, request.id);
    assert.equal(receipt[0].note, '合成備註');
    assert.equal(receipt[0].declaredHours, 8);
    assert.equal(receipt[1].declaredHours, 4);
    assert.equal(receipt[0].convertedHours + receipt[1].convertedHours, 18.72);
    assert.equal(JSON.stringify(rows), before);
    assert.throws(() => ctx.p79MixedOvertimeReceipt_({...saved, overtimeReports:[]}, request, result, attendance), /讀回/);
    assert.throws(() => ctx.p79PlanMixedOvertime_(result.rows, result.rows, request, attendance, [], [], []), /原預排/);
    assert.throws(() => plan(rows, [date]), /特殊日/);
    assert.equal(meta.overtimeReport.planned, true);
}
// An allocated preplan already occupies one quota day. Confirm the same
// primary, with the same accounting month, while only the extension is added.
for (const [note, rosterNote, handlingMonth] of [
    ['每月未休假加班 2026-11', '班表原備註', '2026-11'],
    ['跨月補報（2026-12補報，原加班歸屬2026-11）', '每月未休假預排 2026-11', '2026-12'],
    ['原申報備註', '跨月補報（2027-01補報，原加班歸屬2026-11）', '2027-01']
]) {
    const example = fixture(2, epoch(19,45), epoch(31,49));
    Object.assign(example.meta, {note:rosterNote, restQuotaOvertime:true, restCategory:'休'});
    example.meta.overtimeReport.note = note;
    const result = example.plan();
    const day = result.rows[0].schedule.__meta[date];
    const [rest, extra] = ctx.p79MixedOvertimeReceipt_(day, example.request, result, example.attendance);
    assert.equal(rest.id, example.request.id);
    assert.equal(rest.note, note);
    assert.equal(day.note, rosterNote);
    assert.equal(rest.mixedMonthlyRestQuota.sourceMonth, '2026-11');
    assert.equal(rest.mixedMonthlyRestQuota.handlingMonth, handlingMonth);
    assert.equal(rest.mixedMonthlyRestQuota.hours, 8);
    assert.equal(extra.note, '');
    assert.equal(extra.mixedMonthlyRestQuota, undefined);
    assert.throws(() => ctx.p79MixedOvertimeReceipt_({...day,restCategory:'國'}, example.request,
        result, example.attendance), /讀回/);

    // Exercise the production monthly ledger with the exact before/after rows.
    const monthlyWindow = {
        p79RestQuota:()=>({days:30,slots:[{sourceDate:date,category:'休'}]}),
        p79MonthlyRestContext:{employmentStart:()=>''},p79AllocateRestMonth:()=>({meta:{}}),
        P79RestAttendance:{isLeaveDay:()=>false,state:(_, __, day)=>day===date?'worked':'open'}
    };
    vm.runInNewContext(fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8'), {window:monthlyWindow});
    const shifts = Object.fromEntries(Array.from({length:30},(_, i)=>
        ['2026-11-'+String(i+1).padStart(2,'0'),'早']));
    const balance = schedule => monthlyWindow.P79MonthlyRest.balance({empId},{...shifts,...schedule},'2026-11');
    const before = balance(example.rows[0].schedule);
    const after = balance(result.rows[0].schedule);
    assert.equal(before.reserved.休, 1);
    assert.equal(after.reserved.休, 0);
    assert.equal(after.reported.休, 1);
    assert.equal(before.remaining.休, after.remaining.休);
}
const coverTarget = {empId:'LEAVE-EMP',schedule:{[date]:'早'}};
const cover = {leaveId:'LEAVE',leaveEmpId:'LEAVE-EMP',startDate:date,endDate:date,mode:'two',
    workerIds:['FIRST',empId]};
const leave = {id:cover.leaveId,empId:cover.leaveEmpId,startDate:date,endDate:date,status:'已核准'};
const checkCover = (example, arrangement, record, target=coverTarget) =>
    ctx.p79PlanMixedOvertime_(example.rows,[...example.rows,target],example.request,example.attendance,
        [arrangement],[record],[]);
const nightCover = fixture(2, epoch(19,45), epoch(31,49));
const dayCover = fixture(1, epoch(7,35), epoch(19,47));
assert.equal(checkCover(nightCover,cover,leave).extension[2],4);
const covered = checkCover(dayCover,{...cover,workerIds:[empId,'SECOND']},leave);
assert.equal(covered.coverWork.length,1);
assert.equal(covered.coverWork[0].minutes,240);
assert.equal(covered.coverWork[0].category,'休');
const coveredMeta=covered.rows[0].schedule.__meta[date];
assert.equal(coveredMeta.overtimeReport.declaredHours,8);
assert.equal(coveredMeta.overtimeReports[0].declaredHours,4);
assert.throws(()=>ctx.p79AssertNoAttributedCoverOverlap_(covered.rows,empId,'2026-11-28',
    ['延','延24-12',4,6.02,'24','08','08','12','after']),/已併入正式加班/);
assert.doesNotThrow(()=>ctx.p79AssertNoAttributedCoverOverlap_(covered.rows,empId,date,rules[3]));
assert.throws(()=>ctx.p79MixedOvertimeReceipt_({...coveredMeta,overtimeReport:{
    ...coveredMeta.overtimeReport,mixedLeaveCoverWork:[]
}},dayCover.request,covered,dayCover.attendance),/讀回/);
assert.equal(checkCover(dayCover,cover,{...leave,status:'已取消'}).rest[2],8);
assert.throws(() => checkCover(nightCover,cover,leave,{...coverTarget,schedule:{[date]:'晚'}}),
    /代班時段未被正式打卡完整涵蓋/);
const already = {...coveredMeta.overtimeReports[0],id:'SYN-SAVED-EXT',note:'原正式申報'};
delete already.mixedOvertimeOriginalId;
dayCover.meta.overtimeReports=[already];
const reused=checkCover(dayCover,{...cover,workerIds:[empId,'SECOND']},leave);
assert.equal(reused.secondaryId,already.id);
const reusedDay=reused.rows[0].schedule.__meta[date];
assert.equal(reusedDay.overtimeReports.length,1);
assert.equal(reusedDay.overtimeReports[0].note,'原正式申報');
assert.equal(ctx.p79MixedOvertimeReceipt_(reusedDay,dayCover.request,reused,dayCover.attendance)[1].id,already.id);
dayCover.meta.overtimeReports=[{...already,category:'休',code:'休08-12',overtimeStart:'08',
    overtimeEnd:'12',position:'full'}];
assert.throws(()=>dayCover.plan(),/重疊 240 分鐘，剩餘 480 分鐘/);
console.log('PASS approved cover windows: independent, overlap, canceled and overnight');
const wrongMonth = fixture(2, epoch(19,45), epoch(31,49));
wrongMonth.meta.overtimeReport.note = '跨月補報（2026-12補報，原加班歸屬2026-10）';
assert.throws(() => wrongMonth.plan(), /原加班歸屬/);
wrongMonth.meta.overtimeReport.note = '每月未休假加班 2026-11';
wrongMonth.meta.restCategory = '國';
assert.throws(() => wrongMonth.plan(), /假別額度/);
console.log('PASS monthly reservation once, same accounting month, backfill, and guarded readback');

const short = fixture(0, epoch(7,35), epoch(19,44));
assert.throws(() => short.plan(), /完整打卡/);
const noConversion = fixture(0, epoch(7,35), epoch(19,47));
noConversion.request.rules = rules.map(rule => rule === rules[3] ? rule.map((value,index) => index === 3 ? '' : value) : rule);
assert.throws(() => noConversion.plan(), /換算時數待核/);
const ambiguous = fixture(0, epoch(7,35), epoch(19,47));
ambiguous.request.rules = [...rules, [...rules[3].slice(0,9),'平日延長加班']];
assert.throws(() => ambiguous.plan(), /無法唯一/);
const duplicate = fixture(2, epoch(19,45), epoch(31,49));
const extra = {empId, schedule:{__meta:{'2026-11-30':{overtimeReport:{
    id:'SYN-DUP', category:'休', code:'休00-08', overtimeStart:'00', overtimeEnd:'08'
}}}}};
assert.throws(() => duplicate.plan([...duplicate.rows, extra]), /同一實際時段/);
console.log('PASS GAS mixed plan and receipt: day, overnight, stale plan, short punch, special day, duplicate, conversion and missing-segment readback');

const write = fixture(2, epoch(19,45), epoch(31,49));
Object.assign(write.request, {
    month:'2026-11', expectedRevision:'S:L:E:2026-11',
    expectedPunchStart:write.attendance.start, expectedPunchEnd:write.attendance.end,
    expectedRules:[rules[2],rules[4]].map(rule => rule.map(String))
});
const clone = value => JSON.parse(JSON.stringify(value));
let stored = clone(write.rows), writes = 0, fail = false;
Object.assign(ctx, {
    getScheduleSyncRevision_: () => 'S',
    getLeaveSyncRevision_: () => 'L',
    getEmployeeAuthRevision_: () => 'E',
    p79SpecialDaysReadFromSheet_: () => ({rows:[]}),
    P79_SPECIAL_DAYS_DEFAULT_ELECTION:'2026-11-28',
    P79_LEAVE_DELETE_PERMIT_: {},
    readScheduleMonthOnly_: (_, month) => month === '2026-11' ? clone(stored) : [],
    syncSchedules_: (_, data) => {
        writes++;
        const roster = data.schedules[0].schedule.__meta[date];
        assert.equal(roster.overtimeReport.planned, false);
        assert.equal(roster.overtimeReports.length, 1);
        if (fail) throw Error('synthetic storage failure');
        stored = clone(data.schedules);
        return {overtimeHistoryVerified:true};
    }
});
const submit = () => ctx.p79SaveMixedOvertime_({}, {empId:'SYN-ADMIN'}, stored, write.request, write.attendance, [], []);
fail = true;
assert.throws(submit, /synthetic storage failure/);
assert.equal(JSON.stringify(stored), JSON.stringify(write.rows));
fail = false;
const verified = submit();
assert.equal(verified.reports.length, 2);
assert.equal(verified.reports[0].mixedOvertimeAttendanceCode, '休20-08');
assert.equal(writes, 2, 'only one storage call per submission');
assert.throws(submit, /原預排/);
assert.equal(writes, 2, 'duplicate blocked before storage');
console.log('PASS simulated GAS write failure, atomic submission input, and duplicate protection');
