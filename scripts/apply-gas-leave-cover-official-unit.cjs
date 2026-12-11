'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const [input,output]=process.argv.slice(2);
if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('Usage: node scripts/apply-gas-leave-cover-official-unit.cjs LIVE_Code.gs PATCHED_Code.gs');
let source=fs.readFileSync(input,'utf8');
if(source.includes('function p79LeaveCoverSameUnit_('))throw Error('Official unit helper already present; review the live source first');
const fragment=fs.readFileSync(path.join(__dirname,'../backend/leave-cover-fast-save.gs'),'utf8');
const helper=fragment.slice(fragment.indexOf('function p79LeaveCoverOrgValue_('));
const oldGuard="  const department=normalizeText_(target.dept);\n  if(!department||assigned.some(function(x){return normalizeText_(x.dept)!==department;}))throw new Error('只能安排與請假人員相同部門的人員代班');";
const newGuard="  if(!p79LeaveCoverUnit_(target)||assigned.some(function(x){return !p79LeaveCoverSameUnit_(x,target);}))throw new Error('只能安排與請假人員相同正式單位的人員代班');";
for(const name of ['p79SaveLeaveCoverAssignment_','p79SaveDailyLeaveCoverAssignments_']){
 const marker='function '+name+'(',start=source.indexOf(marker);
 if(start<0||source.indexOf(marker,start+marker.length)>=0)throw Error('Missing or duplicate production function: '+name);
 let end=source.indexOf('\nfunction ',start+marker.length);if(end<0)end=source.length;
 const body=source.slice(start,end);
 if(body.split(oldGuard).length!==2)throw Error('Production '+name+' differs from audited guard; inspect and adapt this function only. Nothing written.');
 source=source.slice(0,start)+body.replace(oldGuard,newGuard)+source.slice(end);
}
source+='\n'+helper;
new vm.Script(source,{filename:'PATCHED_Code.gs'});
fs.writeFileSync(output,source);
