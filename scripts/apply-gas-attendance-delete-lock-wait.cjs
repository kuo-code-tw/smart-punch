'use strict';
const fs=require('node:fs');
// Apply to freshly exported production GAS, not a baseline or guessed route.
// Keep the existing global lock, authorization, delete guards and finally.
function apply(source){
 const queuedWait = '      const lockWaitMs = singleAttendanceEdit && parseBoolean_(data._queuedRetry) ? 12000 : 5000;';
 const deleteWait = "      const lockWaitMs = action === 'deleteRecord' ? 15000 : (singleAttendanceEdit && parseBoolean_(data._queuedRetry) ? 12000 : 5000);";
 const lockPrefix = '      lock = LockService.getScriptLock();\n      // 背景補傳可以等前一個寫入完成，並繼續使用同一把鎖。\n';
 const lockSuffix = '\n      if (!lock.tryLock(lockWaitMs)) {';
 if (source.split(deleteWait).length === 2 && !source.includes(queuedWait) && source.includes(lockPrefix + deleteWait + lockSuffix)) return source;
 if (source.split(queuedWait).length === 2 && !source.includes(deleteWait) && source.includes(lockPrefix + queuedWait + lockSuffix)) {
  return source.replace(queuedWait, deleteWait);
 }
 if (source.includes(queuedWait) || source.includes(deleteWait)) throw Error('Production lock anchor differs; stop for review');
 const original="      lock = LockService.getScriptLock();\n      // 一般系統寫入仍維持原本快速回傳機制。\n      if (!lock.tryLock(5000)) {";
 const edited="      const attendanceEditLockWait = ['editRecord','updateRecord','p79RepairIdenticalAttendanceEditV1'].includes(action) ? 15000 : 5000;";
 const next="      const attendanceEditLockWait = ['editRecord','updateRecord','p79RepairIdenticalAttendanceEditV1','deleteRecord'].includes(action) ? 15000 : 5000;";
 if(source.split(next).length===2&&source.split(edited).length===1&&source.split(original).length===1)return source;
 if(source.split(next).length!==1)throw Error('Unexpected duplicate delete lock anchor; review production source');
 if(source.split(edited).length===2&&source.split(original).length===1&&source.includes('if (!lock.tryLock(attendanceEditLockWait)) {'))return source.replace(edited,next);
 if(source.split(original).length===2&&source.split(edited).length===1)return source.replace(original,"      lock = LockService.getScriptLock();\n"+next+"\n      if (!lock.tryLock(attendanceEditLockWait)) {");
 throw Error('Production lock anchor differs; stop for review');
}
module.exports={apply};
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output||input===output)throw Error('Usage: node apply-gas-attendance-delete-lock-wait.cjs INPUT OUTPUT (distinct paths)');fs.writeFileSync(output,apply(fs.readFileSync(input,'utf8')));}
