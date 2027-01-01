'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const g={Date,Intl,console};g.window=g;vm.createContext(g);
for(const p of ['assets/port79-rest-attendance.js','assets/port79-schedule-rest-evidence.js'])vm.runInContext(fs.readFileSync(p,'utf8'),g);
const api=g.P79ScheduleRestEvidence,month='2026-12',now=Date.parse('2027-01-01T12:00:00+08:00');
const time=(d,h)=>d+'T'+h+':00+08:00';
const row=(id,empId,timeStr,status)=>({id,empId,attNo:empId,timeStr,status});
const pairs=[row('1','B',time('2026-12-04','08:00'),'上班簽到'),row('2','B',time('2026-12-04','16:00'),'下班簽退')];
const only=[row('3','A',time('2026-12-05','08:00'),'上班簽到')];
const official=[...pairs,...only],raw=[...official];
const people=[{id:'A',attNo:'A'},{id:'B',attNo:'B'}];
const schedules=people.map(p=>({empId:p.id,schedule:{'2026-12-04':'早','2026-12-05':'早','2026-12-31':'晚'}}));
const ts=r=>Date.parse(r.timeStr);
function buildShifts(rows){
 const out=[];for(const empId of ['A','B']){const rs=rows.filter(r=>r.empId===empId);for(const r of rs){if(r.status==='上班簽到'){const next=rs.find(n=>n.status==='下班簽退'&&ts(n)>ts(r)&&ts(n)-ts(r)<16*3600000);out.push({empId,clockIn:r,clockOut:next||null,dateKey:r.timeStr.slice(0,10)});}}}return out;
}
const result=(m,records)=>({ok:true,month:m,records});
const calls=[];
const get=(m,answers)=>async(action,params)=>{calls.push({m,action,params});const v=answers[action];if(v instanceof Error)throw v;return result(m,v??[]);};
(async()=>{
 calls.length=0;const h=await api.readMonthSources(month,get(month,{getAttendanceMonthData:official,getAttendanceMonthRaw:raw}),now);
 assert.deepEqual(calls.map(x=>x.action),['getAttendanceMonthData','getAttendanceMonthRaw']);
 assert.equal(h.records,official);assert.equal(h.absenceReferenceRecords,raw);
 assert.equal(h.historicalFormal,true);
 calls.length=0;const fallback=await api.readMonthSources(month,get(month,{getAttendanceMonthData:[],getAttendanceMonthRaw:raw,historyGetMonthData:official}),now);
 assert.deepEqual(calls.map(x=>x.action),['getAttendanceMonthData','getAttendanceMonthRaw','historyGetMonthData']);assert.equal(calls[2].params.type,'attendance');assert.equal(fallback.records,official);
 await assert.rejects(api.readMonthSources(month,get(month,{getAttendanceMonthData:[],getAttendanceMonthRaw:raw,historyGetMonthData:[]}),now));
 calls.length=0;const current=await api.readMonthSources('2027-01',get('2027-01',{getAttendanceMainDirect:official,getAttendanceMonthRaw:raw}),now);
 assert.deepEqual(calls.map(x=>x.action),['getAttendanceMainDirect','getAttendanceMonthRaw']);assert.equal(current.records,official);
 await assert.rejects(api.readMonthSources('2027-01',get('2027-01',{getAttendanceMainDirect:new Error('timeout'),getAttendanceMonthRaw:raw}),now,true));
 function client(ref,neighbor){return api.create({token:()=> 'token',employees:()=>people,schedules:()=>schedules,timestamp:ts,buildShifts,leaveDates:()=>[],now:()=>now,
  read:async m=>m===month?api.readMonthSources(m,get(m,{getAttendanceMonthData:official,getAttendanceMonthRaw:ref}),now):result(m,m==='2027-01'?neighbor:[])});
 }
 let e=await client(raw,[]).refresh(month);
 assert.equal(e.days['A|2026-12-04'].state,'rest');assert.equal(e.absenceConfirmationModes['A|2026-12-04'],'dual');
 assert.equal(e.days['A|2026-12-05'].state,'missing');assert.equal(e.days['B|2026-12-04'].state,'worked');
 assert.equal(e.days['A|2026-12-31'].state,'unknown','missing January boundary must not become rest');
 e=await client(new Error('raw unavailable'),[]).refresh(month);
 assert.equal(e.days['A|2026-12-04'].state,'unknown');assert.equal(e.days['A|2026-12-05'].state,'missing');
 e=await client(raw,[row('bad','B','not-a-time','上班簽到')]).refresh(month);
 assert.equal(e.days['A|2026-12-04'].state,'rest');assert.equal(e.days['A|2026-12-31'].state,'unknown');
 for(const file of ['schedule/index.html','attendance/index.html'])assert(fs.readFileSync(file,'utf8').includes('P79ScheduleRestEvidence.readMonthSources'),'both pages share archive-aware read');
 console.log('PASS: historical source, archive fallback, no raw substitution, live path, true missing, dual rest and boundary isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
