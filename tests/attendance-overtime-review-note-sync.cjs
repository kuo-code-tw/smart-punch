'use strict';
const fs=require('fs'),assert=require('assert/strict');
async function run(source,html,assert){
 const stored=new Map(),months=new Map(),buttons=[];
 const makeButton=date=>({date,dataset:{p79AttendanceDate:date},style:{setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}},getAttribute:k=>k==='data-p79-attendance-date'?date:null,removeAttribute(k){delete this[k]},setAttribute(k,v){this[k]=v}});
 const strip={querySelectorAll:()=>buttons,querySelector:()=>null,appendChild(){}};
 const ctx={document:{readyState:'complete',getElementById:id=>id==='p79AttendanceDateStrip'?strip:null,createElement:()=>({style:{}})},renderRecordsPagination(){},p79AttendanceOvertimeMonths:months,localStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)},addEventListener(){}};
 ctx.window=ctx;new Function('ctx','with(ctx){'+source+'}')(ctx);
 const api=ctx.P79AttendanceOvertimeDayStatus;
 const dates=[];
 for(let i=0;i<365;i++){const date=new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10);dates.push(date);buttons.push(makeButton(date));}
 const report=(i,extras={})=>({id:'R'+i,code:i%2?'延16-20':'延20-08',overtimeStart:i%2?'16:00':'20',overtimeEnd:i%2?'20:00':'24:00',declaredHours:4,reportedAt:'original',modifiedAt:'changed',...extras});
 const put=(date,rows)=>{const key=date.slice(0,7);if(!months.has(key))months.set(key,{ready:true,token:'FIXTURE',rows:[],people:[]});const s=months.get(key);for(const [i,meta] of rows.entries()){const empId='E'+i;let r=s.rows.find(r=>r.empId===empId);if(!r){r={empId,schedule:{__meta:{}}};s.rows.push(r);s.people.push({empId,name:'測試'+i});}r.schedule.__meta[date]=meta;}return s;};
 for(const date of dates)put(date,[{overtimeReport:report(1)},{overtimeReport:report(2)}]);
 const snapshot=JSON.stringify([...months]);
 api.decorateOvertimeDateStrip(dates,dates[0]);
 for(const b of buttons){assert.equal(b.dataset.p79OvertimeAudit,'amended');assert.match(b.title,/正式申報已修改，請重新核對/);assert.match(b.title,/申報代碼：延16-20｜加班時段：16-20｜申報時數：4小時/);assert.match(b.title,/申報代碼：延20-08｜加班時段：20-24｜申報時數：4小時/);}
 const marks=Object.fromEntries(dates.map(date=>[date,api.reviewFingerprint(date,months.get(date.slice(0,7)))]));
 stored.set('p79.attendance.date.reviewed.confirmed.v2',JSON.stringify(marks));
 api.decorateOvertimeDateStrip([...dates].reverse(),dates[0]);
 for(const b of buttons){assert.equal(b.dataset.p79OvertimeAudit,'reported');assert.equal(b.style['background-color'],'#dcfce7');assert(b.title.startsWith(b.date));assert.doesNotMatch(b.title,/請重新核對/);assert.match(b.title,/已修改 2，已查核/);assert.equal((b.title.match(/已人工查核，修改歷史保留/g)||[]).length,2);assert.doesNotMatch(b['aria-label'],/請重新核對/);}
 assert.equal(JSON.stringify([...months]),snapshot,'display and review marks never mutate formal schedule data');
 const day='2026-12-08',s=months.get('2026-12'),b=buttons.find(x=>x.date===day);
 s.rows[0].schedule.__meta[day].overtimeReport.note='genuine changed note';
 api.decorateOvertimeDateStrip(dates,day);assert.equal(b.dataset.p79OvertimeAudit,'amended');assert.match(b.title,/請重新核對/);assert.doesNotMatch(b.title,/此版本已人工查核/);
 assert(api.markReviewed(day,true));
 s.rows[1].schedule.__meta[day].overtimeReports=[report(3,{planned:true})];
 assert(api.markReviewed(day,true));api.decorateOvertimeDateStrip(dates,day);
 assert.equal(b.dataset.p79OvertimeAudit,'pending');assert.equal(b.style['background-color'],'#fef3c7');assert.match(b.title,/預排待核對 1/);assert.match(b.title,/尚未正式申報，不列入加班費/);assert.doesNotMatch(b.title,/正式申報已修改，請重新核對/);
 s.rows[1].schedule.__meta[day].overtimeRevocations=[{confirmed:true,reportId:'R2'}];
 s.rows[1].schedule.__meta[day].overtimeReports=[];
 s.rows[0].schedule.__meta[day].overtimeReport={id:'R1',code:'延16-20',declaredHours:0};
 api.decorateOvertimeDateStrip(dates,day);assert.equal(b.dataset.p79OvertimeAudit,'reported');assert.match(b.title,/正式申報 1/);assert.doesNotMatch(b.title,/測試1：/);assert.match(b.title,/加班時段：未提供｜申報時數：0小時/);
 s.rows[0].schedule.__meta[day].overtimeExcluded=true;
 api.decorateOvertimeDateStrip(dates,day);assert.equal(b.dataset.p79OvertimeAudit,'none');assert.equal(b.style['background-color'],'#ffffff');assert.match(b.title,/沒有有效加班申報/);
 months.delete('2026-12');api.decorateOvertimeDateStrip(dates,day);assert.equal(b.dataset.p79OvertimeAudit,'unknown');assert.match(b.title,/尚未確認/);
 assert(html.includes('noteSync=20261209-v1'));
 return {dates:dates.length,employeesPerDate:2,extraCases:5};
}
if(require.main===module)run(fs.readFileSync('assets/port79-attendance-overtime.js','utf8'),fs.readFileSync('attendance/index.html','utf8'),assert).then(n=>console.log('PASS '+JSON.stringify(n))).catch(e=>{console.error(e);process.exitCode=1});
module.exports=run;
