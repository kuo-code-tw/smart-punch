/**
 * Run under the same server lock as the action. The caller authenticates and
 * authorizes the action before calling this function, including on replays.
 * An intent left in processing must be reconciled from the action's own data.
 */
function p79RunBackgroundUpload_(journal, owner, request, apply, reconcile) {
  const requestId = String(request.id || '');
  if (!owner || !/^[A-Za-z0-9_-]{16,100}$/.test(requestId) || !request.expectedVersion) {
    throw Error('缺少背景上傳識別或資料版本');
  }
  const key = JSON.stringify([owner, requestId]);
  const digest = Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, JSON.stringify(request), Utilities.Charset.UTF_8
  ));
  const saved = journal.get(key);
  if (saved && saved.digest !== digest) throw Error('請求識別已用於不同內容');
  if (saved && saved.state !== 'processing') return saved.reply;

  const finish = result => {
    const reply = {requestId, ...result};
    journal.put(key, {digest, state:reply.state, reply});
    return reply;
  };
  if (saved) {
    const recovered = reconcile(request);
    if (recovered?.state === 'committed' && recovered.receiptId) return finish(recovered);
    if (recovered?.state !== 'not_applied') return {requestId, state:'uncertain'};
  } else {
    journal.put(key, {digest, state:'processing'});
  }

  const result = apply(request);
  if (result?.state === 'committed' && result.receiptId) return finish(result);
  if (['conflict', 'failed'].includes(result?.state)) return finish(result);
  return {requestId, state:'uncertain'};
}

/** Keep the journal in the formal spreadsheet. Call only under ScriptLock. */
function p79OpenBackgroundUploadJournal_(spreadsheet) {
  const name = '背景上傳回執';
  const sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
  if (!sheet.getLastRow()) sheet.appendRow(['請求索引', '回執狀態']);
  function find(key) {
    const last = sheet.getLastRow();
    if (last < 2) return null;
    return sheet.getRange(2, 1, last - 1, 1)
      .createTextFinder(key).matchEntireCell(true).findNext();
  }
  return {
    get(key) {
      const cell = find(key);
      return cell ? JSON.parse(sheet.getRange(cell.getRow(), 2).getValue()) : null;
    },
    put(key, value) {
      const cell = find(key);
      const row = cell ? cell.getRow() : sheet.getLastRow() + 1;
      sheet.getRange(row, 1, 1, 2).setValues([[key, JSON.stringify(value)]]);
      SpreadsheetApp.flush();
    }
  };
}
