// V206: optimistic, revision-fenced leave snapshot; no long leave-sheet read under ScriptLock.
function p79LeaveSnapshotRevisionsV206_() {
  return [getLeaveSyncRevision_(),getEmployeeAuthRevision_(),getScheduleSyncRevision_(),getSyncRevision_()].join('|');
}
function p79LeaveReadBusyV206_() {
  return jsonOutput({ok:false,retryable:true,retryAfterMs:1800,error:'雲端目前正在更新資料，請稍後自動重試'});
}
// A sorted sheet must not be touched. Find the smallest contiguous interval whose
// key ordering actually differs from the descending reference order.
function p79AttendanceSortIntervalV206_(keys) {
  let disorder=false;
  for(let i=1;i<keys.length;i++){if(keys[i-1][0]<keys[i][0]){disorder=true;break;}}
  if(!disorder)return null;
  const wanted=keys.map(k=>k[0]).sort((a,b)=>b-a);
  let first=0,last=keys.length-1;
  while(first<keys.length&&keys[first][0]===wanted[first])first++;
  while(last>first&&keys[last][0]===wanted[last])last--;
  return {first:first,last:last,count:last-first+1};
}
function p79AttendanceSortPreflightV206_() {
  // Advisory only. A real sort re-reads and verifies under the existing two locks.
  const sheet=getSpreadsheet_(true).getSheetByName(SHEET_RECORDS);
  if(!sheet)return {ok:false,skipped:true,reason:'尚無考勤紀錄工作表'};
  const count=sheet.getLastRow()-1;
  if(count<=1)return {ok:true,sorted:Math.max(0,count),skipped:true,alreadySorted:true};
  const headers=sheet.getRange(1,1,1,sheet.getLastColumn()).getDisplayValues()[0];
  const col=headers.indexOf('完整考勤時間')+1;
  if(!col)throw new Error('找不到完整考勤時間欄，停止排序');
  const rg=sheet.getRange(2,col,count,1),vals=rg.getValues(),shows=rg.getDisplayValues();
  const keys=vals.map(function(row,i){return [p79AttendanceTimeSortKey_(row[0],shows[i][0])];});
  if(!p79AttendanceSortIntervalV206_(keys))return {ok:true,sorted:count,skipped:true,alreadySorted:true,newestFirst:true,dateColumn:col};
  return null;
}
