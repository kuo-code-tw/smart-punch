'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const engineSrc=require('../scripts/build-leave-auto-increment-v207.cjs').buildEngine();
const ctx=vm.createContext({console});vm.runInContext(engineSrc+'\n'+fs.readFileSync(path.join(root,'backend/leave-auto-increment-v207.gs'),'utf8'),ctx);
const engine=ctx.p79AutoLeaveProofEngineV207_();
const day='2027-01-02',now=Date.parse(day+'T23:00:00+08:00');
const rules=[['延','延16-20',4,6.02,'08','16','16','20','after','平日延時加班'],['延','延20-24',4,6.02,'24','08','20','24','before','平日延時加班'],['休','休16-24',8,12.7,'','','16','24','full','休息日加班']];
const record=(id,time,status,empId='WORKER')=>({id,empId,attNo:'1001',name:'Synthetic',timeStr:time,status});
function input(){
 const own={empId:'WORKER',schedule:{'2027-01-01':'早',[day]:'早','2027-01-03':'早',__meta:{}}};
 const absent={empId:'ABSENT',schedule:{[day]:'請假',__meta:{[day]:{leaveOriginalShift:'中'}}}};
 const peer={empId:'PEER',schedule:{[day]:'晚',__meta:{}}};
 return {empId:'WORKER',coverDate:day,now,punchId:'out',makeId:()=> 'stable-id',
 covers:[{leaveId:'leave1',leaveEmpId:'ABSENT',startDate:day,endDate:day,mode:'two',workerIds:['WORKER','PEER']}],
 leaves:[{id:'leave1',empId:'ABSENT',startDate:day,endDate:day,status:'已核准'}],cancellations:[],
 months:new Map([['2027-01',{schedules:[own,absent,peer]}]]),
 records:[record('in','2027/01/02 07:33:00','上班簽到'),record('out','2027/01/02 19:54:00','下班簽退')],
 config:{overtimeConversionRowsV1:rules}};
}
const decide=x=>ctx.p79AutoLeaveDecisionV207_(x,engine);
const own=x=>x.months.get('2027-01').schedules[0].schedule;
const checks=[];
function test(name,fn){try{fn();checks.push({name,ok:true})}catch(e){checks.push({name,ok:false,error:e.stack})}}
test('two-worker first slot exact attendance, new report',()=>{const r=decide(input());assert.equal(r.state,'ready',JSON.stringify(r));assert.equal(r.request.code,'延16-20');assert.equal(r.request.date,day);assert.equal(r.request.coverDate,day);assert.equal(r.request.attendanceOutId,'out')});
test('missing clock-out never files',()=>{const x=input();x.records.pop();assert.equal(decide(x).state,'blocked')});
test('revoked original never resurrects',()=>{const x=input();own(x).__meta[day]={overtimeRevocations:[{confirmed:true,reportId:'stable-id'}]};assert.equal(decide(x).state,'blocked')});
test('cancelled assignment never files',()=>{const x=input();x.cancellations=[{leaveId:'leave1',startDate:day,endDate:day}];assert.equal(decide(x).state,'blocked')});
test('waiver is respected',()=>{const x=input();x.receipt={state:'cover-waived'};assert.equal(decide(x).state,'blocked')});
test('unrelated punch cannot initiate filing',()=>{const x=input();x.punchId='unrelated';assert.equal(decide(x).state,'blocked')});
test('monthly ceiling blocks',()=>{const x=input();own(x).__meta['2027-01-10']={overtimeReport:{id:'previous',declaredHours:44,planned:false}};const r=decide(x);assert.equal(r.reason,'hours-ceiling',JSON.stringify(r))});
test('single-worker full rest shift',()=>{const x=input();x.covers[0].mode='one';x.covers[0].workerIds=['WORKER'];own(x)[day]='休';x.records=[record('in','2027/01/02 15:35:00','上班簽到'),record('out','2027/01/02 23:50:00','下班簽退')];x.now=Date.parse('2027-01-03T00:10:00+08:00');const r=decide(x);assert.equal(r.state,'ready',JSON.stringify(r));assert.equal(r.request.code,'休16-24')});
test('original planned report preserves ID',()=>{const x=input();const r=engine.api.report(rules[0]);own(x).__meta[day]={forEmpId:'ABSENT',overtimeReport:{...r,id:'original-id',leaveId:'leave1',coverDate:day,workDate:day,overtimeDate:day,planned:true}};const v=decide(x);assert.equal(v.state,'ready',JSON.stringify(v));assert.equal(v.request.id,'original-id');assert.equal(v.request.replaceReportId,'original-id')});
test('formal report blocks repeated event',()=>{const x=input();own(x).__meta[day]={forEmpId:'ABSENT',overtimeReport:{id:'stable-id',leaveId:'leave1',coverDate:day,workDate:day,overtimeDate:day,planned:false}};assert.equal(decide(x).state,'blocked')});
test('same punch already used in another report',()=>{const x=input();own(x).__meta['2027-01-05']={overtimeReport:{id:'other',declaredHours:4,attendanceOutId:'out',planned:false}};assert.equal(decide(x).reason,'punch-already-reported')});
test('cross-year night cover credits December',()=>{
 const x=input(),credit='2026-12-31',work='2027-01-01';
 x.coverDate=credit;x.now=Date.parse('2027-01-01T17:00:00+08:00');
 x.covers=[{leaveId:'leave1',leaveEmpId:'ABSENT',startDate:credit,endDate:credit,mode:'two',workerIds:['PEER','WORKER']}];
 x.leaves=[{id:'leave1',empId:'ABSENT',startDate:credit,endDate:credit,status:'已核准'}];
 x.months=new Map([['2026-12',{schedules:[{empId:'WORKER',schedule:{'2026-12-30':'早',[credit]:'早',__meta:{}}},{empId:'ABSENT',schedule:{[credit]:'請假',__meta:{[credit]:{leaveOriginalShift:'晚'}}}}]}],
 ['2027-01',{schedules:[{empId:'WORKER',schedule:{[work]:'早',__meta:{}}}]}]]);
 x.config={overtimeConversionRowsV1:[['延','延04-08',4,6.02,'08','16','04','08','before','平日延時加班']]};
 x.records=[record('in','2027/01/01 03:35:00','上班簽到'),record('out','2027/01/01 15:50:00','下班簽退')];
 const r=decide(x);assert.equal(r.state,'ready',JSON.stringify(r));assert.equal(r.request.workDate,work);assert.equal(r.request.overtimeDate,credit);
});
test('ordinary cross-year night shift credits start date',()=>{
 const x=input(),credit='2026-12-31';x.coverDate=credit;x.now=Date.parse('2027-01-01T09:00:00+08:00');
 x.covers=[{leaveId:'leave1',leaveEmpId:'ABSENT',startDate:credit,endDate:credit,mode:'one',workerIds:['WORKER']}];
 x.leaves=[{id:'leave1',empId:'ABSENT',startDate:credit,endDate:credit,status:'已核准'}];
 x.months=new Map([['2026-12',{schedules:[{empId:'WORKER',schedule:{'2026-12-30':'早',[credit]:'休',__meta:{}}},{empId:'ABSENT',schedule:{[credit]:'請假',__meta:{[credit]:{leaveOriginalShift:'晚'}}}}]}],['2027-01',{schedules:[{empId:'WORKER',schedule:{'2027-01-01':'早',__meta:{}}}]}]]);
 x.config={overtimeConversionRowsV1:[['休','休24-08',8,12.7,'','','24','08','full','休息日加班']]};
 x.records=[record('in','2026/12/31 23:42:00','上班簽到'),record('out','2027/01/01 07:46:00','下班簽退')];
 const r=decide(x);assert.equal(r.state,'ready',JSON.stringify(r));assert.equal(r.request.workDate,credit);assert.equal(r.request.overtimeDate,credit);
});
test('queue selects bounded due events only',()=>{
 const key='P79_AUTO_LEAVE_V207:',a={key:key+'a',queuedAt:1,nextAt:10},b={key:key+'b',queuedAt:2,nextAt:10},c={key:key+'c',queuedAt:3,nextAt:30};
 const r=ctx.p79AutoLeaveDueV207_({[a.key]:JSON.stringify(a),[b.key]:JSON.stringify(b),[c.key]:JSON.stringify(c),other:'x'},20,1);
 assert.equal(r.length,1);assert.equal(r[0].key,a.key);
});
test('retry uses bounded delay and preserves identity',()=>{const r=ctx.p79AutoLeaveRetryV207_({key:'a',attempt:20,punchId:'original'},100,'busy');assert.equal(r.key,'a');assert.equal(r.punchId,'original');assert.equal(r.nextAt,3600100)});
ctx.normalizeEmpId_=v=>String(v||'').toUpperCase();ctx.normalizeId_=v=>String(v||'');ctx.attendanceRecordTypeCode_=r=>r?.status==='上班簽退'?'OUT':r?.status==='上班簽到'?'IN':r?.status==='下班簽退'?'OUT':'';
ctx.p79OvertimePunchEpochV1_=r=>Date.parse(r.timeStr.replace(/\//g,'-').replace(' ','T')+'+08:00');
test('ordinary IN does not enqueue; confirmed OUT does',()=>{
 const hash=a=>a.join('|');const start=record('in','2027/01/02 07:33:00','上班簽到'),end=record('out','2027/01/02 19:54:00','下班簽退');
 assert.equal(ctx.p79AutoLeaveQueueItemV207_(start,'employee-punch-fast',now,hash),null);
 const q=ctx.p79AutoLeaveQueueItemV207_(end,'employee-punch-fast',now,hash);assert.equal(q.punchId,'out');assert.equal(q.date,day);
});
test('confirmed manual IN edit queues the corrected date',()=>{
 const hash=a=>a.join('|');const q=ctx.p79AutoLeaveQueueItemV207_(record('in','2026/12/31 23:42:00','上班簽到'),'attendance-cross-month-v205',now,hash);
 assert.equal(q.date,'2026-12-31');assert.equal(q.punchId,'in');
});
test('double cover second slot across midnight',()=>{
 const x=input();x.covers[0].workerIds=['PEER','WORKER'];own(x)[day]='晚';x.now=Date.parse('2027-01-03T08:30:00+08:00');
 x.records=[record('in','2027/01/02 19:32:00','上班簽到'),record('out','2027/01/03 07:54:00','下班簽退')];
 const r=decide(x);assert.equal(r.state,'ready',JSON.stringify(r));assert.equal(r.request.code,'延20-24');assert.equal(r.request.overtimeDate,day)
});
test('partner overlap blocks',()=>{
 const x=input();x.months.get('2027-01').schedules[2].schedule.__meta[day]={overtimeReport:{...engine.api.report(rules[0]),id:'partner',planned:false,leaveId:'leave1',coverDate:day,workDate:day}};
 assert.equal(decide(x).reason,'partner-overlap');
});
test('competing assignments block',()=>{const x=input();x.covers.push({...x.covers[0],leaveId:'other'});assert.equal(decide(x).reason,'assignment-not-unique')});
test('short clock-out blocks filing',()=>{const x=input();x.records[1]=record('out','2027/01/02 18:15:00','下班簽退');assert.equal(decide(x).state,'blocked')});
test('missing adjacent month is not guessed',()=>{
 const x=input();x.coverDate='2027-01-01';x.covers[0].startDate=x.covers[0].endDate=x.coverDate;x.leaves[0].startDate=x.leaves[0].endDate=x.coverDate;
 assert.equal(decide(x).state,'blocked');
});
test('flexible support marker permits actual early extension even with unchanged legacy mid roster and late target',()=>{
 const x=input();own(x)[day]='中';x.months.get('2027-01').schedules[1].schedule.__meta[day].leaveOriginalShift='晚';
 x.covers[0].workerIds=['PEER','WORKER'];const r=engine.api.report(rules[0]);
 own(x).__meta[day]={forEmpId:'ABSENT',overtimeReport:{...r,id:'support-id',leaveId:'leave1',coverDate:day,workDate:day,overtimeDate:day,planned:true,flexibleLeaveCoverPlanV208:true}};
 const v=decide(x);assert.equal(v.state,'ready',JSON.stringify(v));assert.equal(v.request.code,'延16-20');assert.equal(v.request.id,'support-id');
 x.records.pop();assert.equal(decide(x).state,'blocked');
});
test('unmarked legacy plan cannot bypass original coverage',()=>{
 const x=input();own(x)[day]='中';x.months.get('2027-01').schedules[1].schedule.__meta[day].leaveOriginalShift='晚';x.covers[0].workerIds=['PEER','WORKER'];
 const r=engine.api.report(rules[0]);own(x).__meta[day]={forEmpId:'ABSENT',overtimeReport:{...r,id:'legacy-id',leaveId:'leave1',coverDate:day,workDate:day,overtimeDate:day,planned:true}};
 assert.equal(decide(x).state,'blocked');
});
for(const t of checks)console.log(t.ok?'PASS':'FAIL',t.name,t.error||'');
console.log(checks.filter(x=>x.ok).length+'/'+checks.length);
process.exitCode=checks.every(x=>x.ok)?0:1;
