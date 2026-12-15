'use strict';
// Compose the two reviewed patches against the exported GAS source.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function loadOperations(name){
 const script=fs.readFileSync(path.join(__dirname,name),'utf8');
 const start=script.indexOf('const ops=['),end=script.indexOf('\n];',start);
 if(start<0||end<0)throw Error('Cannot locate patch operations: '+name);
 return JSON.parse(script.slice(start+'const ops='.length,end+2));
}
function patch(source){
 const cover=loadOperations('apply-gas-actual-punch-cover.cjs');
 const formal=loadOperations('apply-gas-formal-actual-punch-edit.cjs');
 const oldCapability=cover.pop();
 if(oldCapability[0]!=='manualAdjustedPeriodV1:true},report:')throw Error('Unexpected legacy capability anchor');
 if(!source.includes('leaveCoverIntegrityV1:true'))throw Error('Expected the version 170 leave-link guard');
 if(source.includes('function p79DirectActualPunchCoverV1_')||source.includes('function p79DirectOriginalFormalReviewV1_'))
  throw Error('Expected an unpatched version 170 source');
 // The deployed snapshot omits the GitHub comments before the same-day branch.
 const [sameDayBefore,sameDayAfter]=formal.at(-1);
 const sameDayBranch=" if(request.coverPeriodMode==='same-day'){";
 if(!source.includes(sameDayBefore)){
  const plannedReturn="  return {overtimeDate:String(review.old.overtimeReport.overtimeDate||date)};\n }\n";
  const comments=sameDayBefore.slice(0,-sameDayBranch.length);
  if(!sameDayBefore.endsWith(sameDayBranch)||!sameDayAfter.endsWith(sameDayBefore))
   throw Error('Unexpected same-day patch operation');
  formal[formal.length-1]=[plannedReturn+sameDayBranch,plannedReturn+sameDayAfter.replace(comments,'')];
 }
 for(const [before,after] of [...cover,...formal]){
  if(source.split(before).length!==2)throw Error('GAS source differs: '+before.slice(0,110));
  source=source.replace(before,()=>after);
 }
 const context=/action:'getOvertimeReportContext',[^{\n]*?capabilities:\{([^{}\n]+)\},report:/g;
 const matches=[...source.matchAll(context)];
 if(matches.length!==1||!matches[0][1].includes('manualAdjustedPeriodV1:true')||
    /actualPunch(?:Cover|FormalEdit)V1\s*:/.test(matches[0][1]))throw Error('Unexpected formal context capabilities');
 for(const name of ['p79DirectActualPunchCoverV1_','p79DirectOriginalFormalReviewV1_']){
  if(source.split('function '+name+'(').length!==2)throw Error('Missing or duplicate implementation: '+name);
 }
 source=source.replace(context,(whole,flags)=>whole.replace(flags,flags+',actualPunchCoverV1:true,actualPunchFormalEditV1:true'));
 new vm.Script(source);
 return source;
}
if(require.main===module){
 const [input,output]=process.argv.slice(2);
 if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('Specify separate backed-up input and output files');
 const result=patch(fs.readFileSync(input,'utf8'));
 fs.writeFileSync(output,result,{flag:'wx',mode:0o600});
}
module.exports={patch};
