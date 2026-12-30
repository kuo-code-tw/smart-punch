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
