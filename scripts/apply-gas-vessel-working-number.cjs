'use strict';

const fs = require('node:fs');
const vm = require('node:vm');

function patch(source) {
  function replaceOnce(pattern, replacement, description) {
    const matches = source.match(new RegExp(pattern.source, 'g'));
    if (matches?.length !== 1) throw new Error('Cannot locate ' + description + ' in Code.gs');
    source = source.replace(pattern, replacement);
  }

  replaceOnce(
    /(?:\/\/ V66：僅將[^\n]*\n\/\/[^\n]*\n\/\/[^\n]*\n)?function gcOriginalWorkingNo_\(value\) \{\s*const no = String\(value == null \? '' : value\)\.trim\(\);\s*const m = no\.match\([^\n]*\);\s*return m \? m\[1\] : no;\s*\}/,
    "function gcOriginalWorkingNo_(value) {\n  return String(value == null ? '' : value).trim();\n}",
    'the V66 vessel identifier normalizer'
  );

  replaceOnce(
    /return JSON\.stringify\(\[no, String\(x\.voyageI \|\| ''\)\.trim\(\)\.toUpperCase\(\), String\(x\.voyageE \|\| x\.voyage \|\| ''\)\.trim\(\)\.toUpperCase\(\)\]\);/,
    "return JSON.stringify([no, gcVesselImportScope_(x), String(x.voyageI || '').trim().toUpperCase(), String(x.voyageE || x.voyage || '').trim().toUpperCase()]);",
    'the report batch identity'
  );

  replaceOnce(
    /function gcImportRecordNaturalKey_\(r\) \{/,
    `function gcVesselImportScope_(record) {
  const number = gcOriginalWorkingNo_(record.sourceWorkingNo ||
    (record.workingSheetSource || {}).sourceWorkingNo || record.workingNo);
  const wharf = String(record.wharf || '').toUpperCase().replace(/\\s+/g, '');
  return JSON.stringify([number, wharf]);
}

function gcImportRecordNaturalKey_(r) {`,
    'the report detail identity'
  );

  replaceOnce(
    /return JSON\.stringify\(\[no, String\(x\.voyageI \|\| ''\)\.trim\(\), String\(x\.voyageE \|\| ''\)\.trim\(\), date, person, aqc, shift, start\]\);/,
    "return JSON.stringify([no, gcVesselImportScope_(x), String(x.voyageI || '').trim(), String(x.voyageE || '').trim(), date, person, aqc, shift, start]);",
    'the report detail key'
  );

  const start = source.indexOf('function gcUpsertShipMaster_(ss, data) {');
  const end = source.indexOf('\nfunction ', start + 1);
  if (start < 0 || end < 0) throw new Error('Cannot locate vessel upload handler');
  const handler = source.slice(start, end);
  if (!/\bimportDetails\b/.test(handler)) {
    replaceOnce(
      /  const driveSummary = gcUpsertDriveShipSummaryRow_\(rowValues\);/,
      `  const driveSummary = gcUpsertDriveShipSummaryRow_(rowValues);
  const detailWrite = data.importDetails === true
    ? gcUpsertDriveRecordsByMonth_(ss, records) : {written: 0};`,
      'the vessel upload storage call'
    );
    replaceOnce(
      /workingNo: workingNo,\n    month: driveSummary\.month,/,
      "workingNo: workingNo,\n    importedDetails: detailWrite.written,\n    month: driveSummary.month,",
      'the vessel upload receipt'
    );
  }

  replaceOnce(
    /  const existingRows = sheets\.shipSheet\.getLastRow\(\) >= 2/,
    `  if (data.importDetails === true && (!Array.isArray(data.records) || !records.length ||
      records.some(function(record) {
        return gcOriginalWorkingNo_(record.workingNo) !== workingNo ||
          gcVesselImportScope_(record) !== gcVesselImportScope_(ship) ||
          !gcMonthKeyFromRecord_(record);
      }))) {
    throw new Error('匯入明細的作業編號、碼頭或日期與船舶主檔不符');
  }
  if (data.importDetails === true) {
    const stored = gcReadShipMasters_(sheets.shipSheet).find(function(master) {
      return master.workingNo === workingNo;
    });
    if (stored && gcVesselImportScope_(stored) !== gcVesselImportScope_(ship)) {
      throw new Error('作業編號已用於另一個來源或碼頭，請重新讀取船舶資料');
    }
    if (stored && gcShipImportBatchTime_(stored) > gcShipImportBatchTime_(ship)) {
      throw new Error('已有較新的船舶匯入資料，請重新讀取');
    }
  }
  const existingRows = sheets.shipSheet.getLastRow() >= 2`,
    'the vessel upload validation point'
  );

  new vm.Script(source, {filename: 'Code.gs'});
  return source;
}
module.exports = patch;

if (require.main === module) {
  const [, , input, output] = process.argv;
  if (!input || !output || input === output) throw new Error('Usage: node scripts/apply-gas-vessel-working-number.cjs Code.gs PatchedCode.gs');
  fs.writeFileSync(output, patch(fs.readFileSync(input, 'utf8')));
}
