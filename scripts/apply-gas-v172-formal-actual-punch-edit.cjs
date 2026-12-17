'use strict';
// V171 -> V172 only. Apply to an immutable copy of the deployed Code.gs.
// No production IDs or credentials are needed. All anchors must be unique.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
function readOps(name){
 const text=fs.readFileSync(path.join(__dirname,name),'utf8');
 const match=text.match(/const ops=(\[[\s\S]*?\n\]);/);
 if(!match)throw Error('Missing patch operations: '+name);
 return JSON.parse(match[1]);
}
function replaceUnique(source,before,after){
 if(source.split(before).length!==2)throw Error('V171 source differs; stop: '+before.slice(0,110));
 return source.replace(before,()=>after);
}
function patch(source){
 const first=readOps('apply-gas-actual-punch-cover.cjs');
 const second=readOps('apply-gas-formal-actual-punch-edit.cjs');
 if(first.length!==5||second.length!==11)throw Error('Patch contract changed');
 for(const [a,b] of first.slice(0,4))source=replaceUnique(source,a,b);
 for(const [a,b] of second.slice(0,10))source=replaceUnique(source,a,b);
 // V171 has the legacy same-day guard but not the comments used by older core.
 const anchor=" if(request.coverPeriodMode==='same-day'){\n  if(cover.mode!=='two'||date!==coverDate)";
 source=replaceUnique(source,anchor,second[10][1].split(' // New two-person')[0]+anchor);
 // Preserve the expanded V171 capability map. Advertise only after logic is installed.
 const matches=source.match(/action:'getOvertimeReportContext',[^{\n]*?capabilities:\{([^{}\n]+)\},report:/g);
 if(matches?.length!==1||matches[0].includes('actualPunchCoverV1:')||matches[0].includes('actualPunchFormalEditV1:')||
    !matches[0].includes('manualAdjustedPeriodV1:true')||!matches[0].includes('authoritativeOvertimePunchesV1:true')||
    !matches[0].includes('mixedLeaveCoverReconciliationV1:true'))throw Error('V171 capability contract changed');
 source=replaceUnique(source,matches[0],matches[0].replace('},report:',',actualPunchCoverV1:true,actualPunchFormalEditV1:true},report:'));
 source=replaceUnique(source,"'adjustedRosterShift','manualAdjustedPeriod','mixedOvertimeExtensionId'",
   "'adjustedRosterShift','manualAdjustedPeriod','actualPunchFormalEditV1','mixedOvertimeExtensionId'");
 source=replaceUnique(source,"const mixed=data.mixedRestExtension===true;\n const specialPair=p79V145SplitPair_(ss,date,rule,rules,group);",
   "const mixed=data.mixedRestExtension===true;\n const specialPair=p79V145SplitPair_(ss,date,rule,rules,group);\n if(data.actualPunchFormalEditV1===true&&(mixed||specialPair||data.planned!==false||data.editPlannedOnly||data.manualReviewCoverage||data.manualAdjustedPeriod||data.adjustedIndependentReview))throw Error('正式依出勤修正不得混用其他申報流程');");
 source=replaceUnique(source,"String(saved.coverDate||'')!==String(data.coverDate||date)||\n     normalizeEmpId_",
   "String(saved.coverDate||'')!==String(data.coverDate||date)||\n     String(saved.attendanceInId||'')!==String(data.attendanceInId||'')||String(saved.attendanceOutId||'')!==String(data.attendanceOutId||'')||\n     normalizeEmpId_");
 if(source.includes('function p79V172TestActualPunchFormalEdit('))throw Error('V172 test already exists');
 source+=fs.readFileSync(path.join(root,'backend/v172-formal-actual-punch-isolated-test.gs'),'utf8');
 new vm.Script(source);
 return source;
}
if(require.main===module){
 const [input,output]=process.argv.slice(2);
 if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('Use separate original and patched files');
 fs.writeFileSync(output,patch(fs.readFileSync(input,'utf8')),{flag:'wx'});
 console.log('Patched V171 copy; run p79V172TestActualPunchFormalEdit in GAS before deploying.');
}
module.exports={patch};
