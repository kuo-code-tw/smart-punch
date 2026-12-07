'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const ops=[
  [
    "function p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance){",
    "function p79DirectDeclarationEndV1_(end){\n if(!Number.isFinite(end))return NaN;\n const floor=Math.floor(end/3600000)*3600000;\n return floor+(end-floor>=45*60000?3600000:0);\n}\nfunction p79DirectRosterAdjustmentV1_(schedule,old,request,rule,attendance){"
  ],
  [
    "Math.abs(attendance.end-env.end)>tol||attendance.start>env.overtime[0]||attendance.end<env.overtime[1]||",
    "Math.abs(attendance.end-env.end)>tol||attendance.start>env.overtime[0]||attendance.end<=env.overtime[0]||p79DirectDeclarationEndV1_(attendance.end)<env.overtime[1]||"
  ],
  [
    "attendance.start>envelope.overtime[0]||attendance.end<envelope.overtime[1]||actualMinutes!==Number(rule[2])*60",
    "attendance.start>envelope.overtime[0]||attendance.end<=envelope.overtime[0]||p79DirectDeclarationEndV1_(attendance.end)<envelope.overtime[1]||envelope.overtime[1]-envelope.overtime[0]!==Number(rule[2])*3600000"
  ],
  [
    "if(attendance.start<=actual.overtime[0]&&attendance.end>=actual.overtime[1]&&actual.overtime[1]-actual.overtime[0]===Number(rule[2])*3600000)",
    "if(attendance.start<=actual.overtime[0]&&attendance.end>actual.overtime[0]&&p79DirectDeclarationEndV1_(attendance.end)>=actual.overtime[1]&&actual.overtime[1]-actual.overtime[0]===Number(rule[2])*3600000)"
  ],
  [
    "adjustedRosterSyncV1:true},report:",
    "adjustedRosterSyncV1:true,roundedManualCoverageV1:true},report:"
  ]
];
function patch(source){for(const [from,to] of ops){if(source.split(from).length!==2)throw Error('GAS source differs: '+from.slice(0,100));source=source.replace(from,to);}new vm.Script(source);return source;}
module.exports=patch;
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output||input===output)throw Error('Usage: node scripts/apply-gas-overtime-rounded-coverage.cjs LIVE_Code.gs PATCHED_Code.gs');fs.writeFileSync(output,patch(fs.readFileSync(input,'utf8')));console.log('Patch verified; deploy GAS and verify readback separately.');}
