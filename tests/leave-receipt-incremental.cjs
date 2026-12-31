const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../leave/index.html'),'utf8');
const start=html.indexOf('const P79_RECEIPT_MAX_AGE'),end=html.indexOf('function renderAdmin(){',start);
assert(start>=0&&end>start);
const events=[],saved=new Map(),applied=[],reads=[],timers=[];
let resolveRead=null;
const ctx=vm.createContext({console,crypto:require('node:crypto').webcrypto,TextEncoder,
 document:{visibilityState:'visible',addEventListener:(name,fn)=>events.push(fn)},window:{addEventListener:(name,fn)=>events.push(fn)},
 localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearTimeout(){},
 p79LeaveCloudDataReady:true,adminSession:{empId:'A',adminRole:'admin',systemPermissions:{leave:'manage'}},currentMode:'admin',p79SavedCoverReportBusy:false,
 GAS_URL:'https://example.invalid',p79LeaveListAudit:null,p79LeaveComparisonRows:[],p79LeaveOvertimeVerified:new Map(),leaveRequestToken:()=> 'secret-token',
 leaveRecords:[],p79LeaveNoWorkResults:new Map(),p79LeaveReportDates:u=>[u.date],p79LeaveDisplayTerminal:s=>['reported','independent','no-cover','outside-cover','cover-waived'].includes(s),p79LeaveCoverage:l=>l.coverage,p79LeaveUnitKey:u=>u.empId+'|'+u.date,
 p79RememberLeaveOvertime:(id,c,s,source)=>ctx.p79LeaveOvertimeVerified.set(id,{source,signature:c.signature,scope:ctx.scope(),displayStates:s}),
 p79ApplyCloudLeaveReceipt:(l,c,r)=>applied.push([l.id,r]),
 renderAdmin:()=>{},p79FetchCloudLeaveReceipts:async(ids,token,rev)=>{reads.push({ids,rev});if(resolveRead)return resolveRead(ids,rev);return {revision:'r1',rows:ids.map(id=>({leaveId:id,signature:'sig-'+id,states:{'W|2026-12-26':'reported'},noCoverDates:[]}))};}
});
vm.runInContext(html.slice(start,end)+'\nglobalThis.run=p79AuditVisibleLeaveOvertime;globalThis.wait=()=>p79LeaveReceiptInFlight;globalThis.reset=()=>{p79LeaveListAudit=null;p79LeaveReceiptMemory={scope:"",items:{}}};globalThis.terminal=p79ReceiptTerminal;globalThis.valid=p79ReceiptEntryValid;globalThis.batches=p79ReceiptBatches;globalThis.scope=p79LeaveReceiptScope;globalThis.invalidate=p79LeaveInvalidateReceiptNotice;globalThis.dueReset=()=>{p79LeaveListAudit=null;};',ctx);
const rows=Array.from({length:25},(_,i)=>({id:String(i),status:'已核准',coverage:{complete:true,signature:'sig-'+i,units:[{empId:'W',date:'2026-12-26'}]}}));
const plain=x=>JSON.parse(JSON.stringify(x));
(async()=>{
 ctx.run(rows);await ctx.wait();
 assert.equal(reads.length,3);assert.deepEqual(reads.map(x=>x.ids.length).sort((a,b)=>a-b),[5,10,10]);
 assert.equal(applied.length,25);assert.equal(saved.size,1);const disk=[...saved.values()][0];assert(!disk.includes('secret-token')&&!disk.includes('2026-12-26')&&!disk.includes('sig-'));
 ctx.reset();ctx.p79LeaveOvertimeVerified.clear();reads.length=0;applied.length=0;
 resolveRead=(ids,rev)=>({revision:rev,notModified:true});
 ctx.run(rows);await ctx.wait();assert.equal(reads.length,2);assert(reads.every(x=>x.rev==='r1'));assert.equal(applied.length,25);
 // Re-rendering, changing one coverage and a precise write notice must not
 // cause a second request for the other 24 recently confirmed rows.
 ctx.dueReset();reads.length=0;applied.length=0;ctx.run(rows);await ctx.wait();assert.equal(reads.length,0);
 ctx.leaveRecords=rows;rows[0].coverage.units[0].empId='TARGET';rows[0].coverage.signature='new-target';
 ctx.dueReset();reads.length=0;applied.length=0;
 resolveRead=(ids,rev)=>({revision:'r2',rows:ids.map(id=>({leaveId:id,signature:'new-target',states:{'TARGET|2026-12-26':'reported'}}))});
 ctx.run(rows);await ctx.wait();assert.equal(reads.length,1);assert.deepEqual(plain(reads[0].ids),['0']);
 ctx.invalidate({empId:'TARGET',date:'2026-12-26'});reads.length=0;applied.length=0;
 resolveRead=(ids,rev)=>({revision:'r3',rows:ids.map(id=>({leaveId:id,signature:'new-target',states:{'TARGET|2026-12-26':'reported'}}))});
 ctx.run(rows);await ctx.wait();assert.equal(reads.length,1);assert.equal(reads[0].rev,'');assert.deepEqual(plain(reads[0].ids),['0']);
 rows[0].coverage.units[0].empId='W';
 ctx.dueReset();reads.length=0;applied.length=0;rows[0].coverage.signature='changed';
 resolveRead=(ids,rev)=>rev?{revision:rev,notModified:true}:{revision:'r2',rows:ids.map(id=>({leaveId:id,signature:'changed',states:{'W|2026-12-26':'pending'},noCoverDates:[]}))};
 ctx.run(rows);await ctx.wait();assert.equal(reads.filter(x=>!x.rev).length,1);assert.deepEqual(plain(reads.find(x=>!x.rev).ids),['0']);
 assert.equal(ctx.terminal(rows[0].coverage,{signature:'changed',states:{'W|2026-12-26':'unverified'}}),null);
 assert.equal(ctx.terminal(rows[0].coverage,{signature:'changed',states:{'W|2026-12-26':'no-cover'},noCoverDates:[]}),null);
 assert.equal(ctx.terminal(rows[0].coverage,{signature:'changed',states:{'W|2026-12-26':'no-cover'},noCoverDates:['2026-12-26']}),null,'legacy GAS cannot certify rest');
 assert.deepEqual(plain(ctx.terminal(rows[0].coverage,{signature:'changed',states:{'W|2026-12-26':'no-cover'},noCoverDates:['2026-12-26'],noCoverRosterGuardV2:true})),['no-cover']);
 assert.deepEqual(plain(ctx.terminal(rows[0].coverage,{signature:'changed',states:{'W|2026-12-26':'outside-cover'}})),['outside-cover']);
 assert.deepEqual(plain(ctx.terminal(rows[0].coverage,{signature:'changed',states:{'W|2026-12-26':'cover-waived'}})),['cover-waived']);
 assert(ctx.valid({revision:'coverage-v3:1',at:Date.now(),states:['cover-waived']},rows[0].coverage));
 ctx.reset();reads.length=0;applied.length=0;ctx.adminSession={...ctx.adminSession,empId:'B'};resolveRead=(ids,rev)=>({revision:'r3',rows:[]});ctx.run(rows);await ctx.wait();assert(reads.every(x=>!x.rev));
 ctx.reset();reads.length=0;applied.length=0;ctx.document.visibilityState='hidden';ctx.run(rows);assert.equal(reads.length,0);
 console.log('PASS: cold/warm 25 records, version-only, changed coverage, terminal proof, isolated account, hidden page');
})().catch(e=>{console.error(e);process.exitCode=1});
