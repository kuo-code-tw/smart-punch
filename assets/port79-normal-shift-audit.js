(function(g){
'use strict';
const H=3600000,D=24*H, kinds=['例','休','國'], ranges={早:[8,16],中:[16,24],晚:[24,32]};
const clean=v=>String(v??'').trim();
function active(m,r){return !!clean(r?.id)&&m?.overtimeExcluded!==true&&!r.deleted&&!r.revoked&&!(m?.overtimeRevocations||[]).some(x=>x?.confirmed===true&&String(x.reportId)===String(r.id));}
function restKind(shift,m={}){
 const direct=/^(例|休|國)(?:$|\d)/.exec(clean(shift))?.[1]||/^20-24[＋+]([例休國])$/.exec(clean(shift))?.[1];
 if(direct)return direct;
 // Only the original saved rest or explicit formal rest report is evidence.
 const r=m.overtimeReport;
 if(active(m,r)&&r.planned!==true){
  const origin=clean(m.reportOriginalShift||m.overtimeOriginalShift);
  if(kinds.includes(origin))return origin;
  if(kinds.includes(r.category)&&r.category===m.restCategory)return r.category;
 }
 return '';
}
function windowFor(date,shift,m={}){
 const base=Date.parse(date+'T00:00:00+08:00');
 const normal=ranges[shift]?shift:clean(m.reportOriginalShift||m.overtimeOriginalShift);
 if(!Number.isFinite(base)||!ranges[normal])return null;
 const [a,b]=ranges[normal];
 return {shift:normal,start:base+a*H,end:base+b*H,label:normal+'班'+(normal==='晚'?'24-08':normal==='早'?'08-16':'16-24')};
}
function reportWindow(date,report,m){
 const code=clean(report.code).replace(/^[代延例休國]/,'');
 const pattern=/^(\d{1,2})(?::(\d{2}))?-(\d{1,2})(?::(\d{2}))?$/;
 const matched=pattern.exec(code);
 const minute=x=>{const v=/^(\d{1,2})(?::(\d{2}))?$/.exec(clean(x));return v&&+v[1]<=24&&+(v[2]||0)<60&&(+v[1]!==24||!+(v[2]||0))?+v[1]*60+ +(v[2]||0):NaN;};
 let a=minute(report.overtimeStart??m.overtimeStart??(matched?matched[1]+':'+(matched[2]||'00'):'')),b=minute(report.overtimeEnd??m.overtimeEnd??(matched?matched[3]+':'+(matched[4]||'00'):''));
 if(!Number.isFinite(a)||!Number.isFinite(b)||a===b)return null;
 if(b<a)b+=1440;
 const base=Date.parse(date+'T00:00:00+08:00');
 return {start:base+a*60000,end:base+b*60000,code:clean(report.code)};
}
function classify({date,shift,meta={},pairs=[],complete=false,pending=false,now=Date.now(),approvedLeave=false}={}){
 const w=windowFor(date,shift,meta);if(!w||approvedLeave)return null;
 const valid=pairs.filter(p=>Number.isFinite(p.start)&&Number.isFinite(p.end)&&p.end>p.start);
 const overlap=(p,a,b)=>Math.max(0,Math.min(p.end,b)-Math.max(p.start,a));
 const regular=valid.some(p=>overlap(p,w.start,w.end)>0);
 // Only attribute a separate overtime-only pair to the same accounting day.
 const own=valid.filter(p=>p.workDate===date);
 const before=own.some(p=>p.end<=w.start&&p.end-p.start>=H);
 const after=own.some(p=>p.start>=w.end&&p.end-p.start>=H);
 const reports=[meta.overtimeReport,...(Array.isArray(meta.overtimeReports)?meta.overtimeReports:[])].filter(r=>active(meta,r));
 const outside=reports.map(r=>reportWindow(date,r,meta)).filter(Boolean).filter(r=>r.end<=w.start||r.start>=w.end);
 const matched=outside.filter(r=>own.some(p=>overlap(p,r.start,r.end)>0));
 if(!before&&!after&&!matched.length)return null;
 const exempt=!!restKind(shift,meta);
 const state=regular?'worked':pending?'pending':now<w.end?'open':exempt?(complete?'exempt':'scheduledExempt'): 'unverified';
 const status=state==='worked'?'有出勤':state==='pending'?'打卡待核':state==='open'?'尚未結束':state==='exempt'?'免出勤／休息':state==='scheduledExempt'?'原排休（考勤待核）':'未見正常班出勤（免出勤待核）';
 const overtime=matched.map(r=>r.code).filter(Boolean).join('＋')||(before&&after?'班前／班後出勤（加班性質待核）':before?'班前出勤（加班性質待核）':'班後出勤（加班性質待核）');
 return {state,shift:w.shift,label:w.label+' '+status,detail:w.label+' '+status+'｜'+overtime,overtime,restKind:restKind(shift,meta)};
}
function monthly(dates,lookup){
 const result={worked:0,noWork:0,pending:0};
 for(const d of new Set(dates)){
  const s=lookup(d);
  if(s==='worked')result.worked++;
  else if(s==='rest')result.noWork++;
  else result.pending++;
 }
 return result;
}
g.P79NormalShiftAudit={classify,restKind,windowFor,monthly};
})(typeof window==='undefined'?globalThis:window);
