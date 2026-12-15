'use strict';
// Apply to a separately backed-up live Code.gs only; stop on any anchor mismatch.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const [input,output]=process.argv.slice(2);
if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('Use separate original and patched files');
const ops=[
  [
    "function p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance){",
    "// Explicit formal correction: same original receipt, date, original punches and\n// compatible existing relation only. Never override approved/revoked/split receipts.\nfunction p79DirectOriginalFormalReviewV1_(old,request){\n const r=old?.overtimeReport,date=String(request.date),credit=String(request.coverDate||date);\n const leave=String(request.leaveHandoffId||''),target=normalizeEmpId_(request.forEmpId||'');\n return !!(request.actualPunchFormalEditV1===true&&request.actualPunchCoverV1===true&&request.planned===false&&\n  r?.id&&r.planned===false&&String(r.id)===String(request.id)&&String(r.id)===String(request.replaceReportId)&&\n  !old.overtimeExcluded&&!old.overtimeReports?.length&&!r.deleted&&!r.revoked&&!r.adjustedIndependentFrom&&\n  !(old.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(r.id))&&\n  !['approvalStatus','approvedBy','approvedAt','reviewedBy','reviewedAt'].some(k=>r[k]!=null&&r[k]!=='')&&\n  String(r.workDate||date)===date&&String(r.overtimeDate||date)===String(request.overtimeDate||date)&&\n  !!leave&&!!target&&[r.leaveId,r.leaveHandoffId,old.leaveId,old.leaveHandoffId].filter(Boolean).every(v=>String(v)===leave)&&\n  [r.forEmpId,old.forEmpId].filter(Boolean).every(v=>normalizeEmpId_(v)===target)&&\n  [r.coverDate,old.coverDate].filter(Boolean).every(v=>String(v)===credit)&&\n  r.attendanceInId&&r.attendanceOutId&&String(r.attendanceInId)===String(request.attendanceInId)&&\n  String(r.attendanceOutId)===String(request.attendanceOutId));\n}\nfunction p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance){"
  ],
  [
    " const stored=keys.filter(k=>schedule[k]!=null&&String(schedule[k]).trim()!=='');\n if(!anchors[from]||!anchors[to]||from===to||!stored.length||stored.some(k=>String(schedule[k]).trim()!==from)||\n    request.manualReviewCoverage!==true||request.editPlannedOnly===true||!p79DirectOriginalPlannedReviewV1_(old,request)||",
    " const stored=keys.filter(k=>schedule[k]!=null&&String(schedule[k]).trim()!=='');\n const formal=p79DirectOriginalFormalReviewV1_(old,request);\n if(!anchors[from]||!anchors[to]||from===to||!stored.length||stored.some(k=>String(schedule[k]).trim()!==from)||\n    (formal?(request.manualReviewCoverage===true||request.manualAdjustedPeriod===true):\n     (request.manualReviewCoverage!==true||!p79DirectOriginalPlannedReviewV1_(old,request)))||request.editPlannedOnly===true||"
  ],
  [
    " const review={old:old,attendance:attendance};\n const accounting=p79DirectDatesV108_",
    " if(request.actualPunchFormalEditV1===true){\n  if(!p79DirectOriginalFormalReviewV1_(old,request))throw Error('正式原申報或原始打卡已變更，未調整班別');\n  const worker=normalizeEmpId_(request.empId),credit=String(coverDate);\n  const unique=(leaveCovers||[]).flatMap(c=>Array.isArray(c.dailyAssignments)&&c.dailyAssignments.length?\n   c.dailyAssignments.filter(a=>String(a.date)===credit).map(a=>({...c,...a})):\n   String(c.startDate)<=credit&&credit<=String(c.endDate)?[c]:[])\n   .filter(c=>(c.workerIds||[]).map(normalizeEmpId_).includes(worker));\n  if(unique.length!==1||String(unique[0].leaveId)!==String(request.leaveHandoffId)||\n     normalizeEmpId_(unique[0].leaveEmpId)!==normalizeEmpId_(request.forEmpId)||unique[0].mode!=='two')\n   throw Error('原請假日代班安排不唯一或已變更，未調整班別');\n }\n const review={old:old,attendance:attendance};\n const accounting=p79DirectDatesV108_"
  ],
  [
    "return (request.manualAdjustedPeriod!==true||r.manualAdjustedPeriod===true)&&",
    "return (request.actualPunchFormalEditV1!==true||r.actualPunchFormalEditV1===true)&&(request.manualAdjustedPeriod!==true||r.manualAdjustedPeriod===true)&&"
  ],
  [
    " if(accounting.adjustedShift||accounting.adjustedReview)report.adjustedCoverReview=true;",
    " if(accounting.adjustedShift||accounting.adjustedReview)report.adjustedCoverReview=true;\n if(request.actualPunchFormalEditV1===true)report.actualPunchFormalEditV1=true;"
  ],
  [
    "  if(plan.report.adjustedCoverReview===true&&saved.adjustedCoverReview!==true)throw Error('調班核對標記未通過正式讀回確認');",
    "  if(plan.report.adjustedCoverReview===true&&saved.adjustedCoverReview!==true)throw Error('調班核對標記未通過正式讀回確認');\n  if(data.actualPunchFormalEditV1===true&&(saved.actualPunchFormalEditV1!==true||saved.planned!==false||\n     String(saved.leaveId||'')!==String(data.leaveHandoffId||'')||String(saved.coverDate||'')!==String(data.coverDate||date)||\n     normalizeEmpId_(verify.schedule.__meta[date].forEmpId)!==normalizeEmpId_(data.forEmpId)))\n   throw Error('正式申報依出勤調班及原請假關聯未通過讀回核對，保留原ID');"
  ],
  [
    " const old=review?.old||{},r=old.overtimeReport,att=review?.attendance,date=String(request.date);\n if(request.actualPunchCoverV1!==true||request.planned!==false||request.editPlannedOnly||request.adjustedIndependentReview||\n    request.adjustedRosterShift||request.manualAdjustedPeriod||cover.mode!=='two'||request.coverPeriodMode==='same-day'||\n    cover.coverPeriodMode==='same-day'||cover.periodMode==='same-day')return null;",
    " const old=review?.old||{},r=old.overtimeReport,att=review?.attendance,date=String(request.date);\n const formal=request.actualPunchFormalEditV1===true,sameDay=request.coverPeriodMode==='same-day'||cover.coverPeriodMode==='same-day'||cover.periodMode==='same-day';\n if(request.actualPunchCoverV1!==true||request.planned!==false||request.editPlannedOnly||request.adjustedIndependentReview||\n    (!formal&&request.adjustedRosterShift)||request.manualAdjustedPeriod||cover.mode!=='two'||(!formal&&sameDay))return null;\n if(formal&&!p79DirectOriginalFormalReviewV1_(old,request))throw Error('正式原申報或原始打卡已變更，未調整班別');"
  ],
  [
    " if(r&&(!p79DirectOriginalPlannedReviewV1_(old,request)||String(r.leaveId||'')!==String(request.leaveHandoffId)||\n    normalizeEmpId_(old.forEmpId||r.forEmpId)!==target||String(r.coverDate||date)!==coverDate))",
    " if(r&&!formal&&(!p79DirectOriginalPlannedReviewV1_(old,request)||String(r.leaveId||'')!==String(request.leaveHandoffId)||\n    normalizeEmpId_(old.forEmpId||r.forEmpId)!==target||String(r.coverDate||date)!==coverDate))"
  ],
  [
    " if(!period)throw Error('原請假班別尚未確認');\n const bounds=p79DirectInterval_(coverDate,period[0],period[1]);\n if(env.overtime[0]<bounds[0]||env.overtime[1]>bounds[1])\n  throw Error('實際加班已判斷；時段不在原請假班段，原代班保留待核');",
    " if(formal&&sameDay){\n  const slot=workers.indexOf(worker),expected=p79DirectInterval_(coverDate,slot===0?'16':'20',slot===0?'20':'24');\n  if(date!==coverDate||env.overtime[0]!==expected[0]||env.overtime[1]!==expected[1])\n   throw Error('實際出勤不符合已儲存的同日代班時段，原代班保留待核');\n }else{\n  if(!period)throw Error('原請假班別尚未確認');\n  const bounds=p79DirectInterval_(coverDate,period[0],period[1]);\n  if(env.overtime[0]<bounds[0]||env.overtime[1]>bounds[1])\n   throw Error('實際加班已判斷；時段不在原請假班段，原代班保留待核');\n }"
  ],
  [
    " const credit=targetShift==='晚'?coverDate:date;\n if(String(request.overtimeDate||date)!==credit||r&&String(r.overtimeDate||date)!==credit)\n  throw Error('加班歸屬日不一致，原紀錄保留');\n return {shift,overtimeDate:credit,actualPunchReview:true};",
    " const credit=formal&&sameDay?coverDate:targetShift==='晚'?coverDate:date;\n if(String(request.overtimeDate||date)!==credit||r&&String(r.overtimeDate||date)!==credit)\n  throw Error('加班歸屬日不一致，原紀錄保留');\n if(formal){\n  const own=rows.find(x=>normalizeEmpId_(x.empId)===worker)?.schedule||{};\n  const normal=String(own[date]||'');\n  if(normal!==shift&&(!request.adjustedRosterShift||request.adjustedRosterShift.from!==normal||request.adjustedRosterShift.to!==shift))\n   throw Error('實際出勤正常班與正式班別不同，須同步核對正式調班權限');\n  if(normal===shift&&request.adjustedRosterShift)throw Error('正式班別已更新，請重新核對原申報');\n }\n return {shift,overtimeDate:credit,actualPunchReview:true};"
  ],
  [
    " // New two-person leave cover is two explicit same-day four-hour periods.\n // Keep the old adjacent-day rule for previously created historical reports.\n if(request.coverPeriodMode==='same-day'){",
    " // Formal correction must pass fresh-punch validation before legacy slot checks.\n if(request.actualPunchFormalEditV1===true){\n  const formal=p79DirectActualPunchCoverV1_(rows,request,rule,cover,coverDate,review);\n  if(!formal)throw Error('正式申報依實際出勤修正未通過核對');\n  return formal;\n }\n // New two-person leave cover is two explicit same-day four-hour periods.\n // Keep the old adjacent-day rule for previously created historical reports.\n if(request.coverPeriodMode==='same-day'){"
  ]
];
let source=fs.readFileSync(input,'utf8');
for(const [before,after] of ops){if(source.split(before).length!==2)throw Error('Live GAS source differs; stop: '+before.slice(0,110));source=source.replace(before,()=>after);}
const caps=/action:'getOvertimeReportContext',[^{\n]*?capabilities:\{([^{}\n]+)\},report:/g;
const matches=source.match(caps);if(matches?.length!==1||!matches[0].includes('actualPunchCoverV1:true')||matches[0].includes('actualPunchFormalEditV1:'))throw Error('Live GAS actual-punch capability missing or already patched');
source=source.replace(matches[0],matches[0].replace('},report:',',actualPunchFormalEditV1:true},report:'));
new vm.Script(source);fs.writeFileSync(output,source);console.log('Patched separate GAS source. Review diff and test before deployment.');
