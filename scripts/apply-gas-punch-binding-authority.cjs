'use strict';

const fs = require('node:fs');

function apply(source) {
  const changes = [
    ['function p79GetEmployeeMasterCached_(ss) {', 'function p79GetEmployeeMasterCached_(ss, forceFresh) {'],
    ["  const cached = p79FastCacheGetJson_(cacheKey);\n  if (cached && Array.isArray(cached.employees)) {", "  const cached = forceFresh ? null : p79FastCacheGetJson_(cacheKey);\n  if (cached && Array.isArray(cached.employees)) {"],
    ['  let employees = p79GetEmployeeMasterCached_(ss);\n  const viewerEmpId', '  let employees = p79GetEmployeeMasterCached_(ss, forceFresh);\n  const viewerEmpId'],
    ["  const sourceHasDeviceId = !!(source && Object.prototype.hasOwnProperty.call(source, 'deviceId'));\n", ''],
    ["    // deviceId 特別處理：\n    // 前端「沒有提供 deviceId」才沿用舊值；\n    // 若明確提供 deviceId:''，就是管理員要求解除綁定，絕不能又把舊值補回。\n    if (!sourceHasDeviceId && existing.deviceId) {\n      employee.deviceId = existing.deviceId;\n    }", "    // 只有專用的綁定與解綁流程可以修改裝置欄位。\n    employee.deviceId = existing.deviceId;"],
    ['  const values = [employeeToRow_(employee)];\n  const existed = row >= 2;', "  const existed = row >= 2;\n  if (!existed) employee.deviceId = '';\n  const values = [employeeToRow_(employee)];"],
    ["    // 關鍵修正：某台手機／電腦若傳來空白 deviceId，\n    // 絕不能把 Google Sheet 已經存在的手機綁定清掉。\n    if (!normalizeText_(normalized.deviceId) && normalizeText_(existing.deviceId)) {\n      normalized.deviceId = existing.deviceId;\n    }", "    // 舊版同步可能攜帶過期裝置 ID，包含已解綁的裝置。\n    normalized.deviceId = existing.deviceId || '';"],
    ["  if (x === y) return true;\n  const px = p79DeviceFingerprintPrefix_(x);\n  const py = p79DeviceFingerprintPrefix_(y);\n  return !!px && px === py;", '  return x === y;'],
    ["  // Safari / 加入主畫面可能只改變隨機尾碼；同一硬體指紋不可誤判成另一支手機。", '  // 完整的裝置識別碼才可辨識原有綁定。']
  ];
  for (const [before, after] of changes) {
    if (source.split(before).length !== 2) throw Error('Production source differs at: ' + before.split('\n')[0]);
    source = source.replace(before, after);
  }
  return source;
}

module.exports = {apply};
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || input === output) throw Error('Provide distinct input and output paths');
  fs.writeFileSync(output, apply(fs.readFileSync(input, 'utf8')));
}
