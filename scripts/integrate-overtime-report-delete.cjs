'use strict';

// Transform an exported GAS main source file. Keep the input outside the public repo.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const [input, output] = process.argv.slice(2);
if (!input || !output || path.resolve(input) === path.resolve(output)) {
  throw Error('Provide the exported Apps Script main file and a separate output file');
}
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, 'backend', file), 'utf8');
let source = fs.readFileSync(input, 'utf8');
const signature = 'function p79DeleteOvertimeAssignment_(ss,data){';
const nextFunction = source.indexOf('\nfunction ', source.indexOf(signature) + signature.length);
const start = source.indexOf(signature);
if (start < 0 || nextFunction < 0 || source.indexOf(signature,start+1) >= 0 ||
    !source.slice(start,nextFunction).includes('p79OvertimeDeletionPlan_')) {
  throw Error('Unexpected production deletion route');
}
const end = source.lastIndexOf('\n}', nextFunction);
if (end < start) throw Error('Unexpected production deletion route terminator');
source = source.slice(0,start) + read('overtime-revocation-delete-route.gs').trimEnd() +
  source.slice(end+2);

const sync = source.indexOf('function syncSchedules_(ss,data,leaveDeletePermit){');
const history = ' var plan=p79OtHistoryPlan_(before,normalized,month,P79_OT_HISTORY_ACTOR_);';
const syncInsertion = source.indexOf(history,sync);
if (sync < 0 || syncInsertion < 0 || syncInsertion > source.indexOf('\nfunction ',sync+1)) {
  throw Error('Unexpected production schedule sync wrapper');
}
source = source.slice(0,syncInsertion) +
  ' if(!P79_OT_HISTORY_ROLLBACK_)p79AssertNoDeletedReportsInSchedule_(before,normalized);\n' +
  source.slice(syncInsertion);
if (source.includes('function p79DeleteReportById_(')) throw Error('Duplicate exact deletion helper');
source += '\n' + read('overtime-report-delete-plan.gs');
new vm.Script(source,{filename:path.basename(input)});
fs.writeFileSync(output,source,{flag:'wx',mode:0o600});
