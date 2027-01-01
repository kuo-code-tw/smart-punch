'use strict';
const fs=require('node:fs'),path=require('node:path');
function apply(source,helper=fs.readFileSync(path.join(__dirname,'../backend/attendance-edit-verify-v204.gs'),'utf8')){
 if(source.includes('function p79ReadAttendanceEditVerifyV204_('))throw Error('already installed; inspect deployed source');
 const replaceOne=(text,old,next)=>{if(text.split(old).length!==2)throw Error('V203 source anchor mismatch: '+old.slice(0,100));return text.replace(old,next);};
 for(const name of ['p79ReadAttendanceMainDirect_','getAttendanceMonthlySheet_','p79EnrichAttendanceIdentities_','extractRecordFromLegacyRow_','p79SecureLegacyRead_'])if(!source.includes('function '+name+'('))throw Error('Missing current GAS prerequisite '+name);
 const routeAnchor="      const deletedIds = punchSelf ? p79PunchDeletedIdsFast_(ss) : getDeletedRecordIds_(ss);\n      const direct = p79ReadAttendanceMainDirect_(ss, month, selfSession, deletedIds);";
 source=replaceOne(source,routeAnchor,
  "      const deletedIds = punchSelf ? p79PunchDeletedIdsFast_(ss) : getDeletedRecordIds_(ss);\n"+
  "      if(String(params.editVerify||'')==='1'&&!punchSelf)return jsonOutput(p79ReadAttendanceEditVerifyV204_(ss,month,params.ids,deletedIds));\n"+
  "      const direct = p79ReadAttendanceMainDirect_(ss, month, selfSession, deletedIds);");
 const scopeAnchor="    if(data.ok===false)return jsonOutput(data);\n    ['records','employees','schedules','leaveRecords','sampleDirect','missingNameSamples'].forEach";
 source=replaceOne(source,scopeAnchor,
  "    if(data.ok===false)return jsonOutput(data);\n"+
  "    if(action==='getAttendanceMainDirect'&&String(p.editVerify||'')==='1'&&Array.isArray(data.records)&&data.records.some(row=>!allowed(row)))return jsonOutput({ok:false,retryable:false,error:'正式考勤核對未完成，請確認資料範圍，草稿保留'});\n"+
  "    ['records','employees','schedules','leaveRecords','sampleDirect','missingNameSamples'].forEach");
 return source+'\n'+helper+'\n';
}
module.exports={apply};
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output||input===output)throw Error('Provide separate current GAS input and patched output');fs.writeFileSync(output,apply(fs.readFileSync(input,'utf8')));}
