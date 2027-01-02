'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function apply(source,helper=fs.readFileSync(path.join(__dirname,'../backend/flexible-leave-cover-plan-v208.gs'),'utf8')){
 if(source.includes('function p79FlexibleLeaveCoverV208_('))throw Error('already installed');
 const replaceIn=(name,anchor,replacement)=>{
  const start=source.indexOf('function '+name+'('),end=source.indexOf('\nfunction ',start+10);
  if(start<0)throw Error('missing '+name);
  const until=end<0?source.length:end,body=source.slice(start,until);
  if(body.split(anchor).length!==2)throw Error('anchor mismatch '+name);
  source=source.slice(0,start)+body.replace(anchor,()=>replacement)+source.slice(until);
 };
 replaceIn('p79DirectCoverCheckV107_', " if(!cover||!leave)throw Error('對應請假或代班安排已變更，未生成加班');",
  " if(!cover||!leave)throw Error('對應請假或代班安排已變更，未生成加班');\n const flexible=p79FlexibleLeaveCoverV208_(rows,request,rule,cover,coverDate,review);if(flexible)return flexible;");
 replaceIn('p79DirectDatesV108_', 'actualPunchReview:adjusted?.actualPunchReview===true,',
  'actualPunchReview:adjusted?.actualPunchReview===true,flexibleLeaveCoverPlanV208:adjusted?.flexibleLeaveCoverPlanV208===true,');
 replaceIn('p79PlanDirectReport_', ' if(!accounting.independentSource&&(accounting.adjustedShift||accounting.adjustedReview))report.adjustedCoverReview=true;',
  ' if(accounting.flexibleLeaveCoverPlanV208===true)report.flexibleLeaveCoverPlanV208=true;\n if(!accounting.independentSource&&(accounting.adjustedShift||accounting.adjustedReview))report.adjustedCoverReview=true;');
 // Context is the capability gate for the browser's future-plan preflight.
 replaceIn('p79GetOvertimeReportContext_', 'sameDayCoverFourHourV1:true,',
  'sameDayCoverFourHourV1:true,flexibleLeaveCoverPlanV208:true,');
 return source+'\n'+helper+'\n';
}
module.exports={apply};
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('separate V206 input and output required');const src=apply(fs.readFileSync(input,'utf8'));new vm.Script(src);fs.writeFileSync(output,src);}
