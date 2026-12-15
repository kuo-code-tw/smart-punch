'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('work-hours/index.html','utf8');
const engine=require('../attendance/v6-engine.js');
const people=[{empId:'TEST-A',attNo:'901',name:'測試員甲'},{empId:'TEST-B',attNo:'902',name:'測試員乙'}];
const context={employees:people,window:{P79AttendanceV6:engine},Date,normalizeAttendanceRecordIdentifiers:r=>({...r,empId:String(r.empId||'').trim().toUpperCase()})};
vm.createContext(context);
for(const name of ["p79WorkhoursDisplayPairingRows","p79WorkhoursCacheScopedRecords","p79WorkhoursAssessAttendanceRow","p79WorkhoursListAttendanceShifts","p79WorkOvertimeScopedPunches"]){
 const a=html.indexOf('        function '+name+'('),b=html.indexOf('\n        }',a);assert(a>=0&&b>a);vm.runInContext(html.slice(a,b+10),context);
}
const inPunch={id:'in11',empId:'TEST-A',attNo:'901',status:'上班簽到',timeStr:'2026/12/11 07:35:00'},outPunch={id:'out11',empId:'LEGACY-A',attNo:'901',status:'下班簽退',timeStr:'2026/12/11 19:47:00'},foreign={id:'foreign',empId:'TEST-B',attNo:'901',status:'下班簽退',timeStr:'2026/12/11 20:00:00'};
const filtered=context.p79WorkhoursCacheScopedRecords([inPunch,outPunch,foreign],[people[0]],people);
assert.equal(filtered.length,2);assert.equal(filtered[1].empId,'TEST-A');assert.equal(outPunch.empId,'LEGACY-A');
const rows=context.p79WorkhoursListAttendanceShifts(context.p79WorkOvertimeScopedPunches(filtered,new Set(['TEST-A'])));
assert.equal(rows.length,1);assert.equal(rows[0].accountingDateKey,'2026-12-11');assert.equal(rows[0].clockOut.timeStr,outPunch.timeStr);assert.equal(rows[0].attendanceAssessment,'NORMAL');
assert.equal((Date.parse('2026-12-11T19:47:00+08:00')-Date.parse('2026-12-11T07:35:00+08:00'))/60000,732);
assert.equal(context.p79WorkhoursCacheScopedRecords([outPunch],[people[0]],[...people,{empId:'OTHER',attNo:'901'}]).length,0,'ambiguous attendance number must not be reassigned');
console.log('PASS 12h12 legacy-ID attendance pair, authorized scope, immutable input, ambiguous identity blocked');
