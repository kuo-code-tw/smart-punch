const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../work-hours/index.html'),'utf8');
const start=html.indexOf('        function p79MainBulkReportCandidate('),end=html.indexOf('        function p79RefreshMainBulkReport(',start);
assert(start>=0&&end>start);
let allowed=true,delegated=0;
const c={p79CanReportOvertime:()=>allowed,normalizeScheduleDateKey:x=>x,p79OvertimeCoverDateWarning:r=>r.badDate,
p79WorkhoursEligibleEmployees:()=>Array.from({length:9},(_,i)=>({empId:'E'+i})),
p79PlannedBulkCandidate:(r,date)=>{delegated++;return r.blocked?null:{row:r,date:r.dateKey,report:r.overtimeReport,rule:['延','延16-20',4],key:r.overtimeReport.id};}};
vm.createContext(c);vm.runInContext(html.slice(start,end),c);
const today='2026-12-07',rows=Array.from({length:9},(_,i)=>({empId:'E'+i,dateKey:'2026-12-05',clockIn:{},clockOut:{},reportVerified:true,overtimeReport:{id:'P'+i,planned:true}}));
Object.assign(rows[0],{forEmpId:'A'});rows[1].overtimeReport.forEmpId='B';rows[2].overtimeReport.leaveId='L';rows[3].p79ArrangedCovers=[{}];rows[4].coverCandidate=true;rows[5].coverAlreadyArranged=true;rows[6].overtimeReport.category='休';
const items=c.p79MainBulkReportItems(rows,today,rows,()=> '');
assert.equal(items.length,9);assert.equal(delegated,9);assert(items.every((x,i)=>x.kind==='planned'&&x.report.id==='P'+i));
const pick=r=>c.p79MainBulkReportCandidate(r,today);
assert.equal(pick({...rows[0],blocked:true}),null);assert.equal(pick({...rows[0],clockOut:null}),null);assert.equal(pick({...rows[0],timeCheckRequired:true}),null);assert.equal(pick({...rows[0],badDate:true}),null);assert.equal(pick({...rows[0],p79RestDraft:true}),null);assert.equal(pick({...rows[0],empId:'OUTSIDE'}),null);assert.equal(pick({...rows[0],dateKey:'2026-12-08'}),null);assert.equal(pick({...rows[0],overtimeReport:{id:'P0',planned:false}}),null);assert.equal(pick({...rows[0],reportVerified:false}),null);assert.equal(c.p79MainBulkReportItems([rows[0],{...rows[0],overtimeReport:{id:'OTHER',planned:true}}],today,undefined,()=> '').length,0);
allowed=false;assert.equal(c.p79MainBulkReportItems(rows,today,rows,()=> '').length,0);
console.log('PASS: nine eligible plans including linked/rest, original IDs preserved; unauthorized, incomplete, ambiguous and new linked filings excluded.');
