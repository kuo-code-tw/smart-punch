'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('aqc-efficiency/index.html','utf8'),home=fs.readFileSync('assets/port79-home-analytics.js','utf8');
function slice(src,start,end){const a=src.indexOf('function '+start+'('),b=src.indexOf('function '+end+'(',a+1);assert(a>=0&&b>a);return src.slice(a,b).trim();}
const shared=slice(html,'parseBundleRemark','bundleFormatRuleKey');
assert.equal(shared,slice(home,'parseBundleRemark','applyBundleDeductionToWorkingReport'),'homepage and vessel parser must be identical');
const c={num:x=>Number(x)||0,localStorage:{getItem:()=>'[]'},XLSX:{utils:{sheet_to_json:ws=>ws.rows}}};
vm.createContext(c);
for(const pair of [['parseBundleRemark','bundleFormatRuleKey'],['bundleFormatRuleKey','openBundleSettingsDialog'],['scanWorkbookBundleEvidence','buildBundleImportAudit'],['buildBundleImportAudit','buildBundleImportAuditMetadata'],['workingSheetBundleInfo','repairBundleRecordsFromRemarks']]) vm.runInContext(slice(html,...pair),c);
function counts(s){return JSON.parse(JSON.stringify(c.parseBundleRemark(s).counts));}
for(const s of ['8FE/2BN','2bn／8 fe','８FE/2BN'.normalize('NFKC')]){
 const p=c.parseBundleRemark(s);assert.equal(p.pending,true,s);assert.deepEqual(counts(s),{FE:8,BN:2});assert.equal(p.items.length,0);
}
for(const s of ['3BN/12FL','12fl／3 bn']){const p=c.parseBundleRemark(s);assert.equal(p.pending,false,s);assert.equal(p.deduct,9);assert.deepEqual(counts(s),{BN:3,FL:12});}
assert.equal(c.parseBundleRemark('8FL/2BN/12FR/3BN').deduct,15);
assert.deepEqual(counts('3BN/2BN/8FR/12FL'),{BN:5,FR:8,FL:12});
assert.equal(c.parseBundleRemark('3BN/2BN/8FR/12FL').deduct,15);
assert.deepEqual(counts('8FE/2BN/3FE/5XX'),{FE:11,BN:2,XX:5});
assert.equal(c.parseBundleRemark('8FE/2BN/12FL').pending,true);
assert.equal(c.applyBundleDeductionToWorkingReport(30,0,'8FE/2BN').bundleDeduct,null);
assert.equal(c.applyBundleDeductionToWorkingReport(30,0,'3BN/12FL').disc,21);
const old={disc:24,load:0,rawDisc:30,rawLoad:0,bundleDeduct:6,bundleRemark:'8FE/2BN'};
const effective=c.effectiveBundleRecord(old);assert.equal(effective.pending,true);assert.equal(effective.disc,24);assert.equal(effective.bundleDeduct,6);assert.equal(old.bundleRemark,'8FE/2BN');
assert.equal(c.effectiveBundleRecord({disc:30,note:'8FE/2BN'}).bundleDeduct,null);
assert.match(c.bundleDisplayLabel(effective),/8FE.*2BN.*待核對/);
const row=Array(20).fill('');row[19]='8FE/2BN';
const scan=c.scanWorkbookBundleEvidence({Sheets:{'WORKING REPORT':{rows:[row]}}});
assert.equal(scan.suspicious.length,1);assert.deepEqual(JSON.parse(JSON.stringify(scan.suspicious[0].counts)),{FE:8,BN:2});
assert.equal(c.normalizeConfiguredBundleRemark('8FE/2BN',[{text:'8FE/2BN',bn:2,fl:8}]),'2BN/8FL');
const sheet=c.workingSheetBundleInfo({rows:[['BUNDLE'],['組數/櫃數','8FE/2BN']]});assert.equal(sheet.pending,true);
const sheet2=c.workingSheetBundleInfo({rows:[['BUNDLE'],['組數/櫃數','3BN/12FL']]});assert.equal(sheet2.deduct,9);
console.log('PASS arbitrary codes: known formulas, unknown code counts, repeat/order, source audit, history and explicit settings; no assumed FE ratio');
