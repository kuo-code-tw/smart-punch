'use strict';
const fs=require('node:fs'),path=require('node:path');
function apply(source,helper=fs.readFileSync(path.join(__dirname,'../backend/leave-read-sort-v206.gs'),'utf8')){
  if(source.includes('function p79LeaveSnapshotRevisionsV206_('))throw Error('V206 already installed');
  const replaceIn=(name,old,next)=>{
    const start=source.indexOf('function '+name+'('),end=source.indexOf('\nfunction ',start+10);
    if(start<0)throw Error('missing function '+name);
    const until=end<0?source.length:end,body=source.slice(start,until);
    if(body.split(old).length!==2)throw Error('anchor mismatch '+name+': '+old.slice(0,120));
    source=source.slice(0,start)+body.replace(old,next)+source.slice(until);
  };
  replaceIn('getLeaveData_', '  const session = userRequireTokenCore_(ss, token);', '  const beforeAuthRevision=getEmployeeAuthRevision_();\n  const session = userRequireTokenCore_(ss, token);');
  replaceIn('getLeaveData_', "  const cacheKey = 'LEAVE_DATA_V3_' + leaveRevision + '_' + employeeRevision + '_' +", "  if(beforeAuthRevision!==employeeRevision)return p79LeaveReadBusyV206_();\n  const scheduleRevision=getScheduleSyncRevision_();\n  const cacheKey = 'LEAVE_DATA_V4_' + leaveRevision + '_' + employeeRevision + '_' + scheduleRevision + '_' +");
  replaceIn('getLeaveData_', '    cached.cached = true;', '    if(leaveRevision!==getLeaveSyncRevision_()||employeeRevision!==getEmployeeAuthRevision_()||scheduleRevision!==getScheduleSyncRevision_())return p79LeaveReadBusyV206_();\n    cached.cached = true;');
  replaceIn('getLeaveData_', "  if (!lock.tryLock(5000)) {\n    return jsonOutput({ ok:false, retryable:true, error:'雲端目前正在更新資料，請稍後自動重試' });\n  }\n\n  try {\n    const leaveSheet = getSheetFast_(ss, SHEET_LEAVE, LEAVE_HEADERS);\n    let employees =", "  if (!lock.tryLock(1200)) return p79LeaveReadBusyV206_();\n  let snapshot,leaveSheet,employees;\n  try {\n    if(leaveRevision!==getLeaveSyncRevision_()||employeeRevision!==getEmployeeAuthRevision_()||scheduleRevision!==getScheduleSyncRevision_())return p79LeaveReadBusyV206_();\n    snapshot=p79LeaveSnapshotRevisionsV206_();\n    leaveSheet = getSheetFast_(ss, SHEET_LEAVE, LEAVE_HEADERS);\n    employees =");
  replaceIn('getLeaveData_', '    let leaveRecords = [];', '  } finally { lock.releaseLock(); }\n\n  // Read the potentially slow leave and cover sheets without a global write lock.\n  // Only publish if no writer changed the revision during the snapshot.\n  {\n    let leaveRecords = [];');
  replaceIn('getLeaveData_', '    p79FastCachePutJson_(cacheKey, result, 120);\n    return jsonOutput(result);\n  } finally {\n    try { lock.releaseLock(); } catch (ignore) {}\n  }', '    if(!lock.tryLock(1200))return p79LeaveReadBusyV206_();\n    try {\n      if(snapshot!==p79LeaveSnapshotRevisionsV206_())return p79LeaveReadBusyV206_();\n      result.revision=getSyncRevision_();\n      result.serverTime=Date.now();\n    } finally { lock.releaseLock(); }\n    // Cache serialization/chunk writes never hold the global write lock.\n    p79FastCachePutJson_(cacheKey, result, 120);\n    return jsonOutput(result);\n  }');
  replaceIn('p79LinkedCancellationViewsV102_', 'var raw=p79LinkedRawCoversV102_(ss),active=p79ReadLeaveCoverAssignments_(ss),out=[];', 'var raw=p79LinkedRawCoversV102_(ss),out=[];');
  replaceIn('port79AttendanceSortTimeTrigger', '  const lock = LockService.getScriptLock();', '  const preflight=p79AttendanceSortPreflightV206_();\n  if(preflight)return preflight;\n  const lock = LockService.getScriptLock();');
  replaceIn('sortPort79AttendanceSheetByTime_', '  const helper=lastCol+1;', '  const interval=p79AttendanceSortIntervalV206_(keys);\n  if(!interval)return {ok:true,sorted:count,skipped:true,alreadySorted:true,newestFirst:true,dateColumn:col,invalidTimeRows:keys.filter(function(k){return !k[0]}).length};\n  const helper=lastCol+1;');
  replaceIn('sortPort79AttendanceSheetByTime_', '    sheet.getRange(2,helper,count,1).setValues(keys);\n    sheet.getRange(2,1,count,helper).sort({column:helper,ascending:false});', '    const startRow=2+interval.first;\n    sheet.getRange(startRow,helper,interval.count,1).setValues(keys.slice(interval.first,interval.last+1));\n    sheet.getRange(startRow,1,interval.count,helper).sort({column:helper,ascending:false});');
  return source+'\n'+helper+'\n';
}
module.exports={apply};
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output||input===output)throw Error('Provide separate V205 input and V206 output');fs.writeFileSync(output,apply(fs.readFileSync(input,'utf8')));}
