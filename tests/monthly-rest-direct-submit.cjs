const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../assets/port79-monthly-rest-overtime.js'),'utf8');
function handler(name){
 const start=src.indexOf(" q('#"+name+"').onclick=async(");
 const end=src.indexOf("  busy=true;stop=false;",start);
 assert(start>=0&&end>start,'handler preflight exists');
 return src.slice(start,end)+"return 'started';};";
}
async function run(name,overrides={}){
 const row={checked:true,saved:false,planned:false,date:'2026-12-26',empId:'TEST',category:'國'};
 const button={},notes=[];let confirmations=0;
 const ctx={q:()=>button,isReadOnlySource:()=>false,setStatus:x=>notes.push(x),busy:false,
  model:{plannedRows:[row]},autoPlan:true,el:{open:true},loadedMonth:'2026-12',visiblePlannedRows:()=>[row],
  selectedHoursWarning:()=>'',g:{alert:x=>notes.push(x)},confirm:()=>{confirmations++;return false;},
  visibleRows:()=>[{r:row}],autoHistoricalReady:()=>false,manualPeople:new Map(),
  workflowStage:()=>({canSubmit:true}),backfillContext:()=>({historical:false}),today:()=>'2026-12-26',id:x=>x,
  ...overrides};
 vm.runInNewContext(handler(name),ctx);
 const result=await button.onclick();
 return {result,confirmations,notes};
}
(async()=>{
 for(const name of ['mrSavePlans','mrSave']){
  const direct=await run(name);
  assert.equal(direct.result,'started');
  assert.equal(direct.confirmations,0);
  const invalid=await run(name,{selectedHoursWarning:()=>'invalid hours'});
  assert.equal(invalid.result,undefined);
  assert(invalid.notes.includes('invalid hours'));
  const readonly=await run(name,{isReadOnlySource:()=>true});
  assert.equal(readonly.result,undefined);
 }
 const historical=await run('mrSave',{backfillContext:()=>({historical:true})});
 assert.equal(historical.result,undefined);
 assert.equal(historical.confirmations,1);
 const exception=await run('mrSave',{visibleRows:()=>[{r:{checked:true,saved:false,planned:false,date:'2026-12-26',empId:'TEST',category:'例'}}]});
 assert.equal(exception.result,undefined);
 assert.equal(exception.confirmations,1);
 // The existing cloud write/readback, plan/formal distinction and hours checks remain.
 assert(src.includes('result.report?.planned!==true'));
 assert(src.includes('manualPlan:true,preventReplace:false'));
 assert(src.includes('實際工作未核對滿8小時'));
 console.log('PASS direct preplan/current-month filing with protected validation and exceptional confirmations');
})().catch(e=>{console.error(e);process.exitCode=1;});
