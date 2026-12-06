const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('work-hours/index.html','utf8');
const from=html.indexOf('        function p79WorkhoursScopePrincipal()');
const end=html.indexOf('        function initAttendanceStatsFilters()',from);
assert(from>=0&&end>from,'workhours scope functions are present');
const functions=html.slice(from,end);
const sourceStart=html.indexOf('        function buildOvertimeStatisticsRows(');
const sourceEnd=html.indexOf('        function replaceOvertimeOptions(',sourceStart);
assert(sourceStart>=0&&sourceEnd>sourceStart);
const overtimeSource=html.slice(sourceStart,sourceEnd);
assert(!overtimeSource.includes('canCurrentAdminViewEmployee(employee)'),'overtime must not apply unrelated admin/employee account visibility rule');
assert(!overtimeSource.includes('rowVisibility.has(rowId)'),'records must use workhours scoped employee set');
assert(overtimeSource.includes('p79WorkOvertimeScopedPunches(records.filter(record=>'),'overtime uses shared scoped punch resolver');
const scopeStart=html.indexOf('        function p79WorkOvertimeScopedPunches('),scopeEnd=html.indexOf('\n        }',scopeStart)+10;
const sc=html.slice(scopeStart,scopeEnd);
assert(sc.includes('p79WorkhoursDisplayPairingRows(candidates)')&&sc.includes('!record.__p79PairIdentity&&visibleIds.has('),'resolve eligible candidates using full HR master, deny conflicts and out-of-scope IDs');
const resolverStart=html.indexOf('        function p79WorkhoursDisplayPairingRows('),resolverEnd=html.indexOf('\n        }',resolverStart)+10;
assert(resolverStart>=0&&resolverEnd>resolverStart);
const scCtx={employees:[{empId:'LEADER-ADMIN',attNo:'101'},{empId:'DENIED',attNo:'102'}]};
vm.createContext(scCtx);vm.runInContext(html.slice(resolverStart,resolverEnd)+'\n'+sc,scCtx);
const scopeRows=[{id:'allowed',empId:'LEADER-ADMIN',attNo:'101'},{id:'denied',empId:'DENIED',attNo:'101'},{id:'unknown',empId:'UNKNOWN',attNo:'999'},{id:'legacy-id',empId:'FORMER-LEADER',attNo:'101'},{id:'conflict',empId:'LEADER-ADMIN',attNo:'102'},{id:'legacy',attNo:'101'},{id:'marked',empId:'LEADER-ADMIN',__p79PairIdentity:'conflict'}];
const scopeBefore=JSON.stringify(scopeRows);
assert.deepEqual(Array.from(scCtx.p79WorkOvertimeScopedPunches(scopeRows,new Set(['LEADER-ADMIN'])),x=>x.id),['allowed','legacy-id','legacy']);
assert.equal(JSON.stringify(scopeRows),scopeBefore,'scope resolution never modifies source attendance');
scCtx.employees.push({empId:'DUPLICATE',attNo:'101'});
assert.equal(scCtx.p79WorkOvertimeScopedPunches([{empId:'FORMER-LEADER',attNo:'101'}],new Set(['LEADER-ADMIN'])).length,0,'ambiguous legacy IDs must never inherit scope');
const people=[
 {empId:'LEADER-ADMIN',name:'領班(管理員)',jobTitle:'領班',dept:'第二事業處',adminRole:'admin',attNo:'101'},
 {empId:'LEADER-STAFF',name:'領班(員工)',jobTitle:'領班',dept:'第三事業處',adminRole:'employee',attNo:'102'},
 {empId:'ARMG-ADMIN',jobTitle:'ARMG',dept:'第二事業處',adminRole:'admin',attNo:'103'},
 {empId:'AQC-STAFF',jobTitle:'AQC',dept:'第二事業處',adminRole:'employee',attNo:'104'},
 {empId:'SUPERVISOR',jobTitle:'主任',dept:'第二事業處',adminRole:'employee',attNo:'105'},
 {empId:'ADMIN',jobTitle:'領班',dept:'第二事業處',adminRole:'superadmin',attNo:'999'}
];
const base={empId:'SONG',name:'宋文豪',dept:'第二事業處',jobTitle:'ARMG',adminRole:'admin',
 systemPermissions:{workhours:'view'},finePermissions:{workhours:{'overtime.view':true}},
 dataScope:{workhours:'assigned'},dataScopeJobs:{workhours:['領班']}};
let cached={...base};
const c={Map,Set,String,Array,JSON,Object,Number,console,
 employees:people,currentEmp:{...base},
 getAuthoritativeAdminSessionRole:()=> 'admin',isCurrentViewerSuperAdmin:()=>false,
 sessionStorage:{getItem:key=>key==='aqc_admin_id'?'SONG':key==='port79_user_session'?JSON.stringify(cached):null}};
vm.createContext(c);vm.runInContext(functions,c);
const ids=()=>c.p79WorkhoursEligibleEmployees().map(x=>x.empId).sort();
assert.deepEqual(ids(),['LEADER-ADMIN','LEADER-STAFF'],'assigned 領班 is visible irrespective of target account being admin');
assert.equal(c.p79WorkhoursScopeAllowsEmployee({empId:'ALIAS','職稱':'領班'}),true,'legacy title alias obeys same assigned authorization');
assert.equal(c.p79WorkhoursScopeAllowsEmployee({empId:'DENIED','職稱':'主任'}),false,'legacy supervisor title does not gain assigned permission');
const allowed=c.p79WorkhoursScopePrincipal();
assert.equal(allowed.dataScope.workhours,'assigned');
assert.deepEqual(Array.from(allowed.dataScopeJobs.workhours),['領班']);
cached={...base,dataScope:{workhours:'department'},dataScopeJobs:{workhours:[]}};
assert.deepEqual(ids(),['AQC-STAFF','ARMG-ADMIN','LEADER-ADMIN'],'department restricts to own department but includes a leader with admin role');
cached={...base,dataScope:{workhours:'all'},dataScopeJobs:{workhours:[]}};
assert.deepEqual(ids(),['AQC-STAFF','ARMG-ADMIN','LEADER-ADMIN','LEADER-STAFF'],'all does not exclude leader with admin role, but supervisor and ADMIN synthetic account remain out');
cached={...base,dataScope:{workhours:'self'}};
assert.deepEqual(ids(),[],'self may only see own ID');
cached={...base,dataScope:{workhours:'assigned'},dataScopeJobs:{workhours:['AQC']}};
assert.deepEqual(ids(),['AQC-STAFF'],'assigned role cannot access non-granted leader');
cached={...base,dataScope:{workhours:'assigned'},dataScopeJobs:{workhours:[]}};
assert.deepEqual(ids(),[],'empty job scope fails closed');
cached={...base,systemPermissions:{workhours:'none'},dataScope:{workhours:'all'}};
assert.deepEqual(ids(),[],'no workhours permission cannot be bypassed by all scope');
cached={...base,finePermissions:{workhours:{'overtime.view':false}},dataScope:{workhours:'all'}};
assert.deepEqual(ids(),[],'explicit fine permission deny is authoritative');
cached={...base,dataScope:{workhours:'unexpected'}};
assert.deepEqual(ids(),[],'invalid scope fails closed');
c.isCurrentViewerSuperAdmin=()=>true;
assert.deepEqual(ids(),['AQC-STAFF','ARMG-ADMIN','LEADER-ADMIN','LEADER-STAFF'],'verified superadmin may see both employee and admin accounts, still excluding supervisor per existing business policy');
c.isCurrentViewerSuperAdmin=()=>false;c.getAuthoritativeAdminSessionRole=()=> 'employee';
assert.deepEqual(ids(),[],'ordinary employee cannot gain overtime access by crafting scope preferences');
console.log('PASS 宋文豪 assigned 領班: multi-department leaders including admin-role accounts visible; department/all/self/assigned boundaries; fine/system denies; principal identity; no attendance-scope leak or supervisor exposure');
