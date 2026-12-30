(function(g){
 'use strict';
 const emp=x=>String(x).trim().toUpperCase();
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function request(url,options,timeout){
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeout);
  try{
   const r=await fetch(url,{...options,signal:ctl.signal}),data=await r.json();
   if(!r.ok)throw new TypeError('HTTP '+r.status);
   return data;
  }finally{clearTimeout(timer);}
 }
 async function digest(values){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(values)));
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
 }
 const prefix=async(url,month)=>'p79.ot.pending.'+await digest([url,g.p79OvertimeContext?.uploadIdentity?.(),month])+'.';
 const signature=(employee,date,r)=>{const values=[emp(employee),date,r.overtimeDate||date,r.category,r.code,Number(r.declaredHours),String(r.convertedHours??''),r.normalStart,r.normalEnd,r.overtimeStart,r.overtimeEnd,r.position,r.attendanceInId,r.attendanceOutId];if(r.leaveId||r.forEmpId)values.push(String(r.leaveId||''),emp(r.forEmpId||''),r.coverDate||date);return digest(values);};
 async function pendingId(item,url){
  const rule=g.P79Overtime.report(item.rule);
  const key=await prefix(url,item.date.slice(0,7))+await signature(item.empId,item.date,{...rule,overtimeDate:item.overtimeDate,attendanceInId:item.row.clockIn.id,attendanceOutId:item.row.clockOut.id,...(item.linkedCover?{leaveId:item.linkedCover.leaveHandoffId,forEmpId:item.linkedCover.forEmpId,coverDate:item.linkedCover.coverDate}:{})});
  const id=localStorage.getItem(key)||'OT-'+crypto.randomUUID();
  localStorage.setItem(key,id);
  return {id,clear(){try{if(localStorage.getItem(key)===id)localStorage.removeItem(key);}catch(_){}}};
 }
 // Reconcile only from a fresh, permission-filtered monthly roster.
 // Store no punches, employee details or credentials, and never auto-submit.
 async function reconcile(month,rows,url,guard){
  const scope=await prefix(url,month),pending=new Map();
  for(let i=0;i<localStorage.length;i++){
   const k=localStorage.key(i);if(k?.startsWith(scope))pending.set(localStorage.getItem(k),k);
  }
  if(!pending.size||!guard())return;
  let confirmed=0;
  for(const row of rows)for(const [date,meta] of Object.entries(row.schedule?.__meta||{})){
   for(const r of [meta?.overtimeReport,...(meta?.overtimeReports||[])]){
    if(!r||!pending.has(r.id)||r.planned!==false||date!==r.workDate||date.slice(0,7)!==month)continue;
    const key=scope+await signature(row.empId,date,r);
    if(guard()&&pending.get(r.id)===key&&localStorage.getItem(key)===r.id){localStorage.removeItem(key);pending.delete(r.id);confirmed++;}
   }
  }
  if(guard())return {confirmed,remaining:pending.size};
 }
 // A month has one revision. Stage validation in display order (including
 // operator confirmations), then submit exactly one locked mutation.
 async function run(items,attempt,guard,url,token,activity=()=>{},prewriteRefusal=()=>false){
  const start=performance.now(),api=g.P79Overtime;
  let legacy=false;
  const check=()=>{if(!guard())throw Error('登入、來源、視窗或權限已變更');};
  for(let i=0;i<items.length;){
   check();
   const first=items[i],group=[],keys=new Set(),exclusive=new Set();
   while(i<items.length&&group.length<40){
    const row=items[i],key=emp(row.empId||row.row.empId);
    if(group.length&&(legacy||first.mixed||row.mixed||row.date.slice(0,7)!==first.date.slice(0,7)||keys.has(key)&&(row.kind!=='new'||exclusive.has(key))))break;
    keys.add(key);if(row.kind!=='new')exclusive.add(key);
    group.push(row);i++;
   }
   activity(group.length);
   if(legacy||first.mixed||group.length===1){await attempt(first);activity(0);continue;}
   const t=performance.now();
   const scopes=group.map(x=>[emp(x.empId||x.row.empId),x.date,x.report?.coverDate||x.linkedCover?.coverDate||x.date,x.report?.overtimeDate||x.linkedCover?.overtimeDate||x.overtimeDate||x.date,x.report?.leaveId||x.linkedCover?.leaveHandoffId||'']);
   const query=new URLSearchParams({action:'getOvertimeReportContext',token,gcToken:token,empId:scopes[0][0],date:first.date,otGroup:JSON.stringify(scopes),_:Date.now()});
   // Keep the request below commonly enforced request-line limits.
   if(url.length+query.toString().length>6000){
    i-=group.length;
    while(group.length>1&&url.length+query.toString().length>6000){
     group.pop();scopes.pop();query.set('otGroup',JSON.stringify(scopes));
    }
    i+=group.length;activity(group.length);
    if(group.length===1){await attempt(first);activity(0);continue;}
   }
   let data,readError=null;
   for(let n=0;n<3;n++){
    check();
    try{
     data=await request(url+'?'+query,{cache:'no-store'},45000);
     readError=null;
     if(!data?.retryable||n===2)break;
    }catch(e){data=null;readError=e;}
    if(n<2)await wait(Math.min(15000,Math.max(2500,Number(data?.retryAfterMs)||0)*(n+1)));
   }
   check();
   // Only GET has run: no write has been staged or sent. If the batch
   // read is unavailable, use the same guarded per-row official writer.
   // Never apply this fallback after POST, even if its outcome is unknown.
   if(readError||!data||data.retryable===true||
      (data.ok===true&&(!Array.isArray(data.contexts)||data.contexts.length!==group.length))){
    legacy=true;i-=group.length;activity(0);continue;
   }
   // Preserve an explicit server refusal (including permissions).
   if(data.ok!==true)throw Error(data.error||'正式批次核對失敗');
   const read=performance.now(),bundled=data.contexts.map(c=>api.rulesFromContext?.(c));
   // Exact matching complete authoritative options only; no cached or
   // partially filtered rules may be reused across a group.
   const firstRules=bundled[0],sameRules=firstRules&&bundled.every(r=>r&&JSON.stringify(r.config)===JSON.stringify(firstRules.config));
   const rules=sameRules?firstRules:await api.loadRules(undefined,{maxAttempts:3,rulesTimeout:15000,guard});
   check();
   const validated=performance.now(),jobs=[],writes=[],merged=new Set(),shared={};
   let closed=false;
   for(const [index,item] of group.entries()){
    if(!guard())break;
    let ready;
    const staged=new Promise(resolve=>{ready=resolve;});
    const channel={shared,merged,index,cloud:data.contexts[index],scope:scopes[index],rules,url,token,post(body){
     if(closed)throw Error('本批已結束，請重新核對');
     return new Promise((resolve,reject)=>{writes.push({body,resolve,reject,channel});ready();});
    }};
    const job=Promise.resolve().then(()=>attempt(item,channel));
    job.then(ready,ready);jobs.push(job);
    await staged;
   }
   closed=true;
   const prepared=performance.now();
   if(writes.length){
    try{
     check();
     const otGroup=writes.map(({body:{token,gcToken,...row}})=>row);
     const reply=await request(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},
      body:JSON.stringify({action:'saveOvertimeReportDirect',date:first.date,token,gcToken:token,otGroup})},90000);
     check();
     if(!reply.results&&prewriteRefusal({ok:true},reply)){
      writes.forEach(w=>w.resolve(reply));
     }else{
      if(reply.ok!==true||!Array.isArray(reply.results)||reply.results.length!==writes.length||reply.results.some((r,k)=>!r||r.uncertain||r.ok&&r.id!==writes[k].body.id))throw new TypeError(reply.error||'批次回應不完整');
      console.info('OT GAS ms',reply.timing);
      writes.forEach((w,k)=>{
       const r=reply.results[k];
       w.resolve(r);
      });
     }
    }catch(e){
     // Never replay an uncertain POST. Reconcile the entire chunk once.
     let recovered;
     try{
      check();query.set('_',Date.now());
      recovered=await request(url+'?'+query,{cache:'no-store'},45000);
      check();
     }catch(_){recovered=null;}
     for(const w of writes){
      const c=recovered?.contexts?.[w.channel.index];
      if(c?.ok&&c.empId===emp(w.body.empId)&&c.date===w.body.date&&c.revision!=null){
       w.channel.readback=c;
       w.reject(new TypeError('連線中斷，依原編號核對'));
      }else w.reject(Error('寫入結果尚未確認，已保留原編號：'+(c?.error||e.message)));
     }
    }
   }
   const results=await Promise.allSettled(jobs);
   activity(0);
   console.info('OT ms',{rows:group.length,context:read-t,rules:validated-read,validate:prepared-validated,saveAndVerify:performance.now()-prepared,total:performance.now()-start});
   const failed=results.find(x=>x.status==='rejected');if(failed)throw failed.reason;
   check();
  }
 }
 g.P79OtGroup={run,pendingId,reconcile};
})(window);
