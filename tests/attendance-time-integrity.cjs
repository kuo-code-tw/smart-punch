const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync('attendance/index.html','utf8');
function fn(name,indent='        '){const start=html.indexOf(indent+'function '+name+'(');assert(start>=0,name);return html.slice(start,html.indexOf('\n'+indent+'}',start)+indent.length+2);}
const type=r=>r.status==='IN'?'IN':'OUT';
const c={Date,String,Number,Map,Set,Array,Math,console,getAttendanceRecordType:type,isManuallyEditedAttendanceRecord:r=>!!r.manuallyEdited,normalizeAttendanceRecordIdentifiers:r=>r,isLocallyDeletedAttendanceRecord:()=>false,getAttendanceImportEventKey:r=>r.sourceEventKey||'',stripManualPairSuffixFromEventKey:s=>s,normalizeImportedAttendanceTime:s=>/\d:\d/.test(s)?s:''};
vm.createContext(c);
for(const name of ['p79AttendancePreciseVersion','preferCanonicalAttendanceRecord'])vm.runInContext(fn(name),c);
for(const name of ['normRows','stableAliasKeys','chooseBetter','losslessMerge'])vm.runInContext(fn(name,'  '),c);
const full={id:'one',attNo:'292',status:'IN',timeStr:'2026/10/10 23:35',manuallyEdited:true,manuallyEditedAt:'2026-10-10T12:00:00Z'};
const damaged={...full,timeStr:'2026/10/10',note:'more metadata',manuallyEditedAt:'2026-10-18T00:00:00Z'};
for(const groups of [[[damaged],[full]],[[full],[damaged]]]){
 let rows=c.losslessMerge(groups);assert.equal(rows.length,1);assert.equal(rows[0].timeStr,full.timeStr);
 for(let i=0;i<3;i++){rows=c.losslessMerge([[damaged],rows]);assert.equal(rows[0].timeStr,full.timeStr);}
}
// Run actual merge on BOTH pages, including ambiguity, identity and direction.
const work=fs.readFileSync('work-hours/index.html','utf8');
const ws=work.indexOf('  function p79WorkhoursStableAliasKeys('),we=work.indexOf('        // 純陣列版本',ws);
assert(ws>=0&&we>ws);vm.runInContext(work.slice(ws,we),c);
for(const merge of [c.losslessMerge,c.p79WorkhoursLosslessMerge]){
 const original=JSON.stringify([full,damaged]);
 for(const groups of [[[damaged],[full]],[[full],[damaged]]]){
  const result=merge(groups);assert.equal(result.length,1);assert.equal(result[0].timeStr,full.timeStr);
 }
 assert.equal(JSON.stringify([full,damaged]),original,'never mutate the original records');
 const second={...full,timeStr:'2026/10/10 15:35'};
 assert.equal(merge([[full,second],[damaged]]).length,3,'ambiguous reused ID stays visible');
 for(const other of [{...full,timeStr:'2026/10/11 23:35'},{...full,empId:'DIFFERENT'},{...full,status:'OUT'},{...full,attNo:'different'}])
  assert.equal(merge([[other],[damaged]]).length,2,'different date, identity or direction cannot supply precision');
 assert.equal(merge([[full],[{...damaged,sourceEventKey:'A'}],[{...full,sourceEventKey:'B'}]]).some(r=>r.timeStr===damaged.timeStr),true,'untagged duplicate must not conceal conflicting source provenance');
 assert.equal(merge([[{...full,sourceEventKey:'B'}],[{...damaged,sourceEventKey:'A'}]]).length,2,'conflicting provenance remains unresolved');
 assert.equal(merge([[full],[{...full,timeStr:'2026/10/10 25:00'}]]).length,2,'invalid timed row is not a date-only correction');
}
assert.equal(c.preferCanonicalAttendanceRecord(full,damaged),true);
assert.equal(c.preferCanonicalAttendanceRecord(damaged,full),false);
const midnight={...full,timeStr:'2026/10/10 00:00',manuallyEditedAt:damaged.manuallyEditedAt};
assert.equal(c.chooseBetter(full,midnight).timeStr,midnight.timeStr,'genuine explicitly timed newer edit wins');
for(const other of [{...damaged,attNo:'other'},{...damaged,status:'OUT'},{...damaged,id:'other'},{...damaged,timeStr:'2026/10/11'},{...damaged,empId:'E2',attNo:'292',sourceEventKey:'other'}])assert.equal(c.p79AttendancePreciseVersion({...full,empId:'E1'},other),null,'cannot infer from another event');
const core=fs.readFileSync('assets/port79-attendance-core.js','utf8');
const ds=core.indexOf('function mergeDeltaEvent(event){'),de=core.indexOf('\nasync function pollDelta(',ds);
Object.assign(c,{records:[full],confirmCloudRecord:()=>{},pendingForId:()=>false});vm.runInContext(core.slice(ds,de),c);
assert.equal(c.mergeDeltaEvent({kind:'upsert',record:damaged}),false,'inferior duplicate must not trigger a changed-data refresh');assert.deepEqual(c.records,[full]);assert.equal(c.records[0].timeStr,full.timeStr);
c.mergeDeltaEvent({kind:'upsert',record:midnight});assert.equal(c.records[0].timeStr,midnight.timeStr);
const first={...full,empId:'E1'},foreign={...first,empId:'E2',attNo:'293'},nextDay={...first,timeStr:'2026/10/11 23:35'};
c.records=[first];c.mergeDeltaEvent({kind:'upsert',record:foreign});c.mergeDeltaEvent({kind:'upsert',record:nextDay});
assert.equal(c.records.length,3,'same ID on another day or employee must not overwrite history');
assert(c.records.some(r=>r.empId==='E1'&&r.timeStr===first.timeStr));
const splitFirst={...first,timeStr:'2026/10/10 07:35'},splitSecond={...first,timeStr:'2026/10/10 15:35'};
c.records=[splitFirst,splitSecond];c.mergeDeltaEvent({kind:'upsert',record:{...splitSecond,note:'verified delta'}});
assert.equal(c.records[0].timeStr,splitFirst.timeStr);assert.equal(c.records[1].note,'verified delta','unique exact time chooses correct reused-ID shift');

const engine=require('../attendance/v6-engine.js');
assert.equal(engine.normalizeTime('2026/10/10'),'2026/10/10');
let rows=engine.buildShifts([damaged,{...full,id:'out',status:'OUT',timeStr:'2026/10/11 07:51'}]);
assert.equal(rows.length,2);assert(rows.some(r=>r.timePrecisionIssue&&r.clockIn.timeStr==='2026/10/10'));assert(!rows.some(r=>r.clockIn&&r.clockOut));
rows=engine.buildShifts([full,{...full,id:'out',status:'OUT',timeStr:'2026/10/11 07:51'}]);assert.equal(rows.length,1);assert(rows[0].clockIn&&rows[0].clockOut);
rows=engine.buildShifts([{...full,timeStr:'2026/10/11 00:00'},{...full,id:'out',status:'OUT',timeStr:'2026/10/11 07:51'}]);assert.equal(rows.length,1);assert.equal(rows[0].dateKey,'2026-10-10','completed 00:00–07:51 shift follows the existing all-staff pre-08:00 previous-workday rule');assert.equal(rows[0].accountingDateKey,'2026-10-10');assert.equal(rows[0].actualDateKey,'2026-10-11','physical punch date must remain unchanged');assert.equal(rows[0].clockIn.timeStr,'2026/10/11 00:00:00');assert.equal(rows[0].clockOut.timeStr,'2026/10/11 07:51:00');assert.equal(rows[0].workDateAdjusted,true);
for(const bad of ['2026/02/30 07:51','2026/10/10 25:00'])assert(engine.buildShifts([{...full,timeStr:bad}])[0].timePrecisionIssue);
console.log('PASS precise source preserved through month/canonical/delta merges and repeated pulls; newer genuine midnight edit, cross-day pairing and damaged-row visibility; no cloud writes');

assert.equal(engine.normalizeTime('2026/9/3'),'2026/09/03');
vm.runInContext(fn('formatAttendanceTimeCell'),c);vm.runInContext(fn('getAttendanceStatusBadge'),c);c.escapeHtml=s=>String(s);assert(c.formatAttendanceTimeCell(damaged,'IN').includes('時間不完整'));assert(!c.formatAttendanceTimeCell(damaged,'IN').includes('00:00'));assert(!c.getAttendanceStatusBadge('原始打卡時間不完整').includes('未打卡'));

const anchor={...full,id:'real-in',timeStr:'2026/10/06 23:32',v5PairTargetId:'real-out'};
const replacement={...full,id:'real-out',status:'OUT',timeStr:'2026/10/07 07:48',v5PairTargetId:'real-in'};
const stale={...full,id:'PAIRREC_OUT_OLD',source:'manual-pair-recovery',status:'OUT',timeStr:'2026/10/06 07:49',manualPairClockInId:'real-in'};
assert.equal(engine.buildShifts([anchor,replacement,stale]).length,1,'exact manual replacement retires impossible old recovery across dates');
assert.equal(engine.buildShifts([anchor,replacement,{...stale,id:'genuine',source:'manual-admin'}]).length,2,'real orphan retained');
assert.equal(engine.buildShifts([anchor,replacement,{...stale,manualPairClockInId:'unknown'}]).length,2,'unproven old recovery retained');
const dateOnlyRecovery={...full,id:'PAIRREC_IN_OLD',source:'manual-pair-recovery',timeStr:'2026/10/6'};
assert.equal(engine.buildShifts([anchor,replacement,dateOnlyRecovery]).length,1,'date-only synthetic does not duplicate genuine same-day side');

c.records=[full];c.mergeDeltaEvent({kind:'upsert',record:{...full,timeStr:'2026/10/10 07:30',manuallyEdited:false,manuallyEditedAt:''}});assert.equal(c.records[0].timeStr,full.timeStr,'historical delta cannot undo a dated manual edit');assert.equal(c.records[0].manuallyEdited,true);

for(const input of [[damaged,full],[full,damaged]]){
 const shifts=engine.buildShifts([...input,{...full,id:'paired-out',status:'OUT',timeStr:'2026/10/11 07:51'}]);
 assert.equal(shifts.length,1,'only the proven incomplete version is suppressed');assert(shifts[0].clockIn&&shifts[0].clockOut);
}
const reused=Array.from({length:5},(_,n)=>[
 {...full,id:'legacy-reused',timeStr:`2026/10/${10+n} 07:35`},
 {...full,id:'legacy-reused',status:'OUT',timeStr:`2026/10/${10+n} 15:45`}
]).flat();
assert.equal(engine.buildShifts(reused).length,5,'reused IDs across days preserve every shift');
const split=[{...full,id:'reused',timeStr:'2026/10/10 07:35'},{...full,id:'reused',status:'OUT',timeStr:'2026/10/10 11:45'},{...full,id:'reused',timeStr:'2026/10/10 15:35'},{...full,id:'reused',status:'OUT',timeStr:'2026/10/10 23:45'}];
assert.equal(engine.buildShifts(split).length,2,'same-date split shifts with reused IDs remain separate');
assert(engine.buildShifts([...split,{...damaged,id:'reused'}]).some(r=>r.timePrecisionIssue),'ambiguous date-only version remains visible');
assert.equal(engine.buildShifts([full,{...damaged,attNo:'other'},{...damaged,status:'OUT'}]).length,3,'identity and direction isolated');

assert.equal(engine.buildShifts([full,{...full,timeStr:'2026/10/10 25:00'}]).length,2,'invalid timed values are not silently suppressed');
