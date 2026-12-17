
 // V174 isolated actual-punch formal correction; no production Spreadsheet/Properties writes.
function p79V174TestLegacyIndependent(){
 const day='2026-12-03',rule=['延','延16-20',4,6.02,'08','16','16','20','after','平日延時加班'];
 let checks=0;
 const check=(ok,msg)=>{if(!ok)throw Error('V174 '+msg);checks++;};
 const fixture=()=>({rows:[{empId:'L',schedule:{[day]:'年',__meta:{[day]:{leaveOriginalShift:'晚'}}}},{empId:'W',schedule:{[day]:'中',__meta:{[day]:{overtimeReport:{id:'TEST174',planned:false,attendanceInId:'I',attendanceOutId:'O',workDate:day,overtimeDate:day,code:'延16-20',category:'延',manualAdjustedPeriod:true,leaveId:'L1',forEmpId:'L',coverDate:day,adjustedIndependentFrom:{leaveId:'L1',forEmpId:'L',coverDate:day,overtimeDate:day}}}}}}],request:{actualPunchCoverV1:true,actualPunchFormalEditV1:true,actualPunchFormalIndependentV1:true,id:'TEST174',replaceReportId:'TEST174',empId:'W',date:day,month:day.slice(0,7),workDate:day,coverDate:day,overtimeDate:day,forEmpId:'L',leaveHandoffId:'L1',planned:false,attendanceInId:'I',attendanceOutId:'O',adjustedRosterShift:{from:'中',to:'早'}},attendance:{start:Date.parse(day+'T07:35:00+08:00'),end:Date.parse(day+'T19:48:00+08:00'),inId:'I',outId:'O'},covers:[{leaveId:'L1',leaveEmpId:'L',startDate:day,endDate:day,mode:'two',workerIds:['W','X']}],leaves:[{id:'L1',empId:'L',startDate:day,endDate:day,status:'已核准'}]});
 const run=x=>p79PlanDirectReport_(x.rows,x.request,rule,x.attendance,x.covers,x.leaves,[],true);
 let x=fixture(),before=JSON.stringify(x),r=run(x),saved=JSON.parse(JSON.stringify(r.rows))[1].schedule.__meta[day];
 check(saved.overtimeReport.id==='TEST174'&&saved.overtimeReport.actualPunchFormalEditV1===true&&!saved.overtimeReport.planned,'original receipt');
 check(saved.overtimeReport.actualPunchFormalIndependentV1===true&&!saved.overtimeReport.leaveId&&!saved.forEmpId&&!saved.overtimeReport.coverDate&&saved.overtimeReport.adjustedIndependentFrom?.leaveId==='L1'&&saved.overtimeReport.adjustedIndependentFrom?.forEmpId==='L'&&saved.overtimeReport.adjustedIndependentFrom?.coverDate===day,'leave linkage');
 check(saved.overtimeReport.attendanceInId==='I'&&saved.overtimeReport.attendanceOutId==='O'&&saved.overtimeReport.overtimeDate===day,'punch and date');
 check(r.rows[1].schedule[day]==='早'&&r.rows[0].schedule[day]==='年'&&JSON.stringify(x)===before,'roster and immutable source');
 x.rows=r.rows;x.attendance=null;check(run(x).duplicate===true,'idempotent retry');
 x=fixture();x.rows[1].schedule[day]='早';delete x.request.adjustedRosterShift;check(run(x).report.actualPunchFormalEditV1===true,'same roster');
 x=fixture();x.request.coverPeriodMode='same-day';check(run(x).report.actualPunchFormalEditV1===true,'same-day slot');
 const reject=(edit,msg)=>{let y=fixture();edit(y);const original=JSON.stringify(y);let denied=false;try{run(y);}catch(e){denied=true;}check(denied&&JSON.stringify(y)===original,msg);};
 reject(y=>y.attendance.outId='OTHER','wrong punch');reject(y=>y.attendance.end=Date.parse(day+'T19:44:00+08:00'),'incomplete coverage');reject(y=>y.rows[1].schedule.__meta[day].overtimeReport.approvedBy='manager','approved');reject(y=>y.rows[1].schedule.__meta[day].overtimeReport.revoked=true,'revoked');reject(y=>y.covers.push({...y.covers[0],leaveId:'OTHER'}),'ambiguous leave');reject(y=>y.leaves[0].status='已取消','cancelled leave');reject(y=>delete y.request.adjustedRosterShift,'missing shift authority request');x=fixture();x.request.coverPeriodMode='same-day';x.covers[0].workerIds.reverse();check(run(x).report.actualPunchFormalIndependentV1===true,'wrong same-day slot independent');

 // Use the actual sheet serializer/readback and audit planner on a new disposable book only.
 const book=SpreadsheetApp.create('PORT79_V174_隔離加班驗證_'+Utilities.getUuid());
 try{
  const sheet=book.getSheets()[0];let z=fixture();
  const rows=z.rows.map(row=>normalizeSchedulePayload_({...row,month:day.slice(0,7)}));
  rewriteScheduleSheet_(sheet,rows);SpreadsheetApp.flush();
  const original=readSchedules_(sheet);z.rows=original;const result=run(z);
  const audited=p79OtHistoryPlan_(original,result.rows,day.slice(0,7),{empId:'ISOLATED',name:'隔離驗證'});
  check(audited.events.length===1&&audited.events[0].action==='amended'&&audited.events[0].reportId==='TEST174','one amendment');
  audited.rows.forEach(row=>p79ValidateScheduleOvertime_(row,day.slice(0,7)));
  const journal=p79OtHistoryJournal_(book,day.slice(0,7),true);p79OtHistoryAppend_(journal,audited.events,'PREPARED');
  rewriteScheduleSheet_(sheet,audited.rows);SpreadsheetApp.flush();
  const reread=readSchedules_(sheet),worker=reread.find(row=>row.empId==='W'),verified=worker.schedule.__meta[day],receipt=verified.overtimeReport;
  check(receipt.id==='TEST174'&&receipt.actualPunchFormalEditV1===true&&receipt.planned===false&&receipt.attendanceInId==='I'&&receipt.attendanceOutId==='O'&&receipt.actualPunchFormalIndependentV1===true&&!receipt.leaveId&&!receipt.coverDate&&!verified.forEmpId&&receipt.adjustedIndependentFrom?.leaveId==='L1'&&receipt.adjustedIndependentFrom?.forEmpId==='L'&&receipt.adjustedIndependentFrom?.coverDate===day&&receipt.adjustedIndependentFrom?.overtimeDate===day&&receipt.adjustedIndependentFrom?.reason==='actual-punch-outside-cover'&&worker.schedule[day]==='早','cloud write and readback');
  check(p79OtHistoryCanonical_(p79OtHistorySnapshot_(worker,day))===p79OtHistoryCanonical_(audited.events[0].after),'audit snapshot readback');
  p79OtHistoryAppend_(journal,audited.events,'COMMITTED');
  z.rows=reread;z.attendance=null;check(run(z).duplicate===true,'cloud duplicate retry');
  check(reread.length===2&&reread.find(row=>row.empId==='L').schedule[day]==='年','other roster unchanged');
 }finally{DriveApp.getFileById(book.getId()).setTrashed(true);}
 Logger.log('V174_FORMAL_ACTUAL_TEST '+JSON.stringify({ok:true,checks,productionWrites:0}));
}

function p79V174RunRegression(){p79V172TestActualPunchFormalEdit();p79V173TestFormalIndependent();p79V174TestLegacyIndependent();}
