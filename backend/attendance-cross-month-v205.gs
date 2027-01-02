// V205: a cross-month move is journalled before copying; a committed destination
// is authoritative. Original punch sheets and archive backups are never modified.
var p79CrossMonthIndexCacheV205_ = null;
function p79CrossMonthIndexV205_(ss) {
  if(p79CrossMonthIndexCacheV205_&&p79CrossMonthIndexCacheV205_.id===ss.getId())return p79CrossMonthIndexCacheV205_;
  const sheet=ss.getSheetByName('考勤跨月修改V205'),entries=new Map();
  if(sheet&&sheet.getLastRow()>1){
    sheet.getRange(2,1,sheet.getLastRow()-1,8).getDisplayValues().forEach((r,i)=>{
      if(!r[0])return;
      const old=JSON.parse(r[4]),next=JSON.parse(r[5]);
      if(normalizeId_(old.id)!==r[0]||normalizeId_(next.id)!==r[0]||
        !p79GuardSameEmployee_(old,next)||!['prepared','committed'].includes(r[3])||
        attendanceMonthKeyFromRecord_(old)!==r[1]||attendanceMonthKeyFromRecord_(next)!==r[2]||r[1]===r[2])
        throw Error('考勤跨月修改歷程不完整，停止覆寫');
      entries.set(r[0],{id:r[0],from:r[1],to:r[2],state:r[3],old:old,next:next,row:i+2,historyRow:Number(r[6])});
    });
  }
  return p79CrossMonthIndexCacheV205_={id:ss.getId(),sheet:sheet,entries:entries};
}
function p79CrossMonthMatchV205_(a,b){
  return !!a&&!!b&&normalizeId_(a.id)===normalizeId_(b.id)&&p79GuardSameEmployee_(a,b)&&
    p79GuardEventMillis_(a.timeStr)===p79GuardEventMillis_(b.timeStr)&&
    attendanceRecordTypeCode_(a)===attendanceRecordTypeCode_(b)&&
    normalizeText_(a.note)===normalizeText_(b.note)&&
    normalizeText_(a.source)===normalizeText_(b.source)&&normalizeText_(a.sourceEventKey)===normalizeText_(b.sourceEventKey);
}
function p79CrossMonthEntryMatchesV205_(entry,record){
  return !!entry&&p79GuardSameEmployee_(entry.old,record)&&
    [attendanceRecordTypeCode_(entry.old),attendanceRecordTypeCode_(entry.next)].includes(attendanceRecordTypeCode_(record));
}
function p79CrossMonthVisibleV205_(entry,record,backup){
  if(!p79CrossMonthEntryMatchesV205_(entry,record))return true;
  const month=attendanceMonthKeyFromRecord_(record);
  if(entry.state==='prepared')return month===entry.from;
  return month===entry.to&&!backup;
}
function p79CrossMonthFilterV205_(ss,records,backup){
  if(!records||!records.length)return records||[];
  const index=p79CrossMonthIndexV205_(ss).entries;
  if(!index.size)return records;
  return records.filter(r=>p79CrossMonthVisibleV205_(index.get(normalizeId_(r.id)),r,backup));
}
function p79CrossMonthPhysicalV205_(sheet,id){
  if(!sheet||sheet.getLastRow()<2)return null;
  const found=sheet.getRange(2,1,sheet.getLastRow()-1,1).createTextFinder(id).matchEntireCell(true).matchCase(true).findAll();
  if(found.length>1)throw Error('跨月考勤 ID 有多筆實體列，保留原資料供核對');
  if(!found.length)return null;
  const row=found[0].getRow(),width=Math.max(sheet.getLastColumn(),RECORD_HEADERS.length),range=sheet.getRange(row,1,1,width);
  const display=range.getDisplayValues()[0],raw=range.getValues()[0],parsed=extractRecordFromLegacyRow_(display);
  if(!parsed||!parsed.record||parsed.wasLegacy||normalizeId_(parsed.record.id)!==id||
    range.getFormulas()[0].some(Boolean)||raw.slice(RECORD_HEADERS.length).some(v=>v!==''&&v!==null))
    throw Error('跨月考勤實體列格式或額外資料不符，原列保留');
  const r=parsed.record;
  if(raw[5] instanceof Date)r.timeStr=Utilities.formatDate(raw[5],sheet.getParent().getSpreadsheetTimeZone()||'Asia/Taipei','yyyy/MM/dd HH:mm:ss');
  return {sheet:sheet,row:row,range:range,record:r};
}
function p79CrossMonthRouteEditV205_(ss,record,data,targetMonth){
  const expected=normalizeText_(data&&data.originalTimeStr),from=expected?attendanceMonthKeyFromRecord_({timeStr:expected}):'';
  const entry=p79CrossMonthIndexV205_(ss).entries.get(normalizeId_(record.id));
  if(expected&&!from)throw Error('考勤修改原日期不明，草稿保留');
  if(entry&&!p79GuardSameEmployee_(entry.old,record))throw Error('跨月考勤身分不符，資料保留');
  if(from&&from!==targetMonth)return p79CrossMonthMoveV205_(ss,record,data,from,targetMonth);
  if(entry&&(entry.state==='prepared'||entry.to!==targetMonth))throw Error('此考勤已跨月修改或正在核對，請重新讀取正式資料');
  return null;
}
function p79CrossMonthMoveV205_(ss,record,data,from,to){
  const lock=LockService.getUserLock(),owns=!lock.hasLock();
  if(owns&&!lock.tryLock(5000))throw Error('員工打卡或同步中，跨月修改草稿保留');
  try{
    p79CrossMonthIndexCacheV205_=null;
    let journal=p79CrossMonthIndexV205_(ss),id=normalizeId_(record.id),entry=journal.entries.get(id);
    const monthSheet=(key,create)=>key===attendanceCurrentMonthKey_()?ss.getSheetByName(SHEET_RECORDS):getAttendanceMonthlySheet_(ss,key,create);
    const srcSheet=monthSheet(from,false),dstSheet=monthSheet(to,false);
    if(!srcSheet)throw Error('原月份正式考勤不存在，草稿保留');
    const source=p79CrossMonthPhysicalV205_(srcSheet,id);
    let destination=p79CrossMonthPhysicalV205_(dstSheet,id);
    if(entry&&!p79GuardSameEmployee_(entry.old,record))throw Error('跨月考勤身分不符，資料保留');
    const sameMove=entry&&entry.from===from&&entry.to===to&&p79CrossMonthMatchV205_(entry.next,record)&&
      p79GuardEventMillis_(entry.old.timeStr)===p79GuardEventMillis_(data.originalTimeStr);
    if(sameMove&&entry.state==='committed'){
      if(!destination||!p79CrossMonthMatchV205_(destination.record,entry.next))throw Error('跨月目標已有更新，請重新讀取');
      p79ConfirmAttendanceEditHistory_({sheet:ss.getSheetByName('考勤修改歷程'),row:entry.historyRow});
      if(source){
        if(!p79CrossMonthMatchV205_(source.record,entry.old))throw Error('舊月份紀錄有不同資料，保留核對');
        source.range.clearContent();SpreadsheetApp.flush();
      }
      const seq=publishAttendanceDelta_({kind:'reset',reason:'attendance-cross-month-v205'},true);
      return {ok:true,id:id,deltaSeq:seq,crossMonth:true,alreadyApplied:true};
    }
    if(entry&&entry.state==='prepared'&&!sameMove)throw Error('已有未完成的跨月修改，先核對原草稿');
    if(entry&&entry.state==='committed'&&entry.to!==from)throw Error('舊裝置的考勤月份已失效，資料保留');
    if(!source||attendanceMonthKeyFromRecord_(source.record)!==from)throw Error('原月份正式考勤找不到相同 ID，原資料保留');
    if(p79GuardEventMillis_(source.record.timeStr)!==p79GuardEventMillis_(data.originalTimeStr))throw Error('原考勤時間已更新，請重新讀取');
    const before=source.record;
    p79PrepareSafeAttendanceEdit_(before,record,data);
    if(sameMove&&!p79CrossMonthMatchV205_(before,entry.old))throw Error('原月份考勤內容已變更，草稿保留');
    if(destination&&(!sameMove||!p79CrossMonthMatchV205_(destination.record,entry.next)))throw Error('目標月份已有不同實體紀錄，保留兩筆供核對');
    if(!sameMove){
      const receipt=p79AppendAttendanceEditHistory_(ss,before,record,data);
      let sheet=journal.sheet;
      if(!sheet){sheet=ss.insertSheet('考勤跨月修改V205');sheet.appendRow(['記錄ID','原月份','新月份','狀態','原資料JSON','新資料JSON','修改歷程列','準備時間']);sheet.hideSheet();}
      const n=sheet.getLastRow()+1;
      if(n>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),1);
      sheet.getRange(n,1,1,4).setNumberFormat('@');
      sheet.getRange(n,1,1,8).setValues([[id,from,to,'prepared',p79AttendanceHistoryJson_(before),p79AttendanceHistoryJson_(record),receipt.row,new Date().toISOString()]]);
      SpreadsheetApp.flush();p79CrossMonthIndexCacheV205_=null;
      journal=p79CrossMonthIndexV205_(ss);entry=journal.entries.get(id);
    }
    if(!entry||entry.state!=='prepared'||!p79CrossMonthMatchV205_(entry.next,record))throw Error('跨月寫入歷程未確認，原列保留');
    if(!destination){
      const target=dstSheet||monthSheet(to,true);
      if(!target)throw Error('目標月份無法建立，原列保留');
      const row=target.getLastRow()+1;
      if(row>target.getMaxRows())target.insertRowsAfter(target.getMaxRows(),1);
      target.getRange(row,1).setNumberFormat('@');
      target.getRange(row,1,1,RECORD_HEADERS.length).setValues([recordToRow_(entry.next)]);
      SpreadsheetApp.flush();destination=p79CrossMonthPhysicalV205_(target,id);
    }
    if(!destination||!p79CrossMonthMatchV205_(destination.record,entry.next)||
        attendanceMonthKeyFromRecord_(destination.record)!==to)throw Error('目標正式考勤讀回失敗，原列保留');
    const again=p79CrossMonthPhysicalV205_(srcSheet,id);
    if(!again||!p79CrossMonthMatchV205_(again.record,entry.old))throw Error('原月份資料已改變，未移除原列');
    journal.sheet.getRange(entry.row,4).setValue('committed');
    SpreadsheetApp.flush();p79CrossMonthIndexCacheV205_=null;
    p79ConfirmAttendanceEditHistory_({sheet:ss.getSheetByName('考勤修改歷程'),row:entry.historyRow});
    again.range.clearContent();SpreadsheetApp.flush();
    if(p79CrossMonthPhysicalV205_(srcSheet,id))throw Error('舊月份尚未完成清理，請自動重試');
    const seq=publishAttendanceDelta_({kind:'reset',reason:'attendance-cross-month-v205'},true);
    p79SyncConfirmedManualPunchGuard_(destination.record);
    return {ok:true,id:id,deltaSeq:seq,crossMonth:true,message:'已依修改日期跨月更新正式考勤'};
  }finally{if(owns)lock.releaseLock();}
}
