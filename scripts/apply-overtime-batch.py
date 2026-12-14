"""Apply to an exported GAS project. Refuse unknown route/validation layouts."""
import sys,pathlib
p=pathlib.Path(sys.argv[1])
s=p.read_text()
def sub(a,b):
 global s
 if s.count(a)!=1: raise ValueError('Unexpected backend version: '+a)
 s=s.replace(a,b)
sub("if(action==='getOvertimeReportContext')return jsonOutput(p79GetOvertimeReportContext_(params));","if(action==='getOvertimeReportContext')return jsonOutput(params.otGroup?p79GroupRead_(params):p79GetOvertimeReportContext_(params));")
sub('const saved=p79SaveDirectOvertimeReport_(ss,data,lock);','''if(data.otGroup){
          const group=p79GroupWrite_(ss,data,lock);
          directOvertimeRevisionFinalized=true;
          return jsonOutput(group);
        }
        const saved=p79SaveDirectOvertimeReport_(ss,data,lock);''')
sub('function p79SaveDirectOvertimeReport_(ss,data,writeLock){','function p79SaveDirectOvertimeReport_(ss,data,writeLock,group){')
sub('function p79GetOvertimeReportContext_(p){','function p79GetOvertimeReportContext_(p,group){')
sub('function p79OfficialOvertimePunchesV1_(ss,empId,date){','function p79OfficialOvertimePunchesV1_(ss,empId,date,group){')
i=s.index('function p79OfficialOvertimePunchesV1_')
j=s.index('function ',s.index('apiVersion:API_VERSION',s.index('function p79GetOvertimeReportContext_')))
part=s[i:j]
for expr,key in [('getDeletedRecordIds_(ss)',"'deleted'"),('p79ReadAttendanceMainDirectUnprotectedV54_(ss,month,null).records',"'records:'+month"),('readRecords_(sheet)',"'records:'+month"),('p79GetEmployeeMasterCached_(ss)',"'people'"),('p79ReadLeaveCoverAssignments_(ss)',"'covers'"),('getSystemConfig_()',"'rules'"),('readLeaveRecords_(leaveSheet)',"'leaves'"),('p79ElectionDaysV140_(ss)',"'election'")]:
 assert expr in part
 part=part.replace(expr,'p79GroupValue_(group,'+key+',()=>'+expr+')')
part=part.replace('p79OfficialOvertimePunchesV1_(ss,empId,date)','p79OfficialOvertimePunchesV1_(ss,empId,date,group)')
part=part.replace('const rows=readScheduleMonthOnly_(ss,month)||[];', 'const rows=group?group.rows:readScheduleMonthOnly_(ss,month)||[];')
part=part.replace('const schedules=(readScheduleMonthOnly_(ss,month)||[])','const schedules=JSON.parse(JSON.stringify(p79GroupValue_(group,"schedule:"+month,()=>readScheduleMonthOnly_(ss,month))||[]))')
part=part.replace('const mixed=data.mixedRestExtension===true;',"""if(group&&(data.mixedRestExtension||data.planned!==false||data.editPlannedOnly))throw Error('請使用原申報流程');
 const mixed=data.mixedRestExtension===true;""")
a=part.index("  PropertiesService.getScriptProperties().setProperty('P79_DIRECT_OVERTIME_ROSTER_CAS_")
b=part.index('  const verify=',a)
c=part.index('  plan.report=saved;',b)
d=part.index('\n}',c)
receipt=part[b:c].replace('readScheduleMonthOnly_(ss,month)','verified')+'''  if(saved.planned!==planned)throw Error('申報狀態讀回不符');
  plan.report=saved;
'''+part[part.index(' return {ok:true,id:data.id',c):d]
part=part[:a]+'''  const receipt=verified=>{
'''+receipt+'''
  };
  if(group){
   group.rows=plan.rows;
   group.changed=group.changed||!plan.duplicate;
   group.actor={empId:session.empId,name:session.name};
   return receipt;
  }
'''+part[a:b]+'''  return receipt(readScheduleMonthOnly_(ss,month));
 }'''+part[d:]
part=part.replace('p79V145SplitPair_(ss,date,rule,rules)','p79V145SplitPair_(ss,date,rule,rules,group)').replace('p79V146Candidate_(ss,date,own.schedule||{},records,config)','p79V146Candidate_(ss,date,own.schedule||{},records,config,group)')
part=part.replace('const session=gcRequireActionPermission_(ss,data.', 'const session=group?group.session:gcRequireActionPermission_(ss,data.')
part=part.replace('const ss=getSpreadsheet_(true),session=gcRequireActionPermission_(ss,p.', 'const ss=group?group.ss:getSpreadsheet_(true),session=group?group.session:gcRequireActionPermission_(ss,p.')
part=part.replace('JSON.parse(JSON.stringify(p79GroupValue_(group,"schedule:"+month,()=>readScheduleMonthOnly_(ss,month))||[])).filter(function(r){return allowed.has(normalizeEmpId_(r.empId));});','JSON.parse(JSON.stringify((p79GroupValue_(group,"schedule:"+month,()=>readScheduleMonthOnly_(ss,month))||[]).filter(function(r){return allowed.has(normalizeEmpId_(r.empId));})));')
for key in ('key','coverMonth','m'):
 part=part.replace('readScheduleMonthOnly_(ss,'+key+')','p79GroupValue_(group,"schedule:"+'+key+',()=>readScheduleMonthOnly_(ss,'+key+'))')
revision="[getScheduleSyncRevision_(),getLeaveSyncRevision_(),getEmployeeAuthRevision_(),month].join(':')"
assert part.count(revision)==2
part=part.replace(revision,"p79GroupValue_(group,'revision:'+month,()=>"+revision+")")
part=part.replace('ss.getSheetByName(SHEET_LEAVE)',"p79GroupValue_(group,'leaveSheet',()=>ss.getSheetByName(SHEET_LEAVE))")
part=part.replace('leaveSheet.getLastRow()>1',"p79GroupValue_(group,'leaveCount',()=>leaveSheet.getLastRow())>1")
part=part.replace('ss.getSheetByName(SHEET_RECORDS)',"p79GroupValue_(group,'mainSheet',()=>ss.getSheetByName(SHEET_RECORDS))")
part=part.replace('getAttendanceMonthlySheet_(ss,month,false)',"p79GroupValue_(group,'attSheet:'+month,()=>getAttendanceMonthlySheet_(ss,month,false))")
part=part.replace('p79PlanDirectReport_(rows,request,rule,attendance,covers,leaves,coverRows)','p79PlanDirectReport_(rows,request,rule,attendance,covers,leaves,coverRows,!!group)')
# Group lock ownership is checked on entry and again immediately before sync.
# The staging loop has no writes, so avoid one remote lock call per row.
part=part.replace("if(!writeLock||!writeLock.hasLock())throw Error('尚未取得雲端寫入鎖');","if(!group&&(!writeLock||!writeLock.hasLock()))throw Error('尚未取得雲端寫入鎖');")
s=s[:i]+part+s[j:]
sub('''function p79PlanDirectReport_(rows,request,rule,attendance,leaveCovers,leaveRecords,coverRows){
 rule=p79DirectResolvedRule_(rule);
 const next=JSON.parse(JSON.stringify(rows||[]));''','''function p79PlanDirectReport_(rows,request,rule,attendance,leaveCovers,leaveRecords,coverRows,grouped){
 rule=p79DirectResolvedRule_(rule);
 // Only the reporting employee is mutated. Leave/cover and history checks still see every row.
 const next=grouped?(rows||[]).map(r=>String(r.empId).toUpperCase()===String(request.empId).toUpperCase()?JSON.parse(JSON.stringify(r)):r):JSON.parse(JSON.stringify(rows||[]));''')
for name in ['p79V145SplitPair_(ss,date,rule,rules)','p79V146Candidate_(ss,date,schedule,records,config)']:
 sub('function '+name,'function '+name[:-1]+',group)')
 pos=s.index('function '+name[:-1]+',group)')
 anchor='const days=p79SpecialDaysReadFromSheet_(ss).rows;'
 at=s.index(anchor,pos)
 assert at-pos<300
 s=s[:at]+"const days=p79GroupValue_(group,'special',()=>p79SpecialDaysReadFromSheet_(ss).rows);"+s[at+len(anchor):]
assert 'const rows=group?group.rows' in part and 'const schedules=JSON.parse' in part
s+='\n'+(pathlib.Path(__file__).resolve().parents[1]/'backend/overtime-group.gs').read_text()
p.write_text(s)
