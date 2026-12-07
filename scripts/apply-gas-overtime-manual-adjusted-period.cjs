'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const ops=[
  [
    "function p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance){",
    "function p79DirectManualAdjustedPeriodV1_(date,rule,attendance){\n if(!attendance||!attendance.inId||!attendance.outId||!(attendance.end>attendance.start)||attendance.end-attendance.start>24*3600000||rule[0]!=='延')return false;\n const env=p79DirectRuleEnvelope_(date,rule),n=p79DirectInterval_(date,rule[4],rule[5]);\n return Math.min(attendance.end,n[1])>Math.max(attendance.start,n[0])&&\n  Math.min(attendance.end,env.overtime[1])-Math.max(attendance.start,env.overtime[0])>=60000&&\n  env.overtime[1]-env.overtime[0]===Number(rule[2])*3600000;\n}\nfunction p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance){"
  ],
  [
    " if(!(attendance.end>attendance.start)||Math.abs(attendance.start-env.start)>tol||\n    Math.abs(attendance.end-env.end)>tol||attendance.start>env.overtime[0]||attendance.end<=env.overtime[0]||p79DirectDeclarationEndV1_(attendance.end)<env.overtime[1]||\n    env.overtime[1]-env.overtime[0]!==Number(rule[2])*3600000)",
    " if(request.manualAdjustedPeriod===true?!p79DirectManualAdjustedPeriodV1_(date,rule,attendance):\n    (!(attendance.end>attendance.start)||Math.abs(attendance.start-env.start)>tol||\n    Math.abs(attendance.end-env.end)>tol||attendance.start>env.overtime[0]||attendance.end<=env.overtime[0]||p79DirectDeclarationEndV1_(attendance.end)<env.overtime[1]||\n    env.overtime[1]-env.overtime[0]!==Number(rule[2])*3600000))"
  ],
  [
    " const rosterAdjustment=p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance);",
    " const rosterAdjustment=p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance);\n if(request.manualAdjustedPeriod===true&&(!rosterAdjustment||!p79DirectManualAdjustedPeriodV1_(date,rule,attendance)))\n  throw Error('人工指定加班須確認正式調班及完整實際打卡，未寫入');"
  ],
  [
    "||attendance.start>envelope.overtime[0]||attendance.end<=envelope.overtime[0]||p79DirectDeclarationEndV1_(attendance.end)<envelope.overtime[1]||envelope.overtime[1]-envelope.overtime[0]!==Number(rule[2])*3600000))",
    "||(request.manualAdjustedPeriod===true?!p79DirectManualAdjustedPeriodV1_(date,rule,attendance):\n    (attendance.start>envelope.overtime[0]||attendance.end<=envelope.overtime[0]||p79DirectDeclarationEndV1_(attendance.end)<envelope.overtime[1]||envelope.overtime[1]-envelope.overtime[0]!==Number(rule[2])*3600000))))"
  ],
  [
    "if(attendance.start<=actual.overtime[0]&&attendance.end>actual.overtime[0]&&p79DirectDeclarationEndV1_(attendance.end)>=actual.overtime[1]&&actual.overtime[1]-actual.overtime[0]===Number(rule[2])*3600000)",
    "if(request.manualAdjustedPeriod===true?!!request.adjustedRosterShift&&p79DirectManualAdjustedPeriodV1_(date,rule,attendance):\n   (attendance.start<=actual.overtime[0]&&attendance.end>actual.overtime[0]&&p79DirectDeclarationEndV1_(attendance.end)>=actual.overtime[1]&&actual.overtime[1]-actual.overtime[0]===Number(rule[2])*3600000))"
  ],
  [
    " if(rosterAdjustment)report.adjustedRosterShift={...rosterAdjustment};",
    " if(rosterAdjustment)report.adjustedRosterShift={...rosterAdjustment};\n if(request.manualAdjustedPeriod===true)report.manualAdjustedPeriod=true;"
  ],
  [
    "return (!request.adjustedRosterShift||",
    "return (request.manualAdjustedPeriod!==true||r.manualAdjustedPeriod===true)&&(!request.adjustedRosterShift||"
  ],
  [
    "if(!actual||actual.from!==expected.from",
    "if(data.manualAdjustedPeriod===true&&saved.manualAdjustedPeriod!==true||!actual||actual.from!==expected.from"
  ],
  [
    "roundedManualCoverageV1:true},report:",
    "roundedManualCoverageV1:true,manualAdjustedPeriodV1:true},report:"
  ],
  [
    "'adjustedIndependentFrom','adjustedRosterShift'];",
    "'adjustedIndependentFrom','adjustedRosterShift','manualAdjustedPeriod'];"
  ]
];
function patch(source){for(const [from,to] of ops){if(source.split(from).length!==2)throw Error('GAS source differs: '+from.slice(0,100));source=source.replace(from,to);}new vm.Script(source);return source;}
module.exports=patch;
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output||input===output)throw Error('Usage: node scripts/apply-gas-overtime-manual-adjusted-period.cjs LIVE_Code.gs PATCHED_Code.gs');fs.writeFileSync(output,patch(fs.readFileSync(input,'utf8')));console.log('Patch verified; deploy GAS and verify readback separately.');}
