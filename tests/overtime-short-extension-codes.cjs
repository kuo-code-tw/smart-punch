'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const c={};c.window=c;vm.createContext(c);
for(const p of ['assets/port79-overtime-report.js','backend/night-cover-dual-date-v108-core.gs','backend/overtime-config-authority-v109.gs'])vm.runInContext(fs.readFileSync(p,'utf8'),c);
const api=c.P79Overtime,d='2026-12-12',ms=h=>Date.parse(d+'T00:00:00+08:00')+h*3600000;
const rows=[
 ['延','延16-20',4,6.02,'08','16','16','20','after'],
 ['延','延20-24',4,6.02,'24','08','20','24','before'],
 ['延','延00-04',4,6.02,'16','24','24','04','after'],
 ['延','延04-08',4,6.02,'08','16','04','08','before'],
 ['延','延08-12',4,6.02,'24','08','08','12','after'],
 ['延','延12-16',4,6.02,'16','24','12','16','before']
];
const before=JSON.stringify(rows),expected=[[8,20,16,20],[20,32,20,24],[16,28,24,28],[4,16,4,8],[24,36,32,36],[12,24,12,16]];
assert.equal(api.validate(rows).length,6);
for(let i=0;i<rows.length;i++){
 const r=rows[i],saved=api.report(r),env=c.p79DirectRuleEnvelope_(d,r);
 assert.equal(saved.code,r[1]);assert.equal(saved.declaredHours,4);assert.equal(saved.convertedHours,6.02);
 assert.deepEqual(Array.from([env.start,env.end,...env.overtime]),expected[i].map(ms));
 assert.equal(c.p79DirectConversionReceipt_({...saved,id:'R'+i},'R'+i,r),true);
}
const config={overtimeConversionRowsV1:rows,overtimeReportTypesV1:[['平日延時加班','延']],overtimeArchivedRuleKeysV1:[]};
assert.equal(c.p79ConfiguredOvertimeRowsV109_(config).length,6);
assert.equal(api.activeReportRows(rows,config).length,6);
assert.deepEqual(Array.from(api.parseExcelRows(api.excelRows(rows)),r=>Array.from(r).slice(0,9)),rows.map(r=>r.map(String)));
for(const [i,code] of [[1,'延20-08'],[3,'延04-16'],[5,'延12-24']]){
 const old=rows[i].slice();old[1]=code;assert.equal(api.report(old).code,code);
}
const custom=rows[3].slice();custom[1]='自訂04-08';custom.push('自訂早班');assert.equal(api.report(custom).code,'自訂04-08');
for(const code of ['延18-24','延20-04','延20-16','延20-25']){
 const invalid=rows[1].slice();invalid[1]=code;assert.throws(()=>api.validate([invalid]));
}
const disconnected=rows[1].slice();disconnected[7]='23';assert.throws(()=>api.validate([disconnected]),/必須相接/);
const nonEight=rows[1].slice();nonEight[5]='07';assert.throws(()=>api.validate([nonEight]),/正常班須為8小時/);
const blank=rows[1].slice();blank[3]='';assert.equal(api.report(blank).convertedHours,null);
assert.equal(JSON.stringify(rows),before);
console.log('PASS six short overtime codes, legacy codes, custom type, invalid intervals, Excel roundtrip, server envelope and receipt, no mutation');
