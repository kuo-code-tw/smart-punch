'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {patch}=require('../scripts/apply-gas-v170-actual-punch.cjs');
const core=fs.readFileSync('backend/night-cover-dual-date-v108-core.gs','utf8');
const expected=core.replace('actualPunchCoverV1:true,actualPunchFormalEditV1:true},report:',
 'authoritativeOvertimePunchesV1:true,mixedLeaveCoverReconciliationV1:true,leaveCoverIntegrityV1:true,actualPunchCoverV1:true,actualPunchFormalEditV1:true},report:');
assert.notEqual(expected,core);
let baseline=expected.replace(',actualPunchCoverV1:true,actualPunchFormalEditV1:true},report:','},report:');
for(const name of ['formal-actual-punch-edit','actual-punch-cover']){
 const content=fs.readFileSync('scripts/apply-gas-'+name+'.cjs','utf8');
 const operations=JSON.parse(content.slice(content.indexOf('const ops=[')+10,content.indexOf('\n];')+2));
 if(name==='actual-punch-cover')operations.pop();
 for(const [before,after] of operations.reverse()){
  assert.equal(baseline.split(after).length,2);
  baseline=baseline.replace(after,()=>before);
 }
}
assert.equal(patch(baseline),expected);
const repositoryComments=' // New two-person leave cover is two explicit same-day four-hour periods.\n'+
 ' // Keep the old adjacent-day rule for previously created historical reports.\n';
assert.ok(baseline.includes(repositoryComments));
assert.equal(patch(baseline.replace(repositoryComments,'')),expected.replace(repositoryComments,''));
assert.throws(()=>patch(expected),/unpatched/);
assert.throws(()=>patch(baseline.replace('leaveCoverIntegrityV1:true','unknown:true')),/version 170/);
assert.throws(()=>patch(baseline.replace('function p79DirectRosterAdjustmentV1_(', 'function unexpected(')),/source differs/);
console.log('PASS two-stage GAS patch preserves intervening capabilities and rejects incompatible or already patched source');
