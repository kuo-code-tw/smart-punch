'use strict';
const assert=require('node:assert/strict');
// Read exact production declarations. These are dependencies for isolated
// schedule fixtures, not alternative implementations of the business rules.
function productionFunction(source,name){
 const pattern=new RegExp('^([ \\t]*)(?:async )?function '+name+'\\(','m');
 const match=pattern.exec(source);
 assert(match,'missing production helper '+name);
 const end=source.indexOf('\n'+match[1]+'}',match.index);
 assert(end>match.index,'missing end of production helper '+name);
 return source.slice(match.index,end+match[1].length+2);
}
function displayDependencies(html){
 return ['p79SpecialNightDisplayCode','p79CompactOvertimeCode','p79OvertimePeriodLabel',
  'p79SpecialNightRosterDate','p79SpecialAttendanceDecision','p79SpecialCalendarAttendanceDecision',
  'p79ScheduleMixedRestPreview','p79AuditNationalPeriodLabel','p79ScheduleExportCellCode']
 .map(name=>productionFunction(html,name)).join('\n');
}
function quotaDependencies(asset){
 return ['p79RestElectionEventDay','p79RestElectionQuotaExcluded'].map(name=>productionFunction(asset,name)).join('\n');
}
module.exports={productionFunction,displayDependencies,quotaDependencies};

