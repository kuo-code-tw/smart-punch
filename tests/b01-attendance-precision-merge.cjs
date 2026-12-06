'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const engine=require('../attendance/v6-engine.js');
const base={id:'legacy',empId:'E1',attNo:'11',status:'IN',timeStr:'2026/10/10 07:31'};
const damaged={...base,timeStr:'2026/10/10'};
const distinct={...base,timeStr:'2026/10/10 15:31'};
const next={...base,timeStr:'2026/10/11 07:31'};
for(const [path,names] of [['attendance/index.html',['normRows','stableAliasKeys','chooseBetter','losslessMerge']],['work-hours/index.html',['p79WorkhoursStableAliasKeys','p79WorkhoursChooseBetter','p79WorkhoursLosslessMerge']]]){
 const source=fs.readFileSync(path,'utf8');
 const context={window:{P79AttendanceV6:engine},getAttendanceRecordType:r=>r.status,normalizeAttendanceRecordIdentifiers:r=>r,isLocallyDeletedAttendanceRecord:()=>false,getAttendanceImportEventKey:()=>'',stripManualPairSuffixFromEventKey:s=>s,normalizeImportedAttendanceTime:t=>/ \d{2}:\d{2}/.test(t)?t:'',p79AttendancePreciseVersion:()=>null,isManuallyEditedAttendanceRecord:()=>false};
 vm.createContext(context);
 for(const n of names){const a=source.indexOf('  function '+n+'('),b=source.indexOf('\n  }',a);assert(a>=0&&b>a,n);vm.runInContext(source.slice(a,b+4),context);}
 const merge=context[names.at(-1)];
 for(const input of [[damaged,base],[base,damaged]])assert.deepEqual(Array.from(merge([input]),r=>r.timeStr),[base.timeStr]);
 assert.equal(merge([[damaged,base,distinct]]).length,3,'multiple precise times remain ambiguous');
 assert.equal(merge([[base,next,damaged]]).length,2,'same ID on another day is preserved');
 assert.equal(merge([[base,{...damaged,empId:'OTHER',attNo:'22'}]]).length,2,'different employee protected');
 assert.equal(merge([[base,{...damaged,status:'OUT'}]]).length,2,'other direction protected');
 assert.equal(merge([[damaged,next]]).length,2,'no cross-date substitution');
 assert.equal(merge([[base,{...damaged,timeStr:'2026/10/10 25:00'}]]).length,2,'invalid time remains visible');
}
console.log('PASS both attendance pages: precise same-event recovery, ambiguity, reused ID, worker and direction isolation');
