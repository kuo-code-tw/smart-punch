'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function patch(source){
 const ops=[
 ['function p79DirectOriginalFormalReviewV1_(old,request){',`// V174: legacy independent audit is evidence, not a blanket conflict.
function p79LegacyIndependentFormalV174_(r,request){
 const a=r?.adjustedIndependentFrom,date=String(request.date);
 return !!(a&&r.actualPunchFormalIndependentV1!==true&&r.manualAdjustedPeriod===true&&request.actualPunchFormalIndependentV1===true&&
  a.leaveId&&String(a.leaveId)===String(request.leaveHandoffId||'')&&normalizeEmpId_(a.forEmpId)===normalizeEmpId_(request.forEmpId)&&
  String(a.coverDate)===String(request.coverDate||date)&&String(a.overtimeDate)===String(request.overtimeDate||date));
}
function p79DirectOriginalFormalReviewV1_(old,request){`],
 ['!r.deleted&&!r.revoked&&!r.adjustedIndependentFrom&&',`!r.deleted&&!r.revoked&&(!r.adjustedIndependentFrom||p79LegacyIndependentFormalV174_(r,request))&&
  (!request.expectedOriginalCode||String(r.code).trim()===String(request.expectedOriginalCode).trim())&&
  (!request.expectedOriginalCategory||String(r.category).trim()===String(request.expectedOriginalCategory).trim())&&`],
 [' const anchors={早:[480,960],中:[960,0],晚:[0,480]};\n const shift=Object.keys(anchors).find(k=>p79DirectMinute_(rule[4])',` if(formal&&((request.expectedPunchStart!=null&&Number(request.expectedPunchStart)!==att.start)||(request.expectedPunchEnd!=null&&Number(request.expectedPunchEnd)!==att.end)))throw Error('正式打卡時間已變更，未調整班別');
 const anchors={早:[480,960],中:[960,0],晚:[0,480]};
 const shift=Object.keys(anchors).find(k=>p79DirectMinute_(rule[4])`],
 [' if(coverageMismatch&&(!formal||request.actualPunchFormalIndependentV1!==true))',` const legacyIndependent=formal&&p79LegacyIndependentFormalV174_(r,request);
 const independent=coverageMismatch||legacyIndependent;
 if(independent&&(!formal||request.actualPunchFormalIndependentV1!==true))`],
 [' if(!coverageMismatch)for(const row of rows){',' if(!independent)for(const row of rows){'],
 ['if((!coverageMismatch&&sourceCredit!==credit)','if((!independent&&sourceCredit!==credit)'],
 [` if(coverageMismatch)return {shift,overtimeDate:date,actualPunchReview:true,independentSource:{
  leaveId:String(request.leaveHandoffId),forEmpId:target,coverDate:String(coverDate),overtimeDate:sourceCredit,
  reason:'actual-punch-outside-cover'`,` if(independent)return {shift,overtimeDate:date,actualPunchReview:true,independentSource:{
  ...(legacyIndependent?r.adjustedIndependentFrom:{}),leaveId:String(request.leaveHandoffId),forEmpId:target,coverDate:String(coverDate),overtimeDate:sourceCredit,
  reason:coverageMismatch?'actual-punch-outside-cover':'legacy-independent-reconciliation'`],
 ["saved.adjustedIndependentFrom?.reason!=='actual-punch-outside-cover'","saved.adjustedIndependentFrom?.reason!==plan.report.adjustedIndependentFrom?.reason"]
 ];
 for(const [before,after] of ops){if(source.split(before).length!==2)throw Error('V173 source differs: '+before);source=source.replace(before,()=>after);}
 new vm.Script(source);return source;
}
if(require.main===module){const [src,dest]=process.argv.slice(2);if(!src||!dest||path.resolve(src)===path.resolve(dest))throw Error('Separate backup and output required');fs.writeFileSync(dest,patch(fs.readFileSync(src,'utf8')),{flag:'wx'});}
module.exports={patch};
