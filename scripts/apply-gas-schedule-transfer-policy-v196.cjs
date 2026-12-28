'use strict';const fs=require('fs'),path=require('path');
const route="  if(action==='scheduleGetTransferPolicy'){try{return jsonOutput(p79ScheduleTransferPolicyV196_(params));}catch(error){return jsonOutput({ok:false,error:String(error.message||error),code:error.code||'',retryable:error.retryable===true});}}\n";
function apply(source){
 if(source.includes('function p79ScheduleTransferPolicyV196_(')||source.includes("action==='scheduleGetTransferPolicy'"))throw Error('Schedule transfer policy already installed');
 const anchor="  if(action==='hrGetOrgOptions')";
 if(source.split(anchor).length!==2)throw Error('Unexpected production HR route anchor');
 return source.replace(anchor,route+anchor)+'\n'+fs.readFileSync(path.join(__dirname,'../backend/schedule-transfer-policy-v196.gs'),'utf8');
}
module.exports={apply,route};if(require.main===module){const[input,output]=process.argv.slice(2);fs.writeFileSync(output,apply(fs.readFileSync(input,'utf8')));}
