'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('aqc-efficiency/index.html','utf8');
const slice=(start,end)=>{
 const i=html.indexOf('function '+start+'('),j=html.indexOf('function '+end+'(',i+1);
 assert(i>=0&&j>i,'missing production '+start);
 return html.slice(i,j);
};
let saved=JSON.stringify([{text:'特別併吊',bn:3,fl:12}]);
const c={
 num:x=>Number(x)||0,
 localStorage:{getItem:()=>saved},
 XLSX:{utils:{sheet_to_json:ws=>ws.rows}},
 normSheetLabel:x=>String(x||'').trim().toUpperCase(),
 gcExcelDurationMinutes:()=>0,
 isWorkingReportOperationRow:r=>Boolean(r?.[4]&&r?.[1]&&r?.[3]),
 effectiveBundleRecord:x=>x
};
vm.createContext(c);
for(const pair of [['parseBundleRemark','scanWorkbookBundleEvidence'],
 ['scanWorkbookBundleEvidence','buildBundleImportAudit'],
 ['buildBundleImportAudit','buildBundleImportAuditMetadata'],
 ['workingReportContinuationInfo','parseWorkingReportWorkbook'],
 ['reconcileWorkingSheetOperationScope','parseWorkingSheetSummary']])
 vm.runInContext(slice(...pair),c);
for(const [text,bn,fl] of [
 ['2BN /8FL',2,8],['BN 1/4 *2',2,8],['BN 1/4 *12',12,48],
 ['BN1/4×10',10,40],['BN 2/8 *3',6,24],
 ['BN 1/4*2 + 1/3*3',5,17],['BN 1/4*2 BN 1/3*3',5,17],
 ['BN 1/4*2 + 1/3*3 + 1/2*4',9,25],['BN 1/4*2；BN 1/4*2',4,16],
 ['1BN/4FR,1BN/4FR',2,8],['BN2/FL8',2,8],
 ['BN 1/4*0',0,0],['D7 1/4',0,0],['BN 1/4.5',0,0]
]){
 const p=c.parseBundleRemark(text);
 assert.equal(p.bn,bn,text+' BN');assert.equal(p.fl,fl,text+' FL');assert.equal(p.deduct,fl-bn,text+' deduction');
}
assert.equal(c.normalizeConfiguredBundleRemark('特別併吊'),'3BN/12FL');
assert.equal(c.normalizeConfiguredBundleRemark('2BN /8FL',[{text:'2BN /8FL',bn:1,fl:9}]),'2BN /8FL');
const line=(name,note)=>{const r=Array(20).fill('');if(name){r[4]=name;r[1]='08:00';r[3]='10:00';}r[19]=note;return r;};
const rows=[line('Driver A','BN 1/4 *2'),line('','特別併吊'),line('','特別併吊'),line('Driver B','')];
const col={name:4,start:1,end:3,stopItem:17,stopTime:18,remark:19};
const continuation=c.workingReportContinuationInfo(rows,0,col);
assert.equal(continuation.bundle.deduct,24);
assert(continuation.text.includes('特別併吊'),'keep original note');
assert.equal(c.parseBundleRemark(continuation.bundleText).deduct,24,'persist normalized source independently of settings');
const book={Sheets:{'WORKING REPORT':{rows}}};
assert.equal(c.scanWorkbookBundleEvidence(book).reportDeduct,24);
saved='[]';
assert.equal(c.parseBundleRemark(continuation.bundleText).deduct,24,'deleting settings does not change previously imported evidence');
assert.equal(c.scanWorkbookBundleEvidence(book).reportDeduct,6);
const summary=()=>({totalContainers:485,totalMoves:517,bundleDeduct:6,hatches:12,importAudit:{
 disc:277,sizeBreakdown:{disc:{20:130,40:147}},
 operationScope:{original:{disc:283,load:214,totalContainers:529,totalMoves:523},removedEmptyDischarge:{20:6,40:0,total:6}}
}});
let job=summary(),people=[{rawDisc:283,rawLoad:246,disc:277,load:246,bundleDeduct:6,hatches:12}];
assert.equal(c.reconcileWorkingSheetOperationScope(job,people),true);
assert.equal(job.totalContainers,491);assert.equal(job.totalMoves,523);
assert.equal(people[0].sheetTotalMoves,523);assert.equal(job.importAudit.disc,283);
assert.equal(job.importAudit.operationScope,null);
assert.equal(job.importAudit.operationScopeReview.reason,'REPORT_CORROBORATES_ORIGINAL_TTL');
assert.equal(c.reconcileWorkingSheetOperationScope(job,people),false,'repeated reconciliation does not apply the difference twice');
job=summary();
assert.equal(c.reconcileWorkingSheetOperationScope(job,[{rawDisc:277,rawLoad:246,disc:271,load:246,bundleDeduct:6,hatches:12}]),false);
assert.equal(job.totalMoves,517,'preserve actual independently supported narrower scope');
job=summary();
assert.equal(c.reconcileWorkingSheetOperationScope(job,[{...people[0],hatches:11}]),false,'do not suppress a real discrepancy');
console.log('PASS Bundle legacy, shorthand, multiple occurrences, exact aliases, original note and independent TTL scope');
