'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function apply(source) {
  if (source.includes('p79BackupAttendanceJobTitles_')) throw Error('職稱備份補丁已存在');
  const replace = (before, after, count = 1) => {
    if (source.split(before).length !== count + 1) throw Error('正式備份版本不相容：' + before);
    source = source.split(before).join(after);
  };
  replace("  tables.sort(function(a,b){return (a.book+'|'+a.name).localeCompare(b.book+'|'+b.name);});",
    "  if(group.type==='attendance')p79BackupAttendanceJobTitles_(ss,tables);\n  tables.sort(function(a,b){return (a.book+'|'+a.name).localeCompare(b.book+'|'+b.name);});");
  replace('v=p79AllBackupReadable_(t,group.type),width=v[0].length;',
    'v=t.attendanceTitleView||p79AllBackupReadable_(t,group.type),width=v[0].length;');
  replace('p79AllBackupHash_(t.values)', 'p79BackupAttendanceTableHash_(t)', 2);
  const result = source + '\n' + fs.readFileSync(path.join(__dirname,'../backend/attendance-backup-job-title.gs'),'utf8');
  new vm.Script(result);
  return result;
}
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || path.resolve(input) === path.resolve(output)) throw Error('請提供不同的輸入與輸出檔案');
  fs.writeFileSync(output, apply(fs.readFileSync(input,'utf8')), {flag:'wx'});
}
module.exports = {apply};
