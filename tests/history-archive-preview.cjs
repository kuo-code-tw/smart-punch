const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const context = vm.createContext({ normalizeId_: value => String(value ?? '').trim() });
vm.runInContext(readFileSync('backend/history-archive-preview.gs', 'utf8'), context);
const compare = (source, destination, deleted = {}) =>
  JSON.parse(JSON.stringify(context.p79CompareArchiveAttendanceRows_(source, destination, deleted)));

const header = ['ID', '備註'];
const source = [header, ['same', ''], ['conflict', 'before'], ['missing'], ['removed'], ['', 'no id'], ['duplicate'], ['duplicate']];
const destination = [header, ['same'], ['conflict', 'after'], ['removed'], ['duplicate']];
assert.deepEqual(compare(source, destination, { removed: true }), {
  rows: 7, exact: 1, conflicts: 3, missing: 1, blocked: 1, unidentified: 1, comparable: true, duplicateConflicts: 2, differenceFields: [{column:2,field:"備註",count:1}]
});
assert.deepEqual(compare([header, ['a']], [header, ['a'], ['a']]), {
  rows: 1, exact: 0, conflicts: 1, missing: 0, blocked: 0, unidentified: 0, comparable: true, duplicateConflicts: 1, differenceFields: []
});
assert.equal(compare(source, [['ID', '日期'], ['same']]).comparable, false);
assert.equal(compare(source, null).exact, 0);
console.log('PASS archived attendance preview: exact comparison, conflicts, missing IDs, deletion protection and destination validation');

const home = readFileSync('index.html', 'utf8');
assert.equal((home.match(/id="cardHistoryArchive"/g) || []).length, 1);
assert.match(home, /archiveCard\.hidden=!\(role==='superadmin'/);

async function checkHomepage() {
  const nodes = new Map([
    ['cardHistoryArchive', { disabled:false, hidden:true }],
    ['p79HistoryArchiveDialog', { showModal() { this.open = true; } }],
    ['p79HistoryArchiveStatus', {}],
    ['p79HistoryArchiveEntries', {
      items:[],
      replaceChildren() { this.items = []; },
      append(node) { this.items.push(node.textContent); }
    }]
  ]);
  let requests = 0;
  let v2=false;
  const scope = vm.createContext({
    Date:class extends Date {constructor(){super('2026-12-27T00:00:00Z');}},
    $: key => nodes.get(key),
    document: { createElement: () => ({}) },
    getToken: () => 'synthetic',
    GAS_URL: 'https://example.invalid',
    URLSearchParams,
    fetchTimeout: async (_url, options) => {
      requests++;
      assert.equal(options.method, 'POST');
      assert.equal(options.body.get('token'), 'synthetic');
      return {};
    },
    readJson: async () => ({
      ok:true, mode:'preview', ...(v2?{archivePreviewVersion:2,currentMonth:'2026-12',previousMonth:'2026-11',previousMonthState:'annualOnly'}:{}),
      entries:[{ ...compare(source, destination), source:'115-10月出勤表', month:'2026-10', destination:'115年度出勤資料' },{...compare([header,['a']],[header,['a']]),source:'115-09月出勤表',month:'2026-09',destination:'annual'},{...compare(source,destination),source:'115-12月出勤表',month:'2026-12',destination:'annual'}]
    })
  });
  const start = home.indexOf('async function p79PreviewHistoryArchive()');
  vm.runInContext(home.slice(start, home.indexOf('function buildSsoHref(', start)), scope);
  await scope.p79PreviewHistoryArchive();
  assert.equal(requests, 0);
  const button = nodes.get('cardHistoryArchive');
  button.hidden = false;
  await Promise.all([scope.p79PreviewHistoryArchive(), scope.p79PreviewHistoryArchive()]);
  assert.equal(requests, 1);
  assert.equal(button.disabled, false);
  assert.equal(nodes.get('p79HistoryArchiveDialog').open, true);
  assert.match(nodes.get('p79HistoryArchiveEntries').items[0], /115-10月出勤表.*7 筆.*115年度出勤資料/);
  assert.equal(nodes.get('p79HistoryArchiveEntries').items.length,1,'hide fully consistent months and never archive current month');
  assert.match(nodes.get('p79HistoryArchiveStatus').textContent,/目前 2026-12.*上月 2026-11.*不能據此認定已歸檔/);
  v2=true;await scope.p79PreviewHistoryArchive();
  assert.match(nodes.get('p79HistoryArchiveStatus').textContent,/年度庫有分頁.*尚無來源可核對/);
  assert.match(nodes.get('p79HistoryArchiveEntries').items[0],/差異欄位：備註.*1 筆.*重複 ID 衝突 2 筆/);
  console.log('PASS homepage archive preview: hidden entry, POST, single in-flight request and result rendering');
}

checkHomepage().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

const { apply } = require('../scripts/apply-gas-history-archive-preview.cjs');
const base = `function doPost(e) {
  let action='';
  let parsedData=null;
  try { parsedData=parsePostData_(e); action=normalizeAction_(parsedData); } catch(ignore) {} if(action==='yardAccountRead') return jsonOutput({legacy:true});
}`;
const patched = apply(base, 'synthetic-folder-identifier');
assert.throws(() => apply(patched, 'synthetic-folder-identifier'), /路由已存在/);
assert.throws(() => apply(base + base, 'synthetic-folder-identifier'), /唯一相容/);
let mockMonth='2026-12';
let folderCalls = 0;
let idReads = 0;
const sheet = (name, rows) => ({getName:() => name, getDataRange:() => ({getValues:() => rows})});
const month = '115-10月出勤表';
const main = {
  getId:() => 'main',
  getSheets:() => [sheet(month, source), sheet('115-12月出勤表', [])],
  getSheetByName:() => ({removed:true})
};
const routeRuntime = vm.createContext({
  getSpreadsheet_: () => main,
  p79HistoryBackupSession_: (_main, token) => { if (token !== 'admin') throw Error('需要管理權限'); },
  parsePostData_: e => Object.fromEntries(new URLSearchParams(e.postData.contents)),
  normalizeAction_: data => data.action,
  normalizeId_: value => String(value ?? '').trim(),
  jsonOutput: value => value,
  p79ExistingPermanentDeletedSheet_: () => ({}),
  p79DeletedIdsFromSheet_: input => { idReads++; return input; },
  SHEET_DELETED_RECORDS:'已刪除考勤',
  Utilities:{formatDate:() => mockMonth},
  MimeType:{GOOGLE_SHEETS:'google-sheets'},
  DriveApp:{getFolderById:id => {
    folderCalls++;
    assert.equal(id, 'synthetic-folder-identifier');
    return {getFilesByName:name => {
      assert.equal(name, '115年度出勤資料');
      let available = true;
      return {
        hasNext:() => available,
        next:() => {
          available = false;
          return {isTrashed:() => false, getMimeType:() => 'google-sheets', getId:() => 'annual'};
        }
      };
    }};
  }},
  SpreadsheetApp:{openById:id => {
    assert.equal(id, 'annual');
    return {getId:() => id, getName:() => '115年度出勤資料', getSheetByName:name => [month,'115-11月出勤表'].includes(name)?sheet(name, destination):null};
  }}
});
vm.runInContext(patched, routeRuntime);
const post = fields => routeRuntime.doPost({postData:{contents:new URLSearchParams(fields).toString()}});
assert.equal(post({action:'yardAccountRead'}).legacy, true);
assert.equal(post({action:'historyArchivePreview',token:'employee'}).ok, false);
assert.equal(folderCalls, 0);
assert.equal(idReads, 0);
const report = post({action:'historyArchivePreview',token:'admin'});
assert.equal(report.ok, true);
assert.equal(report.entries.length, 1);
assert.equal(report.entries[0].blocked, 1);
assert.equal(report.currentMonth,'2026-12');
assert.equal(report.previousMonth,'2026-11');
assert.equal(report.previousMonthState,'annualOnly');
assert.equal(report.archivePreviewVersion,2);
assert.equal(report.entries[0].destination, '115年度出勤資料 / '+month);
// January rollover must check the preceding ROC year and not compare current or future main sheets.
mockMonth='2027-01';
const january=post({action:'historyArchivePreview',token:'admin'});
assert.equal(january.currentMonth,'2027-01');assert.equal(january.previousMonth,'2026-12');
assert.equal(january.previousMonthState,'sourcePresent');
assert.equal(january.entries.length,2);
assert(!JSON.stringify(compare(source,destination)).includes('before'),'aggregate diagnostics never expose old cell values');
console.log('PASS Apps Script route: form POST, authorization before data access, legacy route and month cutoff');
