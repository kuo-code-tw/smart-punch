const fs=require('node:fs');
const [input,output]=process.argv.slice(2);
if(!input||!output||input===output)throw Error('usage: node script input.gs output.gs (different files)');
const source=fs.readFileSync(input,'utf8');
const moduleCode=fs.readFileSync(require('node:path').join(__dirname,'../backend/annual-leave-ledger-v203.gs'),'utf8');
function once(s,from,to){if(s.split(from).length!==2)throw Error('Expected exactly one known route');return s.replace(from,to);}
if(source.includes('p79AnnualLedgerApiV203_'))throw Error('Patch already applied');
let next=once(source,"  if(action==='getLeaveOvertimeReceiptsV1')","  if(action==='annualLeaveLedgerV203'){try{return jsonOutput(p79AnnualLedgerApiV203_(params,false));}catch(error){return jsonOutput({ok:false,error:String(error.message||error)});}}\n  if(action==='getLeaveOvertimeReceiptsV1')");
next=once(next,"  if(action==='confirmAttendanceDayAndReconcile')","  if(action==='annualLeaveLedgerV203'){try{return jsonOutput(p79AnnualLedgerApiV203_(parsedData,true));}catch(error){return jsonOutput({ok:false,error:String(error.message||error)});}}\n  if(action==='confirmAttendanceDayAndReconcile')");
fs.writeFileSync(output,next+'\n'+moduleCode);
