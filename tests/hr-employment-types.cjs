'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
function run(html,assert){
 const a=html.indexOf('function normalizeEmploymentStatus('),b=html.indexOf('function theme()',a);
 const api=new Function(html.slice(a,b)+';return {normalizeEmploymentStatus,p79HrEmploymentChoice,p79HrEncodeEmploymentReason,p79HrDecodeEmploymentReason,employmentLabel,p79HrMatchesEmploymentFilter}')();
 const cases={voluntary:'自願離職',layoff:'資遣',dismissed:'解僱',retired:'退休',expired:'契約期滿',other:'其他離職'};
 for(const [key,label] of Object.entries(cases)){
  const choice='resigned:'+key,reason=api.p79HrEncodeEmploymentReason(choice,'補充說明');
  assert.equal(api.normalizeEmploymentStatus(choice),'resigned');assert.equal(reason,'【'+label+'】 補充說明');
  const e={employmentStatus:'resigned',terminationDate:'2026-12-09',terminationReason:reason};
  assert.equal(api.p79HrEmploymentChoice(e,'2026-12-09'),choice);
  assert.equal(api.employmentLabel(e.employmentStatus,e.terminationReason),label);
  assert.equal(api.p79HrMatchesEmploymentFilter(e,'resigned'),true);
  assert.equal(api.p79HrMatchesEmploymentFilter(e,choice),true);
  assert.equal(api.p79HrMatchesEmploymentFilter(e,'active'),false);
  assert.equal(api.p79HrEncodeEmploymentReason(choice,'補充說明',reason),reason);
  assert.equal(api.p79HrDecodeEmploymentReason(reason).notes,'補充說明');
  assert(html.includes('value="'+choice+'"'));
 }
 const unknown={employmentStatus:'resigned',terminationReason:'個人原因（非退休）'};
 assert.equal(api.p79HrEmploymentChoice(unknown),'resigned');assert.equal(api.p79HrMatchesEmploymentFilter(unknown,'resigned:unclassified'),true);
 assert.equal(api.p79HrEncodeEmploymentReason('resigned','個人原因（非退休）',unknown.terminationReason),unknown.terminationReason);
 assert.equal(api.p79HrEmploymentChoice({employmentStatus:'active'}),'active');
 assert.equal(api.p79HrEmploymentChoice({employmentStatus:'leave'}),'leave');
 assert.equal(api.p79HrEncodeEmploymentReason('resigned:retired','','退休'),'退休');
 assert(html.includes("employmentStatus:st"));assert(html.includes("employmentStatus:'resigned'"));assert(html.includes('雲端離職類型、原因或最後工作日讀回不一致'));
 return 11;
}
if(require.main===module)console.log('PASS '+run(fs.readFileSync('hr/index.html','utf8'),assert)+' employment type scenarios');
module.exports=run;
