/**
 * Route POST historyArchivePreview to p79HistoryArchivePreview_ after the
 * existing request parser. The administrator session authorizes the full scan.
 */
function p79HistoryArchivePreview_(data) {
  const main = getSpreadsheet_(true);
  p79HistoryBackupSession_(main, data.gcToken || data.token || '');
  const currentMonth = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM');
  const deleted = Object.assign(
    Object.create(null),
    p79DeletedIdsFromSheet_(main.getSheetByName(SHEET_DELETED_RECORDS)),
    p79DeletedIdsFromSheet_(p79ExistingPermanentDeletedSheet_(main))
  );
  const currentYear = Number(currentMonth.slice(0,4));
  const currentMonthNumber = Number(currentMonth.slice(5));
  const previousMonth = (currentMonthNumber === 1 ? currentYear - 1 : currentYear) + '-' +
    ('0' + (currentMonthNumber === 1 ? 12 : currentMonthNumber - 1)).slice(-2);
  const entries = [];
  let previousMonthState = 'notVerified';
  const attendanceFolder = DriveApp.getFolderById('__P79_ARCHIVE_ATTENDANCE_FOLDER__');
  const annualBooks = new Map();

  function annualBook(year) {
    if (!annualBooks.has(year)) {
      const matches = attendanceFolder.getFilesByName(year + '年度出勤資料');
      let book = null;
      while (matches.hasNext()) {
        const file = matches.next();
        if (file.isTrashed() || file.getMimeType() !== MimeType.GOOGLE_SHEETS) continue;
        if (book !== null) {
          book = null;
          break;
        }
        book = SpreadsheetApp.openById(file.getId());
      }
      annualBooks.set(year, book);
    }
    return annualBooks.get(year);
  }

  for (const source of main.getSheets()) {
    const title = source.getName();
    const match = /^(\d{2,3})-(0[1-9]|1[0-2])月出勤表$/.exec(title);
    if (!match) continue;
    const month = (1911 + Number(match[1])) + '-' + match[2];
    if (month >= currentMonth) continue;
    if (month === previousMonth) previousMonthState = 'sourcePresent';
    const year = Number(match[1]);
    const book = annualBook(year);
    const destination = book && book.getId() !== main.getId() && book.getSheetByName(title);
    const rows = source.getDataRange().getValues();
    const report = p79CompareArchiveAttendanceRows_(
      rows, destination ? destination.getDataRange().getValues() : null, deleted
    );
    entries.push(Object.assign(report, {
      source: title,
      month: month,
      destination: destination
        ? book.getName() + ' / ' + destination.getName()
        : '尚未確認年度出勤資料庫'
    }));
  }
  entries.sort(function(a,b) { return a.month.localeCompare(b.month); });
  // A missing source is not proof of a successful archive. Only report
  // whether the previous month's annual worksheet actually exists.
  if (previousMonthState !== 'sourcePresent') {
    const year = Number(previousMonth.slice(0,4)) - 1911;
    const title = year + '-' + previousMonth.slice(5) + '月出勤表';
    const book = annualBook(year);
    if (book && book.getId() !== main.getId()) {
      previousMonthState = book.getSheetByName(title) ? 'annualOnly' : 'noMonthlySheet';
    }
  }
  return {ok:true, mode:'preview', archivePreviewVersion:2, currentMonth:currentMonth,
    previousMonth:previousMonth, previousMonthState:previousMonthState, entries:entries};
}

function p79CompareArchiveAttendanceRows_(source, destination, deleted) {
  const rows = source.slice(1).filter(function(row) {
    return row.some(function(value) { return value !== '' && value != null; });
  });
  const report = {rows:rows.length, exact:0, conflicts:0, missing:0, blocked:0, unidentified:0};
  const fieldCounts = new Map();
  let duplicateConflicts = 0;
  const sourceIds = new Set();
  const destinationRows = new Map();
  const duplicateIds = new Set();
  const comparable = destination && source[0] && destination[0] &&
    source[0][0] === 'ID' && p79ArchiveRowSignature_(source[0]) ===
      p79ArchiveRowSignature_(destination[0]);
  report.comparable = Boolean(comparable);
  if (comparable) {
    for (const row of destination.slice(1)) {
      const id = normalizeId_(row[0]);
      if (!id) continue;
      if (destinationRows.has(id)) duplicateIds.add(id);
      destinationRows.set(id, row);
    }
  }
  const sourceDuplicates = new Set();
  for (const row of rows) {
    const id = normalizeId_(row[0]);
    if (id && sourceIds.has(id)) sourceDuplicates.add(id);
    if (id) sourceIds.add(id);
  }
  for (const row of rows) {
    const id = normalizeId_(row[0]);
    if (!id || !source[0] || source[0][0] !== 'ID') report.unidentified++;
    else if (Object.prototype.hasOwnProperty.call(deleted, id) && deleted[id]) report.blocked++;
    else if (!comparable) continue;
    else if (duplicateIds.has(id) || sourceDuplicates.has(id)) { report.conflicts++; duplicateConflicts++; }
    else if (!destinationRows.has(id)) report.missing++;
    else if (p79ArchiveRowSignature_(row) === p79ArchiveRowSignature_(destinationRows.get(id))) report.exact++;
    else {
      report.conflicts++;
      const left = JSON.parse(p79ArchiveRowSignature_(row));
      const right = JSON.parse(p79ArchiveRowSignature_(destinationRows.get(id)));
      for (let i = 0; i < Math.max(left.length, right.length); i++) {
        if (JSON.stringify(left[i]) === JSON.stringify(right[i])) continue;
        fieldCounts.set(i, (fieldCounts.get(i) || 0) + 1);
      }
    }
  }
  // Aggregate counts only: never return employee IDs or actual field values.
  report.duplicateConflicts = duplicateConflicts;
  report.differenceFields = Array.from(fieldCounts, function(pair) {
    const column = pair[0];
    return {column:column+1, field:String(source[0][column] || '未命名欄位').slice(0,100), count:pair[1]};
  }).sort(function(a,b) { return b.count-a.count || a.column-b.column; });
  return report;
}

function p79ArchiveRowSignature_(row) {
  const values = row.slice();
  while (values.length && (values[values.length - 1] === '' || values[values.length - 1] == null)) {
    values.pop();
  }
  return JSON.stringify(values);
}
