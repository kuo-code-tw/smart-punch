const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const input=process.argv[2],output=process.argv[3];
if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('Usage: node scripts/apply-gas-hr-cloud-delete.cjs current-Code.gs patched-Code.gs (distinct paths)');
const source=fs.readFileSync(input,'utf8');
const old="function hrDeleteEmployeeSecure_(ss, data) {\n  gcRequireSystemPermission_(ss, data.token || data.userToken || data.gcToken || '', 'hr', 'manage');\n  throw new Error('人資主檔不再使用刪除員工；請改用「辦理離職」，以保留考勤、請假、排班與效率歷史資料');\n}";
const replacement=fs.readFileSync(path.join(__dirname,'../backend/hr-cloud-employee-delete.gs'),'utf8').trim();
const normalized=source.replace(/\r\n/g,'\n');
if(normalized.split(old).length!==2)throw Error('Current source does not match the known disabled handler; inspect and adapt manually.');
for(const name of ['deleteEmployee_','hrFindEmployee_','gcRequireSystemPermission_','gcRequireActionPermission_','p79CanReadScopedEmployee_','isDeletedEmployeeId_','findEmployeeRowByEmpId_','p79IsEmployeeMasterMutationAction_'])if(!normalized.includes('function '+name+'('))throw Error('Missing dependency '+name);
let patched=normalized.replace(old,()=>replacement);

const hrUpsertStart = 'function hrUpsertEmployeeSecure_(ss, data) {';
const restoreStart = '  let restoredDeletedEmployee = false;\n  if (newEmpId';
const restoreEnd = '\n  const sheet = ensureSheet_(ss, SHEET_EMPLOYEES, EMPLOYEE_HEADERS);';
const restoreStartIndex = patched.indexOf(restoreStart);
const restoreEndIndex = patched.indexOf(restoreEnd, restoreStartIndex);
if (patched.split(hrUpsertStart).length !== 2 || patched.split(restoreStart).length !== 2 ||
    restoreEndIndex < restoreStartIndex || restoreEndIndex - restoreStartIndex > 650 ||
    !patched.slice(restoreStartIndex, restoreEndIndex).includes('removeDeletedEmployeeTombstone_(ss, newEmpId);')) {
  throw Error('Current GAS upsert guards differ; inspect and adapt manually.');
}
patched = patched.slice(0, restoreStartIndex) + `  const restoredDeletedEmployee = false;
  if (newEmpId !== 'ADMIN' && isDeletedEmployeeId_(ss, newEmpId)) {
    return {
      ok: true,
      ignoredDeleted: true,
      empId: newEmpId,
      message: '此工號已永久刪除，已忽略重新上傳'
    };
  }` + patched.slice(restoreEndIndex);
const organizationChange = '  p79RecordOrganizationChange_(incoming,existing,session.empId);';
if (patched.split(organizationChange).length !== 2 || patched.indexOf(organizationChange) < patched.indexOf(hrUpsertStart)) {
  throw Error('Current GAS HR organization audit call differs; inspect and adapt manually.');
}
patched = patched.replace(organizationChange, () => `  if ([originalEmpId, normalizeEmpId_(incoming.empId)].some(id => id && id !== 'ADMIN' && isDeletedEmployeeId_(ss, id))) {
    throw new Error('此工號已永久刪除，請重新讀取雲端人員清單');
  }
` + organizationChange);

new vm.Script(patched,{filename:output});
fs.writeFileSync(output,patched,{flag:'wx'});
console.log('Patched source syntax checked; deploy only after sandbox integration tests.');
