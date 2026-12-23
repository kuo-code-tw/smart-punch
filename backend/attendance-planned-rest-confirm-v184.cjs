'use strict';
// Exact V183 -> V184 patch of the deployed Apps Script main file.
// Usage: node backend/attendance-planned-rest-confirm-v184.cjs original.gs output.gs
// Tests: node backend/attendance-planned-rest-confirm-v184.cjs --test
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const endpoint="// V184: reuse the audited historical no-show cancellation for an explicitly reviewed date.\nfunction p79AttendanceConfirmAllowedV184_(session){\n return !!(session&&String(session.adminRole).toLowerCase()==='superadmin');\n}\nfunction p79ConfirmAttendanceDayV184_(data){\n const ss=getSpreadsheet_(true),token=data.gcToken||data.token||'';\n const session=gcRequireSystemPermission_(ss,token,'attendance','manage');\n gcRequireSystemPermission_(ss,token,'schedule','manage');\n gcRequireSystemPermission_(ss,token,'workhours','manage');\n if(!p79AttendanceConfirmAllowedV184_(session))throw Error('須由全公司超級管理員核對預排');\n const date=String(data.date||''),month=date.slice(0,7);\n const local=Utilities.formatDate(new Date(),'Asia/Taipei','yyyy-MM-dd HH:mm');\n if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)||!p79AutoRestQualifiedDayV69_(date,local.slice(0,10),Number(local.slice(11,13)),month+'-01'))throw Error('當日含跨日班尚未結束，不可取消預排');\n const lock=LockService.getScriptLock();\n if(!lock.tryLock(8000))throw Error('其他資料正在寫入，請稍後核對');\n let result;\n try{\n  if(scheduleReadEditLock_())throw Error('排班正在編輯，未修改預排');\n  const revision=[getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),month].join(':');\n  if(String(data.expectedRevision||'')!==revision)throw Error('正式排班已更新，請重新核對');\n  result=p79ReviewHistoricalRestPlans_(ss,true,{targetDate:date});\n  if(!result||result.ok!==true)throw Error(result?.error||'預排正式核對未完成');\n }finally{lock.releaseLock();}\n const snapshot=JSON.parse(getScheduleDataSecure_(ss,{month:month,scopeSession:session}).getContent());\n if(snapshot.ok!==true||!Array.isArray(snapshot.schedules))throw Error('正式排班讀回未完成');\n return Object.assign(snapshot,{date:date,plannedRestAttendanceVersion:1,attendanceConfirmed:true,cancelled:result.cancelled||0,punchReview:result.skipped||0,approvedReview:result.approvedReview||0});\n}\n";
const replacements=[
  [
    "  if(action==='saveAttendanceManualStatusV1')",
    "  if(action==='confirmAttendanceDayAndReconcile'){try{return jsonOutput(p79ConfirmAttendanceDayV184_(parsedData));}catch(error){return jsonOutput({ok:false,error:String(error.message||error)});}}\n  if(action==='saveAttendanceManualStatusV1')"
  ],
  [
    "existingSs||getSpreadsheet_(true),opt.scopeSession,result));",
    "existingSs||getSpreadsheet_(true),opt.scopeSession,Object.assign({},result,{plannedRestAttendanceVersion:1,plannedRestAttendanceCanConfirm:p79AttendanceConfirmAllowedV184_(opt.scopeSession)})));"
  ],
  [
    "function p79ReviewHistoricalRestPlans_(ss,update){",
    "function p79ReviewHistoricalRestPlans_(ss,update,options){\n  var target=String(options&&options.targetDate||'');"
  ],
  [
    "if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(start))return {ok:false,error:'未設定原有自動核對啟用日'};",
    "if(!target&&!/^\\d{4}-\\d{2}-\\d{2}$/.test(start))return {ok:false,error:'未設定原有自動核對啟用日'};"
  ],
  [
    "var months=Array.from(new Set(getScheduleDriveMonthIndex_().concat(legacy,regular,archive))).filter",
    "var months=target?[target.slice(0,7)]:Array.from(new Set(getScheduleDriveMonthIndex_().concat(legacy,regular,archive))).filter"
  ],
  [
    "if(date.slice(0,7)!==month||regular.includes(month)&&date>=start||",
    "if(date.slice(0,7)!==month||(target?date!==target:regular.includes(month)&&date>=start)||"
  ],
  [
    "if(!actual||actual[c.date]!==c.original||meta.overtimeReport||meta.overtimeAutoCancellation?.reportId!==c.reportId)",
    "if(!actual||actual[c.date]!==c.original||meta.overtimeReport||meta.overtimeAutoCancellation?.reportId!==c.reportId||!(meta.overtimeRevocations||[]).some(function(v){return v.confirmed===true&&String(v.reportId)===c.reportId;}))"
  ],
  [
    "finally{if(update)props.setProperty(cursorKey,month);}",
    "finally{if(update&&!target)props.setProperty(cursorKey,month);}"
  ],
  [
    "var report=meta.overtimeReport;\n  return !!(report&&report.planned===true&&report.id&&!p79OtAutoApproved_(report)&&",
    "var report=meta.overtimeReport;\n  if(report&&((Array.isArray(meta.overtimeReports)?meta.overtimeReports:[]).some(function(r){return r&&String(r.id||'')!==String(report.id||'')&&!(meta.overtimeRevocations||[]).some(function(v){return v.confirmed===true&&String(v.reportId)===String(r.id||'');});})))return false;\n  if(p79AutoRestOwnLeaveShiftV140_(row.schedule,date)&&!p79AutoRestHasLeaveV69_(leaveIndex,normalizeEmpId_(row.empId),date))return false;\n  return !!(report&&report.planned===true&&report.id&&!p79OtAutoApproved_(report)&&"
  ]
];
function apply(source){
 for(const [before,after] of replacements){
  if(source.split(before).length!==2)throw Error('Expected exactly one V183 anchor: '+before.slice(0,100));
  source=source.replace(before,after);
 }
 source+='\n'+endpoint;
 new vm.Script(source);
 return source;
}
function test(){
 let writes=0, releases=0, scopes=[], role='superadmin', edit=false, eligible=true, success=true, readback=true;
 const ctx={getSpreadsheet_:()=>({}),gcRequireSystemPermission_:(_ss,_t,sys,level)=>{scopes.push(sys+':'+level);return {adminRole:role};},
 Utilities:{formatDate:()=> '2026-12-23 20:00'},p79AutoRestQualifiedDayV69_:()=>eligible,
 LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>releases++})},
 scheduleReadEditLock_:()=>edit,getScheduleSyncRevision_:()=>1,getLeaveSyncRevision_:()=>2,getEmployeeAuthRevision_:()=>3,
 p79ReviewHistoricalRestPlans_:(_ss,update,opt)=>{assert.equal(update,true);assert.equal(opt.targetDate,'2026-12-20');writes++;return success?{ok:true,cancelled:1,skipped:0}:{ok:false,error:'missing evidence'};},
 getScheduleDataSecure_:()=>({getContent:()=>JSON.stringify(readback?{ok:true,schedules:[{empId:'SYNTHETIC'}]}:{ok:false})})};
 vm.createContext(ctx);vm.runInContext(endpoint,ctx);
 const req={date:'2026-12-20',expectedRevision:'1:2:3:2026-12',gcToken:'TEST'};
 assert.equal(ctx.p79ConfirmAttendanceDayV184_(req).cancelled,1);
 assert.deepEqual(scopes,['attendance:manage','schedule:manage','workhours:manage']);
 assert.equal(writes,1);assert.equal(releases,1);
 role='admin';assert.throws(()=>ctx.p79ConfirmAttendanceDayV184_(req),/超級管理員/);role='superadmin';
 eligible=false;assert.throws(()=>ctx.p79ConfirmAttendanceDayV184_(req),/尚未結束/);eligible=true;
 edit=true;assert.throws(()=>ctx.p79ConfirmAttendanceDayV184_(req),/正在編輯/);edit=false;
 assert.throws(()=>ctx.p79ConfirmAttendanceDayV184_({...req,expectedRevision:'old'}),/重新核對/);assert.equal(writes,1);
 success=false;assert.throws(()=>ctx.p79ConfirmAttendanceDayV184_(req),/missing evidence/);success=true;
 readback=false;assert.throws(()=>ctx.p79ConfirmAttendanceDayV184_(req),/讀回未完成/);
 assert.equal(releases,5);
 console.log('V184 endpoint: 7 scenarios PASS (mocked GAS, no production writes)');
}
if(require.main===module){
 if(process.argv[2]==='--test')test();
 else if(process.argv.length===4)fs.writeFileSync(process.argv[3],apply(fs.readFileSync(process.argv[2],'utf8')));
 else throw Error('Specify original and output or --test');
}
module.exports={apply,test};
