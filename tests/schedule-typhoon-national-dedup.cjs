const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('schedule/index.html','utf8');
const extract=name=>{
 const start=html.indexOf('    function '+name+'('),end=html.indexOf('\n    }',start);
 assert(start>=0&&end>start,'function not found '+name);
 return html.slice(start,end+6);
};
const month='2026-10',day=d=>month+'-'+String(d).padStart(2,'0');
const roster=Object.fromEntries(Array.from({length:31},(_,i)=>[day(i+1),'早']));
roster[day(3)]='國'; // national-classified typhoon stop
roster[day(4)]='國'; // national-classified typhoon work
roster[day(7)]='國'; // genuine national day, unaffected
roster[day(12)]='休'; // ordinary rest label unchanged
const emp={id:'EMP',name:'測試'},initial=JSON.stringify(roster);
const c={
 Map,Set,Date,Array,String,Object,Number,Math,JSON,
 monthlyScheduleData:{EMP:roster},monthlyScheduleMeta:{EMP:{}},
 p79RestQuota:()=>({days:31,counts:{例:4,休:5,國:2}}),
 p79TyphoonDates:()=>[],p79AutomaticRestMetadata:()=>({}),p79EmploymentStartDate:()=>'',scheduleEscapeHtml:x=>String(x||'')
};
c.p79ScheduleRestClient=()=>({status:()=>({evidence:{complete:false}})});
// Synthetic display-day evidence for this standalone typhoon-column test.
// The production day classifier is covered separately by schedule visibility tests.
c.p79VisibleRestDayAudit=()=>{
 const dates={例:[],休:[],國:[]};
 for(const [dayCode,value] of Object.entries(roster))
  if(dates[value])dates[value].push(dayCode);
 return dates;
};
c.window=c;vm.createContext(c);
c.employees=[emp,{id:'MARKER'}];c.monthlyScheduleData.MARKER={[day(20)]:'颱'};
c.approvedLeaveRecordsOnDate=()=>[];
if(!c.p79ScheduleRestClient)c.p79ScheduleRestClient=()=>({status:()=>({evidence:{complete:false,days:{}}})});
const {productionFunction,quotaDependencies}=require('./helpers/schedule-functions.cjs');
vm.runInContext(['p79ScheduleSpecialSummaryColumns','p79ScheduleElectionSummaryDates','p79ScheduleRestLeaveDates'].map(name=>productionFunction(html,name)).join('\n'),c);
vm.runInContext(quotaDependencies(fs.readFileSync('assets/port79-rest-allocation.js','utf8')),c);
vm.runInContext(extract('p79ScheduleHasVerifiedPunch'),c);
vm.runInContext(extract('p79DailyRestCount'),c);
vm.runInContext(extract('p79ScheduleRestCountCells'),c);
const compute=(off,work)=>c.p79ScheduleRestCountCells(emp,month,{},off,work,c.p79VisibleRestDayAudit());
const cell=(html,category)=>html.match(new RegExp('<td data-rest-category="'+category+'"[\\s\\S]*?<\\/td>'))?.[0]||'';
assert.deepEqual(JSON.parse(JSON.stringify(c.p79DailyRestCount(emp,month,{}).counts)),{例:0,休:1,國:3},'start with three national days and one separately visible rest day');
let result=compute([day(3)],[day(4)]);
assert.match(cell(result,'國'),/<span>1\/1<\/span>/,'two typhoon dates are subtracted from 國');
assert.match(cell(result,'颱'),/<span>2<\/span>/,'two typhoon days count once each');
assert.doesNotMatch(cell(result,'國'),/03、04/,'national tooltip does not retain typhoon days');
assert.match(cell(result,'颱'),/颱風日：2 天（03、04）.*不重複計入國定假日/);
assert.doesNotMatch(cell(result,'颱'),/停\d+／勤\d+/,'no separate off/work subline');
assert.equal([...result.matchAll(/<td\b/g)].length,4,'only four summary columns');
result=compute([day(3),day(4)],[day(4)]);
assert.match(cell(result,'國'),/<span>1\/1<\/span>/,'duplicate event day never subtracts twice');
assert.match(cell(result,'颱'),/<span>2<\/span>/,'duplicate event day counted once');
result=compute([],[]);
assert.match(cell(result,'國'),/<span>3\/0<\/span>/,'no typhoon flag never alters 國');
assert.match(cell(result,'颱'),/<span>0<\/span>/);
// A partial attendance redraw can provide empty event arrays even though the
// official special-day setting is already loaded. Only summary cells change.
c.p79TyphoonDates=()=>[day(3)];
result=compute([],[]);
assert.match(cell(result,'國'),/<span>2\/0<\/span>/);
assert.doesNotMatch(cell(result,'國'),/國超額/);
assert.match(cell(result,'颱'),/<span>0<\/span>/,'do not change existing typhoon attendance eligibility');
assert.equal(JSON.stringify(roster),initial,'summary never edits daily shifts');
c.p79TyphoonDates=()=>[];
c.monthlyScheduleMeta.EMP[day(3)]={overtimeReport:{id:'TYPHOON',category:'國',code:'國08-16',typeName:'颱風天加班'}};
result=compute([],[]);
assert.match(cell(result,'國'),/<span>2\/0<\/span>/,'formal typhoon filing cannot count as national');
assert.match(cell(result,'颱'),/<span>0<\/span>/,'a filing start date must not create a second typhoon calendar event');
c.monthlyScheduleMeta.EMP={};
roster[day(4)]='早';
c.monthlyScheduleMeta.EMP[day(4)]={overtimeReport:{id:'SAVED',category:'國'}};
const unchanged=JSON.stringify(c.monthlyScheduleMeta);
result=compute([day(3)],[day(4)]);
assert.match(cell(result,'國'),/<span>1\/1<\/span>/,'formal overtime category 國 on typhoon day belongs solely to 颱 count');
assert.match(cell(result,'颱'),/<span>2<\/span>/);
assert.equal(JSON.stringify(c.monthlyScheduleMeta),unchanged,'confirmed overtime report is preserved');
assert.equal(JSON.stringify(roster),JSON.stringify({...JSON.parse(initial),[day(4)]:'早'}),'do not change shifts');
assert(html.includes('p79ScheduleRestCountCells(emp,yearMonth,automaticRestMeta,typhoonShownDates,typhoonWorkedDates,visibleRestDates,specialSummaryColumns)'));
for(const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(script[1].trim())new vm.Script(script[1]);
console.log('PASS national/typhoon no-double-count, typhoon simple total, duplicate/off+worked, saved report unchanged, quota unchanged');
