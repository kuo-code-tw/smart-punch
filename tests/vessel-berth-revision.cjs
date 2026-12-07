const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const v=require('../assets/port79-vessel-versions.js');
const html=fs.readFileSync('aqc-efficiency/index.html','utf8');
const old={workingNo:'5260276',sourceWorkingNo:'5260276',vessel:'WAN HAI TEST',voyageI:'N078',voyageE:'S079',wharf:'80L',firstDate:'2026-12-06',lastDate:'2026-12-06',totalContainers:592,totalMoves:648,hatches:16,shiftMoves:56,workingSheetImportedAt:'2026-12-06T01:00:00Z',sourceFileName:'WAN HAI TEST 80L.xlsx'};
const next={...old,workingNo:'5260676',wharf:'80W',workingSheetImportedAt:'2026-12-06T02:00:00Z',sourceFileName:'WAN HAI TEST 80W.xlsx'};
assert(v.berthRevision(old,next));assert.equal(v.collapse([old,next]).rows[0].wharf,'80W');assert.equal(v.collapse([old,next]).rows.length,1);
assert.equal(v.collapse([next,old]).rows[0].wharf,'80W');
assert.equal(v.collapse([old,{...next,workingNo:old.workingNo}]).rows.length,1);
for(const other of [{...next,sourceWorkingNo:'5260676'},{...next,totalContainers:30},{...next,sourceFileName:'WAN HAI TEST 第二靠.xlsx'},{...next,voyageE:'S080'},{...next,lastDate:'2026-12-07'},{...next,sourceFileName:'unrelated.xlsx'}])assert.equal(v.collapse([old,other]).rows.length,2);
const names=['originalNumericWorkingNo','importSourceWorkingNo','sameShipMasterJob','vesselImportCallNumber','sameOriginalImportJob','sameVoyageForMasters','sameImportJobCoreLoose','sameImportSourceJobLoose','nextDistinctWorkingNo','resolveImportWorkingNo'];
const c={window:{P79VesselVersionView:v},shipMasters:[old],num:x=>Number(x)||0,normalizeShipText:x=>String(x||'').trim().toUpperCase()};vm.createContext(c);
for(const name of names){const a=html.indexOf('function '+name+'('),b=html.indexOf('\n}',a);assert(a>=0&&b>a);vm.runInContext(html.slice(a,b+2),c);}
const resolved=c.resolveImportWorkingNo({...next,workingNo:old.workingNo},[{workDate:'2026-12-06'}],next.sourceFileName);
assert.equal(resolved.effectiveNo,old.workingNo);assert.equal(resolved.berthCorrection.wharf,'80L');
assert.equal(c.resolveImportWorkingNo({...next,workingNo:old.workingNo},[{workDate:'2026-12-06'}],'第二靠.xlsx').effectiveNo,old.workingNo+'-CALL2');
assert.match(html,/replaceScopes\.has\(shipMasterKey\(r\)\)/);assert.match(html,/workloadSheetAudit\(master,fresh\)\.status!=='match'/);
console.log('PASS berth correction reuses original job; real split operations and independent calls preserved');
