'use strict';

const { readFileSync, writeFileSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { Script } = require('node:vm');

function apply(source, attendanceFolderId) {
  if (!/^[A-Za-z0-9_-]{15,}$/.test(attendanceFolderId || '')) {
    throw Error('需要既有年度出勤資料夾 ID');
  }
  if (source.includes('p79HistoryArchivePreview_') || source.includes("'historyArchivePreview'")) {
    throw Error('歸檔預檢路由已存在');
  }
  const anchor = /function doPost\(e\)\s*\{\s*let action\s*=\s*'';\s*let parsedData\s*=\s*null;\s*try\s*\{\s*parsedData\s*=\s*parsePostData_\(e\);\s*action\s*=\s*normalizeAction_\(parsedData\);\s*\}\s*catch\s*\(ignore\)\s*\{\s*\}/g;
  if ([...source.matchAll(anchor)].length !== 1) throw Error('找不到唯一相容的正式 doPost 入口');
  const route = `
  if (action === 'historyArchivePreview') {
    try {
      return jsonOutput(p79HistoryArchivePreview_(parsedData));
    } catch (error) {
      return jsonOutput({ok:false, error:String(error.message || error)});
    }
  }
`;
  const module = readFileSync(join(__dirname, '../backend/history-archive-preview.gs'), 'utf8')
    .replace('__P79_ARCHIVE_ATTENDANCE_FOLDER__', attendanceFolderId);
  const result = source.replace(anchor, match => match + route) + '\n\n' + module;
  new Script(result);
  return result;
}

if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || resolve(input) === resolve(output)) {
    throw Error('Usage: node scripts/apply-gas-history-archive-preview.cjs INPUT.gs OUTPUT.gs');
  }
  writeFileSync(output, apply(readFileSync(input, 'utf8'), process.env.P79_ARCHIVE_ATTENDANCE_FOLDER_ID), {flag:'wx'});
}

module.exports = { apply };
