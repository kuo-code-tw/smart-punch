// Deployed 2026-12-27 as Apps Script V194. Integration instructions in companion report.
// Existing scoped schedule and audit permissions remain independent.
function p79PreplanReadbackMetaV194_(result,params,readMeta){
  if(!params||result?.ok!==true||result.provisional===true||!Array.isArray(result.schedules))return result;
  try{
    const m=readMeta(params),r=m&&m.revisions;
    if(m?.ok!==true||m.cacheSchemaVersion!==1||m.month!==result.month||!m.viewer||!m.version||!r||String(result.revision)!==[r.schedule,r.leave,r.employees,result.month].join(':'))return result;
    return Object.assign({},result,{preplanReadbackMeta:m,preplanReadbackMetaVersion:1});
  }catch(ignore){return result;}
}
