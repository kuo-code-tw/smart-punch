'use strict';
// V184 -> V185 exact patch. node backend/attendance-no-cover-plan-v185.cjs V184.gs V185.gs
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const helper="// V185: a stale assigned worker's PERSONAL unapproved plan must not survive a fresh no-cover proof.\nfunction p79VerifiedNoCoverPlanV185_(ss,rows,leaves,covers,worker,date,meta,group){\n const report=meta.overtimeReport;\n if(!report||report.planned!==true||p79OtAutoApproved_(report)||meta.forEmpId||meta.coverAssignmentId||report.forEmpId||report.leaveId||report.leaveHandoffId)return false;\n const matching=covers.filter(c=>c.startDate<=date&&c.endDate>=date&&(c.workerIds||[]).map(normalizeEmpId_).includes(worker));\n if(matching.length!==1)return false;\n const cover=matching[0],leave=leaves.find(l=>String(l.id)===String(cover.leaveId)&&String(l.status)==='已核准'&&normalizeEmpId_(l.empId)===normalizeEmpId_(cover.leaveEmpId));\n if(!leave)return false;\n const engine=p79GroupValue_(group,'receiptEngine',()=>p79LeaveReceiptProofEngineV1_());\n const cancellations=p79GroupValue_(group,'coverCancellations',()=>p79LinkedCancellationViewsV102_(ss));\n const coverage=engine.coverage(leave,covers,cancellations);\n const units=coverage.units.filter(u=>u.date===date);\n if(!coverage.complete||!units.some(u=>normalizeEmpId_(u.empId)===worker))return false;\n return units.every(u=>{\n  const days=engine.dates(u),cloud=new Map();\n  for(const day of days){const m=day.slice(0,7);if(!cloud.has(m))cloud.set(m,{schedules:m===date.slice(0,7)?rows:p79GroupValue_(group,'schedule:'+m,()=>readScheduleMonthOnly_(ss,m))});}\n  return p79LeaveNoCoverProofV1_(ss,group,u,days,cloud,Date.now());\n });\n}\n";
const replacements=[
  [
    "var leaveIndex=p79AutoRestLeaveIndexV69_(leave?readLeaveRecords_(leave):[]);\n    var covers=p79ReadLeaveCoverAssignments_(ss)||[],monthDates=new Set(),targets=[];",
    "var leaves=leave?readLeaveRecords_(leave):[],leaveIndex=p79AutoRestLeaveIndexV69_(leaves);\n    var covers=p79ReadLeaveCoverAssignments_(ss)||[],monthDates=new Set(),targets=[],proofGroup={ss:ss,cache:new Map()};"
  ],
  [
    "if(p79AutoRestActiveCoverWorker_(covers,id,date,row.schedule.__meta[date]))return;\n        targets.push({row:row,id:id,date:date});",
    "var activeCover=p79AutoRestActiveCoverWorker_(covers,id,date,row.schedule.__meta[date]);\n        targets.push({row:row,id:id,date:date,activeCover:activeCover});"
  ],
  [
    "if(p79OtAutoPunchState_(index,t.id,t.date,t.row.schedule.__meta[t.date]).hasPunch){result.skipped++;return;}",
    "if(t.activeCover){\n        try{if(!p79VerifiedNoCoverPlanV185_(ss,rows,leaves,covers,t.id,t.date,t.row.schedule.__meta[t.date],proofGroup)){result.skipped++;return;}}catch(e){result.skipped++;return;}\n      }else if(p79OtAutoPunchState_(index,t.id,t.date,t.row.schedule.__meta[t.date]).hasPunch){result.skipped++;return;}"
  ],
  [
    "m<=today.slice(0,7)&&(!regular.includes(m)||m<=start.slice(0,7));",
    "m<=today.slice(0,7);"
  ],
  [
    "(target?date!==target:regular.includes(month)&&date>=start)||",
    "(target?date!==target:false)||"
  ]
];
const guard="// Internal, execution-local scope; populated only after live no-cover proof under ScriptLock.\nvar P79_NO_COVER_CANCEL_SCOPE_V185_=null;\nfunction p79NoCoverCancellationGuardV185_(item,old,next){\n if(P79_OT_HISTORY_ACTION_!=='p79AutoOvertimeDaily'||P79_OT_HISTORY_ACTOR_?.empId!=='SYSTEM'||!next||!P79_NO_COVER_CANCEL_SCOPE_V185_)return false;\n const proof=P79_NO_COVER_CANCEL_SCOPE_V185_.get(item.id+'|'+item.date),om=old.__meta?.[item.date]||{},nm=next.__meta?.[item.date]||{};\n if(!proof||!om.overtimeReport||om.overtimeReport.planned!==true||p79OtAutoApproved_(om.overtimeReport)||String(om.overtimeReport.id)!==proof.reportId||nm.overtimeReport||nm.overtimeAutoCancellation?.reportId!==proof.reportId||String(next[item.date])!==proof.original)return false;\n const strip=m=>{const copy=JSON.parse(JSON.stringify(m));delete copy.overtimeRevocations;delete copy.overtimeAmendments;delete copy.overtimeRevisions;return p79OtHistoryCanonical_(copy);};\n return strip(om)===proof.before&&strip(nm)===proof.after;\n}\nfunction p79NoCoverCancellationDigestV185_(m){const copy=JSON.parse(JSON.stringify(m));delete copy.overtimeRevocations;delete copy.overtimeAmendments;delete copy.overtimeRevisions;return p79OtHistoryCanonical_(copy);}\n";
replacements.push(...[
  [
    "if(p79NoAttendanceCancellationMatchesV101_(item,old,next))return;",
    "if(p79NoAttendanceCancellationMatchesV101_(item,old,next)||p79NoCoverCancellationGuardV185_(item,old,next))return;"
  ],
  [
    "var index=p79OtAutoEventIndex_(records,p79GetEmployeeMasterCached_(ss)),at=new Date().toISOString(),changes=[];",
    "var index=p79OtAutoEventIndex_(records,p79GetEmployeeMasterCached_(ss)),at=new Date().toISOString(),changes=[],scoped=new Map();"
  ],
  [
    "p79OtAutoChange_(t.row,{date:t.date,original:original,reportId:reportId},at);\n      changes.push",
    "var priorDigest=p79NoCoverCancellationDigestV185_(meta);\n      p79OtAutoChange_(t.row,{date:t.date,original:original,reportId:reportId},at);\n      if(t.activeCover)scoped.set(t.id+'|'+t.date,{reportId:reportId,original:original,before:priorDigest,after:p79NoCoverCancellationDigestV185_(t.row.schedule.__meta[t.date])});\n      changes.push"
  ],
  [
    "P79_OT_HISTORY_ACTOR_={empId:'SYSTEM',name:'系統歷史預排核對'};P79_OT_HISTORY_ACTION_='p79AutoOvertimeDaily';",
    "P79_OT_HISTORY_ACTOR_={empId:'SYSTEM',name:'系統歷史預排核對'};P79_OT_HISTORY_ACTION_='p79AutoOvertimeDaily';P79_NO_COVER_CANCEL_SCOPE_V185_=scoped;"
  ],
  [
    "}finally{P79_OT_HISTORY_ACTOR_=actor;P79_OT_HISTORY_ACTION_=action;}\n    return result;",
    "}finally{P79_OT_HISTORY_ACTOR_=actor;P79_OT_HISTORY_ACTION_=action;P79_NO_COVER_CANCEL_SCOPE_V185_=null;}\n    return result;"
  ]
]);
function apply(source){for(const [before,after] of replacements){if(source.split(before).length!==2)throw Error('Nonunique V184 anchor '+before.slice(0,100));source=source.replace(before,after);}source+='\n'+helper+'\n'+guard;new vm.Script(source);return source;}
function test(){
 const date='2026-12-20',units=[{empId:'A',date},{empId:'B',date}];let complete=true,absent=true,calls=0;
 const ctx={normalizeEmpId_:v=>String(v||'').toUpperCase(),p79OtAutoApproved_:r=>!!r.approvedAt,p79GroupValue_:(_g,_k,read)=>read(),p79LeaveReceiptProofEngineV1_:()=>({coverage:()=>({complete,units}),dates:()=>[date]}),p79LinkedCancellationViewsV102_:()=>[],p79LeaveNoCoverProofV1_:()=>{calls++;return absent;}};
 vm.createContext(ctx);vm.runInContext(helper,ctx);
 const leaves=[{id:'L',empId:'C',status:'已核准'}],covers=[{leaveId:'L',leaveEmpId:'C',startDate:date,endDate:date,workerIds:['A','B']}],meta={overtimeReport:{id:'P',planned:true}};
 const check=(m=meta,l=leaves,c=covers)=>ctx.p79VerifiedNoCoverPlanV185_({},[],l,c,'A',date,m,{});
 assert.equal(check(),true);assert.equal(calls,2);
 absent=false;assert.equal(check(),false);absent=true;
 complete=false;assert.equal(check(),false);complete=true;
 assert.equal(check({overtimeReport:{id:'P',planned:false}}),false);
 assert.equal(check({overtimeReport:{id:'P',planned:true,approvedAt:'x'}}),false);
 assert.equal(check({overtimeReport:{id:'P',planned:true,leaveId:'L'}}),false);
 assert.equal(check(meta,[],covers),false);assert.equal(check(meta,leaves,[...covers,...covers]),false);
 vm.runInContext(guard,ctx);ctx.P79_OT_HISTORY_ACTION_='p79AutoOvertimeDaily';ctx.P79_OT_HISTORY_ACTOR_={empId:'SYSTEM'};ctx.p79OtHistoryCanonical_=JSON.stringify;
 const original={__meta:{[date]:meta},[date]:'晚'},nextMeta={overtimeAutoCancellation:{reportId:'P'},overtimeExcluded:true},next={__meta:{[date]:nextMeta},[date]:'休'};
 const item={id:'A',date};ctx.P79_NO_COVER_CANCEL_SCOPE_V185_=new Map([['A|'+date,{reportId:'P',original:'休',before:ctx.p79NoCoverCancellationDigestV185_(meta),after:ctx.p79NoCoverCancellationDigestV185_(nextMeta)}]]);
 assert.equal(ctx.p79NoCoverCancellationGuardV185_(item,original,next),true);
 assert.equal(ctx.p79NoCoverCancellationGuardV185_({id:'B',date},original,next),false);
 assert.equal(ctx.p79NoCoverCancellationGuardV185_(item,original,{...next,[date]:'例'}),false);
 assert.equal(ctx.p79NoCoverCancellationGuardV185_(item,original,{...next,__meta:{[date]:{...nextMeta,leaveId:'unexpected'}}}),false);
 ctx.P79_OT_HISTORY_ACTOR_={empId:'ADMIN'};assert.equal(ctx.p79NoCoverCancellationGuardV185_(item,original,next),false);
 console.log('V185 no-cover proof and scoped guard: 13 scenarios PASS');
}
if(require.main===module){if(process.argv[2]==='--test')test();else if(process.argv.length===4)fs.writeFileSync(process.argv[3],apply(fs.readFileSync(process.argv[2],'utf8')));else throw Error('Specify original and output or --test');}
module.exports={apply,test};
