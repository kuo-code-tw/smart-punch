function p79BackupAttendanceJobTitles_(ss, tables) {
  const targets = tables.filter(function(table) {
    const headers = table.values[0] || [];
    return headers.includes('工號') && headers.includes('部門') &&
      headers.includes('完整考勤時間') && headers.includes('出勤狀態');
  });
  if (!targets.length) return;
  const employeeSheet = ss.getSheetByName('員工清單');
  const employees = employeeSheet ? employeeSheet.getDataRange().getDisplayValues() : [];
  const employeeHeaders = employees[0] || [];
  const idCol = employeeHeaders.indexOf('工號');
  const titleCol = employeeHeaders.includes('職稱') ? employeeHeaders.indexOf('職稱') : employeeHeaders.indexOf('職務');
  const byId = new Map();
  const text = function(v) { return String(v == null ? '' : v).trim(); };
  if (idCol >= 0 && titleCol >= 0) employees.slice(1).forEach(function(row) {
    const id = text(row[idCol]).toUpperCase(), title = text(row[titleCol]);
    if (!id || !title) return;
    byId.set(id, byId.has(id) && byId.get(id) !== title ? '' : title);
  });
  targets.forEach(function(table) {
    const headers = table.values[0];
    const idIndex = headers.indexOf('工號');
    const jsonIndex = headers.indexOf('完整資料JSON');
    const titleIndex = headers.includes('職稱') ? headers.indexOf('職稱') : headers.indexOf('職務');
    const readable = p79AllBackupReadable_(table, 'attendance');
    const column = readable[0].indexOf('部門') + 1;
    const existing = titleIndex < 0 ? -1 : readable[0].indexOf(headers[titleIndex]);
    table.attendanceTitleView = readable.map(function(row, i) {
      const output = row.slice();
      if (existing >= 0) output.splice(existing, 1);
      const position = existing >= 0 && existing < column ? column - 1 : column;
      if (!i) output.splice(position, 0, '職稱', '職稱來源');
      else {
        const source = table.values[i];
        let record = {};
        if (jsonIndex >= 0) {
          try { record = JSON.parse(source[jsonIndex] || '{}') || {}; } catch (_) {}
        }
        const historical = text(titleIndex >= 0 ? source[titleIndex] : '') ||
          text(record.jobTitle) || text(record.deptDetail);
        const current = historical ? '' : byId.get(text(source[idIndex]).toUpperCase());
        output.splice(position, 0, historical || current || '',
          historical ? '原考勤紀錄' : current ? '員工清單（現職）' : '未取得');
      }
      return output;
    });
  });
}

function p79BackupAttendanceTableHash_(table) {
  return p79AllBackupHash_(table.attendanceTitleView
    ? [table.values, table.attendanceTitleView] : table.values);
}
