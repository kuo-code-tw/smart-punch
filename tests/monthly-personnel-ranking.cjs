const assert=require('assert/strict'),fs=require('fs'),vm=require('vm'),path=require('path'),{rankMonth}=require('../assets/port79-personnel-ranking.js');
const roster=[{empId:'A',name:'王甲',group:'A組'},{empId:'B',name:'林乙',group:'B組'},{empId:'C',name:'陳丙',group:'A組'},{empId:'D',name:'零時數',group:'A組'}];
const row=(id,hours,disc,date='2026-10-01')=>({empId:id,name:roster.find(p=>p.empId===id)?.name||id,source:'working-report',workDate:date,workingNo:'S1',hours,disc,load:0,hc:0});
const records=[row('A',1,20),row('A',3,20),row('B',2,20),row('D',0,100),row('B',2,999,'2026-09-01'),{...row('B',1,999),source:'manual'}];
const args={month:'2026-10',records,roster,metrics:r=>r,groupFor:r=>r.empId==='B'?'B組':'A組'};
let ranked=rankMonth(args);const find=id=>ranked.find(p=>p.empId===id);
assert.equal(ranked.length,4);assert.equal(find('A').eff,10);assert.equal(find('A').containers,40);assert.equal(find('A').rank,1);assert.equal(find('B').rank,1);assert.equal(find('C').rank,null);assert.equal(find('C').count,0);assert.equal(find('D').rank,null);
ranked=rankMonth({...args,sortBy:'containers'});assert.equal(find('D').rank,1);assert.equal(find('A').rank,2);assert.equal(find('B').rank,3);assert.equal(find('C').rank,null);
const duplicate=[{empId:'X',name:'同名'},{empId:'Y',name:'同名'}];ranked=rankMonth({...args,roster:duplicate,records:[{...row('X',1,10),name:'同名'},{...row('Y',1,5),name:'同名'}]});assert.equal(ranked.length,2);assert.notEqual(ranked[0].key,ranked[1].key);
ranked=rankMonth({...args,records:[{...row('NAME:王甲',1,10),name:'王甲'}]});assert.equal(ranked.find(p=>p.empId==='A').count,1);assert.equal(ranked.length,4);
assert.deepEqual(rankMonth({...args,month:'bad'}),[]);
 // Team leaders with and without work must keep their verified category in the lower ranking.
 const leaderRoster=[{empId:'LEAD1',name:'測試組長',group:'不分組'},{empId:'LEAD2',name:'另一組長',group:'組長'},{empId:'UNKNOWN',name:'未分組',group:'不分組'}];
 const leaderRows=[{empId:'LEAD1',name:'測試組長',source:'working-report',workDate:'2026-10-01',workingNo:'S1',hours:1.65,disc:0,load:35,hc:0}];
 const leaderRank=rankMonth({...args,roster:leaderRoster,records:leaderRows,groupFor:()=> '組長'});
 assert.deepEqual(leaderRank.find(p=>p.empId==='LEAD1').groups,['組長']);
 assert.deepEqual(leaderRank.find(p=>p.empId==='LEAD2').groups,['組長']);
 assert.deepEqual(leaderRank.find(p=>p.empId==='UNKNOWN').groups,['組別待核對']);
 assert.equal(leaderRank.find(p=>p.empId==='LEAD1').containers,35);
 assert.equal(leaderRank.filter(p=>p.groups.includes('組長')).length,2);
 assert.equal(leaderRank.find(p=>p.empId==='LEAD1').rank,1);

const store=require('../assets/port79-aqc-schedule-groups.js').createStore();store.apply('2026-10',{ok:true,employees:[{empId:'A',name:'王甲',jobTitle:'AQC',group:'A組'},{empId:'B',name:'林乙',jobTitle:'ARMG'}],schedules:[]});assert.equal(store.personnel('2026-10').length,1);const copy=store.personnel('2026-10');copy[0].name='mutated';assert.equal(store.personnel('2026-10')[0].name,'王甲');
const html=fs.readFileSync(path.join(__dirname,'../aqc-efficiency/index.html'),'utf8');
function fn(name){const start=html.indexOf('function '+name+'('),line=html.slice(start,html.indexOf('\n',start));return (html.slice(start-6,start)==='async '?'async ':'')+(line.endsWith('}')?line:html.slice(start,html.indexOf('\n}',start)+2));}
assert(!/<button[^>]*data-tab="ranking"/.test(html));assert.equal((html.match(/<button[^>]*class="tab[^>]*data-tab=/g)||[]).length,9,'all nine currently approved management tabs remain present');assert.match(html,/<button[^>]*data-tab="multi-rod"/);
const reads=[],resolvers=[];let merged=0;const c={document:{getElementById:()=>({value:'2026-10'})},gcToken:'owner',requireEfficiencyAccess:()=>true,monthlyRankingReads:new Map(),renderMonthlyRanking(){},apiGetQuick:(action,p)=>{reads.push([action,p]);return new Promise(resolve=>resolvers.push(resolve));},mergeEfficiencyCloudData:()=>merged++,saveLocal(){},invalidateWorkloadIndex(){},activeEfficiencyTabName:()=> 'ranking'};vm.createContext(c);vm.runInContext(fn('loadMonthlyRanking'),c);
(async()=>{const task=c.loadMonthlyRanking();assert.equal(reads.length,2);await c.loadMonthlyRanking();assert.equal(reads.length,2);resolvers.forEach(r=>r({records:[]}));await task;assert.equal(merged,2);assert.equal(c.monthlyRankingReads.get('owner|2026-10').status,'ready');const stale=c.loadMonthlyRanking(true);c.gcToken='other';resolvers.slice(2).forEach(r=>r({records:[]}));await stale;assert.equal(merged,2);console.log(JSON.stringify({passed:8,failed:0,scope:'Monthly scope, weighted efficiency, ties, zero-work roster, IDs, read-only loading and stale sessions'}));})().catch(e=>{console.error(e);process.exitCode=1;});
