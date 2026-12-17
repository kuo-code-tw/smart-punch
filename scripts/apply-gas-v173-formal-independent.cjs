'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
// Applies to either the reviewed V172 full GAS or its repository core.
// Stops on mismatched/duplicate anchors; no changes to routes or permission checks.
function patch(source,{core=false}={}){
 const one=(a,b)=>{if(source.split(a).length!==2)throw Error('V172 source differs: '+a.slice(0,150));source=source.replace(a,()=>b);};
 // An exact retry of an independent conversion still supplies the old relation.
 // Compare it against the retained source audit, then all normal receipt fields.
 one(" var r=meta.overtimeReport;if(!r)return false;\n return (request.actualPunchFormalEditV1",` var r=meta.overtimeReport;if(!r)return false;
 if(request.actualPunchFormalIndependentV1===true&&request.actualPunchFormalEditV1===true&&r.actualPunchFormalIndependentV1===true){
  const a=r.adjustedIndependentFrom;
  if(!a||request.replaceReportId!==request.id||String(a.leaveId)!==String(request.leaveHandoffId||'')||
     normalizeEmpId_(a.forEmpId)!==normalizeEmpId_(request.forEmpId)||String(a.coverDate)!==String(request.coverDate||request.date)||
     String(a.overtimeDate)!==String(request.overtimeDate||request.date)||r.leaveId||r.forEmpId||meta.forEmpId||
     r.coverDate||r.overtimeDate!==String(request.date)||r.planned!==false||r.deleted||r.revoked||meta.overtimeExcluded)return false;
  request={...request,leaveHandoffId:'',forEmpId:'',coverDate:'',overtimeDate:String(request.date)};
 }
 return (request.actualPunchFormalEditV1`);
 // Compute the original coverage separately, never claim mismatched hours as cover.
 one(" if(formal&&sameDay){\n  const slot=workers.indexOf(worker),expected=", " let coverageMismatch=false;\n if(formal&&sameDay){\n  const slot=workers.indexOf(worker),expected=");
 one("  if(date!==coverDate||env.overtime[0]!==expected[0]||env.overtime[1]!==expected[1])\n   throw Error('實際出勤不符合已儲存的同日代班時段，原代班保留待核');", "  coverageMismatch=date!==coverDate||env.overtime[0]!==expected[0]||env.overtime[1]!==expected[1];");
 one("  if(env.overtime[0]<bounds[0]||env.overtime[1]>bounds[1])\n   throw Error('實際加班已判斷；時段不在原請假班段，原代班保留待核');\n }\n for(const row of rows){",`  coverageMismatch=env.overtime[0]<bounds[0]||env.overtime[1]>bounds[1];
 }
 if(coverageMismatch&&(!formal||request.actualPunchFormalIndependentV1!==true))
  throw Error(sameDay?'實際出勤不符合已儲存的同日代班時段，原代班保留待核':'實際加班已判斷；時段不在原請假班段，原代班保留待核');
 // Do not count the same worker's punch pair or overlapping overtime twice.
 if(formal)for(const row of rows){
  if(normalizeEmpId_(row.empId)!==worker)continue;
  for(const [day,m] of Object.entries(row.schedule?.__meta||{})){
   if(m?.overtimeExcluded)continue;
   for(const other of [m?.overtimeReport,...(Array.isArray(m?.overtimeReports)?m.overtimeReports:[])]){
    if(!other?.id||other.deleted||other.revoked||other.planned!==false||
       (day===date&&String(other.id)===String(request.id))||
       (m.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(other.id)))continue;
    if(String(other.attendanceInId||'')===String(att.inId)||String(other.attendanceOutId||'')===String(att.outId))throw Error('同一實際打卡已有其他正式申報');
    if(Math.abs(Date.parse(day+'T00:00:00+08:00')-Date.parse(date+'T00:00:00+08:00'))>2*86400000)continue;
    const span=p79DirectRuleEnvelope_(String(other.workDate||day),[other.category,other.code,other.declaredHours,other.convertedHours,other.normalStart,other.normalEnd,other.overtimeStart,other.overtimeEnd,other.position]).overtime;
    if(env.overtime[0]<span[1]&&span[0]<env.overtime[1])throw Error('本人實際加班與其他正式申報重疊');
   }
  }
 }
 // Only active COVER claims need the other worker's coverage overlap check.
 // A mismatch becomes wholly independent; no partial or duplicate cover claim.
 if(!coverageMismatch)for(const row of rows){`);
 one(" const credit=formal&&sameDay?coverDate:targetShift==='晚'?coverDate:date;\n if(String(request.overtimeDate||date)!==credit||r&&String(r.overtimeDate||date)!==credit)",` const credit=formal&&sameDay?coverDate:targetShift==='晚'?coverDate:date;
 const sourceCredit=String(request.overtimeDate||date);
 if((!coverageMismatch&&sourceCredit!==credit)||r&&String(r.overtimeDate||date)!==sourceCredit)`);
 one(" return {shift,overtimeDate:credit,actualPunchReview:true};",` if(coverageMismatch)return {shift,overtimeDate:date,actualPunchReview:true,independentSource:{
  leaveId:String(request.leaveHandoffId),forEmpId:target,coverDate:String(coverDate),overtimeDate:sourceCredit,
  reason:'actual-punch-outside-cover'
 }};
 return {shift,overtimeDate:credit,actualPunchReview:true};`);
 one(" if(request.overtimeDate&&String(request.overtimeDate)!==expected)throw Error('加班歸屬日應為 '+expected+'，未寫入錯日申報');",
 " if(!adjusted?.independentSource&&request.overtimeDate&&String(request.overtimeDate)!==expected)throw Error('加班歸屬日應為 '+expected+'，未寫入錯日申報');");
 one("actualPunchReview:adjusted?.actualPunchReview===true};","actualPunchReview:adjusted?.actualPunchReview===true,independentSource:adjusted?.independentSource||null};");
 one("if(accounting.adjustedShift||accounting.adjustedReview)report.adjustedCoverReview=true;","if(!accounting.independentSource&&(accounting.adjustedShift||accounting.adjustedReview))report.adjustedCoverReview=true;");
 one("report.adjustedIndependentFrom=old.overtimeReport.adjustedIndependentFrom;",`report.adjustedIndependentFrom=old.overtimeReport.adjustedIndependentFrom;
  if(old.overtimeReport.actualPunchFormalIndependentV1===true){
   if(planned||rule[0]!== '延')throw Error('已核對本人加班不可改為預排或代班');
   report.actualPunchFormalIndependentV1=true;report.actualPunchFormalEditV1=true;
  }`);
 // After all original-link/leave checks, remove only the worker's active coverage
 // linkage and keep the original report ID and verified origin as immutable audit.
 one(" const envelope=p79DirectRuleEnvelope_(date,rule),actualMinutes=planned?null:",` if(accounting.independentSource)request={...request,leaveHandoffId:'',forEmpId:'',coverDate:'',overtimeDate:date};
 const envelope=p79DirectRuleEnvelope_(date,rule),actualMinutes=planned?null:`);
 one(" if(independentAdjusted)report.adjustedIndependentFrom=independentAdjusted.source;",` if(accounting.independentSource){
  report.actualPunchFormalIndependentV1=true;
  report.adjustedIndependentFrom=accounting.independentSource;
 }else if(independentAdjusted)report.adjustedIndependentFrom=independentAdjusted.source;`);
 one(" delete value.overtimeExcluded;delete value.overtimeDeletedAt;",` if(accounting.independentSource){
  for(const k of ['leaveId','leaveHandoffId','coverDate','forName','coverAssignmentId'])delete value[k];
 }
 delete value.overtimeExcluded;delete value.overtimeDeletedAt;`);
 // Verify the actual stored claim, not the user's original link, and verify both
 // punch identifiers plus immutable source audit. Existing independent audit
 // verification below additionally checks the source date and person.
 one("String(saved.leaveId||'')!==String(data.leaveHandoffId||'')||String(saved.coverDate||'')!==String(data.coverDate||date)||",
 "String(saved.leaveId||'')!==String(plan.report.leaveId||'')||String(saved.coverDate||'')!==String(plan.report.coverDate||'')||");
 one("normalizeEmpId_(verify.schedule.__meta[date].forEmpId)!==normalizeEmpId_(data.forEmpId)))",
 "normalizeEmpId_(verify.schedule.__meta[date].forEmpId)!==normalizeEmpId_(plan.report.actualPunchFormalIndependentV1?'':data.forEmpId)||\n     plan.report.actualPunchFormalIndependentV1===true&&(saved.actualPunchFormalIndependentV1!==true||String(saved.overtimeDate)!==date||saved.forEmpId||saved.adjustedIndependentFrom?.reason!=='actual-punch-outside-cover')))");
 one("actualPunchCoverV1:true,actualPunchFormalEditV1:true}","actualPunchCoverV1:true,actualPunchFormalEditV1:true,actualPunchFormalIndependentV1:true}");
 // Retain both capability marker and original coverage audit in formal amendments.
 if(core)one("'adjustedRosterShift','manualAdjustedPeriod'];","'adjustedRosterShift','manualAdjustedPeriod','actualPunchFormalEditV1','actualPunchFormalIndependentV1'];");
 else one("'actualPunchFormalEditV1','mixedOvertimeExtensionId'","'actualPunchFormalEditV1','actualPunchFormalIndependentV1','mixedOvertimeExtensionId'");
 if(!core){
  if(source.includes('function p79V173TestFormalIndependent('))throw Error('V173 test already exists');
  source+=fs.readFileSync(path.join(__dirname,'../backend/v173-formal-independent-isolated-test.gs'),'utf8');
 }
 new vm.Script(source);return source;
}
if(require.main===module){
 const [input,output]=process.argv.slice(2);
 if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('Use separate V172 original and V173 output');
 fs.writeFileSync(output,patch(fs.readFileSync(input,'utf8')),{flag:'wx'});
}
module.exports={patch};
