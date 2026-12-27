'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..'),c={console,Intl};c.window=c;vm.createContext(c);
for(const name of ['port79-rest-allocation','port79-rest-attendance','port79-monthly-rest-overtime']){
 vm.runInContext(fs.readFileSync(path.join(root,'assets',name+'.js'),'utf8'),c);
}
const month='2026-12',date=n=>month+'-'+String(n).padStart(2,'0'),emp={empId:'E1',weeklyCycleStart:date(1)};
function setup(){
 const roster=Object.fromEntries(Array.from({length:31},(_,i)=>[date(i+1),'早']));
 roster.__meta={};roster[date(1)]='例';roster[date(2)]='休';roster[date(31)]='晚';
 const evidence=c.P79RestAttendance.build({month,complete:true,schedules:[{empId:'E1',schedule:roster}],sessions:[],now:Date.parse('2027-01-02T00:00:00+08:00')});
 evidence.absenceAuditReady=true;evidence.absenceConfirmedDays={};evidence.absenceConfirmationModes={};
 for(const d of [3,4,8,9,12,15,16,22,23,25,26,31]){const key='E1|'+date(d);evidence.absenceConfirmedDays[key]=true;evidence.absenceConfirmationModes[key]='dual';}
 return {roster,snapshot:{attendanceEvidence:evidence,leaveDates:[],leaveCoverAssignments:[]}};
}
test('verified zero punches fill only remaining quota, national only actual holiday, no mutation',()=>{
 const {roster,snapshot}=setup(),before=JSON.stringify({roster,snapshot});
 const b=c.P79MonthlyRest.balance(emp,roster,month,snapshot,'');
 const inferred=b.ledger.filter(x=>x.verifiedNoWorkRest);
 assert(inferred.length>0);assert.equal(inferred.find(x=>x.date===date(25)).category,'國');
 assert(inferred.filter(x=>x.category==='國').every(x=>x.date===date(25)));
 assert(inferred.some(x=>x.kind==='inferredRest'));assert.equal(JSON.stringify({roster,snapshot}),before);
 for(const k of ['例','休','國'])assert(b.off[k]+b.reported[k]+b.reserved[k]<=b.quota[k]);
});
test('single/unknown/open, only coverage, approved leave, assignment and report do not infer',()=>{
 const {roster,snapshot}=setup(),e=snapshot.attendanceEvidence;
 e.days['E1|'+date(3)].state='missing';e.days['E1|'+date(4)].state='unknown';
 e.days['E1|'+date(8)].state='open';e.absenceConfirmationModes['E1|'+date(9)]='official-coverage';
 snapshot.leaveDates.push('E1|'+date(12));roster.__meta[date(15)]={overtimeReport:{id:'A',category:'延'}};
 snapshot.leaveCoverAssignments.push({startDate:date(16),endDate:date(16),workerIds:['E1']});
 const b=c.P79MonthlyRest.balance(emp,roster,month,snapshot,'');
 for(const d of [3,4,8,9,12,15,16])assert(!b.ledger.some(x=>x.date===date(d)&&x.verifiedNoWorkRest),String(d));
 assert.equal(roster.__meta[date(15)].overtimeReport.id,'A');
});
test('night shift requires next-year shift end and verified dual proof',()=>{
 const {roster,snapshot}=setup(),day=date(31),e=snapshot.attendanceEvidence;
 assert(c.P79RestAttendance.inferredRestCandidate(snapshot,'E1',day,roster));
 e.checkedAt=Date.parse('2027-01-01T07:59:00+08:00');assert(!c.P79RestAttendance.inferredRestCandidate(snapshot,'E1',day,roster));
});
test('ordinary days never take national slots even if monthly quota remains',()=>{
 const alloc=c.p79AllocateInferredRest(month,[date(26)],[],{例:0,休:0,國:1},date(1));
 assert.equal(alloc.assigned[date(26)],undefined);assert.equal(alloc.excess[0],date(26));
});
