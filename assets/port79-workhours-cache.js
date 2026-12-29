(function(g){
'use strict';
// Explicit, account-scoped month bundles. Generic no-store/auth/mutation reads
// keep their existing semantics; save/revoke/export audit routes never use this.
const flights=new Map(),metaFlights=new Map(),metaMemo=new Map(),memory=new Map(),verifiedMemo=new Map();
// Every consumer of a shared read receives its display preview, including a
// table opened while startup is already checking the same month.
const observers=new Map();
function observe(k,options){
 let entry=observers.get(k);if(!entry){entry={listeners:new Set(),preview:null,roster:null,attendance:null,invalidated:null};observers.set(k,entry);}
 entry.listeners.add(options);
 if(entry.preview&&options.force!==true)deliver(options.onPreview,entry.preview);
 if(entry.invalidated)deliver(options.onInvalidate,entry.invalidated);
 if(entry.roster)deliver(options.onRoster,entry.roster);
 if(entry.attendance)deliver(options.onAttendance,entry.attendance);
}
function deliver(callback,value){try{if(callback)callback(copy(value));}catch(_){}}
function publish(k,type,value){const entry=observers.get(k);if(!entry)return;if(type==='onPreview')entry.preview=value;if(type==='onRoster')entry.roster=value;if(type==='onAttendance')entry.attendance=value;if(type==='onInvalidate'){entry.preview=null;entry.roster=null;entry.attendance=null;entry.invalidated=value;}for(const options of entry.listeners){if(type==='onPreview'&&options.force===true)continue;deliver(options[type],value);}}
let generation=0,startupFlight=null;
const copy=x=>JSON.parse(JSON.stringify(x));
function remember(k,b){memory.delete(k);memory.set(k,b);while(memory.size>3){const oldest=memory.keys().next().value;memory.delete(oldest);verifiedMemo.delete(oldest);}}
let backgroundContext=null;
const context=()=>g.P79WorkhoursCacheContext||backgroundContext;
function localScope(){try{const s=JSON.parse(g.sessionStorage?.getItem('port79_user_session')||'null');return s&&typeof s==='object'?JSON.stringify([s.systemPermissions||{},s.dataScope||{},s.dataScopeJobs||{}]):'';}catch(_){return '';}}
function mutationStamp(){try{return String(g.sessionStorage?.getItem('port79_cache_mutated_at')||'');}catch(_){return '';}}
function identity(){const c=context(),token=c?.token?.(),viewer=g.Port79DataCache?.viewerKey?.(),url=c?.url?.();if(!token||!viewer||!url||!c.canRead()||c.cacheAccess?.()===false)throw Error('登入或加班查看權限已失效');const endpoint=new URL(url);if(endpoint.origin!=='https://script.google.com'||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint.pathname))throw Error('GAS 網址不正確');return {token,viewer,url,generation,stamp:mutationStamp(),scope:localScope()};}
function assert(s){const n=identity();if(n.token!==s.token||n.viewer!==s.viewer||n.url!==s.url||n.generation!==s.generation||n.stamp!==s.stamp||n.scope!==s.scope)throw Error('登入或資料版本已變更，請重新讀取');}
function key(s,month){return s.viewer+'|system|workhours|verified-v1|'+encodeURIComponent(s.url)+'|'+month;}
function monthsFor(month){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('月份格式不正確');const d=new Date(month+'-01T00:00:00Z'),current=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit'}).format(new Date()),offset=n=>new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+n,1)).toISOString().slice(0,7);return [offset(-1),month,...(offset(1)<=current?[offset(1)]:[])];}
async function request(s,action,month,prior,params={}){
 // A hidden homepage reader must not restart every completed source on a
 // transient failure. Retry just the failed authenticated GET once.
 try{return await requestOnce(s,action,month,prior,params);}catch(error){
  if(!g.P79HomeOvertimeCountOnly||error?.retryable!==true||['P79_AUTH','P79_PERMISSION','P79_SCOPE','P79_FORMAT'].includes(error.code))throw error;
  assert(s);await new Promise(resolve=>setTimeout(resolve,2000));assert(s);
  return requestOnce(s,action,month,prior,params);
 }
}
async function requestOnce(s,action,month,prior,params={}){
 assert(s);
 if(prior&&g.Port79DataCache?.readMonthDelta){
  const delta=await g.Port79DataCache.readMonthDelta(action,month,prior,{url:s.url,credential:s.token});
  assert(s);
  if(delta)return delta;
 }
 assert(s);const u=new URL(s.url);u.searchParams.set('action',action);u.searchParams.set('month',month);u.searchParams.set('token',s.token);u.searchParams.set('gcToken',s.token);Object.entries(params).forEach(([k,v])=>u.searchParams.set(k,String(v)));u.searchParams.set('_',String(Date.now()));
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),45000);
 try{
  const r=await g.fetch(u.toString(),{cache:'no-store',signal:ctl.signal});
  assert(s);
  if(r.ok===false)throw Object.assign(Error(action+' '+month+'｜HTTP '+r.status),{code:r.status===401?'P79_AUTH':r.status===403?'P79_PERMISSION':'P79_TRANSPORT',retryable:[408,429,500,502,503,504].includes(r.status)});
  const d=await r.json();assert(s);
  if(d?.ok!==true||d.retryable){
   const message=String(d?.error||'雲端讀取未完成');
   const auth=/登入.*(?:過期|失效|逾時|重新)|請.*登入|(?:token|憑證).*(?:過期|失效)/i.test(message);
   const denied=/沒有.*權限|無權|禁止|拒絕|未授權|permission denied/i.test(message);
   throw Object.assign(Error(action+' '+month+'｜'+message),{code:auth?'P79_AUTH':denied?'P79_PERMISSION':'P79_CLOUD',retryable:!auth&&!denied&&(d?.retryable===true||/忙碌|更新中|處理中|正在(?:處理|更新)|逾時|暫時無法/i.test(message))});
  }
  return d;
 }catch(e){
  if(e?.name==='AbortError'||e?.name==='TypeError')throw Object.assign(Error(action+' '+month+'｜雲端連線或讀取逾時，已保留本機資料'),{code:'P79_TRANSPORT',retryable:true});
  if(e?.name==='SyntaxError')throw Object.assign(Error(action+' '+month+'｜雲端回傳格式錯誤，請確認正式 GAS 版本'),{code:'P79_FORMAT',retryable:false});
  throw e;
 }finally{clearTimeout(timer);}
}
// Keep the raw API revision and scope contract, but reconcile the same direct
// attendance source used by attendance management. Archived neighboring
// months additionally supply the two-day cross-month pairing boundary.
async function readAttendanceSources(s,month,center){
 const raw=await request(s,'getAttendanceMonthRaw',month);
 if(raw.month!==month||!Array.isArray(raw.records))throw Error('原始考勤月份不完整：'+month);
 let independentDirect=true;
 const direct=await request(s,'getAttendanceMainDirect',month).catch(e=>{if(['P79_AUTH','P79_PERMISSION','P79_SCOPE','P79_TRANSPORT'].includes(e?.code)||e?.retryable)throw e;independentDirect=false;return request(s,'getAttendanceMonthData',month);});
 if(!Array.isArray(direct.records)||(direct.month!=null&&String(direct.month)!==month))throw Error('主考勤資料尚未讀齊：'+month);
 // Match attendance management's full-month fallback, not just its
 // two primary endpoints. A partial raw response must not hide workdays.
 let rows=[...raw.records,...direct.records];
 const physicalDate=r=>{const m=String(r?.timeStr||r?.time||r?.dateTime||'').trim().match(/^(\d{3,4})[-/](\d{1,2})[-/](\d{1,2})/);return m?String(Number(m[1])<1911?Number(m[1])+1911:Number(m[1]))+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):'';};
 const normalize=r=>context()?.normalizePunch?.(r)||r;
 const monthRows=list=>list.filter(Boolean).map(normalize).filter(r=>physicalDate(r).slice(0,7)===month);
 rows=monthRows(rows);

 // Equal row counts do not prove that the same dates or workers are present.
 // Reconcile the complete compatible month and core sources, even if raw and
 // direct both contain some records. Cache/version checks limit these reads
 // to a changed or explicitly reloaded month.
 {
  for(const [action,params] of [['getAttendanceMonthData',{}],['getAttendanceCoreData',{includeEmployees:'0'}]]){

   const extra=await request(s,action,month,null,params);
   if(!Array.isArray(extra.records)||(extra.month!=null&&String(extra.month)!==month))throw Error('月份考勤補讀未完成：'+month);
   rows.push(...monthRows(extra.records));
  }
 }
 {
  const history=await request(s,'historyGetMonthData',month,null,{type:'attendance'}).catch(e=>{if(['P79_AUTH','P79_PERMISSION','P79_SCOPE','P79_TRANSPORT'].includes(e?.code)||e?.retryable)throw e;return request(s,'getAttendanceMonthData',month);});
  if(!Array.isArray(history.records)||(history.month!=null&&String(history.month)!==month))throw Error('跨月歷史考勤尚未讀齊：'+month);
  // Historical archives may contain punches from any day, not only the edges.
  // Every consumer of this physical month must see the same full-month union.
  rows.push(...monthRows(history.records));
 }
 // Do not use a delta against this composite snapshot: its raw revisions
 // describe only the primary server response, not a delta-compatible base.
 assert(s);const unique=[...new Map(rows.map(row=>[JSON.stringify(row),row])).values()];
 // Preserve independent source membership in the existing IndexedDB bundle
 // without duplicating the punch objects or adding a new storage database.
 const index=new Map(unique.map((row,i)=>[JSON.stringify(row),i]));
 const indices=list=>[...new Set(monthRows(list).map(row=>index.get(JSON.stringify(row))))];
 const rawIndices=indices(raw.records),directIndices=indices(direct.records);
 const auditSources=independentDirect&&raw.month===month&&direct.month===month&&rawIndices.every(Number.isInteger)&&directIndices.every(Number.isInteger)?
  {schema:1,raw:rawIndices,direct:directIndices}:undefined;
 return {...raw,records:unique,recordCount:unique.length,attendanceSourcesVersion:7,auditSources};
}
async function meta(s,month,force=false){
 const k=key(s,month)+'|'+s.token+'|'+s.stamp+'|'+s.generation,m=metaMemo.get(k);
 if(!force&&m&&Date.now()-m.at<2000)return m.data;
 if(metaFlights.has(k))return metaFlights.get(k);
 const p=request(s,'getOvertimeReportCacheMeta',month).then(d=>{if(d.cacheSchemaVersion!==1||d.month!==month||!d.version||!d.revisions||d.viewer!==s.viewer.split('@')[0])throw Error('加班快取版本或帳號尚未核對成功');metaMemo.set(k,{at:Date.now(),data:d});return d;}).finally(()=>metaFlights.delete(k));metaFlights.set(k,p);return p;
}
function valid(b,month,s){
 const months=monthsFor(month);
 return (!s.scope||b?.localScope===s.scope)&&b?.schema===1&&b.attendanceSourcesVersion===7&&b.month===month&&b.viewer===s.viewer&&b.url===s.url&&typeof b.version==='string'&&b.version&&b.config?.ok===true&&b.config.config&&typeof b.config.config==='object'&&b.roster?.ok===true&&b.roster.month===month&&b.meta?.version===b.version&&Array.isArray(b.roster.employees)&&Array.isArray(b.roster.schedules)&&b.roster.schedules.every(r=>r&&String(r.month)===month&&r.schedule&&typeof r.schedule==='object'&&!Array.isArray(r.schedule))&&months.every(m=>b.raw?.[m]?.ok===true&&b.raw[m].month===m&&Array.isArray(b.raw[m].records)&&!(context()?.normalizePunch&&b.raw[m].scopeResolutionDeferred));
}
async function saved(s,month,versionCheckOnly=false){
 const k=key(s,month),stamp=Number(s.stamp)||0;if(valid(memory.get(k),month,s)&&Number(memory.get(k).savedAt||0)>0&&(versionCheckOnly||Number(memory.get(k).savedAt||0)>=stamp))return memory.get(k);
 let timer;try{const row=await Promise.race([g.Port79DataCache?.get?.(k),new Promise(r=>{timer=setTimeout(()=>r(null),10000);})]);assert(s);if(row?.data&&s.scope&&row.displayScope===s.scope&&!row.data.localScope)row.data.localScope=s.scope;if(valid(row?.data,month,s)&&(!s.scope||!row.displayScope||row.displayScope===s.scope)&&row.savedAt>0&&(versionCheckOnly||row.savedAt>=stamp)&&row.savedAt<=Date.now()+60000){row.data.savedAt=row.savedAt;if(!versionCheckOnly||row.savedAt>=stamp)remember(k,row.data);return row.data;}}catch(_){}finally{clearTimeout(timer);}return null;
}
// Reuse only components with matching authenticated revisions, not timestamps.
function reusableParts(b,m,s,month){
 if(!valid(b,month,s))return {roster:false,raw:false};
 const old=b.meta?.revisions,now=m?.revisions;
 const same=keys=>!!old&&!!now&&keys.every(k=>old[k]!=null&&now[k]!=null&&String(old[k])!==''&&String(old[k])===String(now[k]));
 const base=same(['schema','dualDate','apiVersion','month','viewer','scope','employees']);
 return {roster:base&&same(['schedule','leave'])&&b.roster.revision===[now.schedule,now.leave,now.employees,month].join(':'),raw:base&&same(['attendance','attendanceDelta'])&&Object.values(b.raw).every(d=>String(d.revision)===String(now.attendance)&&String(d.deltaSeq)===String(now.attendanceDelta))};
}
function compatible(b,m){
 const r=m.revisions,revision=[r.schedule,r.leave,r.employees,b.month].join(':');
 return b.roster.revision===revision&&Object.values(b.raw).every(d=>String(d.revision)===String(r.attendance)&&String(d.deltaSeq)===String(r.attendanceDelta));
}
function load(month,options={}){
 const s=identity(),k=key(s,month)+'|'+s.token+'|'+s.stamp+'|'+s.generation;
 observe(k,options);
 // A memory-resident, account-scoped month must paint in the same turn; even
 // a healthy cloud metadata call must not block the already loaded local view.
 if(!options.force&&!flights.has(k)){
  const hot=memory.get(key(s,month)),stamp=Number(s.stamp)||0;
  if(valid(hot,month,s)&&Number(hot.savedAt||0)>=stamp)
   publish(k,'onPreview',{...copy(hot),preview:true,source:'本機快取，背景核對中'});
 }
 if(flights.has(k))return flights.get(k).then(b=>{assert(s);return copy(b);});
 const p=(async()=>{
  const metaRead=meta(s,month,options.force===true);metaRead.catch(()=>{});
  const prior=await saved(s,month);assert(s);
  // A local edit invalidates display previews, not necessarily every server component.
  // Older data may be used only after the live version/scope is checked.
  const candidate=prior||await saved(s,month,true);assert(s);
  // Preview is explicitly marked unverified; no accounting/save operation gets
  // this result. UI still filters people through the current authenticated scope.
  if(prior&&!observers.get(k)?.preview)publish(k,'onPreview',{...copy(prior),preview:true,source:'本機快取，背景核對中'});
  let before=await metaRead;assert(s);
  if(!options.force&&candidate&&candidate.version===before.version){
   const hit={...candidate,source:'本機有效快取',preview:false,meta:before,savedAt:prior?candidate.savedAt:Math.max(Date.now(),Number(s.stamp)||0)};
   if(prior){remember(key(s,month),hit);verifiedMemo.set(key(s,month),{version:hit.version,token:s.token,stamp:s.stamp});return hit;}
   const row={key:key(s,month),kind:'system',system:'workhours',month,savedAt:hit.savedAt,size:JSON.stringify(hit).length,data:copy(hit),...(s.scope?{displayScope:s.scope,cacheEndpoint:s.url}:{})};
   const persistence=Promise.resolve(g.Port79DataCache?.put?.(row));
   if(options.persist===true&&await persistence!==true)throw Error('加班月份本機保存尚未確認');
   if(options.persist!==true)void persistence.catch(()=>{});
   assert(s);remember(key(s,month),hit);verifiedMemo.set(key(s,month),{version:hit.version,token:s.token,stamp:s.stamp});return hit;
  }
  verifiedMemo.delete(key(s,month));
  // A scope/HR revision change must immediately stop showing old scoped data.
  if(candidate&&candidate.meta?.revisions?.scope!==before.revisions.scope)publish(k,'onInvalidate',month);
  let attemptCandidate=candidate;
  for(let attempt=0;attempt<2;attempt++){
   // GAS can hold a shared document lock for schedule reads. Fetching the roster,
   // multiple raw months and config together can exhaust its 8-second lock wait.
   // Start with the roster and then read at most two other resources concurrently.
   const months=monthsFor(month),reuse=reusableParts(attemptCandidate,before,s,month);if(options.force&&attempt===0)reuse.raw=false;
   // Reuse a just-finished authenticated roster request already made by the
   // visible overtime page. This removes a duplicate GAS sheet read, not its
   // version, identity or per-scope verification.
   const expectedRosterRevision=[before.revisions.schedule,before.revisions.leave,before.revisions.employees,month].join(':');
   let sharedRoster=null;
   if(!reuse.roster)try{sharedRoster=await context()?.recentRoster?.(month,s.token,s.stamp);}catch(_){}
   assert(s);
   // Only a same-scope candidate may seed the server's delta protocol.
   const candidate=attemptCandidate?.meta?.revisions?.scope===before.revisions.scope&&attemptCandidate?.meta?.revisions?.employees===before.revisions.employees?attemptCandidate:null;
   const roster=reuse.roster?copy(attemptCandidate.roster):sharedRoster?.ok===true&&sharedRoster.month===month&&sharedRoster.revision===expectedRosterRevision&&Array.isArray(sharedRoster.employees)&&Array.isArray(sharedRoster.schedules)
    ? sharedRoster : await request(s,'getScheduleDataSecure',month,candidate?.roster);
   assert(s);
   // Authenticated roster rows can be displayed before the cross-month raw
   // punches finish. They remain a preview until the final version check.
   publish(k,'onRoster',{month,roster,preview:true,source:reuse.roster?'班表版本未變，沿用本機':'雲端班表已讀取，考勤核對中'});
   const batches=[];
   if(!reuse.raw)for(let offset=0;offset<months.length;offset+=2){
    const group=await Promise.all(months.slice(offset,offset+2).map(m=>readAttendanceSources(s,m,month)));
    batches.push(...group);assert(s);
   }
   const raw=reuse.raw?copy(attemptCandidate.raw):Object.fromEntries(months.map((m,i)=>[m,batches[i]]));
   if(Array.isArray(roster.employees))Object.values(raw).forEach(d=>{if(Array.isArray(d.records)&&context().scopeRecords){
    const beforeCount=d.records.length,oldRows=d.records;
    d.records=context().scopeRecords(d.records,roster.employees);
    if(d.auditSources){
     // Scope resolution may transform legacy identities; if so, the
     // combined records cannot certify the original independent feeds.
     const oldKeys=new Map(oldRows.map((row,i)=>[JSON.stringify(row),i]));
     const remap=new Map();let transformed=false;
     d.records.forEach((row,i)=>{const old=oldKeys.get(JSON.stringify(row));if(old===undefined)transformed=true;else remap.set(old,i);});
     if(transformed)delete d.auditSources;
     else for(const name of ['raw','direct'])d.auditSources[name]=d.auditSources[name].filter(i=>remap.has(i)).map(i=>remap.get(i));
    }
    // Background prewarm lacks the full HR index. Re-read narrowed snapshots
    // when the original page can safely resolve legacy IDs.
    if(context().backgroundScope&&d.records.length!==beforeCount)d.scopeResolutionDeferred=true;
    d.recordCount=d.records.length;delete d.missingNameSamples;
   }});
   if(!months.every(m=>raw[m]?.ok===true&&raw[m].month===m&&Array.isArray(raw[m].records)))throw Error('跨月考勤尚未讀齊');
   publish(k,'onAttendance',{month,roster,raw,meta:before,preview:true,source:reuse.raw?'考勤版本未變，沿用本機，背景核對版本中':'雲端考勤已讀取，背景核對版本中'});
   const config=await request(s,'getOvertimeConfig',month);assert(s);
   const b={schema:1,attendanceSourcesVersion:7,month,viewer:s.viewer,url:s.url,localScope:s.scope,version:before.version,roster,raw,config,meta:before};
   if(!valid(b,month,s))throw Error('完整班表或跨月考勤尚未讀齊，未覆蓋原快取');
   const after=await meta(s,month,true);assert(s);
   if(before.version!==after.version||!compatible(b,after)){if(before.revisions.scope!==after.revisions.scope||before.revisions.employees!==after.revisions.employees||before.revisions.viewer!==after.revisions.viewer)publish(k,'onInvalidate',month);attemptCandidate=b;before=after;continue;}
   b.meta=after;b.savedAt=Date.now();b.source=reuse.roster||reuse.raw?'雲端異動已同步，未變更資料沿用本機':'雲端已核對，已保存本機';b.preview=false;remember(key(s,month),b);verifiedMemo.set(key(s,month),{version:b.version,token:s.token,stamp:s.stamp});
   const row={key:key(s,month),kind:'system',system:'workhours',month,savedAt:b.savedAt,size:JSON.stringify(b).length,data:copy(b),...(s.scope?{displayScope:s.scope,cacheEndpoint:s.url}:{})};
   // Cache/disk failures cannot hold the rendered result hostage. Account/scope
   // remain in the row key; a late write cannot validate a later version.
   const persistence=Promise.resolve(g.Port79DataCache?.put?.(row));
   if(options.persist===true){try{if(await persistence!==true)throw Error('加班月份本機保存尚未確認');assert(s);}catch(e){memory.delete(key(s,month));verifiedMemo.delete(key(s,month));throw e;}}
   else void persistence.catch(()=>{});
   return b;
  }
  throw Error('雲端資料持續更新，未確認快取版本；請重新讀取');
 })().finally(()=>{flights.delete(k);observers.delete(k);});flights.set(k,p);return p.then(b=>{assert(s);return copy(b);});
}
// Dashboard may reuse ONLY a month already confirmed by the same authenticated
// version check. This avoids downloading three raw attendance months again.
function verifiedRawMonths(month,token){
 try{
  const s=identity(),k=key(s,month),b=memory.get(k),verified=verifiedMemo.get(k);
  if(token!==s.token||!verified||verified.token!==s.token||verified.stamp!==s.stamp||
     !valid(b,month,s)||b.version!==verified.version||Number(b.savedAt||0)<(Number(s.stamp)||0))return null;
  return monthsFor(month).map(m=>({month:m,records:copy(b.raw[m].records)}));
 }catch(_){return null;}
}
function invalidate(){generation++;metaMemo.clear();memory.clear();verifiedMemo.clear();startupFlight=null;}
function startup(){
 const s=identity(),month=context().month(),k=key(s,month)+'|'+s.token+'|'+s.stamp+'|'+s.generation;
 if(startupFlight?.key===k)return startupFlight.promise;
 const flight={key:k,promise:null};startupFlight=flight;
 flight.promise=(async()=>{
  // The existing full download is a read-only preview, never a verified raw
  // month or a write source. The versioned bundle supplies authoritative data.
  let finished=false;
  if(!g.P79HomeOvertimeCountOnly)void Promise.resolve((g.Port79DataCache?.getDisplaySnapshot||g.Port79DataCache?.getSystemSnapshot)?.('workhours',{timeoutMs:10000})).then(row=>{assert(s);if(!finished&&row?.data?.fullDatabase)context().applyFull?.(row.data);}).catch(()=>{});
  try{const b=await load(month,{onPreview:b=>context().applyBundle(b),onRoster:b=>context().applyRoster?.(b),onAttendance:b=>context().applyBundle(b),onInvalidate:()=>context().invalidatePreview?.(month)});assert(s);finished=true;context().applyBundle(b);return true;}catch(e){finished=true;context().failed?.(month,e);return false;}
 })().finally(()=>{if(startupFlight===flight)startupFlight=null;});return flight.promise;
}
// Background callers are limited to the same permissions as the visible workhours cache.
// The authenticated roster is the boundary for raw punch records, even on a shared PC.
function prepareForStartup(input){
 if(!input||!input.token||typeof input.guard!=='function'||!input.guard())return Promise.reject(Error('登入狀態尚未確認'));
 const local=async()=>{const s=identity(),b=await saved(s,input.month);assert(s);
  if(!input.guard())throw Error('登入或資料版本已變更');
  // No metadata fetch, no verified memo, no disk rewrite.
  return b?{...copy(b),preview:true,source:'本機快取，尚待雲端核對'}:null;};
 if(g.P79WorkhoursCacheContext)return input.localOnly===true?local():load(input.month,{persist:true});
 if(backgroundContext)return Promise.reject(Error('加班月份已在背景準備中'));
 const normalize=v=>{const raw=String(v??'').trim();if(!raw)return '';const n=Number(raw);return Number.isFinite(n)?String(Math.trunc(n)):raw.toUpperCase();};
 const session=()=>{try{return JSON.parse(g.sessionStorage?.getItem('port79_user_session')||'null')}catch(_){return null}};
 const allowed=()=>{const s=session(),r=String(s?.adminRole||s?.role||'').toLowerCase();return input.guard()&&!!s&&!s.punchOnly&&(r==='superadmin'||r==='admin'&&['workhours','attendance','schedule'].every(k=>['view','manage'].includes(String(s.systemPermissions?.[k]||''))));};
 if(!allowed())return Promise.reject(Error('沒有完整加班月份快取權限'));
 backgroundContext={token:()=>input.token,url:()=>input.url,canRead:allowed,cacheAccess:allowed,backgroundScope:true,
  scopeRecords:(rows,people)=>{const ids=new Set(people.map(e=>String(e.empId||'').trim().toUpperCase()).filter(Boolean)),numbers=new Map();for(const e of people){const n=normalize(e.attNo);if(n)numbers.set(n,(numbers.get(n)||0)+1);}return rows.filter(r=>{const id=String(r.empId||'').trim().toUpperCase();return id?ids.has(id):numbers.get(normalize(r.attNo))===1;});}};
 return Promise.resolve().then(()=>input.localOnly===true?local():load(input.month,{persist:true})).finally(()=>{backgroundContext=null;});
}
// Existing verified cache can be used only after the dialog independently
// obtains current authenticated metadata. A composite legacy cache is NOT two
// independent sources: reuse roster only and leave the old bundle unchanged.
const statusProofKey=(s,month)=>key(s,month)+'|status-membership-v1';
async function statusInputs(month,liveMeta){
 const s=identity(),b=await saved(s,month);assert(s);
 if(!b||liveMeta?.ok!==true||liveMeta.month!==month||liveMeta.viewer!==s.viewer.split('@')[0])return null;
 const parts=reusableParts(b,liveMeta,s,month),result={roster:parts.roster?copy(b.roster):null,raw:{},direct:{}};
 let sidecar=null;
 if(parts.raw&&monthsFor(month).some(m=>!b.raw[m].auditSources)){
  const row=await Promise.resolve(g.Port79DataCache?.get?.(statusProofKey(s,month))).catch(()=>null);assert(s);
  const d=row?.data;
  if(d?.schema===1&&d.version===b.version&&d.bundleSavedAt===b.savedAt&&d.viewer===s.viewer&&d.url===s.url&&d.scope===s.scope&&row.savedAt>=Number(s.stamp||0))sidecar=d.months;
 }
 if(parts.raw)for(const m of monthsFor(month)){
  const d=b.raw[m],proof=d.auditSources||(sidecar?.[m]?.count===d.records.length?sidecar[m]:null);
  const validIndices=indices=>Array.isArray(indices)&&indices.every(i=>Number.isInteger(i)&&i>=0&&i<d.records.length);
  if(proof?.schema!==1||!validIndices(proof.raw)||!validIndices(proof.direct)||d.scopeResolutionDeferred)continue;
  const {records,auditSources,...header}=d;
  result.raw[m]={...header,records:proof.raw.map(i=>copy(records[i]))};
  result.direct[m]={ok:true,month:m,records:proof.direct.map(i=>copy(records[i]))};
 }
 assert(s);return result;
}
// Upgrade a legacy composite bundle only when every freshly audited
// independent in-scope punch can be matched exactly to its existing row.
// Persist only compact indices, never duplicate the full attendance database.
async function rememberStatusSources(month,liveMeta,batches,officialByMonth){
 const s=identity(),b=await saved(s,month);assert(s);
 if(!b||!reusableParts(b,liveMeta,s,month).raw||!Array.isArray(batches))return false;
 const proofs={};
 for(const [i,m] of monthsFor(month).entries()){
  const d=b.raw[m],raw=batches[i],direct=officialByMonth?.get(m);
  if(d.auditSources||!raw||raw.month!==m||String(raw.revision)!==String(liveMeta.revisions.attendance)||String(raw.deltaSeq)!==String(liveMeta.revisions.attendanceDelta)||direct?.month!==m||!Array.isArray(raw.records)||!Array.isArray(direct.records))continue;
  const normalized=rows=>rows.map(r=>context()?.normalizePunch?.(r)||r);
  const scoped=rows=>context()?.scopeRecords?context().scopeRecords(normalized(rows),b.roster.employees):normalized(rows);
  const indexes=new Map(d.records.map((record,index)=>[JSON.stringify(record),index]));
  const ids=list=>[...new Set(scoped(list).map(record=>indexes.get(JSON.stringify(record))))];
  const ri=ids(raw.records),di=ids(direct.records);
  if(ri.every(Number.isInteger)&&di.every(Number.isInteger))proofs[m]={schema:1,count:d.records.length,raw:ri,direct:di};
 }
 if(!Object.keys(proofs).length)return false;
 assert(s);const data={schema:1,version:b.version,bundleSavedAt:b.savedAt,viewer:s.viewer,url:s.url,scope:s.scope,months:proofs};
 const row={key:statusProofKey(s,month),kind:'system',system:'workhours',month,savedAt:Date.now(),size:JSON.stringify(data).length,data};
 return await g.Port79DataCache?.put?.(row)===true;
}
g.P79WorkhoursCache={load,statusInputs,rememberStatusSources,preview:async month=>{const s=identity(),b=await saved(s,month);assert(s);return b?{...copy(b),preview:true}:null;},startup,invalidate,verifiedRawMonths,monthsFor,prepareForStartup,enabled:()=>!!context()?.canRead?.()&&context()?.cacheAccess?.()!==false};
})(window);

