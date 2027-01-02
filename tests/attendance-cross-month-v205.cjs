'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const code=fs.readFileSync(path.join(__dirname,'../backend/attendance-cross-month-v205.gs'),'utf8');
const copy=x=>JSON.parse(JSON.stringify(x));
const month=r=>String(r?.timeStr||'').replaceAll('/','-').slice(0,7);
const time=s=>Date.parse(String(s).replaceAll('/','-').replace(' ','T')+'+08:00');
const same=(a,b)=>a.empId===b.empId&&String(a.attNo)===String(b.attNo);
const cols=15;const hdr=Array(cols).fill('header');
const rec=(timeStr,extras={})=>({id:'test-001',empId:'EMP-TEST',attNo:'1',timeStr,status:'IN',note:'',source:'employee-punch',...extras});
const toRow=r=>[r.id,r.attNo,r.empId,'','',r.timeStr,r.status,r.note,'','','','','','',JSON.stringify(r)];
function fixture(initialMonth='2027-01',initial=rec('2027/01/01 03:43:20')){
 let failWrite=false,failRead=false,failAfterCommit=false,lock=false,delta=0,history=0,clears=0,original=copy(initial);
 const sheets=new Map();
 const ss={getId:()=> 'mock',getSheetByName:n=>sheets.get(n)||null,insertSheet:n=>make(n,true),getSpreadsheetTimeZone:()=> 'Asia/Taipei'};
 function make(n,empty=false){
  const rows=empty?[]:[hdr.slice()];let s={rows,getName:()=>n,getParent:()=>ss,getLastRow:()=>{let p=rows.length;while(p>1&&rows[p-1].every(v=>v===''||v===undefined))p--;return p;},getLastColumn:()=>cols,getMaxRows:()=>1000,insertRowsAfter(){},
   appendRow:r=>rows.push(copy(r)),hideSheet(){},getRange(r,c,h=1,w=1){
    const values=()=>Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>rows[r-1+i]?.[c-1+j]??''));
    const write=vals=>{if(failWrite&&n==='2026-12'&&c===1){failWrite=false;throw Error('simulated destination write failure');}for(let i=0;i<h;i++){rows[r-1+i]||=[];for(let j=0;j<w;j++)rows[r-1+i][c-1+j]=vals[i][j];}return range;};
    let range={getValues:()=>values(),getDisplayValues:()=>values().map(row=>row.map(String)),getFormulas:()=>values().map(row=>row.map(()=>'')),setNumberFormat:()=>range,setValue:v=>write([[v]]),setValues:write,
     clearContent:()=>{if(failAfterCommit&&n==='考勤紀錄'){failAfterCommit=false;throw Error('simulated source clear failure');}clears++;return write(Array.from({length:h},()=>Array(w).fill('')));},
     createTextFinder:id=>({matchEntireCell(){return this;},matchCase(){return this;},findAll(){if(failRead&&n==='2026-12'&&rows.length>1){failRead=false;throw Error('simulated destination read failure');}return values().flatMap((rr,i)=>rr[0]===id?[{getRow:()=>r+i}]:[]);}})};return range;
   }};sheets.set(n,s);return s;
 }
 const main=make('考勤紀錄'),dec=make('2026-12'),nov=make('2026-11'),hist=make('考勤修改歷程');
 (initialMonth==='2027-01'?main:initialMonth==='2026-12'?dec:nov).appendRow(toRow(initial));
 const context=vm.createContext({Date,Map,Set,JSON,Number,Error,Utilities:{formatDate:(d)=>d.toISOString()},
   LockService:{getUserLock:()=>({hasLock:()=>lock,tryLock:()=>{lock=true;return true;},releaseLock:()=>{lock=false;}})},
   SpreadsheetApp:{flush(){}},RECORD_HEADERS:hdr,SHEET_RECORDS:'考勤紀錄',normalizeId_:v=>String(v||''),normalizeText_:v=>String(v||''),p79GuardSameEmployee_:same,
   p79GuardEventMillis_:time,attendanceRecordTypeCode_:r=>r.status,attendanceMonthKeyFromRecord_:month,attendanceCurrentMonthKey_:()=> '2027-01',
   getAttendanceMonthlySheet_:(_,key,create)=>sheets.get(key)||(create?make(key):null),
   extractRecordFromLegacyRow_:row=>({record:JSON.parse(row[14])}),p79AttendanceHistoryJson_:r=>JSON.stringify(r),recordToRow_:toRow,
   p79PrepareSafeAttendanceEdit_:(before,after,data)=>{assert(same(before,after));assert.equal(time(before.timeStr),time(data.originalTimeStr));assert.equal(before.status,data.originalPunchType);},
   p79AppendAttendanceEditHistory_:()=>{history++;hist.appendRow(['audit']);return {row:hist.getLastRow()};},p79ConfirmAttendanceEditHistory_:()=>{},
   publishAttendanceDelta_:event=>{assert.equal(event.kind,'reset');return ++delta;},p79SyncConfirmedManualPunchGuard_:()=>{}});
 vm.runInContext(code,context);
 const save=(from,to,extras={})=>context.p79CrossMonthRouteEditV205_(ss,rec(to,{manuallyEdited:true,...extras}),{originalTimeStr:from,originalPunchType:'IN'},month(rec(to)));
 const physical=(sheet)=>sheet.rows.slice(1).filter(r=>r[0]).map(r=>JSON.parse(r[14]));
 const visible=(rows,backup=false)=>Array.from(context.p79CrossMonthFilterV205_(ss,rows,backup));
 return {main,dec,nov,ss,save,physical,visible,context,original,stats:()=>({delta,history,clears}),failWrite:()=>{failWrite=true;},failRead:()=>{failRead=true;},failAfterCommit:()=>{failAfterCommit=true;}};
}
const old='2027/01/01 03:43:20',next='2026/12/31 23:42:00';
{
 const f=fixture();assert.equal(f.save(old,next).ok,true);assert.equal(f.physical(f.main).length,0);
 assert.equal(f.physical(f.dec)[0].timeStr,next);assert.equal(f.physical(f.dec)[0].id,'test-001');assert.equal(f.original.timeStr,old);
 assert.equal(f.visible([f.original],true).length,0);assert.equal(f.visible([f.original]).length,0);assert.equal(f.visible(f.physical(f.dec)).length,1);
 assert.equal(f.save(old,next).alreadyApplied,true);assert.equal(f.stats().history,1);
 assert.equal(f.save(next,'2027/01/01 00:15:00').ok,true);assert.equal(f.physical(f.dec).length,0);assert.equal(f.visible([f.original],true).length,0);
 assert.equal(f.save('2027/01/01 00:15:00','2026/11/30 23:50:00').ok,true);assert.equal(f.physical(f.nov).length,1);
}
{
 const f=fixture();f.failWrite();assert.throws(()=>f.save(old,next),/simulated destination write failure/);
 assert.equal(f.physical(f.main).length,1);assert.equal(f.physical(f.dec).length,0);assert.equal(f.visible([f.original]).length,1);
 assert.equal(f.save(old,next).ok,true);assert.equal(f.stats().history,1);
}
{
 const f=fixture();f.failRead();assert.throws(()=>f.save(old,next),/simulated destination read failure/);
 assert.equal(f.physical(f.main).length,1);assert.equal(f.physical(f.dec).length,1);
 assert.equal(f.visible(f.physical(f.dec)).length,0);assert.equal(f.save(old,next).ok,true);
}
{
 const f=fixture();f.failAfterCommit();assert.throws(()=>f.save(old,next),/simulated source clear failure/);
 assert.equal(f.physical(f.main).length,1);assert.equal(f.visible(f.physical(f.main)).length,0);
 assert.equal(f.save(old,next).alreadyApplied,true);assert.equal(f.physical(f.main).length,0);
}
{
 const f=fixture();f.dec.appendRow(toRow(rec(next,{empId:'UNRELATED'})));assert.throws(()=>f.save(old,next),/目標月份已有不同/);
 assert.equal(f.physical(f.main).length,1);assert.equal(f.physical(f.dec).length,1);
}
{
 const f=fixture();assert.throws(()=>f.save('2027/01/01 04:00:00',next),/原考勤時間已更新/);assert.equal(f.physical(f.main).length,1);
}
{
 const f=fixture();f.main.appendRow(toRow(rec(old)));assert.throws(()=>f.save(old,next),/多筆實體列/);assert.equal(f.physical(f.main).length,2);
}
{
 const f=fixture();f.save(old,next);assert.throws(()=>f.save(old,'2026/11/30 23:00:00'),/舊裝置/);
 assert.equal(f.visible([rec(old,{empId:'OTHER'})]).length,1);
}
console.log('PASS: same ID cross-year, reversal, historical move, write interruption, read interruption, commit interruption, destination conflict, stale time, duplicate, stale retry and foreign identity.');
