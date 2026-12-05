'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const api=require('../assets/port79-shift-reminder.js');
const ctx=vm.createContext({Date,Number,Math,Map,Set,String,Object,Array,RegExp});
vm.runInContext(fs.readFileSync('integrations/port79-punch-reminder-readonly.gs','utf8'),ctx);
const d=s=>Date.parse(s+'+08:00'),date='2026-12-05';
const settings={enabled:true,inMinutes:10,outMinutes:15};
const base={id:date+'|regular',date,label:'中班',start:d(date+'T16:00'),end:d('2026-12-06T00:00'),channel:'REGULAR'};
const row={channel:'REGULAR',in:base.start-600000,inId:'IN'};
const check=(periods,rows,now,c=settings,complete=true)=>api.collect({periods,rows,now,settings:c,complete});
const plan=(shift,meta={},special=null,leave=[],times={})=>ctx.p79ReminderPlanPeriodsV1_(date,shift,meta,special,leave,times);
const report=(position,normalStart,normalEnd,overtimeStart,overtimeEnd)=>({overtimeReport:{id:'TEST',position,normalStart,normalEnd,overtimeStart,overtimeEnd}});
let passed=0;function test(name,fn){fn();passed++;console.log('PASS '+name);}
test('before start',()=>assert.equal(check([base],[],base.start-1).length,0));
test('IN grace',()=>assert.equal(check([base],[],base.start+599999).length,0));
test('missing IN after configured grace',()=>assert.equal(check([base],[],base.start+600000)[0].missing.join(','),'上班簽到'));
test('OUT grace',()=>assert.equal(check([base],[row],base.end+899999).length,0));
test('missing OUT after midnight grace',()=>assert.equal(check([base],[row],base.end+900000)[0].missing.join(','),'下班簽退'));
test('both missing',()=>assert.equal(check([base],[],base.end+900000)[0].missing.length,2));
test('completed cross-day shift clears notice',()=>assert.equal(check([base],[{...row,out:base.end,outId:'OUT'}],base.end+900000).length,0));
test('zero-minute threshold',()=>assert.equal(check([base],[],base.start,{...settings,inMinutes:0}).length,1));
test('switch off',()=>assert.equal(check([base],[],base.end+900000,{...settings,enabled:false}).length,0));
test('incomplete official evidence',()=>assert.equal(check([base],[],base.end+900000,settings,false).length,0));
test('normal middle',()=>assert.equal(plan('中')[0].end,d('2026-12-06T00:00')));
test('special shift uses official end instead of normal end',()=>{
 const periods=plan('早',{shiftEnd:'19:30'},'10:00');
 assert.equal(periods[0].start,d(date+'T10:00'));
 assert.equal(periods[0].end,d(date+'T19:30'));
 assert.equal(check(periods,[],d(date+'T16:15'),{...settings,inEnabled:false}).length,0);
});
test('special shift without official end never guesses checkout',()=>assert.equal(plan('早',{},'10:00').length,0));
test('special roster code uses explicit shift times',()=>assert.equal(plan('颱',{shiftStart:'20:00',shiftEnd:'04:00'})[0].end,d('2026-12-06T04:00')));
test('configured night shift remains on next calendar day',()=>assert.equal(plan('晚',{},null,[],{晚:{start:'00:00',end:'09:00'}})[0].end,d('2026-12-06T09:00')));
test('clock-out switch is independent',()=>assert.equal(check([base],[],base.end+900000,{...settings,outEnabled:false})[0].missing.join(','),'上班簽到'));
test('night shift belongs to previous roster date',()=>assert.equal(plan('晚')[0].end,d('2026-12-06T08:00')));
test('midnight overtime',()=>assert.equal(plan('中',report('after',16,24,0,4))[0].end,d('2026-12-06T04:00')));
test('night overtime',()=>assert.equal(plan('晚',report('after',24,8,8,12))[0].end,d('2026-12-06T12:00')));
test('before-shift overtime',()=>assert.equal(plan('早',report('before',8,16,4,8))[0].start,d(date+'T04:00')));
test('overtime end suppresses premature missing OUT',()=>assert.equal(check(plan('中',report('after',16,24,0,4)),[row],base.end+900000).length,0));
test('rest day no plan',()=>assert.equal(plan('休').length,0));
test('rest day overtime',()=>assert.equal(plan('休',report('full','','',8,16))[0].end,d(date+'T16:00')));
test('approved leave with only dates fails closed',()=>assert.equal(plan('早',{},null,[{startTime:date,endTime:date}]).length,0));
test('overtime flag without times fails closed',()=>assert.equal(plan('中',{overtime:true}).length,0));
test('cross year',()=>assert.equal(check([{...base,start:d('2026-12-31T16:00'),end:d('2027-01-01T00:00')}],[],d('2027-01-01T00:15')).length,1));
test('overlapping plans suppress ambiguous notices',()=>assert.equal(check([base,{...base,id:'x',start:base.start+3600000}],[],base.end+900000).length,0));

test('50 distinct employees never materialize the full roster or leave table',()=>{
 let fullReads=0,ownReads=0,archive=null;
 function sheet(rows){
  return {getLastRow:()=>rows.length+1,getRange:(start,col,n,width)=>({
   createTextFinder(pattern){
    let sensitive=true;
    const f={useRegularExpression(){return f;},matchCase(v){sensitive=v;return f;},matchEntireCell(){return f;},
     findAll(){return rows.slice(start-2,start-2+n).map((row,i)=>({row,i})).filter(x=>new RegExp(pattern,sensitive?'':'i').test(String(x.row[col-1]))).map(x=>({getRow:()=>start+x.i}));},
     findNext(){return f.findAll()[0]||null;}};
    return f;
   },
   getDisplayValues(){if(n===rows.length&&width>1)fullReads++;else ownReads+=n;return rows.slice(start-2,start-2+n).map(row=>row.slice(col-1,col-1+width));}
  })};
 }
 Object.assign(ctx,{
  SCHEDULE_HEADERS:Array(6),LEAVE_HEADERS:Array(12),SHEET_SCHEDULE:'roster',
  normalizeEmpId_:v=>String(v||'').trim().toUpperCase(),
  normalizeScheduleMonth_:v=>{const m=String(v).trim().match(/^(\\d{4})[-\\/]?(\\d{1,2})$/);return m?m[1]+'-'+m[2].padStart(2,'0'):String(v).trim();},
  safeJsonParse_:(v,d)=>{try{return JSON.parse(v);}catch(e){return d;}},
  scheduleCurrentMonthKey_:()=> '2026-12',
  p79ReminderArchiveSheetV1_:()=>archive,
  readLeaveRecords_:s=>s.getLastRow()<2?[]:s.getRange(2,1,s.getLastRow()-1,12).getDisplayValues().map(row=>({empId:String(row[2]).trim().toUpperCase(),status:row[10]}))
 });
 const roster=(emp,month,shift)=>[emp,'name','role','group',month,JSON.stringify({[date]:shift})];
 const rows=Array.from({length:500},(_,i)=>roster('E'+i,'2026-12',i%2?'早':'中'));
 rows.push(roster(' e.1+ ','2026-12','晚'),roster('E011','2026-11','休'));
 const ss={getSheetByName:()=>sheet(rows)};
 for(let i=0;i<50;i++)assert.equal(ctx.p79ReminderOwnRosterV1_(ss,'2026-12','E'+i)[date],i%2?'早':'中');
 assert.equal(fullReads,0);assert.equal(ownReads,50);
 assert.equal(ctx.p79ReminderOwnRosterV1_(ss,'2026-12','E.1+')[date],'晚');
 assert.equal(Object.keys(ctx.p79ReminderOwnRosterV1_(ss,'2026-12','E999')).length,0);
 archive=sheet([roster('E999','2026/11','中'),roster('E1','2026-11','晚')]);
 assert.equal(ctx.p79ReminderOwnRosterV1_(ss,'2026-11','E1')[date],'晚');
 assert.equal(Object.keys(ctx.p79ReminderOwnRosterV1_(ss,'2026-11','E011')).length,0);
 archive=sheet([roster('E999','2026-10','中')]);
 assert.equal(ctx.p79ReminderOwnRosterV1_(ss,'2026-11','E011')[date],'休');
 const l=(id,status)=>['','',''+id,'','','','','','','',status,''];
 const leaves=ctx.p79ReminderOwnLeavesV1_(sheet([l('E0','已核准'),l('E1','已核准'),l(' e0 ','待審核')]),'E0');
 assert.equal(leaves.length,1);assert.equal(leaves[0].empId,'E0');
 assert.equal(fullReads,0);
});

const html=fs.readFileSync('attendance/index.html','utf8');
assert(html.includes('src="../assets/port79-shift-reminder.js?'));
assert(html.includes('window.p79PunchInProgress!==true && window.P79MissingPunchNotice && !window.P79ShiftReminder'));
const settingsHtml=fs.readFileSync('settings/index.html','utf8');
assert(settingsHtml.includes('punchReminder:normalizeMissing'));
assert(settingsHtml.includes('其他管理員已修改漏打卡提醒'));
console.log(JSON.stringify({passed,scope:'pure fixtures + static integration; no production writes'}));
