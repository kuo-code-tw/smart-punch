// Dispatch from port79DoPostCore_ immediately after normalizeAction_.
function p79ReadMonthRowDelta_(data) {
  if (data && data.read === 'getAttendanceMonthVersions') return p79AttendanceMonthVersionsV1_(data);
  const fields = {
    getAttendanceMonthRaw: ['records'],
    getAttendanceMonthData: ['records'],
    getAttendanceMainDirect: ['records'],
    getScheduleDataSecure: ['employees', 'schedules', 'scheduleGroups', 'leaveRecords',
      'leaveCoverAssignments', 'leaveCoverCancellations']
  };
  const read = String(data.read || '');
  const month = String(data.month || '');
  if (!Object.prototype.hasOwnProperty.call(fields, read) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('月份同步參數不正確');
  }

  const token = String(data.token || '');
  if (!token) throw new Error('登入已失效');
  const request = {parameter:{action:read, month:month, token:token, gcToken:token}};
  const output = read === 'getScheduleDataSecure' ? port79DoGetCore_(request) : p79SecureLegacyRead_(request);
  const snapshot = JSON.parse(output.getContent());
  if (snapshot.ok !== true || snapshot.month !== month) return snapshot;

  const manifest = data.manifest || {};
  const changes = {};
  fields[read].forEach(function(field) {
    const rows = snapshot[field];
    const known = manifest[field];
    if (!Array.isArray(rows) || !Array.isArray(known) || !known.length || known.length > 25000) return;

    const indexByHash = new Map();
    known.forEach(function(hash, index) {
      if (typeof hash === 'string' && /^[A-Za-z0-9_-]{43}$/.test(hash)) indexByHash.set(hash, index);
    });
    changes[field] = rows.map(function(row) {
      const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
        p79MonthRowCanonical_(row), Utilities.Charset.UTF_8);
      const digest = Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
      return indexByHash.has(digest) ? -1 - indexByHash.get(digest) : row;
    });
    delete snapshot[field];
  });
  snapshot.rowDelta = {version:1, changes:changes};
  return snapshot;
}

function p79MonthRowCanonical_(value) {
  if (Array.isArray(value)) return '[' + value.map(p79MonthRowCanonical_).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(function(key) {
      return JSON.stringify(key) + ':' + p79MonthRowCanonical_(value[key]);
    }).join(',') + '}';
  }
  return JSON.stringify(value);
}

// A scoped, read-only digest manifest: no attendance rows leave the server.
// Both original sources are authoritative, including historical corrections,
// direct punches, deletions and cross-month data. The caller brackets this
// operation with the existing live revision checks. Do not cache across users
// or infer unchanged months from dates alone.
function p79AttendanceMonthVersionsV1_(data) {
  const token = String(data.token || '');
  const months = data.months;
  if (!token) throw new Error('登入已失效');
  if (!Array.isArray(months) || !months.length || months.length > 120 ||
      new Set(months).size !== months.length ||
      months.some(m => typeof m !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(m))) {
    throw new Error('考勤月份版本參數不正確');
  }
  function digest(rows) {
    return Utilities.base64EncodeWebSafe(Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256, p79MonthRowCanonical_(rows),
      Utilities.Charset.UTF_8)).replace(/=+$/, '');
  }
  const versions = {};
  for (const month of months) {
    const pair = {};
    for (const [key, action] of [['history','getAttendanceMonthData'],['direct','getAttendanceMainDirect']]) {
      const snapshot = JSON.parse(p79SecureLegacyRead_({parameter:{action,month,token,gcToken:token}}).getContent());
      if (snapshot.ok !== true) return {ok:false,error:String(snapshot.error||'考勤月份核對失敗'),retryable:snapshot.retryable===true};
      if (snapshot.month !== month || !Array.isArray(snapshot.records)) return {ok:false,error:'正式考勤月份來源不完整'};
      pair[key] = digest(snapshot.records);
    }
    versions[month] = pair;
  }
  return {ok:true,attendanceMonthVersions:1,versions};
}
