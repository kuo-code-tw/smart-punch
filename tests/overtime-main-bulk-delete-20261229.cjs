'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const html=fs.readFileSync('work-hours/index.html','utf8');
const a=html.indexOf('        // Selection is scoped to the authenticated, filtered formal ledger.'),b=html.indexOf('        function p79WorkOvertimeRoster(',a);
assert(a>=0&&b>a);
const date='2026-12-27',date2='2026-11-30';
const clone=value=>JSON.parse(JSON.stringify(value));
const report=(id,day,planned=false)=>({id,category:'國',code:'國24-08',workDate:day,overtimeDate:day,planned,declaredHours:8});
const init=()=>({ok:true,revision:'V1',overtimeLinkedDelete:true,schedules:[{empId:'E1',schedule:{__meta:{[date]:{overtimeReport:report('R1',date),overtimeReports:[report('R2',date),report('P',date,true)]},[date2]:{overtimeReport:report('R3',date2)}}}},{empId:'E2',schedule:{__meta:{[date]:{overtimeReport:report('R4',date)}}}}]});
let payload=init(),permission=true,scope='2026-12',states=new Map();
for(const month of ['2026-12','2026-11'])states.set(month,{canDelete:true,rows:payload.schedules});
const row=(id,empId='E1',d=date)=>({empId,rosterDate:d,dateKey:d,name:empId,reportVerified:true,overtimeReport:{id}});
const controls=new Map(),node=()=>({hidden:false,checked:false,disabled:false,textContent:''});
const c={console,document:{getElementById:id=>{if(!controls.has(id))controls.set(id,node());const n=controls.get(id);if(id==='overtimeMonthFilter')n.value=scope;return n;},querySelectorAll:()=>[]},p79WorkOvertimeDisplayedRows:[],p79CanDeleteOvertime:()=>permission,p79WorkOvertimeIsUnconfirmedPlan:r=>r.planned===true||r.overtimeReport?.planned===true,p79WorkOvertimeMonthVerified:()=>true,p79WorkOvertimeMonths:states,normalizeScheduleDateKey:x=>x,currentPort79SsoToken:()=> 'T',getActiveGasUrl:()=> 'https://fixture.invalid',p79PlannedBulkBusy:false,p79WorkOvertimeOfficialReport:(r,m)=>!!r?.id&&!m?.overtimeExcluded&&!m?.overtimeRevocations?.some(x=>x.confirmed&&x.reportId===r.id),escapeHtml:String};vm.createContext(c);
vm.runInContext(html.slice(a,b)+'\nthis.api={p79MainDeleteCandidates,p79MainDeleteSync,p79MainDeleteSelectAll,p79MainDeleteSelectRow,p79MainDeleteRun,p79MainDeleteFingerprint,get selected(){return [...p79MainDeleteSelected.values()]}};',c);
const api=c.api,combined={...row('R1'),collapsedOvertimeReports:[report('R1',date),report('R2',date),report('P',date,true)]};
const all=[combined,row('R4','E2'),row('R1'),{...row('P'),planned:true},row('nope')];
api.p79MainDeleteSync(all);api.p79MainDeleteSelectAll(true);assert.equal(api.selected.length,3,'dedup and no plan');
c.p79WorkOvertimeDisplayedRows=[combined];api.p79MainDeleteSelectRow(0,false);assert.equal(api.selected.length,1);
api.p79MainDeleteSync(all);assert.equal(api.selected.length,1,'pagination retains exact identity');
scope='2026-11';api.p79MainDeleteSync(all);assert.equal(api.selected.length,0,'filter changes clear selection');
scope='2026-12';api.p79MainDeleteSync(all);api.p79MainDeleteSelectAll(true);
const items=api.selected;assert.equal(items.length,3);
permission=false;assert.equal(api.p79MainDeleteCandidates(combined).length,0);permission=true;
async function scenario(mode){
 let cloud=init(),writes=[],reads=0,release=0,acquire=0,renew=0,rev=1;
 const lookup=item=>cloud.schedules.find(r=>r.empId===item.empId).schedule.__meta[item.date];
 const run=await api.p79MainDeleteRun(items,{
  acquire:async()=>{acquire++;if(mode==='locked')throw Error('locked');},
  renew:mode==='lost-recovered'?async()=>{renew++;}:undefined,release:async()=>{release++;},guard:()=>true,progress(){},
  read:async()=>{reads++;if(mode==='readback-timeout'&&reads===2)throw Error('read timeout');return clone(cloud);},
  remove:async(item,revision)=>{
   assert.equal(revision,cloud.revision);writes.push(item.reportId);
   if(mode==='timeout')throw Error('network timeout');
   const m=lookup(item),all=[m.overtimeReport,...(m.overtimeReports||[])].filter(r=>r&&r.id!==item.reportId);
   m.overtimeReport=all.shift();m.overtimeReports=all;m.overtimeRevocations=[...(m.overtimeRevocations||[]),{confirmed:true,reportId:item.reportId,empId:item.empId,date:item.date}];cloud.revision='V'+(++rev);
   if(mode==='lost-response'||mode==='lost-recovered'&&writes.length===1)throw Error('network timeout after write');
  }
 });
 assert.equal(acquire,1);
 assert.equal(release,mode==='locked'?0:1);
 if(mode==='success'||mode==='lost-recovered'){assert.equal(renew,mode==='lost-recovered'?1:0);assert.equal(run.results.filter(r=>r.ok).length,3);assert.equal(reads,4);assert.deepEqual(writes,['R1','R2','R4']);assert(lookup(items[0]).overtimeReport.id==='P');assert.equal(cloud.schedules[0].schedule.__meta[date2].overtimeReport.id,'R3');}
 else if(mode==='locked'){assert.equal(writes.length,0);assert.equal(run.results.filter(r=>r.ok).length,0);}
 else{assert.equal(writes.length,1,'unknown write is not repeated or followed by another mutation');assert.equal(run.results.filter(r=>r.ok).length,mode==='lost-response'?1:0);if(mode==='readback-timeout')assert.equal(run.latestByMonth.size,0);}
}
(async()=>{for(const m of ['success','locked','timeout','lost-response','lost-recovered','readback-timeout'])await scenario(m);assert(html.includes('p79MainDeleteCheckbox(row,rowIndex)'));assert(html.includes('p79QueueConfirmedRosterRecheck(month)'));assert(html.includes("if(changes.length)try{localStorage.setItem('p79_schedule_overtime_changed_v1'"));console.log('PASS multi-select all pages, exact formal IDs, preserved plans/unselected, CAS read-back, lock, partial failure and unknown POST safety');})().catch(e=>{console.error(e);process.exitCode=1;});
