'use strict';
// Apply only to the currently deployed GAS source with every exact anchor intact.
const fs=require('node:fs'),vm=require('node:vm');
const ops=[
  [
    "function p79PlanDirectReport_(rows,request,rule,attendance,leaveCovers,leaveRecords,coverRows){",
    "// Explicitly confirmed adjusted normal shift; validate again inside the same\n// revision-checked write as the existing original overtime report.\nfunction p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance){\n const change=request.adjustedRosterShift;\n if(change==null)return null;\n const date=String(request.date),from=String(change.from||''),to=String(change.to||'');\n const anchors={早:[480,960],中:[960,0],晚:[0,480]};\n const keys=[...new Set([date,date.slice(-2),String(Number(date.slice(-2)))])];\n const stored=keys.filter(k=>schedule[k]!=null&&String(schedule[k]).trim()!=='');\n if(!anchors[from]||!anchors[to]||from===to||!stored.length||stored.some(k=>String(schedule[k]).trim()!==from)||\n    request.manualReviewCoverage!==true||request.editPlannedOnly===true||!p79DirectOriginalPlannedReviewV1_(old,request)||\n    old.overtimeExcluded===true||old.overtimeReports?.length||rule[0]!=='延'||!attendance?.inId||!attendance?.outId)\n  throw Error('正式調班資料或原預排已變更，未同步班別');\n if(p79DirectMinute_(rule[4])%1440!==anchors[to][0]||p79DirectMinute_(rule[5])%1440!==anchors[to][1])\n  throw Error('選定加班正常班與調整班別不符');\n const env=p79DirectRuleEnvelope_(date,rule),tol=45*60000;\n if(!(attendance.end>attendance.start)||Math.abs(attendance.start-env.start)>tol||\n    Math.abs(attendance.end-env.end)>tol||attendance.start>env.overtime[0]||attendance.end<env.overtime[1]||\n    env.overtime[1]-env.overtime[0]!==Number(rule[2])*3600000)\n  throw Error('實際打卡未完整符合調整後正常班及加班，未同步班別');\n return {from,to};\n}\nfunction p79PlanDirectReport_(rows,request,rule,attendance,leaveCovers,leaveRecords,coverRows){"
  ],
  [
    "if(old.overtimeReport?.id===request.id&&(old.overtimeReport.adjustedCoverReview===true||old.overtimeReport.adjustedIndependentFrom)&&p79DirectReportSameRequest_(old,request,rule))return {rows:next,duplicate:true,report:old.overtimeReport};",
    "if(old.overtimeReport?.id===request.id&&(old.overtimeReport.adjustedCoverReview===true||old.overtimeReport.adjustedIndependentFrom||old.overtimeReport.adjustedRosterShift)&&p79DirectReportSameRequest_(old,request,rule))return {rows:next,duplicate:true,report:old.overtimeReport};\n const rosterAdjustment=p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance);"
  ],
  [
    "const original=(independentAdjusted&&independentAdjusted.shift||accounting.adjustedShift)||(old.reportOriginalShift??old.overtimeOriginalShift??schedule[date]??'');",
    "const original=rosterAdjustment?.to||(independentAdjusted&&independentAdjusted.shift||accounting.adjustedShift)||(old.reportOriginalShift??old.overtimeOriginalShift??schedule[date]??'');"
  ],
  [
    "if(independentAdjusted)report.adjustedIndependentFrom=independentAdjusted.source;",
    "if(independentAdjusted)report.adjustedIndependentFrom=independentAdjusted.source;\n if(rosterAdjustment)report.adjustedRosterShift={...rosterAdjustment};"
  ],
  [
    "if(request.editPlannedOnly!==true&&request.manualReviewCoverage!==true){if(request.coverPeriodMode!=='same-day')schedule[date]=assigned;}",
    "if(rosterAdjustment){\n  schedule[date]=rosterAdjustment.to;\n  for(const key of new Set([date.slice(-2),String(Number(date.slice(-2)))]))\n   if(Object.prototype.hasOwnProperty.call(schedule,key))schedule[key]=rosterAdjustment.to;\n  value.manualRosterShift=rosterAdjustment.to;\n }else if(request.editPlannedOnly!==true&&request.manualReviewCoverage!==true){if(request.coverPeriodMode!=='same-day')schedule[date]=assigned;}"
  ],
  [
    "return r.id===request.id&&String(r.workDate||request.date)",
    "return (!request.adjustedRosterShift||r.adjustedRosterShift?.from===request.adjustedRosterShift.from&&r.adjustedRosterShift?.to===request.adjustedRosterShift.to)&&r.id===request.id&&String(r.workDate||request.date)"
  ],
  [
    "  plan.report=saved;\n }\n return {ok:true,id:data.id,empId:empId,date:date,workDate:date,overtimeDate:plan.report.overtimeDate,report:plan.report,duplicate:plan.duplicate,directOvertimeSaved:true};",
    "  if(data.adjustedRosterShift){\n   const expected=data.adjustedRosterShift,actual=saved.adjustedRosterShift,day=verify.schedule.__meta[date];\n   if(!actual||actual.from!==expected.from||actual.to!==expected.to||verify.schedule[date]!==expected.to||\n      day.manualRosterShift!==expected.to||day.reportOriginalShift!==expected.to||day.overtimeOriginalShift!==expected.to||\n      day.overtimeAssignedShift!==expected.to)\n    throw Error('正式調班與加班讀回不一致，請保留原申報ID核對，勿重複送出');\n  }\n  plan.report=saved;\n }\n return {ok:true,id:data.id,empId:empId,date:date,workDate:date,overtimeDate:plan.report.overtimeDate,report:plan.report,duplicate:plan.duplicate,directOvertimeSaved:true,...(data.adjustedRosterShift?{rosterShift:plan.report.adjustedRosterShift.to}:{})};"
  ],
  [
    "manualOvertimeCoverageV1:true},report:",
    "manualOvertimeCoverageV1:true,adjustedRosterSyncV1:true},report:"
  ],
  [
    "'adjustedCoverReview','adjustedIndependentFrom'];",
    "'adjustedCoverReview','adjustedIndependentFrom','adjustedRosterShift'];"
  ]
];
function patch(source){for(const [from,to] of ops){if(source.split(from).length!==2)throw Error('GAS source differs: '+from.slice(0,100));source=source.replace(from,to);}new vm.Script(source);return source;}
module.exports=patch;
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output||input===output)throw Error('Usage: node scripts/apply-gas-overtime-roster-adjustment-sync.cjs LIVE_Code.gs PATCHED_Code.gs');fs.writeFileSync(output,patch(fs.readFileSync(input,'utf8')));console.log('Patch verified; deploy GAS and verify real readback separately.');}
