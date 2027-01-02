'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('leave/index.html','utf8');
const start=html.indexOf('let p79SavedCoverReportBusy=false;'),end=html.indexOf('function p79OpenLeaveCover(',start);
const scopedStart=html.indexOf('function p79LeaveReportDates('),scopedEnd=html.indexOf('function p79ApplyCompletion(',scopedStart);
assert(start>=0&&end>start&&scopedStart>=0&&scopedEnd>scopedStart);
const ticks=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};
const date='2026-12-03';
const report={id:'R1',planned:false,workDate:date,overtimeDate:date,code:'延16-20',note:'本人加班',declaredHours:4,adjustedIndependentFrom:'prior'};
const makeContext=(emp,d)=>({ok:true,empId:emp,date:d,revision:'1:2:3:2026-12',schedules:[{empId:emp,schedule:{__meta:{[d]:emp==='A'&&d===date?{overtimeReport:report}:{}}}}]});
async function parallelResolver(){
 const ctx=vm.createContext({Date,Map,Set});vm.runInContext(html.slice(scopedStart,scopedEnd),ctx);
 const entry={empId:'A',forEmpId:'P',date,coverDate:date},requests=[];
 const result=ctx.p79ReadScopedLeaveOvertime('L',entry,d=>new Promise(resolve=>requests.push({d,resolve})),true);
 await ticks();assert.equal(requests.length,3,'all adjacent-date reads start together');
 for(const x of requests)x.resolve(makeContext('A',x.d));
 const found=await result;assert.equal(found.state,'unverified');assert.equal(found.other[0].report.id,'R1');
 let calls=0;
 const changed=await ctx.p79ReadScopedLeaveOvertime('L',entry,async d=>({...makeContext('A',d),revision:++calls===3?'2:2:3:2026-12':'1:2:3:2026-12'}),true);
 assert.equal(calls,6);assert.equal(changed.other[0].report.id,'R1');
 const error=await ctx.p79ReadScopedLeaveOvertime('L',entry,async d=>{if(d===date)throw Error('timeout');return makeContext('A',d);},true);
 assert.equal(error.state,'unverified');assert.equal(error.other,undefined);
}
function fixture(mode="success"){
 let dialog,editor,activeReads=0,maxReads=0,monthCalls=0,leaveCalls=0,posted=0;
 const waits=[],editCalls=[],completions=[],nodes={};let saved=false;
 const corrected={...report,actualPunchFormalEditV1:true,actualPunchFormalIndependentV1:true,attendanceInId:'IN',attendanceOutId:'OUT',adjustedIndependentFrom:{reason:'actual-punch-outside-cover',leaveId:'L',forEmpId:'P',coverDate:date,overtimeDate:date}};
 const workers=['paid','multi'].includes(mode)?['A','B']:['A','B','C'];
 const contextFor=(emp,d)=>{const data=makeContext(emp,d);if(mode==='multi'&&d===date&&emp==='A'){const r={...report,adjustedIndependentFrom:undefined,note:'本人加班'};data.schedules[0].schedule.__meta[d]={overtimeReport:r,overtimeReports:[{...r,id:'R-SECOND',code:'延20-24'}]};}if(mode==='paid'&&d===date)data.schedules[0].schedule.__meta[d]={overtimeReport:{...corrected,id:emp==='A'?'R1':'R2',code:emp==='A'?'延16-20':'延20-24'}};if(mode==='next'&&d===date){if(emp==='A'&&saved)data.schedules[0].schedule.__meta[d]={overtimeReport:corrected};if(emp==='B')data.schedules[0].schedule.__meta[d]={overtimeReport:{...report,id:'R2'}};}return data;};
 const fresh={ok:true,leaveRecords:[{id:'L',empId:'P',status:'已核准',startDate:date,endDate:date}],leaveCoverAssignments:[{leaveId:'L',startDate:date,endDate:date,workerIds:workers,mode:'two'}]};
 function element(){return {dataset:{},children:[],textContent:'',disabled:false,hidden:false,style:{},setAttribute(){},append(...xs){this.children.push(...xs);},replaceChildren(){this.children=[];},querySelectorAll(){return []}}}
 const document={body:{appendChild(d){d.isConnected=true;dialog=d;}},getElementById(id){return id==='p79SavedCoverDetailsDialog'?dialog?.isConnected?dialog:null:editor;},createElement(tag){
  const el=element();if(tag!=='dialog')return el;
  const row=element();row.cells=[];Object.defineProperty(row,'innerHTML',{set(html){row.cells=Array.from(html.matchAll(/data-entry-status/g),()=>element());row.punches=row.cells.map(()=>element());row.actions=row.cells.map(()=>element());}});
  row.querySelectorAll=sel=>sel==='[data-entry-status]'?row.cells:sel==='[data-entry-punches]'?row.punches:sel==='[data-entry-actions]'?row.actions:(row.actions||[]).flatMap(c=>c.children.filter(x=>x.dataset.coverEdit));
  for(const sel of ['[data-close]','[data-status]','[data-reload]','[data-continue]','[data-batch]','[data-leave-person]'])nodes[sel]=element();
  nodes['[data-rows]']=row;
  el.querySelector=sel=>nodes[sel];el.addEventListener=(event,fn)=>{if(event==='close')el.onclose=fn;};el.showModal=()=>{el.open=true;};el.close=()=>{el.open=false;el.onclose();};el.remove=()=>{el.isConnected=false;};el.focus=()=>{};
  return el;
 }};
 const ctx=vm.createContext({Date,Map,Set,console,document,leaveAccess:'manage',p79LeaveListAudit:null,p79LeaveReceiptInFlight:null,p79LeaveNoWorkResults:new Map(),p79LeaveReceiptScope:()=> 'TOKEN',p79LeaveNoWorkDisplay:(_l,c)=>({...c,days:1,restDates:[]}),p79FetchCloudLeaveReceipts:async()=>({rows:[]}),p79ApplyCloudLeaveReceipt:()=>{},GAS_URL:'https://example.test/gas',leaveRequestToken:()=> 'TOKEN',p79CanReportOvertime:()=>true,esc:v=>v,normalizeLeaveFilterDate:v=>v,
  p79BuildLeaveCoverWorkdayEntries:async()=>workers.map(empId=>({empId,name:empId,date,coverDate:date,forEmpId:'P'})),
  p79LeaveCoverage:()=>({complete:true,units:workers.map(empId=>({empId,date})),signature:'s'}),p79LeaveOvertimeVerified:new Map(),p79ApplyCompletion:(...a)=>completions.push(a),leaveRecords:fresh.leaveRecords,
  p79ActivateLeaveHandoff:()=>{posted++;},p79OpenLeaveOvertimeHandoff:async()=>{},confirm:()=>{throw Error("native confirm must never be called during opening");},
  P79Overtime:{openReport:async p=>{editCalls.push(p);if(mode==='reject')throw Error('network test');if(mode==='closed')return null;editor={open:true,querySelector:()=>({textContent:mode==='error'?'❌ 雲端讀取失敗':''}),focus(){},addEventListener(_event,fn){this.onclose=fn;},close(){this.open=false;this.onclose?.();}};return editor;}},
  jsonFetch:async(url,options)=>{
   assert(!options.method||options.method==='GET','opening and checking remain read-only');
   const q=new URL(url).searchParams,action=q.get('action');
   if(action==='getLeaveData'){leaveCalls++;return fresh;}
   if(action==='getScheduleDataSecure'){monthCalls++;return {ok:true,month:'2026-12',schedules:[]};}
   assert.equal(action,'getOvertimeReportContext');
   const emp=q.get('empId'),d=q.get('date');
   if(!q.has('overtimeDate'))return contextFor(emp,d); // fresh click context
   activeReads++;maxReads=Math.max(activeReads,maxReads);
   try{
    if(emp==='A'||mode==='next'||mode==='paid'||mode==='multi')return contextFor(emp,d);
    return await new Promise(resolve=>waits.push(()=>resolve(makeContext(emp,d))));
   }finally{activeReads--;}
  }});
 vm.runInContext(html.slice(scopedStart,scopedEnd),ctx);vm.runInContext(html.slice(start,end),ctx);
 vm.runInContext(html.slice(html.indexOf('function p79LeaveSavedOvertimePeriod('),html.indexOf('let p79SavedCoverReportBusy=false;')),ctx);
 vm.runInContext(html.slice(html.indexOf('function p79CoverDetailPunchText('),html.indexOf("// The worker's complete attendance",html.indexOf('function p79CoverDetailPunchText('))),ctx);
 ctx.p79ReadOfficialLeaveWithRetry=async()=>{leaveCalls++;return fresh;};
 // Exercise the real edit event, stub only authoritative prefill integration
 // (its complete validation is covered by the existing receipt tests).
 ctx.p79OriginalCoverEditPrefill=(_id,entry,candidate)=>({empId:entry.empId,reportId:candidate.report.id,note:report.note});
 return {ctx,nodes,waits,editCalls,completions,closeEditor(){editor?.close();},confirmSave(){saved=true;editCalls[0].onConfirmedSave({result:{report:corrected}});},counts:()=>({activeReads,maxReads,monthCalls,leaveCalls,posted}),get dialog(){return dialog;}};
}
(async()=>{
 await parallelResolver();
 const f=fixture();await f.ctx.p79ReportSavedLeaveCover('L');await ticks();
 const rows=f.nodes['[data-rows]'];
 assert.equal(rows.cells.length,3);
 const edit=rows.actions[0].children.find(x=>x.dataset.coverEdit);
 assert(edit,'first authoritative report has edit action');assert.equal(edit.disabled,false);
 assert.equal(edit.textContent,'修改加班');assert.match(f.nodes['[data-status]'].textContent,/已核對 1 \/ 3/);
 assert.equal(f.nodes['[data-reload]'].disabled,true);
 assert(f.waits.length>0,'other employee is still loading');assert.equal(f.counts().monthCalls,1,'one monthly request');
 assert(f.counts().maxReads<=3,'cloud lane bounded');
 const opening=edit.onclick();await ticks();assert.equal(f.editCalls.length,0,'editor waits for earlier read lane to settle');while(f.waits.length)f.waits.shift()();await ticks();assert.equal(f.editCalls.length,1);assert.equal(f.nodes['[data-reload]'].disabled,true,'detail stays paused while editor is open');f.closeEditor();await opening;await ticks();
 assert.equal(f.editCalls.length,1);assert.equal(f.editCalls[0].reportId,'R1');assert.equal(f.editCalls[0].note,report.note,'opening must not change original note');assert.equal(f.dialog.open,true);assert.equal(f.counts().posted,0);
 f.dialog.close();
 // Closing an incomplete viewer does not block another open.
 await f.ctx.p79ReportSavedLeaveCover('L');await ticks();assert.equal(f.dialog.open,true);f.dialog.close();
 while(f.waits.length){f.waits.shift()();await ticks();}
 for(const [mode,pattern] of [['reject',/network test/],['closed',/原報單保留/],['error',/雲端讀取失敗/]]){
  const x=fixture(mode);await x.ctx.p79ReportSavedLeaveCover('L');await ticks();
  const cell=x.nodes['[data-rows]'].cells[0],button=x.nodes['[data-rows]'].actions[0].children.find(n=>n.dataset.coverEdit);
  const opening=button.onclick();await ticks();while(x.waits.length)x.waits.shift()();await opening;await ticks();
  assert.match(cell.children.at(-1).textContent,pattern);
  assert.equal(x.dialog.open,true);assert.equal(button.disabled,false);assert.equal(x.counts().posted,0);
  x.dialog.close();while(x.waits.length){x.waits.shift()();await ticks();}
 }
 const n=fixture('next');await n.ctx.p79ReportSavedLeaveCover('L');await ticks();
 void n.nodes['[data-rows]'].actions[0].children.find(x=>x.dataset.coverEdit).onclick();await ticks();
 assert.equal(n.editCalls[0].reportId,'R1');assert.equal(n.dialog.open,true);
 n.confirmSave();n.closeEditor();await ticks();
 assert.equal(n.editCalls.length,2,'confirmed save automatically opens the next different editable report');
 assert.equal(n.editCalls[1].reportId,'R2');
 assert.match(n.nodes['[data-rows]'].cells[0].textContent,/已正式申報｜本人加班/);
 assert(!n.nodes['[data-rows]'].actions[0].children.some(x=>x.dataset.coverEdit),'confirmed independent report cannot reopen');
 assert.equal(n.dialog.open,true);n.dialog.close();
 const single=fixture('next');await single.ctx.p79ReportSavedLeaveCover('L','B');await ticks();
 assert.equal(single.nodes['[data-rows]'].cells.length,1,'individual selection isolates that employee');
 assert.equal(single.editCalls.length,1);assert.equal(single.editCalls[0].empId,'B');single.dialog.close();
 const c=fixture('next'),coverage={complete:true,signature:'s',units:[{empId:'A',date},{empId:'B',date}]};
 const one=c.ctx.p79RememberLeaveOvertime('L',coverage,{['A|'+date]:'reported',['B|'+date]:'pending'},'test');
 assert.equal(one.workers.A,'reported');assert.equal(one.workers.B,'pending');assert.equal(one.complete,false);assert.equal(one.reported,1);
 const both=c.ctx.p79RememberLeaveOvertime('L',coverage,{['A|'+date]:'reported',['B|'+date]:'reported'},'test');assert.equal(both.complete,true);
 const independent=c.ctx.p79RememberLeaveOvertime('L',coverage,{['A|'+date]:'reported',['B|'+date]:'independent'},'test');assert.equal(independent.complete,true);assert.equal(independent.workers.B,'independent');assert.equal(independent.reported,2);assert.equal(independent.covered,1);assert.equal(independent.independent,1);
 assert(c.ctx.p79LeaveFilingComplete('independent'));assert(!c.ctx.p79LeaveFilingComplete('pending'));assert(!c.ctx.p79LeaveFilingComplete('planned'));
 assert.equal(c.ctx.p79LeaveProgressText(independent,true),'加班：已申報完成（本人 1 筆）');
 const paid=fixture('paid');await paid.ctx.p79ReportSavedLeaveCover('L');await ticks();
 assert.match(paid.nodes['[data-status]'].textContent,/已正式申報 2 \/ 2 筆｜全部核對完成｜代班加班 0 筆｜本人加班 2 筆/);
 assert.equal(paid.nodes['[data-continue]'].hidden,true);assert.equal(paid.editCalls.length,0);
 for(const cell of paid.nodes['[data-rows]'].cells){assert.equal(cell.style.color,'#166534');assert.match(cell.textContent,/本人加班/);assert.match(cell.title,/不計入原代班/);}
 const paidStatus=paid.ctx.p79LeaveOvertimeVerified.get('L');
 assert.equal(paidStatus.complete,true);assert.equal(paidStatus.covered,0);assert.equal(paidStatus.independent,2);assert.equal(paidStatus.reported,2);paid.dialog.close();
 const multi=fixture('multi');await multi.ctx.p79ReportSavedLeaveCover('L','A');await ticks();
 const multiCell=multi.nodes['[data-rows]'].cells[0];
 assert.match(multiCell.textContent,/找到 2 筆原報單/);
 assert.equal(multi.editCalls.length,0,'multiple candidates must not auto-select');
 const multiButtons=multi.nodes['[data-rows]'].actions[0].children.filter(x=>x.dataset.coverEdit);
 assert.equal(multiButtons.length,1,'only primary report has the exact-ID editor');
 assert(multiCell.children.some(x=>/R-SECOND.*附加時段/.test(x.textContent)),'secondary and its blocker must be visible');
 void multiButtons[0].onclick();await ticks();assert.equal(multi.editCalls[0].reportId,'R1');multi.dialog.close();
 console.log('PASS bounded parallel dates, per-row edit while another row is pending, shared months, original ID, close/reopen and no writes');
})().catch(error=>{console.error(error);process.exitCode=1;});
