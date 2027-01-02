const assert=require('node:assert/strict');
function extract(html,name){
 const start=html.indexOf('    function '+name+'('), end=html.indexOf('\n    }',start);
 assert(start>=0&&end>start,'missing schedule dependency '+name);
 return html.slice(start,end+6);
}
module.exports=html=>['p79SpecialNightDisplayCode', 'p79SpecialAttendanceDecision', 'p79SpecialCalendarAttendanceDecision', 'p79ScheduleMixedRestPreview', 'p79AuditNationalPeriodLabel', 'p79SpecialNightRosterDate'].map(name=>extract(html,name)).join('\n')+'\n';
