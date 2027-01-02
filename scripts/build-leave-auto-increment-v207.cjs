'use strict';
// Build an isolated candidate engine from current source; do not replace V178.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
function buildEngine(){
 const receipt=read('backend/leave-overtime-receipts-v1.gs');
 const start=receipt.indexOf('function normalizeLeaveFilterDate(v)');
 if(start<0)throw Error('receipt proof tail missing');
 const tail=receipt.slice(start);
 const marker='return {coverage:p79LeaveCoverage,dates:p79LeaveReportDates,resolve:p79ResolveLeaveOvertime,prove:';
 if(tail.split(marker).length!==2)throw Error('receipt proof return mismatch');
 return 'function p79AutoLeaveProofEngineV207_(){\nconst window={};\n'+
  read('attendance/v6-engine.js').replace(/if\(typeof window!==\x27undefined\x27&&window\.P79AttendanceV6\)\{window\.P79AttendanceV6\.install\(\);\}/,'')+'\n'+
  read('assets/port79-overtime-report.js')+'\n'+
  tail.replace(marker,'return {api:window.P79Overtime,buildRows:window.P79AttendanceV6.buildShifts,coverage:p79LeaveCoverage,dates:p79LeaveReportDates,resolve:p79ResolveLeaveOvertime,prove:');
}
if(require.main===module){
 const [destination]=process.argv.slice(2);
 if(!destination)throw Error('usage: node scripts/build-leave-auto-increment-v207.cjs <isolated-output.gs>');
 fs.writeFileSync(destination,buildEngine());
}
module.exports={buildEngine};
