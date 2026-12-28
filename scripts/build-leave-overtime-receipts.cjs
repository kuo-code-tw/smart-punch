'use strict';
// Reuse precisely the same read-only historical attribution and punch pairing
// as the leave detail, instead of maintaining a weaker server-side guess.
const fs=require('node:fs');
const html=fs.readFileSync('leave/index.html','utf8');
const segment=(start,end)=>{const a=html.indexOf(start),b=html.indexOf(end,a);if(a<0||b<a)throw Error('Missing proof source '+start);return html.slice(a,b);};
const engine='function p79LeaveReceiptProofEngineV1_(){\nconst window={};\n'+
 fs.readFileSync('attendance/v6-engine.js','utf8').replace(/if\(typeof window!==\x27undefined\x27&&window\.P79AttendanceV6\)\{window\.P79AttendanceV6\.install\(\);\}/,'')+'\n'+
 fs.readFileSync('assets/port79-overtime-report.js','utf8')+'\n'+
 segment('function normalizeLeaveFilterDate(', '\n')+'\n'+
 segment('function p79LeaveCoverage(', '// The monthly roster endpoint is revision-cached')+'\n'+
 'return {coverage:p79LeaveCoverage,dates:p79LeaveReportDates,resolve:p79ResolveLeaveOvertime,prove:(id,e,r,contexts)=>p79ProveLegacyIndependentLeaveOvertime(id,e,r,contexts)||p79ProveGeneralLeaveOvertime(id,e,r,contexts)||p79ProveUnlinkedLeaveOvertime(id,e,r,contexts)||p79ProveActualOutsideCover(id,e,r,contexts)||r};\n}\n';
fs.writeFileSync('backend/leave-overtime-receipts-v1.gs',fs.readFileSync('backend/leave-overtime-receipts-core.gs','utf8')+'\n'+engine);
