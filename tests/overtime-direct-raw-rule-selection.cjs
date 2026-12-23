'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={console};ctx.window=ctx;vm.createContext(ctx);
vm.runInContext(fs.readFileSync('assets/port79-overtime-report.js','utf8'),ctx);
const api=ctx.P79Overtime;
const old=['延','延20-24',4,6.02,'24','08','20','24','before','平日延長加班'];
const current=[...old.slice(0,9),'平日延時加班'],unnamed=old.slice(0,9);
const config=rows=>({[api.CONFIG]:rows,overtimeReportTypesV1:[['平日延時加班','延']]});
const expected=api.report(old);
assert.equal(expected.typeName,'平日延時加班');
// Recreate the deployed GAS selection predicate directly from tracked backend.
const backend=fs.readFileSync('backend/night-cover-dual-date-v108-core.gs','utf8');
const serverSelect=vm.runInNewContext('('+backend.slice(backend.indexOf('function p79SelectDirectRuleV180_('),backend.indexOf('function p79DirectResolvedRule_(')).trim()+')');
const serverMatch=(rows,data)=>[serverSelect(rows,data)];
function check(rows,requested,previous=null){
 const typeName=api.directRuleTypeName(config(rows),expected,previous);
 assert.equal(typeName,requested);
 const hits=serverMatch(rows,{category:expected.category,code:expected.code,typeName});
 assert.equal(hits.length,1);assert.deepEqual(api.report(hits[0]),expected);
}
check([old],'平日延長加班');
check([current],'平日延時加班');
check([unnamed],'平日延時加班');
check([current,old],'平日延長加班',{...expected,typeName:'平日延長加班'});
check([current,unnamed],'平日延長加班');
assert.throws(()=>api.directRuleTypeName(config([current,old,unnamed]),expected),/重複/);
assert.throws(()=>api.directRuleTypeName(config([[...old.slice(0,3),8,...old.slice(4)]]),expected),/已變更/);
assert.throws(()=>api.directRuleTypeName({...config([old]),overtimeArchivedRuleKeysV1:['named:平日延長加班|延20-24']},expected),/已變更/);
for(const path of ['leave/index.html','work-hours/index.html']){
 const html=fs.readFileSync(path,'utf8');
 if(path==='leave/index.html')assert(html.includes('typeName:draft.rule.typeName,ruleIdentityV1:[draft.rule.category,draft.rule.code'));
 else assert(html.includes('typeName:P79Overtime.directRuleTypeName(cloud.config,draft.rule,previous)'));
 assert(html.includes('rawRuleIdentity=20261223-v1'));
}
console.log('PASS: exact raw GAS overtime rule selection, legacy names, preserved origin and ambiguity guards in both direct writers');
