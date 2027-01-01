'use strict';
const vm=require('node:vm'),fs=require('node:fs'),a=require('node:assert/strict');
const helper=fs.readFileSync('backend/attendance-edit-verify-v204.gs','utf8');
const core=fs.readFileSync('assets/port79-attendance-core.js','utf8');
const patch=require('../scripts/apply-gas-attendance-edit-verify-v204.cjs');
const dateMonth=v=>{const m=String(v).match(/^(\d{4})[-/](\d{1,2})[-/]/);return m?m[1]+'-'+m[2].padStart(2,'0'):''};
const base={id:'R1',empId:'FIXTURE-E',attNo:'FIXTURE-N',status:'上班簽到',timeStr:'2026/12/31 23:59:00',note:''};
function server({main=[],archive=[],missing=false,deleted={},bad=false,current='2027-01',identityEnrichment={}}={}){
 let calls={main:0,annual:0,idScan:0,rows:0};const clone=r=>JSON.parse(JSON.stringify(r));
 const sheet={
  getLastRow:()=>archive.length+1,getLastColumn:()=>15,getParent:()=>({getSpreadsheetTimeZone:()=> 'Asia/Taipei'}),
  getRange(row,col,number,width){
   if(row===2&&col===1&&width===1){calls.idScan++;return {getDisplayValues:()=>archive.map(r=>[r.id])}}
   const r=archive[row-2];if(col===6)return {getValues:()=>[[r.rawTime||r.timeStr]]};
   calls.rows++;return {getDisplayValues:()=>[[r]]};
  }
 };
 const c={Date,Set,String,Error,console,RECORD_HEADERS:Array(15),SHEET_RECORDS:'main',Session:{getScriptTimeZone:()=> 'Asia/Taipei'},Utilities:{formatDate:()=> '2026/12/31 23:59:00'},
  attendanceCurrentMonthKey_:()=>current,normalizeId_:v=>String(v||''),attendanceMonthKeyFromRecord_:r=>dateMonth(r.timeStr),
  p79ReadAttendanceMainDirect_:(_ss,m)=>{calls.main++;return {records:main.filter(r=>dateMonth(r.timeStr)===m).map(clone)}},
  getAttendanceMonthlySheet_:(_ss,_m,create)=>{a.equal(create,false,'historical verification never creates a sheet');calls.annual++;return missing?null:sheet;},
  extractRecordFromLegacyRow_:r=>bad?{record:null}:{record:clone(r[0]),wasLegacy:false},
  p79EnrichAttendanceIdentities_:(_ss,rows)=>rows.map(x=>({...x,name:x.name||'Fixture',...identityEnrichment}))
 };
 vm.createContext(c);vm.runInContext(helper,c);
 return {calls,read:(m,ids='R1')=>c.p79ReadAttendanceEditVerifyV204_({getSheetByName:()=>({})},m,ids,deleted)};
}
function extract(name){let i=core.indexOf('function '+name+'(');a(i>=0,name);if(core.slice(i-6,i)==='async ')i-=6;return core.slice(i,core.indexOf('\n}',i)+2);}
function client(entries,backend,{old=false,status=null}={}){
 let q=entries.map(x=>JSON.parse(JSON.stringify(x))),archived=0,confirmed=0;const calls=[];
 const c={Date,JSON,String,Number,Array,Set,Map,Error,AbortController,setTimeout,clearTimeout,encodeURIComponent,
  lastDoneAt:0,updateUi(){},gasUrl:()=> 'https://fixture.invalid',token:()=> 'fixture',
  readQueue:()=>q,payloadRecordId:p=>String(p.record.id),p79PausedReviewItem:key=>q.find(x=>x.key===key),
  p79ArchiveObsoleteAttendanceEdits(items){archived+=items.length;q=q.filter(x=>!items.some(y=>y.key===x.key));return items.length},
  remove:key=>{const len=q.length;q=q.filter(x=>x.key!==key);if(q.length===len)return false;confirmed++;return true;},
  getAttendanceRecordType:r=>r.status,
  fetch:async (url,options)=>{a.equal(options.cache,'no-store');const u=new URL(url);calls.push(u);
   if(u.searchParams.get('action')==='getAttendanceWriteStatus')return {ok:true,json:async()=>({ok:true,found:status?{R1:status}:{}})};
   a.equal(u.searchParams.get('action'),'getAttendanceMainDirect');a.equal(u.searchParams.get('editVerify'),'1');
   try {const d=backend.read(u.searchParams.get('month'),u.searchParams.get('ids'));if(old)delete d.editVerifyVersion;return {ok:true,json:async()=>d}}
   catch(error){return {ok:true,json:async()=>({ok:false,error:error.message})}}
  }
 };
 vm.createContext(c);for(const n of ['normalizeCompareValue','p79ReadAttendanceEditCloud','p79AuditPausedAttendanceQueue','p79PausedReviewIdentity','p79AttendanceEditAlreadySaved','p79EveryDuplicateAttendanceRowAlreadySaved','p79IdenticalOriginalDuplicates'])vm.runInContext(extract(n),c);
 return {c,calls,get q(){return q},get archived(){return archived},get confirmed(){return confirmed}};
}
const draft=(original,desired,id='R1')=>({key:'K'+id,paused:true,payload:{action:'updateRecord',originalTimeStr:original,originalPunchType:base.status,record:{...base,id,timeStr:desired}}});
const cases=[];
function test(name,fn){cases.push([name,fn]);}
test('current main only; targeted IDs, no annual scan',()=>{const s=server({main:[{...base,timeStr:'2027/1/1 00:02:00'},{...base,id:'R2',timeStr:'2027/1/1 00:03:00'}]});const d=s.read('2027-01');a.equal(d.editVerifyVersion,1);a.equal(d.records.length,1);a.equal(s.calls.annual,0)});
test('historical physical row, exact ID scan; no pending/backup access',()=>{const s=server({archive:[base,{...base,id:'R2'}]});const d=s.read('2026-12');a.equal(d.records[0].id,'R1');a.equal(s.calls.idScan,1);a.equal(s.calls.rows,1);a.equal(d.records[0].p79EditSourceWritable,undefined)});
test('employee master enrichment cannot change physical identity',()=>{const s=server({archive:[base],identityEnrichment:{empId:'OTHER',attNo:'OTHER'}});const r=s.read('2026-12').records[0];a.equal(r.empId,base.empId);a.equal(r.attNo,base.attNo);});
test('historical physical duplicate preserved; deleted rows filtered',()=>{let s=server({archive:[base,{...base}]});a.equal(s.read('2026-12').records.length,2);s=server({archive:[base],deleted:{R1:true}});a.equal(s.read('2026-12').records.length,0)});
test('malformed ID, month or physical row, missing table all fail closed',()=>{a.throws(()=>server().read('2027-1'));a.throws(()=>server().read('2026-12','R1,?'));a.throws(()=>server({archive:[base],bad:true}).read('2026-12'));a.throws(()=>server({missing:true}).read('2026-12'));a.throws(()=>server({archive:[{...base,timeStr:'2027/1/1 00:00'}]}).read('2026-12'))});
test('single historical read and batch agree; already saved archive edit settled',async()=>{const desired='2026/12/31 23:58:00',b=server({archive:[{...base,timeStr:desired}]}),d=draft(base.timeStr,desired),h=client([d],b);
 a.equal((await h.c.p79ReadAttendanceEditCloud('R1',undefined,d.payload)).timeStr,desired);const r=await h.c.p79AuditPausedAttendanceQueue();a.equal(r.confirmed,1);a.equal(r.archived,0);a.equal(h.q.length,0)});
test('cross-year current target unpadded month is included',async()=>{const desired='2027/1/1 00:01:00',b=server({main:[{...base,timeStr:desired}]}),d=draft(base.timeStr,desired),h=client([d],b);
 a.equal((await h.c.p79ReadAttendanceEditCloud('R1',undefined,d.payload)).timeStr,desired);a.deepEqual(h.calls.map(u=>u.searchParams.get('month')),['2026-12','2027-01']);const r=await h.c.p79AuditPausedAttendanceQueue();a.equal(r.confirmed,1);a.equal(h.archived,0)});
test('same month unpadded and padded dates share one request',async()=>{const desired='2027-1-1 00:02:00',b=server({main:[{...base,timeStr:desired}]}),d=draft('2027/01/01 00:01:00',desired),h=client([d],b);a.equal((await h.c.p79ReadAttendanceEditCloud('R1',undefined,d.payload)).timeStr,desired);a.equal(h.calls.length,1)});
test('date-only status fallback normalizes January',async()=>{const b=server({main:[{...base,timeStr:'2027/01/01 00:01:00'}]}),h=client([],b,{status:{...base,timeStr:'2027/1/1'}});a.equal((await h.c.p79ReadAttendanceEditCloud('R1')).timeStr,'2027/01/01 00:01:00');a.equal(h.calls[1].searchParams.get('month'),'2027-01')});
test('old GAS response and missing historical surface retain all drafts',async()=>{const d=draft(base.timeStr,'2026/12/31 23:58:00');for(const h of [client([d],server(),{old:true}),client([d],server({missing:true}))]){await a.rejects(h.c.p79ReadAttendanceEditCloud('R1',undefined,d.payload));const r=await h.c.p79AuditPausedAttendanceQueue();a.equal(r.errors,1);a.equal(h.q.length,1);a.equal(h.archived,0)}});
test('misrouted main-only history not mistaken for deleted or writable',async()=>{const b=server({main:[base]}),d=draft(base.timeStr,'2026/12/31 23:58:00'),h=client([d],b);a.equal(b.read('2026-12').records[0].p79EditSourceWritable,false);await a.rejects(h.c.p79ReadAttendanceEditCloud('R1',undefined,d.payload),/尚未歸入/);const r=await h.c.p79AuditPausedAttendanceQueue();a.equal(r.needsReview,1);a.equal(h.q.length,1);a.equal(h.archived,0)});
test('identical leftovers plus annual can ACK, conflicting copy cannot POST',async()=>{let d=draft('2026/12/31 23:58:00',base.timeStr);let h=client([d],server({main:[base],archive:[base]}));a.equal((await h.c.p79ReadAttendanceEditCloud('R1',undefined,d.payload)).timeStr,base.timeStr);a.equal((await h.c.p79AuditPausedAttendanceQueue()).confirmed,1);
 h=client([d],server({main:[{...base,timeStr:'2026/12/31 23:57:00'}],archive:[base]}));await a.rejects(h.c.p79ReadAttendanceEditCloud('R1',undefined,d.payload,true),/尚未歸入/);a.equal((await h.c.p79AuditPausedAttendanceQueue()).needsReview,1);a.equal(h.q.length,1)});
test('batch groups multiple same-month IDs into one GET, split only above 25',async()=>{const ds=Array.from({length:26},(_,i)=>draft(base.timeStr,'2026/12/31 23:58:00','R'+(i+1)));const h=client(ds,server({archive:ds.map(d=>d.payload.record)}));const r=await h.c.p79AuditPausedAttendanceQueue();a.equal(r.confirmed,26);a.equal(h.calls.length,2);a.equal(h.calls[0].searchParams.get('ids').split(',').length,25);a.equal(h.calls[1].searchParams.get('ids').split(',').length,1)});
test('backend patch has exact anchors and retains scope guard/ordinary path',()=>{const src=`function p79ReadAttendanceMainDirect_(){}\nfunction getAttendanceMonthlySheet_(){}\nfunction p79EnrichAttendanceIdentities_(){}\nfunction extractRecordFromLegacyRow_(){}\nfunction p79SecureLegacyRead_(){\n    if(data.ok===false)return jsonOutput(data);\n    ['records','employees','schedules','leaveRecords','sampleDirect','missingNameSamples'].forEach(x=>x);\n}\nfunction port79DoGetCore_(){\n      const deletedIds = punchSelf ? p79PunchDeletedIdsFast_(ss) : getDeletedRecordIds_(ss);\n      const direct = p79ReadAttendanceMainDirect_(ss, month, selfSession, deletedIds);\n}`; const out=patch.apply(src,helper);new vm.Script(out);a.match(out,/data.records.some\(row=>!allowed\(row\)\)/);a.match(out,/&&\!punchSelf\)return jsonOutput\(p79ReadAttendanceEditVerifyV204_/);a.throws(()=>patch.apply(out,helper));a.throws(()=>patch.apply(src.replace('const direct =','const altered ='),helper));});
(async()=>{let fail=0;for(const [name,fn] of cases){try{await fn();console.log('PASS',name)}catch(e){fail++;console.error('FAIL',name,e)}}console.log('V204 cases',cases.length-fail,'passed',fail,'failed');if(fail)process.exitCode=1})();
