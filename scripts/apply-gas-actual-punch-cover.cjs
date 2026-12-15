// Apply only to an exact matching downloaded LIVE Code.gs, never overwrite unrelated GAS functions.
'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const ops=[
  [
    "function p79DirectCoverCheckV107_(rows,request,rule,cover,leaves,coverDate,review){ ",
    "// Formal actual-punch review: no roster or leave assignment is rewritten.\nfunction p79DirectActualPunchCoverV1_(rows,request,rule,cover,coverDate,review){\n const old=review?.old||{},r=old.overtimeReport,att=review?.attendance,date=String(request.date);\n if(request.actualPunchCoverV1!==true||request.planned!==false||request.editPlannedOnly||request.adjustedIndependentReview||\n    request.adjustedRosterShift||request.manualAdjustedPeriod||cover.mode!=='two'||request.coverPeriodMode==='same-day'||\n    cover.coverPeriodMode==='same-day'||cover.periodMode==='same-day')return null;\n const workers=(cover.workerIds||[]).map(normalizeEmpId_),worker=normalizeEmpId_(request.empId),target=normalizeEmpId_(request.forEmpId);\n if(workers.length!==2||new Set(workers).size!==2||!workers.includes(worker)||worker===target||\n    normalizeEmpId_(cover.leaveEmpId)!==target||old.overtimeExcluded||old.overtimeReports?.length)\n  throw Error('原代班關聯或申報狀態無法確認');\n if(r&&(!p79DirectOriginalPlannedReviewV1_(old,request)||String(r.leaveId||'')!==String(request.leaveHandoffId)||\n    normalizeEmpId_(old.forEmpId||r.forEmpId)!==target||String(r.coverDate||date)!==coverDate))\n  throw Error('原申報已變更，保留原紀錄');\n if(!r&&request.replaceReportId)throw Error('原申報已不存在');\n if(old.forEmpId&&normalizeEmpId_(old.forEmpId)!==target)throw Error('原代班對象已變更');\n if(!att?.inId||!att?.outId||String(att.inId)!==String(request.attendanceInId)||String(att.outId)!==String(request.attendanceOutId)||\n    !(att.end>att.start)||att.end-att.start>18*3600000||rule[0]!=='延'||Number(rule[2])!==4)\n  throw Error('須有唯一完整上下班打卡及有效四小時代班規則');\n const anchors={早:[480,960],中:[960,0],晚:[0,480]};\n const shift=Object.keys(anchors).find(k=>p79DirectMinute_(rule[4])%1440===anchors[k][0]&&p79DirectMinute_(rule[5])%1440===anchors[k][1]);\n const env=p79DirectRuleEnvelope_(date,rule),tol=45*60000;\n if(!shift||Math.abs(att.start-env.start)>tol||Math.abs(att.end-env.end)>tol||\n    p79DirectDeclarationEndV1_(att.end)<env.end||env.overtime[1]-env.overtime[0]!==4*3600000)\n  throw Error('完整打卡與所選正常班及加班時段不符');\n const targetRow=rows.find(x=>normalizeEmpId_(x.empId)===target&&p79DirectCoverShiftV107_(x,coverDate));\n const targetShift=p79DirectCoverShiftV107_(targetRow,coverDate),period={早:['08','16'],中:['16','24'],晚:['24','08']}[targetShift];\n if(!period)throw Error('原請假班別尚未確認');\n const bounds=p79DirectInterval_(coverDate,period[0],period[1]);\n if(env.overtime[0]<bounds[0]||env.overtime[1]>bounds[1])\n  throw Error('實際加班已判斷；時段不在原請假班段，原代班保留待核');\n for(const row of rows){\n  if(normalizeEmpId_(row.empId)===worker)continue;\n  for(const [day,m] of Object.entries(row.schedule?.__meta||{})){\n   for(const other of [m?.overtimeReport,...(Array.isArray(m?.overtimeReports)?m.overtimeReports:[])]){\n    if(!other?.id||other.planned!==false||m.overtimeExcluded||String(other.leaveId||'')!==String(request.leaveHandoffId)||\n       String(other.coverDate||day)!==coverDate||(m.overtimeRevocations||[]).some(x=>x?.confirmed&&String(x.reportId)===String(other.id)))continue;\n    const span=p79DirectRuleEnvelope_(String(other.workDate||day),[other.category,other.code,other.declaredHours,other.convertedHours,other.normalStart,other.normalEnd,other.overtimeStart,other.overtimeEnd,other.position]).overtime;\n    if(env.overtime[0]<span[1]&&span[0]<env.overtime[1])throw Error('實際代班時段與其他已申報代班重疊');\n   }\n  }\n }\n const credit=targetShift==='晚'?coverDate:date;\n if(String(request.overtimeDate||date)!==credit||r&&String(r.overtimeDate||date)!==credit)\n  throw Error('加班歸屬日不一致，原紀錄保留');\n return {shift,overtimeDate:credit,actualPunchReview:true};\n}\n\nfunction p79DirectCoverCheckV107_(rows,request,rule,cover,leaves,coverDate,review){ "
  ],
  [
    " if(date===coverDate&&rule[0]!=='延')return;",
    " const actualPunch=p79DirectActualPunchCoverV1_(rows,request,rule,cover,coverDate,review);\n if(actualPunch)return actualPunch;\n if(date===coverDate&&rule[0]!=='延')return;"
  ],
  [
    "adjustedReview:!!(adjusted&&request.manualReviewCoverage===true)",
    "adjustedReview:!!(adjusted&&request.manualReviewCoverage===true),actualPunchReview:adjusted?.actualPunchReview===true"
  ],
  [
    "}else if(request.editPlannedOnly!==true&&request.manualReviewCoverage!==true){if(request.coverPeriodMode!=='same-day')schedule[date]=assigned;}",
    "}else if(request.editPlannedOnly!==true&&request.manualReviewCoverage!==true&&!accounting.actualPunchReview){if(request.coverPeriodMode!=='same-day')schedule[date]=assigned;}"
  ],
  [
    "manualAdjustedPeriodV1:true},report:",
    "manualAdjustedPeriodV1:true,actualPunchCoverV1:true},report:"
  ]
];
const [input,output]=process.argv.slice(2);if(!input||!output||input===output)throw Error('Usage: node scripts/apply-gas-actual-punch-cover.cjs LIVE_Code.gs PATCHED_Code.gs');
let src=fs.readFileSync(input,'utf8');for(const [a,b] of ops){if(src.split(a).length!==2)throw Error('Live GAS source differs; stop: '+a.slice(0,100));src=src.replace(a,()=>b);}new vm.Script(src);fs.writeFileSync(output,src);console.log('Patched; deploy existing GAS web app separately after tests.');
