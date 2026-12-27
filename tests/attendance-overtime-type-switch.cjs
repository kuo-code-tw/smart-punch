'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const ctx={Date,Intl,Set,Map,localStorage:{getItem:()=>null}};ctx.window=ctx;vm.createContext(ctx);
for(const file of ['assets/port79-rest-attendance.js','assets/port79-special-overtime.js','assets/port79-overtime-report.js'])vm.runInContext(read(file),ctx);
const api=ctx.P79Overtime,at=(d,t)=>Date.parse(d+'T'+t+':00+08:00');
const rules=[...api.defaults(),['例','例08-16',8,8,'','','08','16','full'],['例','例16-24',8,8,'','','16','24','full'],['例','例24-08',8,8,'','','24','08','full']];
const employee='AN1150016',make=(date,shift,start,end)=>({attendanceTypeAutoSelect:true,empId:employee,date,roster:{[date]:shift},attendance:{start,end}});
const choice=(p,type,rows=rules,date=p.date,who=p.empId)=>rows[api.attendanceTypeSwitchIndex(p,date,who,rows,type)]?.[1]||null;
for(const [d,next,shift,begin,end,code] of [
 ['2026-12-20','2026-12-20','早','07:35','15:48','08-16'],
 ['2026-12-20','2026-12-20','中','15:38','23:49','16-24'],
 ['2026-12-20','2026-12-21','晚','23:35','07:48','24-08'],
 ['2026-12-31','2027-01-01','晚','23:35','07:48','24-08'],
 ['2027-02-28','2027-03-01','晚','23:35','07:48','24-08']
]){
 const p=make(d,shift,at(d,begin),at(next,end));
 for(const [type,prefix] of [['休息日加班','休'],['國定假日加班','國'],['例假加班','例'],['休假代班加班','代']])assert.equal(choice(p,type),prefix+code,shift+' '+type+' '+d);
}
const p=make('2026-12-20','晚',at('2026-12-20','23:35'),at('2026-12-21','07:48'));
assert.equal(choice(p,'國定假日加班',rules,p.date,'OTHER'),null);
assert.equal(choice(p,'國定假日加班',rules,'2026-12-21'),null);
assert.equal(choice({...p,attendance:{...p.attendance,end:at('2026-12-21','07:44')}},'國定假日加班'),null);
assert.equal(choice({...p,attendance:{start:p.attendance.start}},'休息日加班'),null);
assert.equal(choice({...p,savedReport:true},'休息日加班'),null);
assert.equal(choice({...p,manualSelection:true},'休息日加班'),null);
assert.equal(choice({...p,manualPlan:true},'休息日加班'),null);
assert.equal(choice({...p,leaveHandoffId:'L1'},'休息日加班'),null);
assert.equal(choice({...p,attendanceTypeAutoSelect:false},'休息日加班'),null);
assert.equal(choice(p,'休息日加班',rules.filter(r=>r[1]!=='休24-08')),null);
assert.equal(choice(p,'休息日加班',[...rules,rules.find(r=>r[1]==='休24-08')]),null,'ambiguous duplicate option');
assert.equal(choice(p,'颱風日加班'),null);
const extension=make('2026-12-20','早',at('2026-12-20','07:35'),at('2026-12-20','19:48'));
assert.ok(choice(extension,'平日延時加班'),'valid regular extension uses enabled rule');
const source=read('assets/port79-overtime-report.js'),entry=read('assets/port79-attendance-overtime.js');
assert.match(entry,/attendanceTypeAutoSelect:!saved/);
const handler=source.slice(source.indexOf('   kind.onchange=()=>{'),source.indexOf('   select.onchange=',source.indexOf('   kind.onchange=()=>{')));
assert.match(handler,/autoSelectPeriodForCurrentType\(\)/);
const state={refresh:0,auto:0,hint:0},kind={},select={value:'old'},prefill={attendanceTypeAutoSelect:true,preferredType:'old'},status={};
const run=Function('kind','select','prefill','editingOriginal','manualSelection','refresh','autoSelectPeriodForCurrentType','refreshOfficialRosterHint','el','let manuallySelectedType=false,manuallySelectedPeriod=true;'+handler+'kind.onchange();');
run(kind,select,prefill,false,false,()=>state.refresh++,()=>state.auto++,()=>state.hint++,{querySelector:()=>status});
assert.deepEqual(state,{refresh:1,auto:1,hint:1});
assert.equal(select.value,'');assert.equal(prefill.preferredType,'');
run(kind,select,{attendanceTypeAutoSelect:true,savedReport:true},false,false,()=>{},()=>{throw Error('saved report must not auto switch')},()=>{},{querySelector:()=>status});
assert.match(status.textContent,/自行選擇/);
console.log('PASS attendance type switch: actual early/middle/night, cross-year/month, partial/missing punch, archived/duplicate rule, original/manual protection and onchange wiring');
