'use strict';
const fs=require('node:fs'),path=require('node:path');
function apply(source,helper=fs.readFileSync(path.join(__dirname,'../backend/month-row-delta.gs'),'utf8')){
 if(source.includes('function p79AttendanceMonthVersionsV1_('))throw Error('already installed; inspect current GAS source');
 if(!source.includes('function p79SecureLegacyRead_(')||!source.includes('function p79ReadMonthRowDelta_(')||!source.includes('function p79MonthRowCanonical_(')||!source.includes('getMonthRowDelta'))throw Error('Missing deployed month delta route; inspect current GAS');
 const anchor='function p79ReadMonthRowDelta_(data) {';
 if(source.split(anchor).length!==2)throw Error('Month delta handler changed; inspect before applying');
 const start=helper.indexOf('function p79AttendanceMonthVersionsV1_(');
 if(start<0)throw Error('Missing month versions helper');
 return source.replace(anchor,anchor+"\n  if (data && data.read === 'getAttendanceMonthVersions') return p79AttendanceMonthVersionsV1_(data);")+'\n'+helper.slice(start)+'\n';
}
module.exports={apply};
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output||input===output)throw Error('Provide separate current GAS input and patched output');fs.writeFileSync(output,apply(fs.readFileSync(input,'utf8')));}
