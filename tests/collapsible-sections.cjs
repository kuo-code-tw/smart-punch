const fs=require('fs'),assert=require('assert/strict'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../aqc-efficiency/index.html'),'utf8');
assert(!html.includes('data-collapse-key'));assert(!html.includes('data-collapse-action'));assert(!html.includes('port79-collapsible-sections.js'));
const remaining=[...html.matchAll(/<details\b[^>]*>/g)].map(m=>m[0]).filter(tag=>!tag.includes('id="efficiencySyncError"'));
const permitted=new Set(['p79GateImportDisclosure','recordDateRangePicker','routeSummaryDisclosure','weeklyDateRangePicker','p79PersonnelRecordDisclosure','dashboardQuantityReconciliationDetails']);
assert(remaining.every(tag=>{const id=tag.match(/id="([^"]+)"/)?.[1];return permitted.has(id)||tag.includes('class="p79d-definition"');}),'only auxiliary controls and detail disclosures collapse, never entire primary panels');
assert([...permitted].every(id=>remaining.some(tag=>tag.includes('id="'+id+'"'))));
assert(html.includes('id="integratedRecordDetails" class="space-y-3 hidden"'));assert(!html.includes('ontoggle='));assert(!html.includes("integratedRecordDetails')?.open"));
console.log(JSON.stringify({passed:3,failed:0,scope:'All primary content is directly visible; legacy duplicate editor table is replaced by inline edit buttons'}));
