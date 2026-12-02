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
  const entries = [];
  const attendanceFolder = DriveApp.getFolderById('__P79_ARCHIVE_ATTENDANCE_FOLDER__');
  const annualBooks = new Map();

  for (const source of main.getSheets()) {
    const title = source.getName();
    const match = /^(\d{2,3})-(0[1-9]|1[0-2])月出勤表$/.exec(title);
    if (!match) continue;
    const month = (1911 + Number(match[1])) + '-' + match[2];
    if (month >= currentMonth) continue;

    const year = Number(match[1]);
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
    const book = annualBooks.get(year);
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
  return {ok:true, mode:'preview', entries:entries};
}

function p79CompareArchiveAttendanceRows_(source, destination, deleted) {
  const rows = source.slice(1).filter(function(row) {
    return row.some(function(value) { return value !== '' && value != null; });
  });
  const report = {rows:rows.length, exact:0, conflicts:0, missing:0, blocked:0, unidentified:0};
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
    else if (duplicateIds.has(id) || sourceDuplicates.has(id)) report.conflicts++;
    else if (!destinationRows.has(id)) report.missing++;
    else if (p79ArchiveRowSignature_(row) === p79ArchiveRowSignature_(destinationRows.get(id))) report.exact++;
    else report.conflicts++;
  }
  return report;
}

function p79ArchiveRowSignature_(row) {
  const values = row.slice();
  while (values.length && (values[values.length - 1] === '' || values[values.length - 1] == null)) {
    values.pop();
  }
  return JSON.stringify(values);
}
