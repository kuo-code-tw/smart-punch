const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function patchGAS(source) {
  function replaceOnce(before, after) {
    if (source.split(before).length !== 2) {
      throw Error('Unexpected GAS source near ' + before.split('\n')[0]);
    }
    source = source.replace(before, () => after);
  }

  replaceOnce("  const session = gcRequireActionPermission_(ss, data.token || data.userToken || data.gcToken || '', 'hr', existingPreview ? 'people.edit' : 'people.create');", `  const writeMode = data.writeMode || '';
  if (writeMode && writeMode !== 'create' && writeMode !== 'edit') throw new Error('無效的人員儲存方式');
  const creating = writeMode === 'create';
  const session = gcRequireActionPermission_(ss, data.token || data.userToken || data.gcToken || '', 'hr',
    creating || (!writeMode && !existingPreview) ? 'people.create' : 'people.edit');
  if (creating && (existingPreview || originalPreview !== normalizeEmpId_(incomingPreview.empId))) {
    throw new Error('工號已存在或新增工號不符，請重新讀取雲端人員清單');
  }
  if (writeMode === 'edit' && !existingPreview) throw new Error('員工已不存在，請重新讀取雲端人員清單');`);

  const oldGuard = /  \/\/ v2026\.10\.01：\n  \/\/ hrUpsertEmployee[^]*?(?=  p79RecordOrganizationChange_\(incoming,existing,session\.empId\);)/;
  const oldBlock = source.match(oldGuard)?.[0];
  if (!oldBlock || !oldBlock.includes('此工號已永久刪除') || oldBlock.length > 700) {
    throw Error('Unexpected HR restore guard');
  }
  replaceOnce(oldBlock, `  const newEmpId = normalizeEmpId_(incoming.empId);
  if (!newEmpId) throw new Error('缺少員工工號');
  const employeeSheet = ensureSheet_(ss, SHEET_EMPLOYEES, EMPLOYEE_HEADERS);
  if (originalEmpId !== newEmpId && findEmployeeRowByEmpId_(employeeSheet, newEmpId) >= 2) {
    throw new Error('工號已被其他員工使用');
  }
  const restoreDeletedEmployee = creating && !existing && originalEmpId === newEmpId;
  if (!restoreDeletedEmployee && [originalEmpId, newEmpId].some(id => id && id !== 'ADMIN' && isDeletedEmployeeId_(ss, id))) {
    throw new Error('此工號已永久刪除，請從人資員工新增或確認 Excel 匯入後重新建立');
  }
  const attendanceKey = value => {
    const text = normalizeText_(value);
    return /^\\d+$/.test(text) ? text.replace(/^0+(?=\\d)/, '') : text;
  };
  const attendanceNo = attendanceKey(incoming.attNo);
  if (attendanceNo && (!existing || attendanceNo !== attendanceKey(existing.attNo)) && employeeSheet.getLastRow() >= 2) {
    const ids = employeeSheet.getRange(2, 1, employeeSheet.getLastRow() - 1, 2).getDisplayValues();
    if (ids.some(([attNo, empId]) => normalizeEmpId_(empId) !== originalEmpId && attendanceKey(attNo) === attendanceNo)) {
      throw new Error('考勤號已被其他員工使用');
    }
  }
`);
  replaceOnce('    employee: incoming,\n    restoreDeletedEmployee: restoreDeletedEmployee\n  });', '    employee: incoming\n  }, restoreDeletedEmployee);');
  replaceOnce('function upsertEmployee_(ss, data) {', 'function upsertEmployee_(ss, data, allowDeletedEmployeeCreate) {');
  replaceOnce("  const restoredDeletedEmployee = false;\n  if (newEmpId !== 'ADMIN' && isDeletedEmployeeId_(ss, newEmpId)) {", `  const tombstoned = newEmpId !== 'ADMIN' && isDeletedEmployeeId_(ss, newEmpId);
  const restoredDeletedEmployee = tombstoned && allowDeletedEmployeeCreate === true && originalEmpId === newEmpId;
  if (tombstoned && !restoredDeletedEmployee) {`);
  replaceOnce('  const existed = row >= 2;\n  if (!existed) employee.deviceId', "  const existed = row >= 2;\n  if (restoredDeletedEmployee && existed) throw new Error('工號已存在，請重新讀取雲端人員清單');\n  if (!existed) employee.deviceId");
  replaceOnce('  if (originalEmpId && originalEmpId !== newEmpId) {\n    const duplicateOldRow', `  if (restoredDeletedEmployee) {
    try {
      SpreadsheetApp.flush();
      removeDeletedEmployeeTombstone_(ss, newEmpId);
      if (isDeletedEmployeeId_(ss, newEmpId)) throw new Error('未能解除此工號的刪除標記');
    } catch (error) {
      if (isDeletedEmployeeId_(ss, newEmpId)) sheet.deleteRow(row);
      throw error;
    }
  }

  if (originalEmpId && originalEmpId !== newEmpId) {
    const duplicateOldRow`);
  return source;
}

if (require.main === module) {
  const [, , input, output] = process.argv;
  if (!input || !output || path.resolve(input) === path.resolve(output)) {
    throw Error('Usage: node scripts/apply-gas-hr-employee-recreate.cjs current-Code.gs patched-Code.gs');
  }
  const patched = patchGAS(fs.readFileSync(input, 'utf8').replace(/\r\n/g, '\n'));
  new vm.Script(patched, {filename: output});
  fs.writeFileSync(output, patched, {flag: 'wx'});
}

module.exports = patchGAS;
