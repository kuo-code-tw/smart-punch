'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const model=require('../assets/port79-monthly-dashboard.js');
const base={"workingNo":"1234567","vessel":"TEST","totalMoves":100,"totalContainers":90,"shiftMoves":10,"bundleDeduct":0,"hatches":2,"gph":22,"workingSheetSource":{"reportRecordIds":["R"]}},row={"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2};
for(const [patch,records,want] of [[{},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],""],[{"status":"異常","reviewReason":"正式異常"},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],"pending"],[{"status":"待核對"},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],"pending"],[{"shiftMoves":5},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],"error"],[{"bundleAudit":{"ok":false,"difference":3}},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],"pending"],[{},[],"pending"],[{},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":45,"hatches":2}],"pending"],[{},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":3}],"pending"],[{"totalContainers":100,"bundleDeduct":3},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],""],[{"gph":1},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],""]]){
 const report=model.analyzeVessels({shipMasters:[{...base,...patch}],records});
 const vessel=report.vessels[0];
 // Historical flags or incomplete evidence are review information, not confirmed red errors.
 const confirmedShiftError=want==='error';
 assert.equal(vessel.warningLevel,confirmedShiftError?'error':'');
 if(confirmedShiftError)assert(vessel.warningReasons.some(r=>r.includes('SHIFT 異常')));
 else assert.equal(vessel.warningReasons.length,0);
 if(want==='pending'||patch.status==='異常')assert(vessel.reviewReasons.length>0,'unverified information retained');
 if(patch.status)assert(vessel.reviewReasons.some(r=>r.includes('來源曾標記待核對／異常')));
 if(!records.length)assert(vessel.reviewReasons.some(r=>r.includes('尚未取得完整 WORKING REPORT')));
 if(records[0]?.load===45)assert(vessel.reviewReasons.some(r=>r.includes('Moves 95')));
 if(records[0]?.hatches===3)assert(vessel.reviewReasons.some(r=>r.includes('H/C 3')));
 assert.equal(report.moves,100);
}
const view=fs.readFileSync('assets/port79-reference-dashboard.js','utf8'),css=fs.readFileSync('assets/port79-reference-dashboard.css','utf8');
assert(view.includes('data-vessel-warning='));
assert(css.includes('tr[data-vessel-warning="error"] td'));
assert(!css.includes('tr[data-vessel-warning="pending"] td'),'unverified snapshots do not paint a confirmed warning color');
assert(view.includes('首頁核對資訊（非已確認異常）'),'review reasons are preserved in tooltip');
console.log('PASS home vessel warning levels and readonly totals');
