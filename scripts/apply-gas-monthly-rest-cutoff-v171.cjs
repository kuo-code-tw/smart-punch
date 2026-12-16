'use strict';
// Apply only against the matching V170 GAS source. Does not deploy.
const fs=require('node:fs'),vm=require('node:vm');
function patch(source){
 const before="  if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)||value.slice(0,7)!==ctx.month||value>ctx.today)throw Error('截止日須為所選月份且不得晚於今天');";
 const after="  if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)||value.slice(0,7)!==ctx.month)throw Error('截止日須為所選月份');";
 if(source.split(before).length!==2)throw Error('Unknown or already patched GAS cutoff validator');
 const result=source.replace(before,after);new vm.Script(result);return result;
}
module.exports=patch;
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output)throw Error('Usage: node scripts/apply-gas-monthly-rest-cutoff-v171.cjs LIVE_Code.gs PATCHED_Code.gs');fs.writeFileSync(output,patch(fs.readFileSync(input,'utf8')));}
