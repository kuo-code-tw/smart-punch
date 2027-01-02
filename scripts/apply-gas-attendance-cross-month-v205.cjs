'use strict';
const fs=require('node:fs'),path=require('node:path');
function apply(source,helper=fs.readFileSync(path.join(__dirname,'../backend/attendance-cross-month-v205.gs'),'utf8')){
  if(source.includes('function p79CrossMonthMoveV205_('))throw Error('V205 already installed');
  const replaceIn=(name,old,next)=>{
    const start=source.indexOf('function '+name+'('),end=source.indexOf('\nfunction ',start+10);
    if(start<0)throw Error('missing function '+name);
    const until=end<0?source.length:end,body=source.slice(start,until);
    if(body.split(old).length!==2)throw Error('anchor mismatch '+name+': '+old.slice(0,120));
    source=source.slice(0,start)+body.replace(old,next)+source.slice(until);
  };
  replaceIn('editRecord_', '  // 修改與打卡必須使用同一月份路由：當月主表、歷史年度表。', '  const moved=p79CrossMonthRouteEditV205_(ss,record,data,targetMonthKey);\n  if(moved)return moved;\n  // 修改與打卡必須使用同一月份路由：當月主表、歷史年度表。');
  replaceIn('editRecord_', '    const before=extractRecordFromLegacyRow_(originalLocation.sheet.getRange(originalLocation.row,1,1,RECORD_HEADERS.length).getDisplayValues()[0]).record;', '    throw Error(\'跨月修改須核對原考勤日期，請重新讀取正式資料後修改\');\n    const before=extractRecordFromLegacyRow_(originalLocation.sheet.getRange(originalLocation.row,1,1,RECORD_HEADERS.length).getDisplayValues()[0]).record;');
  replaceIn('findAttendanceRecordLocation_', '  const checked = {};', '  const current=mainSs.getSheetByName(SHEET_RECORDS);\n  if(current){const row=findRowById_(current,target);if(row>=2)return {sheet:current,row:row,month:attendanceCurrentMonthKey_()};}\n  const checked = {};');
  replaceIn('p79ReadAttendanceMainDirect_', ' const result=p79ReadAttendanceMainDirectUnprotectedV54_(ss,monthKey,selfSession);',' const result=p79ReadAttendanceMainDirectUnprotectedV54_(ss,monthKey,selfSession);\n result.records=p79CrossMonthFilterV205_(ss,result.records,false);');
  replaceIn('p79MergeProtectedPunchOriginals_', '    const id=normalizeId_(record.id);', '    if(!p79CrossMonthVisibleV205_(p79CrossMonthIndexV205_(ss).entries.get(normalizeId_(record.id)),record,true))return;\n    const id=normalizeId_(record.id);');
  replaceIn('p79MergeProtectedPunchOriginals_', 'const ss=sheet.getParent();', 'const ss=sheet.getParent();if(sheet.getName()===SHEET_RECORDS)records=p79CrossMonthFilterV205_(ss,records,false);');
  replaceIn('p79ReadAttendanceEditVerifyV204_', '  const enriched=p79EnrichAttendanceIdentities_(ss,rows);','  rows=p79CrossMonthFilterV205_(ss,rows,false);\n  const enriched=p79EnrichAttendanceIdentities_(ss,rows);');
  replaceIn('readAttendanceMonthRecords_', '      mainRecords.concat(driveRecords).concat(archive)', '      p79CrossMonthFilterV205_(mainSs,mainRecords.concat(driveRecords),false).concat(p79CrossMonthFilterV205_(mainSs,archive,true))');
  replaceIn('readAttendanceMonthRecords_', 'canonicalizeAttendanceRecords_(official.concat(archive)).records','canonicalizeAttendanceRecords_(p79CrossMonthFilterV205_(mainSs,official,false).concat(p79CrossMonthFilterV205_(mainSs,archive,true))).records');
  replaceIn('readAllAttendanceRecordsMonthly_', 'readAttendanceArchiveBackupRecords_(key).forEach','p79CrossMonthFilterV205_(mainSs,readAttendanceArchiveBackupRecords_(key),true).forEach');
  replaceIn('readAllAttendanceRecordsMonthly_', 'readAttendanceArchiveBackupRecords_(currentMonth).forEach','p79CrossMonthFilterV205_(mainSs,readAttendanceArchiveBackupRecords_(currentMonth),true).forEach');
  replaceIn('readAllAttendanceRecordsMonthly_', 'canonicalizeAttendanceRecords_(out).records','canonicalizeAttendanceRecords_(p79CrossMonthFilterV205_(mainSs,out,false)).records');
  replaceIn('p79ReadAttendanceMonthRawLossless_', 'all = all.concat(archive);','all = all.concat(p79CrossMonthFilterV205_(mainSs,archive,true));');
  replaceIn('p79ReadAttendanceMonthRawLossless_', 'const unique = p79AttendanceLosslessUnique_(all);','all=p79CrossMonthFilterV205_(mainSs,all,false);\n  const unique = p79AttendanceLosslessUnique_(all);');
  replaceIn('attendanceLegacySourcesForMonth_', '  return out;', '  return p79CrossMonthFilterV205_(mainSs,out,false);');
  replaceIn('rewriteAttendanceRecords_', 'const protectedRecords=p79MergeProtectedPunchOriginals_(sheet,records)', 'if(sheet.getName()===SHEET_RECORDS||isAttendanceMonthlySheet_(sheet))records=p79CrossMonthFilterV205_(getSpreadsheet_(true),records,false);\n    const protectedRecords=p79MergeProtectedPunchOriginals_(sheet,records)');
  replaceIn('syncRecords_', '    if (id && deletedRecordIds[id]) return;', '    if (id && deletedRecordIds[id]) return;\n    if(p79CrossMonthIndexV205_(ss).entries.has(id))return; // explicit editRecord is authoritative; ignore old bulk copies');
  replaceIn('addRecord_', '  const record = normalizeRecordPayload_(data);','  const record = normalizeRecordPayload_(data);\n  if(p79CrossMonthIndexV205_(ss).entries.has(normalizeId_(record.id)))throw Error(\'此考勤已跨月修改，舊裝置不得重新新增；請讀取正式紀錄\');');
  replaceIn('p79ListPendingPunchRecords_', '  }); return records;', '  }); return records.length?p79CrossMonthFilterV205_(getSpreadsheet_(true),records,true):records;');
  replaceIn('p79ProtectedPunchBeforeEdit_', 'if(before&&normalizeId_(before.id)===normalizeId_(record.id))return', 'if(before&&normalizeId_(before.id)===normalizeId_(record.id)&&p79CrossMonthVisibleV205_(p79CrossMonthIndexV205_(ss).entries.get(normalizeId_(before.id)),before,true))return');
  replaceIn('p79GetAttendanceWriteStatus_', "    if(!record||String(record.id||'')!==id)continue;", "    if(!record||String(record.id||'')!==id||!p79CrossMonthVisibleV205_(p79CrossMonthIndexV205_(ss).entries.get(id),record,false))continue;");
  replaceIn('persistEmployeePunchFast_', '    const ss=getSpreadsheet_(true);', "    const ss=getSpreadsheet_(true);\n    if(p79CrossMonthIndexV205_(ss).entries.has(requestedId))return {ok:false,retryable:false,id:requestedId,error:'此打卡已由管理員修改日期，請依正式考勤紀錄核對'};");
  replaceIn('addEmployeePunchFast_', '  p79AssertFastPunchAllowed_(ss, data, record);', "  p79AssertFastPunchAllowed_(ss, data, record);\n  if(p79CrossMonthIndexV205_(ss).entries.has(normalizeId_(record.id)))return {ok:false,retryable:false,id:record.id,error:'此打卡已由管理員修改日期，請依正式考勤紀錄核對'};");
  replaceIn('addEmployeePunchFast_', '    // 取鎖後再檢查一次 ACK，避免同一 ID 同時重送。', "    p79CrossMonthIndexCacheV205_=null;\n    if(p79CrossMonthIndexV205_(ss).entries.has(normalizeId_(record.id)))return {ok:false,retryable:false,id:record.id,error:'此打卡已由管理員修改日期，請依正式考勤紀錄核對'};\n    // 取鎖後再檢查一次 ACK，避免同一 ID 同時重送。");
  return source+'\n'+helper+'\n';
}
module.exports={apply};
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output||input===output)throw Error('Provide separate V204 GAS input and V205 output');fs.writeFileSync(output,apply(fs.readFileSync(input,'utf8')));}
