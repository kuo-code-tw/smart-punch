// Replace the existing disabled hrDeleteEmployeeSecure_ body; do not append a duplicate.
// The existing doPost employee-master lock, auth revision and sync revision remain in force.
function hrDeleteEmployeeSecure_(ss, data) {
  const token = data.token || data.userToken || data.gcToken || '';
  const session = gcRequireSystemPermission_(ss, token, 'hr', 'manage');
  gcRequireActionPermission_(ss, token, 'hr', 'people.edit');
  const empId = normalizeEmpId_(data.empId);
  if (!empId || data.confirmEmpId !== empId) throw new Error('請輸入正確工號確認永久刪除');
  if (BUILTIN_ADMIN_IDS.indexOf(empId) >= 0 || normalizeEmpId_(session.empId) === empId)
    throw new Error('不可刪除內建管理員或目前登入的帳號');
  const target = hrFindEmployee_(ss, empId);
  if (!target) throw new Error('找不到員工，請重新整理確認');
  if (!p79CanReadScopedEmployee_(session, 'hr', target)) throw new Error('超出人資資料權限範圍');
  const actorRole = normalizeText_(session.adminRole).toLowerCase();
  const targetRole = normalizeText_(target.adminRole).toLowerCase();
  if (targetRole === 'superadmin' || (targetRole === 'admin' && actorRole !== 'superadmin'))
    throw new Error('此管理員帳號不可由目前帳號刪除');
  const result = deleteEmployee_(ss, {empId: empId});
  const sheet = ensureSheet_(ss, SHEET_EMPLOYEES, EMPLOYEE_HEADERS);
  if (!result || result.ok !== true || !isDeletedEmployeeId_(ss, empId) || findEmployeeRowByEmpId_(sheet, empId) !== -1)
    throw new Error('雲端員工主檔尚未確認永久刪除');
  return result;
}
