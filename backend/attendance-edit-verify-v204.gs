// V204: edit preflight reads the same official month storage as editRecord_.
// Existing normal month reads stay unchanged. Do not use backups or pending
// punch queues as authoritative edit receipts.
function p79ReadAttendanceEditVerifyV204_(ss,month,idText,deletedIds){
  if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month))throw Error('正式考勤核對月份格式錯誤');
  const list=String(idText||'').split(',').map(id=>id.trim());
  if(!list.length||list.length>25||list.some(id=>!/^[-\w:]{1,110}$/.test(id)))throw Error('正式考勤核對編號格式或數量錯誤，草稿保留');
  const wanted=new Set(list),current=month===attendanceCurrentMonthKey_();
  const main=ss.getSheetByName(SHEET_RECORDS);
  if(!main)throw Error('正式考勤主表無法讀取，草稿保留');
  const includes=r=>wanted.has(normalizeId_(r&&r.id))&&!(deletedIds&&deletedIds[normalizeId_(r&&r.id)]);
  // Preserve established current-month protected-original behavior. For a
  // historical month, a leftover main row is evidence of an unresolved routing
  // conflict, not a writable annual record and not proof of deletion.
  const direct=p79ReadAttendanceMainDirect_(ss,month,null,deletedIds).records.filter(includes);
  let rows=current?direct:direct.map(r=>Object.assign({},r,{p79EditSourceWritable:false}));
  if(!current){
    const sheet=getAttendanceMonthlySheet_(ss,month,false);
    if(!sheet)throw Error('正式年度月份表不存在，未確認的修改草稿保留');
    const n=sheet.getLastRow()-1;
    if(n>0){
      const width=Math.max(RECORD_HEADERS.length,sheet.getLastColumn());
      const ids=sheet.getRange(2,1,n,1).getDisplayValues();
      const zone=(typeof sheet.getParent().getSpreadsheetTimeZone==='function'?sheet.getParent().getSpreadsheetTimeZone():Session.getScriptTimeZone())||'Asia/Taipei';
      for(let i=0;i<ids.length;i++){
        const id=normalizeId_(ids[i][0]);
        if(!wanted.has(id)||(deletedIds&&deletedIds[id]))continue;
        const range=sheet.getRange(i+2,1,1,width);
        const display=range.getDisplayValues()[0],parsed=extractRecordFromLegacyRow_(display);
        if(!parsed||!parsed.record||normalizeId_(parsed.record.id)!==id)
          throw Error('正式年度考勤包含無法辨識的目標紀錄，修改草稿保留');
        const row=parsed.record;
        // Match the direct reader's full clock time for a standard physical row.
        if(!parsed.wasLegacy){
          const raw=sheet.getRange(i+2,6,1,1).getValues()[0][0];
          if(raw instanceof Date)row.timeStr=Utilities.formatDate(raw,zone,'yyyy/MM/dd HH:mm:ss');
        }
        if(attendanceMonthKeyFromRecord_(row)!==month)
          throw Error('正式年度考勤月份與實體列不一致，修改草稿保留');
        rows.push(row);
      }
    }
  }
  const enriched=p79EnrichAttendanceIdentities_(ss,rows);
  // Identity enrichment must not conceal a physical duplicate or routing marker.
  if(!Array.isArray(enriched)||enriched.length!==rows.length)throw Error('正式考勤核對結果不完整，修改草稿保留');
  rows=rows.map((row,i)=>{
    const e=enriched[i];
    if(normalizeId_(e&&e.id)!==normalizeId_(row.id))throw Error('正式考勤核對順序不符，修改草稿保留');
    // Master-data enrichment may rename an employee or replace the display
    // attNo. Verification must still compare the actual physical row identity.
    return Object.assign({},e,{id:row.id,empId:row.empId,attNo:row.attNo,timeStr:row.timeStr,status:row.status,note:row.note},
      row.p79EditSourceWritable===false?{p79EditSourceWritable:false}:{});
  });
  return {ok:true,action:'getAttendanceMainDirect',editVerifyVersion:1,month:month,records:rows,serverTime:Date.now()};
}
