'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {Script} = require('node:vm');

const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Usage: node scripts/apply-gas-mixed-overtime.cjs LIVE.gs PATCHED.gs');
let code = fs.readFileSync(input,'utf8');
if (code.includes('function p79SaveMixedOvertime_(')) throw Error('Mixed overtime already present');
const replace = (from,to) => {
    const index = code.indexOf(from);
    if (index < 0 || code.indexOf(from,index+from.length) !== -1) throw Error('Unexpected GAS source at '+from.split('\n')[0]);
    code = code.slice(0,index)+to+code.slice(index+from.length);
};
replace(
    " const specialPair=p79V145SplitPair_(ss,date,rule,rules);",
    " const mixed=data.mixedRestExtension===true;\n const specialPair=p79V145SplitPair_(ss,date,rule,rules);\n"+
    " if(mixed&&(data.planned!==false||data.leaveHandoffId||data.forEmpId||data.overtimeDate!==date||data.workDate!==date||specialPair))throw Error('混合加班須核對正式休息日完整出勤');\n"+
    " if(!mixed&&meta?.overtimeReport?.mixedOvertimeExtensionId)throw Error('混合加班須一併更正兩段，請保留原申報');"
);
replace(
    " retry=!!(meta&&meta.overtimeReport&&meta.overtimeReport.id===data.id&&p79DirectReportSameRequest_(meta,data,rule));",
    " retry=!mixed&&!!(meta&&meta.overtimeReport&&meta.overtimeReport.id===data.id&&p79DirectReportSameRequest_(meta,data,rule));"
);
replace(
    " const request={...data,empId:empId,date:date,month:month,planned:planned,electionCreditV140:electionCredit,specialPairV145:specialPair};",
    " if(mixed)return p79SaveMixedOvertime_(ss,session,rows,{...data,empId,date,month,rules},attendance,covers,leaves);\n"+
    " const request={...data,empId:empId,date:date,month:month,planned:planned,electionCreditV140:electionCredit,specialPairV145:specialPair};"
);
replace(
    "'overtimeEnd','position','note','leaveId','leaveHandoffId','forEmpId','coverDate','workDate','overtimeDate','adjustedCoverReview','adjustedIndependentFrom'];",
    "'overtimeEnd','position','note','leaveId','leaveHandoffId','forEmpId','coverDate','workDate','overtimeDate','adjustedCoverReview','adjustedIndependentFrom','mixedOvertimeExtensionId'];"
);
replace(
    'manualOvertimeCoverageV1:true,authoritativeOvertimePunchesV1:true}',
    'manualOvertimeCoverageV1:true,authoritativeOvertimePunchesV1:true,mixedRestExtensionV1:true}'
);
replace('        overtimeReportCacheMetaVersion: 1,',
    '        overtimeReportCacheMetaVersion: 1,\n        mixedRestExtensionV1: true,');
replace('cached.overtimeLinkedDelete = true;', 'cached.overtimeLinkedDelete = true;\n    cached.mixedRestExtensionV1 = true;');
replace('overtimeLinkedDelete:true,', 'overtimeLinkedDelete:true,\n      mixedRestExtensionV1:true,');
replace('    kept.overtimeExcluded=true;kept.overtimeDeletedAt=new Date().toISOString();\n',
    '    if(meta.overtimeReport?.mixedOvertimeExtensionId)delete kept.overtimeReports;\n    kept.overtimeExcluded=true;kept.overtimeDeletedAt=new Date().toISOString();\n');
code += '\n'+fs.readFileSync(path.join(__dirname,'../backend/overtime-mixed-rest-extension.gs'),'utf8');
new Script(code,{filename:output});
fs.writeFileSync(output,code,{flag:'wx',mode:0o600});
