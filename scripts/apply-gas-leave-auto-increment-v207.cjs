'use strict';
// Candidate integration only. This script generates a separate source file;
// it does not upload, deploy, enable the worker or mutate formal records.
const fs=require('node:fs'),path=require('node:path');
const {buildEngine}=require('./build-leave-auto-increment-v207.cjs');
function apply(source,engine=buildEngine(),helper=fs.readFileSync(path.join(__dirname,'../backend/leave-auto-increment-v207.gs'),'utf8')){
 if(source.includes('function p79AutoLeaveRunV207_('))throw Error('already installed');
 for(const name of ['p79CrossMonthMoveV205_','p79ReadAttendanceEditVerifyV204_','p79LeaveReceiptProofEngineV1_','p79SaveDirectOvertimeReport_','p79OfficialOvertimePunchesV1_','p79ReadLeaveReceiptsV1_']){
  if(!source.includes('function '+name+'('))throw Error('V206 baseline missing '+name);
 }
 const replaceIn=(name,anchor,replacement,count=1)=>{
  const start=source.indexOf('function '+name+'('),end=source.indexOf('\nfunction ',start+10);
  if(start<0)throw Error('missing '+name);
  const until=end<0?source.length:end,body=source.slice(start,until);
  if(body.split(anchor).length!==count+1)throw Error('anchor mismatch '+name);
  source=source.slice(0,start)+body.split(anchor).join(replacement)+source.slice(until);
 };
 replaceIn('publishAttendanceUpsertDelta_', '  const removed = (removedIds || []).map(normalizeId_).filter(Boolean);',
  "  try{p79AutoLeaveEnqueueV207_(record,reason);}catch(e){Logger.log('AUTO_LEAVE_QUEUE_V207 '+String(e.message||e));}\n  const removed = (removedIds || []).map(normalizeId_).filter(Boolean);");
 // V205 publishes a reset, not an upsert; enqueue only after committed
 // destination, history readback, and source removal. Both retry branches.
 replaceIn('p79CrossMonthMoveV205_', "const seq=publishAttendanceDelta_({kind:'reset',reason:'attendance-cross-month-v205'},true);",
  "try{p79AutoLeaveEnqueueV207_(destination.record,'attendance-cross-month-v205');}catch(e){Logger.log('AUTO_LEAVE_QUEUE_V207 '+String(e.message||e));}\n      const seq=publishAttendanceDelta_({kind:'reset',reason:'attendance-cross-month-v205'},true);",2);
 // Same minute trigger, no additional polling when disabled. The existing
 // punch retry lane completes first. Fresh properties include newly saved OUTs.
 replaceIn('port79RetryPendingEmployeePunches', "  Logger.log('PORT79_PENDING_PUNCH_RECOVERY '+JSON.stringify(result));",
  "  try{result.autoLeave=p79AutoLeaveRunV207_();}catch(e){Logger.log('AUTO_LEAVE_WORKER_V207 '+String(e.message||e));}\n  Logger.log('PORT79_PENDING_PUNCH_RECOVERY '+JSON.stringify(result));");
 return source+'\n'+engine+'\n'+helper+'\n';
}
module.exports={apply};
if(require.main===module){
 const [input,output]=process.argv.slice(2);if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('separate V206 input and output required');
 fs.writeFileSync(output,apply(fs.readFileSync(input,'utf8')));
}
