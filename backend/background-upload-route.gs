/** Run after the formal route authorizes the account inside its write lock. */
function p79RunBackgroundRoute_(ss, owner, request, {version, apply, beforeWrite}) {
  if (!owner || !/^[A-Za-z0-9_-]{16,100}$/.test(request.id || '') ||
      typeof request.expectedVersion !== 'string' || !request.expectedVersion) {
    throw Error('缺少背景上傳請求識別或資料版本');
  }
  const journal = p79OpenBackgroundUploadJournal_(ss);
  const proofKey = JSON.stringify(['verified-write', owner, request.id]);
  const existing = journal.get(JSON.stringify([owner, request.id]));
  let currentVersion;
  if (!existing) {
    if (beforeWrite) beforeWrite();
    currentVersion = version();
  }

  return p79RunBackgroundUpload_(journal, owner, request, function () {
    const revision = currentVersion;
    if (request.expectedVersion !== revision) {
      return {ok:false, state:'conflict', conflict:true, revision,
        error:'雲端資料已改變，請重新讀取後確認'};
    }

    const saved = apply();
    if (saved.conflict) return {...saved, state:'conflict'};
    if (saved.ok !== true) return {state:'uncertain'};
    const proof = {...saved, state:'committed', receiptId:request.id};
    journal.put(proofKey, proof);
    return proof;
  }, function () {
    // A matching durable proof can recover an interrupted final journal write.
    // Absence of proof leaves the formal write outcome uncertain.
    return journal.get(proofKey) || {state:'uncertain'};
  });
}
