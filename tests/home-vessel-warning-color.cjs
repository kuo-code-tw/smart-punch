'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const model=require('../assets/port79-monthly-dashboard.js');
const base={"workingNo":"1234567","vessel":"TEST","totalMoves":100,"totalContainers":90,"shiftMoves":10,"bundleDeduct":0,"hatches":2,"gph":22,"workingSheetSource":{"reportRecordIds":["R"]}},row={"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2};
for(const [patch,records,want] of [[{},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],""],[{"status":"異常","reviewReason":"正式異常"},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],"error"],[{"status":"待核對"},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],"pending"],[{"shiftMoves":5},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],"error"],[{"bundleAudit":{"ok":false,"difference":3}},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],"pending"],[{},[],"pending"],[{},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":45,"hatches":2}],"pending"],[{},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":3}],"pending"],[{"totalContainers":100,"bundleDeduct":3},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],""],[{"gph":1},[{"id":"R","source":"working-report","workingNo":"1234567","disc":50,"load":50,"hatches":2}],""]]){
 const report=model.analyzeVessels({shipMasters:[{...base,...patch}],records});
 assert.equal(report.vessels[0].warningLevel,want);
 assert.equal(report.moves,100);
}
const view=fs.readFileSync('assets/port79-reference-dashboard.js','utf8'),css=fs.readFileSync('assets/port79-reference-dashboard.css','utf8');
assert(view.includes('data-vessel-warning='));
assert(css.includes('tr[data-vessel-warning="error"] td'));
assert(css.includes('tr[data-vessel-warning="pending"] td'));
console.log('PASS home vessel warning levels and readonly totals');
