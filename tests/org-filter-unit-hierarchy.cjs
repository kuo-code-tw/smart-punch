const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const context=require('../assets/port79-org-context.js');

const shared=fs.readFileSync('assets/port79-seven-top.js','utf8');
const start=shared.indexOf('const P79_ORG_LEVELS=');
const end=shared.indexOf('const GLOBAL_THEME_KEY',start);
assert(start>=0&&end>start,'shared hierarchy must be available');
const win={};
vm.runInNewContext(shared.slice(start,end),{window:win,Array,Object,String});
const sharedValue=win.Port79OrgHierarchy.getValue;

const checks=[
 [{section:'',unit:'舊倉庫組',orgHierarchy:{section:'79W作業課'}},'79W作業課','prefer explicit nested unit to an empty root field'],
 [{section:'',unit:'舊倉庫組'},'','empty official unit must not restore a stale legacy unit'],
 [{section:null,unit:'舊倉庫組'},'','null official unit must not restore a stale legacy unit'],
 [{section:'79W作業課',unit:'舊倉庫組'},'79W作業課','official unit wins'],
 [{unit:'79W作業課'},'79W作業課','valid legacy-only unit stays readable'],
 [{unit:'第二事業處'},'','business office is not a unit'],
 [{section:'第二事業處',orgHierarchy:{section:'79W作業課'}},'79W作業課','skip mislabeled parent and use nested official unit'],
 [{section:'第二事業處',unit:'79W作業課'},'','badly classified official office is not a unit'],
 [{orgHierarchy:{section:'63W總務會計課'},dept:'第二事業處'},'63W總務會計課','nested official unit is respected']
];
for(const [person,wanted,why] of checks){
 assert.equal(context.value(person,'sections'),wanted,'filter: '+why);
 assert.equal(sharedValue(person,'sections'),wanted,'seven systems: '+why);
}

const people=[{empId:'001',section:'79W作業課'},{empId:'002',unit:'第二事業處'},{empId:'003',unit:'63W總務會計課'}];
const lookup=context.index(people);
assert.equal(context.matches({empId:'001'},{sections:'79W作業課'},lookup),true);
assert.equal(context.matches({empId:'002'},{sections:'79W作業課'},lookup),false);
assert.equal(context.matches({empId:'003'},{sections:'63W總務會計課'},lookup),true);
assert.equal(context.organization(people[1]).sections,'','higher levels must not enter unit selection');

const source=fs.readFileSync('assets/port79-org-context.js','utf8');
assert(!source.includes('<div class="p79-org-heading">'),'redundant heading stays removed');
const rosters=[{empId:'A01',name:'甲',unit:'79W作業課',jobTitle:'領班',group:'甲組'},{empId:'B02',name:'乙',unit:'63W總務會計課',jobTitle:'會計',group:'乙組'},{empId:'C03',name:'甲',unit:'79W作業課',jobTitle:'AQC',group:'甲組'}];
const rosterIndex=context.index(rosters);
assert.deepEqual(context.filterOptions(rosters,'jobTitles',{sections:'79W作業課'}).map(o=>o.value).sort(),['AQC','領班'].sort());
assert.deepEqual(context.filterOptions(rosters,'person',{sections:'79W作業課',jobTitles:'領班'}),[{value:'A01',label:'甲｜A01'}]);
assert(context.matches({empId:'A01'},{sections:'79W作業課',groups:'甲組',jobTitles:'領班',person:'A01'},rosterIndex));
assert(!context.matches({empId:'C03'},{person:'A01'},rosterIndex),'same name is not same identity');
assert(!context.matches({empId:'B02'},{sections:'79W作業課'},rosterIndex));
assert(!context.matches({empId:'UNKNOWN'},{jobTitles:'領班'},rosterIndex));
const timerCalls=[],listenerCalls=[],elements=[];
const originalWindow=global.window,originalDocument=global.document,originalSetInterval=global.setInterval,originalClearInterval=global.clearInterval;
try{
 global.window={addEventListener:(name,fn)=>listenerCalls.push([name,fn])};
 global.document={visibilityState:'visible',createElement:()=>{elements.push(true);throw Error('unauthenticated organization UI must not be mounted')}};
 global.setInterval=(fn)=>{timerCalls.push(fn);return 1};global.clearInterval=()=>{};
 const scope=context.configure({system:'schedule',people:()=>rosters});
 assert.deepEqual(scope.filter(rosters),rosters);
 assert(Object.values(scope.selection()).every(v=>v===''));
 rosters.push({empId:'D04',unit:'新課'});scope.sync();assert.equal(scope.person({empId:'D04'}).empId,'D04');
 assert.equal(elements.length,0);assert.equal(timerCalls.length,1);assert.deepEqual(listenerCalls.map(([name])=>name),['pagehide'],'roster-only views must not register cloud catalog listeners');
}finally{
 global.window=originalWindow;global.document=originalDocument;
 global.setInterval=originalSetInterval;global.clearInterval=originalClearInterval;
}
const hr=fs.readFileSync('hr/port79-hr-reference-dashboard.js','utf8');
assert(hr.includes("getValue(e,'sections')"),'HR dashboard grouping uses canonical unit');
assert(!hr.includes("||e.section||e.unit||'未設定單位'"),'canonical empty unit must not silently fall back');
for(const file of ['leave','schedule','aqc-efficiency','hr','history-data']){
 const page=fs.readFileSync(file+'/index.html','utf8');
 const expectedVersion=file==='history-data'?'20261206-hr-catalog-v1':'20261206-hr-hidden-v2';
 assert(page.includes('port79-org-context.js?v='+expectedVersion),file+' loads the intended shared organization helper (historical snapshot unchanged)');
 assert(page.includes('org=20261112-unit-source-v2'),file+' retains shared hierarchy reader');
}
console.log('PASS hierarchy values, restored authorized filters across systems, live organization lookup and cache-busting script references');
