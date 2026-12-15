'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const [input,output]=process.argv.slice(2);
if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('Use separate original and patched files');
const core=fs.readFileSync(path.join(__dirname,'../backend/night-cover-dual-date-v108-core.gs'),'utf8');
let source=fs.readFileSync(input,'utf8');
function replaceOnce(before,after){
 if(source.split(before).length!==2)throw Error('Unexpected GAS source: '+before.slice(0,115));
 source=source.replace(before,()=>after);
}
if(source.includes('const originalLeave=String(originalReport?.leaveId'))throw Error('Integrity patch already exists');
const start=core.indexOf(' // A linked report cannot become unrelated');
const end=core.indexOf(' if(old.forEmpId',start);
if(start<0||end<=start)throw Error('Missing repository guard');
const anchor=' const independentAdjusted=request.adjustedIndependentReview===true?p79DirectIndependentAdjustedV1_(next,request,rule,attendance,old):null;';
replaceOnce(' const coverDate=p79DirectCoverDateV107_(request,old);',' let coverDate=p79DirectCoverDateV107_(request,old);');
replaceOnce(anchor,anchor+'\n'+core.slice(start,end).trimEnd());
const match=source.match(/action:'getOvertimeReportContext',[^{\n]*?capabilities:\{([^{}\n]+)\},report:/g);
if(match?.length!==1)throw Error('Cannot identify the overtime context receipt');
replaceOnce(match[0],match[0].replace('},report:',',leaveCoverIntegrityV1:true},report:'));
new vm.Script(source);
fs.writeFileSync(output,source);
