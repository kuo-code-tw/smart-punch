(function(root){
'use strict';
// Read-only roster/leave linkage. Never infer a leave requester merely because
// someone in the same department is absent on the same date.
function resolve(input){
 const empId=String(input?.empId||'').trim().toUpperCase();
 const date=String(input?.date||'').replace(/\//g,'-').slice(0,10);
 const meta=input?.meta||{}, report=meta.overtimeReport||{};
 const assignments=Array.isArray(input?.assignments)?input.assignments:[];
 const leaves=Array.isArray(input?.leaveRecords)?input.leaveRecords:[];
 const employees=Array.isArray(input?.employees)?input.employees:[];
 const norm=x=>String(x||'').trim().toUpperCase();
 const iso=x=>String(x||'').replace(/\//g,'-').slice(0,10);
 const requester=x=>norm(x?.empId||x?.employeeId);
 const recordId=x=>String(x?.id||'').trim();
 const recordName=x=>String(x?.name||x?.employeeName||'').trim();
 const approved=l=>['已核准','已核準'].includes(String(l?.status||''));
 const overlaps=(l,item)=>{const start=iso(l.startTime||l.startDate),end=iso(l.endTime||l.endDate);return !!(start&&end&&start<=item.end&&end>=item.start);};
 const pending=[];
 for(const a of assignments){
  if(!a||date<iso(a.startDate)||date>iso(a.endDate))continue;
  if(!(Array.isArray(a.workerIds)&&a.workerIds.some(id=>norm(id)===empId)))continue;
  const targetId=norm(a.leaveEmpId);
  if(targetId)pending.push({targetId,leaveId:String(a.leaveId||'').trim(),source:'正式代班安排',start:iso(a.startDate),end:iso(a.endDate)});
 }
 const targetId=norm(meta.forEmpId||report.forEmpId),leaveId=String(report.leaveId||meta.leaveHandoffId||'').trim();
 if(targetId||leaveId){
  const matched=pending.find(item=>item.targetId===targetId&&(item.leaveId===leaveId||!leaveId||!item.leaveId));
  if(matched){if(!matched.leaveId)matched.leaveId=leaveId;}
  else pending.push({targetId,leaveId,source:'加班申報指定',start:date,end:date});
 }
 const linked=[];
 for(const item of pending){
  let targetId=item.targetId;
  const matchedById=item.leaveId?leaves.filter(l=>recordId(l)===item.leaveId&&approved(l)):[];
  // A mismatched reference must never silently attribute someone else's leave.
  const conflict=matchedById.some(l=>!overlaps(l,item)||targetId&&requester(l)!==targetId);
  const candidates=conflict?[]:item.leaveId?matchedById:leaves.filter(l=>{
   if(!approved(l)||!targetId||requester(l)!==targetId)return false;
   const start=iso(l.startTime||l.startDate),end=iso(l.endTime||l.endDate);
   return Boolean(start&&end&&start<=item.end&&end>=item.start);
  });
  const record=candidates.length===1?candidates[0]:null;
  if(!targetId&&record)targetId=requester(record);
  const person=employees.find(e=>norm(e?.id||e?.empId)===targetId);
  const name=String(person?.name||recordName(record)||'').trim();
  let status='請假單尚未核對';
  if(conflict)status='請假單與代班對象不一致，待核對';
  else if(candidates.length>1)status='符合多筆請假單，待核對';
  else if(record)status='已核對核准請假單';
  const key=targetId+'|'+item.leaveId+'|'+item.source;
  if(linked.some(v=>v.key===key))continue;
  linked.push({key,targetId,name:name||'姓名未確認',source:item.source,status,
    leaveType:record?String(record.leaveType||record.type||record.category||'請假'):'',
    leaveStart:record?String(record.startTime||record.startDate||''):'',
    leaveEnd:record?String(record.endTime||record.endDate||''):'',
    approvalStatus:record?String(record.status):'',coverStart:item.start,coverEnd:item.end});
 }
 const distinct=[...new Set(linked.map(x=>x.targetId).filter(Boolean))];
 return {links:linked,conflict:distinct.length>1||linked.some(x=>x.status.includes('不一致'))};
}
// One report may be mirrored on its work and credit dates. Preserve its ID,
// suppress confirmed revocations, and never turn a raw timed code into a filing.
function indexReports(rows){
 const byDay=new Map(),revoked=new Set();
 for(const m of Object.values(rows||{})){
  for(const r of m?.overtimeRevocations||[])if(r?.confirmed===true)revoked.add(String(r.reportId));
  if(m?.overtimeExcluded===true)for(const r of [m.overtimeReport,...(m.overtimeReports||[])])if(r?.id)revoked.add(String(r.id));
 }
 for(const [storedDate,m] of Object.entries(rows||{})){
  if(m?.overtimeExcluded===true)continue;
  for(const report of [m?.overtimeReport,...(m?.overtimeReports||[])]){
   const id=String(report?.id||'').trim();
   if(!id||revoked.has(id))continue;
   for(const date of new Set([storedDate,report.workDate,report.overtimeDate].filter(Boolean))){
    if(!byDay.has(date))byDay.set(date,new Map());
    const seen=byDay.get(date);
    if(!seen.has(id)||storedDate===(report.workDate||report.overtimeDate))seen.set(id,{report,storedDate});
   }
  }
 }
 return new Map([...byDay].map(([date,reports])=>[date,[...reports.values()]]));
}
function reportsForDate(rows,date){return indexReports(rows).get(date)||[];}
function labels({reports=[],ownLeave=false,worker=false,pending=false}={}){
 const result=new Set();
 if(worker)result.add('代班');
 if(ownLeave)result.add('請假');
 for(const {report:r} of reports){
  const label=/颱/.test(String(r.typeName||'')+String(r.code||'').slice(0,1))?'颱風加班':/選舉|投票|^選/.test(String(r.typeName||'')+String(r.code||'').slice(0,1))?'選舉加班':({'代':'代班','休':'未休加班','例':'例假加班','國':'國假加班','延':'延長加班','颱':'颱風加班','選':'選舉加班'})[r.category];
  if(label)result.add(label);
  if(r.planned===true)result.add('預排加班');
 }
 if(pending)result.add('待核對');
 return [...result];
}
// Names are derived only from approved leave and explicit official links, never from a same-day absence.
function describeDay({empId,date,ownLeave,covers=[],reports=[],leaveRecords=[],employees=[]}={}){
 const norm=x=>String(x||'').trim().toUpperCase(),id=norm(empId);
 const people=new Map(employees.map(e=>[norm(e.id||e.empId),String(e.name||'').trim()]));
 const unique=xs=>[...new Set(xs.filter(Boolean))];
 const own=ownLeave&&['已核准','已核準'].includes(String(ownLeave.status||''))&&norm(ownLeave.empId||ownLeave.employeeId)===id;
 const coversForOwn=own?covers.filter(x=>x.kind==='leave'&&x.data?.leaveId&&String(x.data.leaveId)===String(ownLeave.id)&&norm(x.data.leaveEmpId)===id):[];
 const workers=unique(coversForOwn.flatMap(x=>(x.data.workerIds||[]).map(w=>people.get(norm(w)))));
 const assignments=covers.filter(x=>x.kind==='worker').map(x=>x.data);
 const refs=[{meta:{},assignments},...reports.map(x=>({meta:{overtimeReport:x.report},assignments:[]}))];
 const targets=unique(refs.flatMap(x=>{const r=resolve({empId:id,date,meta:x.meta,assignments:x.assignments,leaveRecords,employees});return r.conflict?[]:r.links.filter(l=>l.approvalStatus&&people.has(l.targetId)).map(l=>people.get(l.targetId));}));
 return {workers,targets,lines:[own?'請假人員：'+(people.get(id)||'本人'):'',workers.length?'代班人員：'+workers.join('、'):'',targets.length?'代班對象／請假人員：'+targets.join('、'):''].filter(Boolean)};
}
root.P79CombinedLeaveLink={resolve,indexReports,reportsForDate,labels,describeDay};
if(typeof module!=='undefined'&&module.exports)module.exports={resolve,indexReports,reportsForDate,labels,describeDay};
})(typeof window!=='undefined'?window:globalThis);
