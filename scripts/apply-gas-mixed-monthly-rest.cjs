'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {Script} = require('node:vm');

const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Usage: node scripts/apply-gas-mixed-monthly-rest.cjs V146.gs Code.gs');
let code = fs.readFileSync(input, 'utf8');

function replace(original, replacement) {
    const index = code.indexOf(original);
    if (index < 0 || code.indexOf(original, index + original.length) >= 0) {
        throw Error('Unexpected GAS source at ' + original.split('\n')[0]);
    }
    code = code.slice(0, index) + replacement + code.slice(index + original.length);
}

const mixedEntry = '// The two segments share the same authoritative roster cell and write receipt.';
const start = code.indexOf(mixedEntry);
if (start < 0 || !code.slice(start).includes("/每月未休假|跨月補報/") ||
    !code.trimEnd().endsWith('reports,day,directOvertimeSaved:true};\n}')) {
    throw Error('Expected the original version 146 mixed report module at the end of the source');
}
code = code.slice(0, start) + fs.readFileSync(path.join(__dirname, '../backend/overtime-mixed-rest-extension.gs'), 'utf8');
replace('mixedRestExtensionV1:true}', 'mixedRestExtensionV1:true,mixedMonthlyRestQuotaV1:true,mixedLeaveCoverWindowV1:true,mixedLeaveCoverReconciliationV1:true}');
replace('        overtimeReportCacheMetaVersion: 1,',
    '        overtimeReportCacheMetaVersion: 1,\n        mixedMonthlyRestQuotaV1: true,\n        mixedLeaveCoverWindowV1: true,\n        mixedLeaveCoverReconciliationV1: true,');
replace("'mixedOvertimeExtensionId'];", "'mixedOvertimeExtensionId','mixedMonthlyRestQuota','mixedLeaveCoverWork'];");
replace(' const coverRows=request.leaveHandoffId&&coverMonth!==month?readScheduleMonthOnly_(ss,coverMonth)||[]:[];',
    ' const coverRows=request.leaveHandoffId&&coverMonth!==month?readScheduleMonthOnly_(ss,coverMonth)||[]:[];\n'+
    ' if(!retry&&!planned){\n'+
    '  const attributedMonths=new Set([-2,-1,1,2].map(offset=>new Date(Date.parse(date+"T00:00:00Z")+offset*86400000).toISOString().slice(0,7)));\n'+
    '  attributedMonths.delete(month);\n'+
    '  p79AssertNoAttributedCoverOverlap_(rows.concat(...[...attributedMonths].map(key=>readScheduleMonthOnly_(ss,key)||[])),empId,date,rule);\n'+
    ' }');
new Script(code, {filename:output});
fs.writeFileSync(output, code, {flag:'wx',mode:0o600});
