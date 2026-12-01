'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
function fn(name){const a=html.indexOf('    async function '+name+'('),b=html.indexOf('\n    }',a);assert(a>=0&&b>a);return html.slice(a,b+6)}
async function run(){
 let count=0,dirty=true,alerts=[],timerA=1,timerB=2,cleared=[],nextOk=true;
 const state=new Function('ctx','with(ctx){'+fn('saveAllPersonnelChanges')+';return saveAllPersonnelChanges}')( {
 get p79ManualScheduleSaveBusy(){return false},set p79ManualScheduleSaveBusy(v){},
 requireScheduleEditLock:()=>true,currentScheduleMonthKey:()=> '2027-01',currentPort79SsoToken:()=> 'T',p79SetScheduleSaving(){},flushScheduleLocalPersist(){},get scheduleSaveTimer(){return timerA},set scheduleSaveTimer(v){timerA=v},get personnelSaveTimer(){return timerB},set personnelSaveTimer(v){timerB=v},clearTimeout(v){cleared.push(v)},port79ScheduleWriteInFlight:null,get port79ScheduleDirty(){return dirty},p79ScheduleCloudRows:[{}],lastScheduleCloudError:'server error',runScheduleCloudWrite:async f=>f(),saveScheduleEmployeesToCloud:async(a,b)=>{count++;assert.equal(b,'manual');if(nextOk)dirty=false;return nextOk},alert:x=>alerts.push(x),buildRoleTabsAndRender(){},applyScheduleAccessUi(){}
 });
 assert.equal(await state(),true);assert.equal(count,1);assert.deepEqual(cleared,[1,2]);assert.equal(await state(),true);assert.equal(count,1);
 dirty=true;nextOk=false;assert.equal(await state(),false);assert.equal(dirty,true);assert(alerts.at(-1).includes('server error'));
 const wrapper=fn('saveScheduleEmployeesToCloud');assert(!wrapper.includes("action: 'saveScheduleGroups'"));assert(wrapper.includes('saveScheduleMonthToCloud(false,saveIntent)'));
 const a=html.indexOf('    function p79ApplyNewMonthPersonnel('),b=html.indexOf('\n    }',a);
 const old={month:'2026-12',rows:[{empId:'E',month:'2026-12',group:'組長',schedule:{'2026-12-01':'早',__personnel:{role:'AQC',group:'組長',groupExplicit:true,lockType:'FIXED_LOCKED',groupOptions:['A組']}}}]};
 const before=JSON.stringify(old),overrides={},options={};
 const ctx={p79ScheduleCloudRows:[],currentScheduleMonthKey:()=> '2027-01',currentPort79SsoToken:()=> 'T',employees:[{id:'E'}],schedulePersonnelOverrides:overrides,scheduleRoleGroupOptions:options,p79ScheduleInheritedCatalog:null,p79ScheduleCustomRoles:()=>['組長'],p79SharedScheduleGroups:()=>['組長'],applySchedulePersonnelOverrides(){}};
 const inherit=new Function('ctx','with(ctx){'+html.slice(a,b+6)+';return p79ApplyNewMonthPersonnel}')(ctx);
 inherit('2027-01','T',old);assert.equal(overrides['2027-01'].E.group,'組長');assert.equal(overrides['2027-01'].E.lockType,'FIXED_LOCKED');assert.deepEqual(ctx.p79ScheduleInheritedCatalog.groups,['組長']);assert.equal(JSON.stringify(old),before);
 ctx.p79ScheduleCloudRows=[{}];inherit('2027-01','T',{...old,rows:[]});assert.equal(overrides['2027-01'].E.group,'組長');
 console.log('PASS serial personnel save, no duplicate save, error preservation, new-month inheritance and immutable source');
}
run().catch(e=>{console.error(e);process.exitCode=1});
