'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('aqc-efficiency/index.html', 'utf8');
const start = html.indexOf('function normSheetLabel(');
const scope = html.indexOf('function workingSheetOperationScope(');
const end = html.indexOf('function parseWorkingSheetSummary(', scope);
assert(start > 0 && scope > start && end > scope);
const context = vm.createContext({});
vm.runInContext(html.slice(start, html.indexOf('\n}', start) + 2) + '\n' + html.slice(scope, end), context);

const rows = [
  ['', 'Empty', '', 13, 39, 0],
  ['', '', 'BAY NO', 'LADEN', '', '', '', 'EMPTY', '', '', '', 'IN HATCH\nSHIFT', '', 'SHIFT', '', 'RELOAD'],
  ['', '', '', 'DISCHARGE', '', 'LOAD', '', 'DISCHARGE', '', 'LOAD'],
  ['', '', '', "20'", "40'", "20'", "40'", "20'", "40'", "20'", "40'", "20'", "40'", "20'", "40'", "20'", "40'"],
  ['', '', 'AQC', 7902],
  ['', '', 'SUB', 30, 19, 55, 14, 3],
  ['', '', 'AQC', 7903],
  ['', '', 'SUB', 24, 33, 72, 66, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
  ['', '', 'AQC', 7905],
  ['', '', 'SUB', 28, 59, 4, 20, 0, 1, 0, 0, 0, 0, 0, 2]
];
const cranes = [5, 7, 9].map(sheetRow => ({sheetRow}));
const check = (sheet, total = 478) => context.workingSheetOperationScope(sheet, 245, 231, 0, 2, 2, 480, total, cranes);
const result = check(rows);
assert.equal(result.original.totalMoves, 478);
assert.equal(result.totalMoves, 430);
assert.equal(result.removedEmptyDischarge[20], 10);
assert.equal(result.removedEmptyDischarge[40], 38);
assert.deepEqual(Array.from(result.detail.subRows), [6, 8, 10]);
assert.equal(check(rows.slice(0, -1)), null);
assert.equal(check(rows, 479), null);
const loadMismatch = structuredClone(rows);
loadMismatch[5][5]++;
assert.equal(check(loadMismatch), null);
console.log('PASS: WS operation scope requires matching AQC subtotals and retains the original totals');
