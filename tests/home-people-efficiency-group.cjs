'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const analytics=require('../assets/port79-monthly-dashboard.js');
const html=fs.readFileSync('index.html','utf8');
const script=fs.readFileSync('assets/port79-reference-dashboard.js','utf8');
const css=fs.readFileSync('assets/port79-reference-dashboard.css','utf8');
assert.equal(analytics.displayPersonName('林宏毅(AQC)'),'林宏毅');
assert.equal(analytics.displayPersonName('林宏毅（ AQC ）'),'林宏毅');
assert.equal(analytics.displayPersonName('林宏毅'),'林宏毅');
assert.equal(analytics.displayPersonName('AQC工程師'),'AQC工程師');
assert.equal(analytics.rosterGroup('A組'),'A組');assert.equal(analytics.rosterGroup(' b 組 '),'B組');
assert.equal(analytics.rosterGroup('AQC'),'','AQC is a job title, not a team');
assert.equal(analytics.rosterGroup('不分組'),'');
const records=[
 {empId:'E1',name:'林宏毅(AQC)',timeHours:2,totalMoves:50,dept:'AQC'},
 {empId:'E1',name:'林宏毅',timeHours:2,totalMoves:50,dept:'AQC'},
 {empId:'E2',name:'第二位',timeHours:2,totalMoves:120,group:'B組'},
 {empId:'E3',name:'第三位',timeHours:4,totalMoves:200,group:'C組'},
 {name:'第四位(AQC)',timeHours:2,totalMoves:80},
 {empId:'E5',name:'第五位(AQC)',timeHours:2,totalMoves:55}
];
const result=analytics.analyzeVessels({shipMasters:[],records});
assert.equal(result.people.length,5,'two spelling variants of one known employee merge, not duplicated');
assert.equal(result.people.find(p=>p.id==='E1').name,'林宏毅');
assert.equal(result.people.find(p=>p.id==='E1').moves,100);
assert.equal(result.people.find(p=>p.id==='E1').group,'','AQC role must not become an A-group marker');
const roster={employees:[
 {empId:'E1',name:'林宏毅',group:'A組'},
 {empId:'E2',name:'第二位',group:'B組'},
 {empId:'E3',name:'第三位',group:'C組'},
 {empId:'E4',name:'第四位',group:'D組'},
 {empId:'E5',name:'第五位',group:'不分組'}
],schedules:[
 {empId:'E1',name:'林宏毅',group:'A組',schedule:{__personnel:{group:'A組'}}},
 {empId:'E2',name:'第二位',group:'B組',schedule:{__personnel:{group:'B組'}}},
 {empId:'E3',name:'第三位',group:'C組',schedule:{__personnel:{group:'C組'}}},
 {empId:'E4',name:'第四位',group:'D組',schedule:{__personnel:{group:'D組'}}}
]};
const original=JSON.stringify(roster);
const people=analytics.assignPersonGroups(result.people,roster);
assert.equal(people.find(p=>p.id==='E1').group,'A組');
assert.equal(people.find(p=>p.id==='E2').group,'B組');
assert.equal(people.find(p=>p.id==='E3').group,'C組');
assert.equal(people.find(p=>p.name==='第四位').group,'D組','name-only ship detail uses unique authoritative roster name');
assert.equal(people.find(p=>p.id==='E5').group,'','unassigned personnel remains unassigned');
assert.equal(JSON.stringify(roster),original,'read-only group mapping does not change roster');
assert.equal(analytics.assignPersonGroups(result.people,null).find(p=>p.id==='E1').group,'','no authorization implies no guessed group');
const duplicate=analytics.assignPersonGroups([{id:'',name:'同名(AQC)',group:''}],{
 employees:[{empId:'X1',name:'同名',group:'A組'},{empId:'X2',name:'同名',group:'B組'}],schedules:[]
});
assert.equal(duplicate[0].group,'','same-name ambiguity is not guessed');
for(const team of ['ALL','A組','B組','C組','D組','組長'])assert(html.includes('data-people-group="'+team+'"'),'filter button '+team);
assert(html.includes('p79DashPeopleGroupFilters')&&script.includes("addEventListener('click'"),'real buttons have a click handler');
assert(script.includes("matched.filter(p=>!isLeader(p)&&p.groups.includes(peopleGroup))"),'filter changes underlying table rows');
assert(script.includes('renderPeople();'),'monthly roster updates rerender the table');
assert(script.includes("aria-pressed"),'selected button is accessible');
assert(css.includes('.p79r-people-panel .p79d-table-scroll'),'compact table stays within card');
assert(/port79-reference-dashboard\.js\?v=[^"']+/.test(html)&&/port79-reference-dashboard\.css\?v=[^"']+/.test(html),'both dashboard assets have versioned URLs');
console.log('PASS A/B/C/D grouping; AQC suffix removed in ranking only; unique-ID and name reconciliation, unknown/duplicate names safe; official data immutable; buttons wired and cache refreshed');

const leaders=analytics.analyzeVessels({shipMasters:[],records:[
 {empId:'L1',name:'組長甲',groupId:'G4',containers:264,timeHours:10.51},
 {empId:'L2',name:'組長乙',containers:123,timeHours:6.01},
 {empId:'NAME:組長乙',name:'組長乙',containers:38,timeHours:2},
 {empId:'L3',name:'跨組作業',groupId:'G2',containers:10,timeHours:1},
 {empId:'L3',name:'跨組作業',groupId:'G4',containers:20,timeHours:1}
]});
const leadRoster={employees:[{empId:'L1',name:'組長甲',jobTitle:'組長',group:'不分組'},{empId:'L2',name:'組長乙',jobTitle:'組長'},{empId:'L3',name:'跨組作業',group:'A組'}],schedules:[]};
const fixed=analytics.assignPersonGroups(leaders.people,leadRoster);
assert.equal(fixed.find(p=>p.id==='L1').group,'D組');
assert.equal(fixed.find(p=>p.id==='L1').jobTitle,'組長');
assert.equal(fixed.find(p=>p.id==='L1').moves,264);
assert.equal(fixed.find(p=>p.id==='L1').hours,10.51);
assert.equal(fixed.find(p=>p.id==='L2').hours.toFixed(2),'8.01');
assert.equal(fixed.find(p=>p.id==='L1').efficiency.toFixed(2),'25.12');
assert.equal(fixed.filter(p=>p.name==='組長乙').length,1);
assert.equal(fixed.find(p=>p.id==='L2').moves,161);
assert.equal(fixed.find(p=>p.id==='L2').efficiency.toFixed(2),'20.10');
assert.deepEqual(fixed.find(p=>p.id==='L3').groups,['B組','D組']);
assert.equal(analytics.assignPersonGroups(leaders.people,null).find(p=>p.id==='L1').group,'D組');
const unknown=analytics.assignPersonGroups([{id:'UNKNOWN',name:'組長甲',group:'',moves:3},{id:'L1',name:'組長甲',group:'',moves:4}],leadRoster);
assert.equal(unknown.length,2,'unknown real ID does not merge by name');
assert.equal(analytics.analyzeVessels({shipMasters:[],groups:[{id:'G4',name:'C組'}],records:[{empId:'X',name:'X',groupId:'G4',containers:5,timeHours:1}]}).people[0].group,'C組','formal group catalog overrides fallback');
console.log('PASS operation group ID priority, leader visibility, weighted same-person alias merge and identity isolation');

// Exercise the real reference-dashboard filter and button-state logic in isolation.
const leaderVm=require('node:vm');
const leaderTable={innerHTML:''},leaderButtons=['ALL','A組','B組','C組','D組','組長'].map(group=>({dataset:{peopleGroup:group},classList:{toggle(_name,active){this.active=active;}},setAttribute(_name,value){this.pressed=value;}}));
const leaderNodes={p79DashPeopleRanking:leaderTable,p79DashMonth:{value:'2026-12'},p79DashPeopleGroupFilters:{querySelectorAll:()=>leaderButtons}};
const leaderContext={g:{P79MonthlyDashboard:analytics},$:id=>leaderNodes[id],badge:i=>String(i),esc:String,fmt:v=>String(v??'—'),peopleGroup:'ALL',peopleReport:leaders,groupRoster:leadRoster,groupRosterMonth:'2026-12'};
leaderVm.createContext(leaderContext);
const filterSource=script.slice(script.indexOf('function renderPeople(){'),script.indexOf('function empty('));
leaderVm.runInContext(filterSource,leaderContext);
leaderContext.choosePeopleGroup('組長');
assert(leaderTable.innerHTML.includes('組長甲')&&leaderTable.innerHTML.includes('組長乙'),'leaders from all groups are shown');
assert(!leaderTable.innerHTML.includes('跨組作業'),'non-leader is excluded');
assert(leaderTable.innerHTML.includes('<td>10.51</td>')&&leaderTable.innerHTML.includes('<td>8.01</td>'),'leader operation hours shown');
assert.equal(leaderButtons.find(b=>b.dataset.peopleGroup==='組長').pressed,'true');
leaderContext.choosePeopleGroup('D組');
assert(leaderTable.innerHTML.includes('跨組作業'),'non-leader remains in D group');
assert(!leaderTable.innerHTML.includes('組長甲')&&!leaderTable.innerHTML.includes('組長乙'),'leaders excluded from D group despite operation group G4');
for(const group of ['A組','B組','C組','D組']){leaderContext.choosePeopleGroup(group);assert(!leaderTable.innerHTML.includes('組長甲')&&!leaderTable.innerHTML.includes('組長乙'));}
leaderContext.choosePeopleGroup('ALL');
assert(leaderTable.innerHTML.includes('組長乙')&&leaderTable.innerHTML.includes('跨組作業'),'all remains unchanged');
leaderContext.setGroupRoster(null,'2026-12');leaderContext.choosePeopleGroup('D組');assert(leaderTable.innerHTML.includes('職稱資料尚未載入'));leaderContext.choosePeopleGroup('組長');
assert(leaderTable.innerHTML.includes('組長職稱資料尚未載入'),'missing roster is not falsely described as no leader');
assert(/data-people-group="D組"[^>]*>D組<\/button>\s*<button[^>]*data-people-group="組長"/.test(html),'leader button follows D group');
console.log('PASS separate leader filter, group position, all and D group preserved, missing roster status');

// Production schema: monthly __personnel.role, AQC leader variants, source
// name suffixes, and explicit group labels (not the physical operation group).
const actualSource=analytics.analyzeVessels({shipMasters:[],groups:[{id:'LEADS',name:'組長'}],records:[
 {empId:'M1',name:'月份職稱',groupId:'G4',containers:50,timeHours:2},
 {empId:'M2',name:'人資職稱',groupId:'G1',containers:40,timeHours:2},
 {empId:'NAME:姓名標註（組長）',name:'姓名標註（組長）',groupId:'G4',containers:24,timeHours:1},
 {empId:'M3',name:'姓名標註',groupId:'G1',containers:36,timeHours:2},
 {empId:'M4',name:'正式非組長（組長）',groupId:'G3',containers:30,timeHours:2},
 {empId:'M5',name:'作業分組標註',groupId:'LEADS',containers:16,timeHours:1},
 {empId:'M6',name:'一般人員',groupId:'G4',containers:32,timeHours:2},
 {empId:'M7',name:'名冊分組標註',groupId:'G2',containers:23,timeHours:1},
 {empId:'M8',name:'月班表副組長',groupId:'G3',containers:21,timeHours:1},
 {empId:'M9',name:'直接職稱',groupId:'G2',role:'AQC組長',containers:16,timeHours:1}
]});
const actualRoster={employees:[
 {employeeId:'M1',employeeName:'月份職稱',jobTitle:'AQC'},
 {empId:'M2',name:'人資職稱','職稱':'ＡＱＣ（組長）'},
 {empId:'M3',name:'姓名標註',role:'AQC'},
 {empId:'M4',name:'正式非組長',jobTitle:'ARMG'},
 {empId:'M6',name:'一般人員',jobTitle:'AQC'},
 {empId:'M7',name:'名冊分組標註',jobTitle:'AQC',group:'組長'},
 {empId:'M8',name:'月班表副組長',jobTitle:'AQC'}
],schedules:[
 {empId:'M1',schedule:{__personnel:{role:'AQC 組長',group:'D組'}}},
 {empId:'M2',schedule:{__personnel:{role:'AQC',group:'A組'}}},
 {empId:'M8',schedule:{__personnel:{role:'副組長',group:'C組'}}}
]};
const sourceBefore=JSON.stringify(actualSource),rosterBefore=JSON.stringify(actualRoster);
const actual=analytics.assignPersonGroups(actualSource.people,actualRoster);
const expectedLeaders=['M1','M2','M3','M5','M7','M8','M9'];
assert.deepEqual(actual.filter(p=>p.leader).map(p=>p.id).sort(),expectedLeaders);
assert.equal(actual.find(p=>p.id==='M3').moves,60);
assert.equal(actual.find(p=>p.id==='M3').hours,3);
assert.equal(actual.find(p=>p.id==='M3').efficiency,20);
assert.equal(actual.find(p=>p.id==='M4').leader,false,'explicit other official role takes precedence over historical label');
assert.equal(actual.find(p=>p.id==='M4').group,'C組');
assert.equal(actual.find(p=>p.id==='M1').group,'D組','recorded operation group is retained but not shown in team ranking');
assert.equal(JSON.stringify(actualSource),sourceBefore);assert.equal(JSON.stringify(actualRoster),rosterBefore);
assert.equal(analytics.displayPersonName('姓名標註（組長）'),'姓名標註');
assert.equal(analytics.isPeopleLeader('AQC／副組長'),true);
assert.equal(analytics.isPeopleLeader('領班'),false);
leaderContext.peopleReport=actualSource;leaderContext.setGroupRoster(actualRoster,'2026-12');
leaderContext.choosePeopleGroup('組長');
for(const p of actual.filter(p=>p.leader))assert(leaderTable.innerHTML.includes(p.name+'（組長）'));
assert(!leaderTable.innerHTML.includes('（組長）（組長）'));
assert(!leaderTable.innerHTML.includes('正式非組長'));
for(const group of ['A組','B組','C組','D組']){
 leaderContext.choosePeopleGroup(group);
 for(const p of actual.filter(p=>p.leader))assert(!leaderTable.innerHTML.includes(p.name),p.name+' excluded from '+group);
 if(group==='D組')assert(leaderTable.innerHTML.includes('一般人員'));
}
leaderContext.choosePeopleGroup('ALL');assert.equal((leaderTable.innerHTML.match(/<tr>/g)||[]).length,9);
leaderContext.setGroupRoster(null,'2026-12');leaderContext.choosePeopleGroup('組長');
assert(leaderTable.innerHTML.includes('姓名標註（組長）'),'explicit source labels remain available without roster');
console.log('PASS production monthly role fields, AQC/full-width titles, source suffix and group, weighted identity merge and exclusive leader filter');
