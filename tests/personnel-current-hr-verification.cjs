'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../aqc-efficiency/index.html'),'utf8');
const reference=fs.readFileSync(path.join(__dirname,'../aqc-efficiency/personnel-reference-dashboard.js'),'utf8');
function fn(name){
  const start=html.indexOf('function '+name+'(');assert(start>=0,'missing '+name);
  const end=html.indexOf('\n}',start);assert(end>start,'incomplete '+name);
  return html.slice(start,end+2);
}
const employees=[
 {empId:'A1',name:'阿明',jobTitle:'AQC',employmentStatus:'active'},
 {empId:'B1',name:'阿華',jobTitle:'AQC',employmentStatus:'active'},
 {empId:'C1',name:'同名',jobTitle:'AQC',employmentStatus:'active'},
 {empId:'Z1',name:'同名',jobTitle:'AQC',employmentStatus:'resigned'},
 {empId:'L1',name:'離職甲',jobTitle:'AQC',employmentStatus:'resigned'},
 {empId:'T1',name:'留停乙',jobTitle:'AQC',employmentStatus:'leave'},
 {empId:'X1',name:'調職丙',jobTitle:'ARMG',employmentStatus:'active'}
];
const row=(name,empId,id)=>({id,name,empId,source:'working-report',workDate:'2026-11-07',disc:10,load:2,hatches:1});
const rows=[
 row('阿明','A1','r1'),row('阿明','NAME:阿明','r2'),row('阿華','B1','r3'),
 row('同名','NAME:同名','r4'),row('同名','Z1','r5'),row('離職甲','L1','r6'),
 row('留停乙','T1','r7'),row('阿明','X1','r8'),row('陌生','MISSING','r9')
];
const before=JSON.stringify(rows);
const c={
 systemEmployees:employees,p79AqcHeadcountVerified:false,
 normalizePersonName:s=>String(s||'').replace(/\s+/g,''),displayPersonName:s=>String(s||''),
 currentOfficialJobTitle:e=>e.jobTitle,
 workloadRecordMetrics:r=>({hours:2,disc:10,load:2,hc:1,containers:12}),
 personnelGroupCode:v=>/^[ABCD]組$/.test(v)?v[0]:'',
 operationGroupForRecord:r=>r.empId==='A1'?'A組':'B組'
};
vm.createContext(c);for(const name of ['p79AqcEmploymentState','p79AqcEmploymentKnown','p79AqcRosterStatusKnown','isAqcEmployee','p79VerifiedAqcReportView'])vm.runInContext(fn(name),c);
let result=c.p79VerifiedAqcReportView(rows);
assert.equal(result.verified,false,'cached report alone cannot establish official current AQC headcount');
assert.equal(result.persons.length,0);assert.equal(result.rows.length,0);
c.p79AqcHeadcountVerified=true;
result=c.p79VerifiedAqcReportView(rows);
assert.equal(result.verified,true);
assert.equal(result.rosterCount,3,'HR has three current AQC employees, not all historical workers');
assert.equal(JSON.stringify(Array.from(result.rows,r=>r.id)),JSON.stringify(['r1','r2','r3']),'only verified active AQC identities may contribute');
assert.equal(result.persons.length,2,'working headcount is current roster members with report rows');
assert.equal(result.persons.find(p=>p.empId==='A1').containers,24,'name-only records uniquely matching active HR IDs are aggregated');
assert.equal(result.persons.find(p=>p.empId==='B1').containers,12);
assert.equal(result.excluded,6);
assert.equal(JSON.stringify(rows),before,'historical WORKING REPORT entries remain unmodified');
const nodes=new Map();
function el(id){if(!nodes.has(id))nodes.set(id,{textContent:'',innerHTML:'',hidden:false,disabled:false,value:'',options:[],replaceChildren(...options){this.options=options;this.value=options[0]?.value||'';},querySelectorAll:()=>[],querySelector:()=>null});return nodes.get(id);}
const window={addEventListener(){}};const d={getElementById:el,querySelector:()=>null};
const ui={window,document:d,Intl,Number,Math,String,Map,Array,
  Option:function(label,value){this.text=label;this.value=value;},
  gcToken:'fixture-token',getPort79Year:()=>2026,requireEfficiencyAccess:()=>false,
  apiGetQuick:()=>{throw new Error('unauthorized annual trend must not read cloud data');}
};
vm.createContext(ui);vm.runInContext(reference,ui);assert.equal(typeof window.P79PersonnelReference.render,'function');
window.P79PersonnelReference.render({rows,persons:result.persons,rosterVerified:false,metrics:c.workloadRecordMetrics,groupCode:()=>''});
assert.equal(el('p79prPeople').textContent,'—','unverified roster never displays historic 39-style headcounts');
assert.equal(el('p79prCount').textContent,'9','HR outage does not hide source work records');
assert.equal(el('p79prContainers').textContent,'108','HR outage preserves historical report quantities');
assert.match(el('p79prDailyChart').innerHTML,/尚未取得年度資料查閱權限/);
assert.doesNotMatch(el('p79prDailyChart').innerHTML,/<svg/,'no individual trend without annual access');
assert.equal(el('p79prTrendPerson').disabled,true);
assert.match(el('p79prFreshness').textContent,/人資正式名冊待核對/);
window.P79PersonnelReference.render({rows:result.rows,sourceRows:rows,persons:result.persons,rosterVerified:true,rosterCount:result.rosterCount,excludedRows:result.excluded,metrics:c.workloadRecordMetrics,groupCode:()=>''});
assert.equal(el('p79prPeople').textContent,'2');
assert.equal(el('p79prCount').textContent,'9','all historical WORKING REPORT records remain visible after HR verification');
assert.match(el('p79prFreshness').textContent,/人資在職 AQC 3 人/);
assert.match(el('p79prFreshness').textContent,/已排除 6 筆/);
// Independent group leader card, and no assumption of active status from incomplete HR rows.
assert.equal(c.isAqcEmployee({jobTitle:'組長',employmentStatus:'active'}),true);
assert.equal(c.isAqcEmployee({jobTitle:'組長',employmentStatus:'resigned'}),false);
assert.equal(c.isAqcEmployee({jobTitle:'AQC',employmentStatus:'active',terminationDate:'2020-01-01'}),false);
c.systemEmployees=[{empId:'NO-STATUS',name:'缺少狀態',jobTitle:'AQC'}];
assert.equal(c.p79AqcRosterStatusKnown(),false);
assert.equal(c.p79VerifiedAqcReportView(rows).verified,false);
const store=require('../assets/port79-aqc-schedule-groups.js').createStore();
const month='2026-12';
const testEmployees=[
 {empId:'LEADER',name:'組長甲',jobTitle:'組長',employmentStatus:'active'},
 {empId:'GROUP',name:'組長乙',jobTitle:'AQC',employmentStatus:'active'},
 {empId:'ACTIVE',name:'組員',jobTitle:'AQC',employmentStatus:'active'},
 {empId:'RESIGNED',name:'離職測試',jobTitle:'AQC',employmentStatus:'resigned'},
 {empId:'OLD',name:'到期測試',jobTitle:'AQC',employmentStatus:'active',terminationDate:'2020-01-01'},
 {empId:'UNKNOWN',name:'待核對',jobTitle:'AQC'}
];
store.apply(month,{ok:true,month,employees:testEmployees,schedules:testEmployees.map(e=>({empId:e.empId,month,schedule:{__personnel:{role:e.jobTitle,group:e.empId==='GROUP'?'組長':'A組'}}}))});
const roster=store.personnel(month,{requireStatus:true});
assert.deepEqual(roster.map(p=>p.empId),['LEADER','GROUP','ACTIVE']);
assert.deepEqual(roster.map(p=>p.group),['組長','組長','A組']);
window.P79PersonnelReference.render({sourceRows:rows,persons:roster.map(p=>({...p,hours:2,containers:40,hc:0,eff:20})),rosterVerified:true,metrics:c.workloadRecordMetrics,groupCode:g=>g==='組長'?g:g[0]});
assert.equal((el('p79prGroups').innerHTML.match(/<section class="p79pr-group"/g)||[]).length,5);
assert.match(el('p79prGroups').innerHTML,/aria-label="組長"/);
assert.match(el('p79prGroups').innerHTML,/組長甲/);
assert.match(el('p79prGroups').innerHTML,/組長乙/);
assert.doesNotMatch(el('p79prGroups').innerHTML,/離職測試|待核對/);
// Reproduce the real configuration without storing personal data: in-service leader,
 // explicit no-rotation group, and a WORKING REPORT using the attendance number.
const leader={empId:'LEAD1',attNo:'ATT1',name:'測試組長',jobTitle:'組長',employmentStatus:'在職'};
const unassignedStore=require('../assets/port79-aqc-schedule-groups.js').createStore();
unassignedStore.apply(month,{ok:true,month,employees:[leader],schedules:[{empId:leader.empId,month,schedule:{__personnel:{role:'組長',group:'不分組',groupExplicit:true}}}]});
assert.equal(unassignedStore.lookup(month,{empId:'ATT1',name:leader.name}).group,'組長');
c.systemEmployees=[leader];c.isoTodayLocal=()=>month+'-02';c.currentOperationScheduleStore=()=>unassignedStore;c.operationScheduleReads=new Map();
vm.runInContext(fn('personnelGroupCode'),c);vm.runInContext(fn('operationGroupForRecord'),c);
const report={...row(leader.name,'ATT1','leader-record'),workDate:month+'-01'};
assert.equal(c.operationGroupForRecord(report),'組長');
assert.equal(c.p79VerifiedAqcReportView([report]).persons[0].group,'組長');
assert.equal(c.p79VerifiedAqcReportView([{...report,name:'其他姓名'}]).rows.length,0);
c.currentOperationScheduleStore=()=>({lookup:()=>({status:'ok',group:'不分組'})});
assert.equal(c.operationGroupForRecord(report),'組長','verified current HR role resolves an unassigned schedule');
assert.equal(c.operationGroupForRecord({...report,workDate:'2026-11-01'}),'不分組','never backdate current leader title');
c.currentOperationScheduleStore=()=>({lookup:()=>({status:'ok',group:'B組'})});
assert.equal(c.operationGroupForRecord(report),'B組','explicit group is not overwritten by HR fallback');
c.currentOperationScheduleStore=()=>({lookup:()=>({status:'ambiguous',group:'工號對應重複，待核對'})});
assert.equal(c.operationGroupForRecord(report),'工號對應重複，待核對');
c.systemEmployees=[leader,{empId:'OTHER',attNo:'ATT1',name:'其他人',jobTitle:'AQC',employmentStatus:'resigned'}];
assert.equal(c.p79VerifiedAqcReportView([report]).rows.length,0,'ambiguous attendance alias is never guessed');
assert.match(html,/personnel-reference-dashboard\.js\?v=20261117-schedule-roster-v3/,'new script version invalidates previous cached personnel dashboard');
assert.match(html,/const hrView=p79VerifiedAqcReportView\(rs\)/);
assert.match(html,/apiGetQuick\('gcGetEmployees',\{\},20000\)/,'current HR roster uses one bounded authenticated dedicated endpoint request');
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
 if(/\bsrc=|application\/ld\+json/i.test(m[1])||!m[2].trim())continue;
 new vm.Script(m[2]);
}
(async()=>{
  const calls=[];
  Object.assign(ui,{
    requireEfficiencyAccess:()=>true,isoTodayLocal:()=> '2026-01-02',
    GC_FULL_READ_TIMEOUT_MS:20000,canonicalOperationalRecords:x=>x,
    ensureOperationScheduleGroups:()=>{},p79VerifiedAqcReportView:c.p79VerifiedAqcReportView,
    normalizePersonName:c.normalizePersonName,displayPersonName:c.displayPersonName,
    p79AqcEmploymentKnown:c.p79AqcEmploymentKnown,isAqcEmployee:c.isAqcEmployee,
    operationScheduleReads:new Map(),operationGroupForRecord:()=> 'A組',
    p79AnnualTrendCurrentRoster:{owner:'fixture-token',month:'2026-01',employees},
    apiGetQuick:async(action,args)=>{
      calls.push([action,args.year]);return {records:[{...rows[0],workDate:'2026-01-01'}]};
    }
  });
  c.systemEmployees=employees;
  const render=()=>window.P79PersonnelReference.render({sourceRows:rows,metrics:c.workloadRecordMetrics,groupCode:c.personnelGroupCode});
  render();
  assert.match(el('p79prTrendStatus').textContent,/正在讀取/);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[['gcGetData','2026']]);
  assert.equal(el('p79prTrendPerson').value,'EMP:A1');
  assert.match(el('p79prDailyChart').innerHTML,/阿明 2026 年個人每月作業櫃數及效率/);
  assert.match(el('p79prDailyChart').innerHTML,/1月：12 櫃/);
  assert.equal(el('p79prCount').textContent,'9','annual loading does not replace historical source totals');
  ui.requireEfficiencyAccess=()=>false;
  render();
  assert.doesNotMatch(el('p79prDailyChart').innerHTML,/<svg/,'revoked access clears the prior individual chart');
  assert.equal(el('p79prTrendPerson').value,'');
  assert.equal(calls.length,1,'permission loss must not start a new read');
  assert.equal(el('p79prCount').textContent,'9');
  assert.equal(JSON.stringify(rows),before);
  console.log('PASS AQC current HR roster, historical report preservation, authorized annual chart and permission loss');
})().catch(error=>{console.error(error);process.exitCode=1;});
