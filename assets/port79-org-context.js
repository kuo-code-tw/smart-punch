/* Shared organization view. Reads existing authorized rosters; never rewrites personnel or historical rows. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.Port79OrgContext=api;})(typeof window==='undefined'?null:window,function(){
'use strict';
const levels=[['headquarters','總公司'],['divisions','事業部'],['offices','事業處'],['sections','單位']];
const fields={headquarters:['headquarters','headquarter','headOffice'],divisions:['division','businessDivision','divisions'],offices:['office','businessOffice','offices'],sections:['section','orgUnit','sections','unit']};
const norm=v=>String(v??'').trim(),key=v=>norm(v).toUpperCase(),att=v=>norm(v).replace(/^0+/,'');
function value(e,kind){
 // Read the official four-level organization first. An explicit blank means
 // "not assigned" and must not resurrect a stale legacy unit/department.
 const person=e&&typeof e==='object'?e:{};
 const sources=[person,person.orgHierarchy,person.organization,person.orgPath]
   .filter(v=>v&&typeof v==='object'&&!Array.isArray(v));
 const official=kind==='sections'?fields.sections.filter(k=>k!=='unit'):(fields[kind]||[]);
 let explicitlyDefined=false;
 for(const source of sources)for(const field of official){
  if(!Object.prototype.hasOwnProperty.call(source,field))continue;
  explicitlyDefined=true;
  const result=typeof source[field]==='string'?norm(source[field]):'';
  if(result){
   // Values clearly identifying a parent organization are not units.
   if(kind==='sections'&&/(?:總公司|事業部|事業處)$/.test(result))continue;
   return result;
  }
 }
 if(explicitlyDefined)return '';
 if(kind==='sections'){
  // Read a legacy unit only when no official unit field was ever supplied.
  for(const source of sources){
   const legacyUnit=typeof source.unit==='string'?norm(source.unit):'';
   if(legacyUnit&&!/(?:總公司|事業部|事業處)$/.test(legacyUnit))return legacyUnit;
  }
  return '';
 }
 // A legacy department may only identify a parent if its full suffix is explicit.
 const legacy=norm(person.dept);
 return kind==='headquarters'&&/總公司$/.test(legacy)||kind==='divisions'&&/事業部$/.test(legacy)||kind==='offices'&&/事業處$/.test(legacy)?legacy:'';
}
function index(people){const ids=new Map(),numbers=new Map();for(const e of people||[]){const id=key(e.empId||e.employeeId||e.id);if(id)ids.set(id,ids.has(id)?null:e);const no=att(e.attNo||e.attendanceNo);if(no)numbers.set(no,numbers.has(no)?null:e)}return{ids,numbers};}
function resolve(row,lookup){row=row||{};const id=key(row.empId||row.employeeId);if(id)return lookup.ids.get(id)||null;const own=lookup.ids.get(key(row.id));if(own)return own;return lookup.numbers.get(att(row.attNo||row.attendanceNo))||null;}
const filterLevels=[...levels,['groups','組別'],['jobTitles','職稱'],['person','人員']];
// Preserve exact official title values for existing row filters; no role/account promotion.
function jobTitle(e){
 for(const v of [e?.jobTitle,e?.deptDetail,e?.position,e?.title,e?.['職稱'],e?.['職務']]){
  const t=norm(v);if(t)return t;
 }
 const role=norm(e?.role);return /^(admin|superadmin|employee)$/i.test(role)?'':role;
}
function jobTitleOptions(...lists){
 return [...new Set(lists.flatMap(list=>Array.isArray(list)?list:[]).map(v=>typeof v==='string'?norm(v):jobTitle(v)).filter(v=>v&&!/^(ALL|EMP_MGMT|ADMIN|SUPERADMIN|EMPLOYEE)$/i.test(v)))].sort((a,b)=>a.localeCompare(b,'zh-Hant',{numeric:true}));
}
const titleKey=v=>norm(v).normalize('NFKC').replace(/[\s\/_-]+/g,'').toUpperCase();
function catalogHiddenJobTitles(config){
 const legacy=config?.hrOrgOptionsV1,extended=config?.hrOrgOptionsV2;
 if(!legacy||!Array.isArray(legacy.jobTitles))throw Error('未取得正式人資職稱清單');
 if(extended?.hiddenJobTitles!==undefined&&!Array.isArray(extended.hiddenJobTitles))throw Error('人資職稱設定格式錯誤');
 return [...new Set((extended?.hiddenJobTitles||[]).map(titleKey).filter(Boolean))].sort();
}
function visibleJobTitles(values,hidden){const keys=new Set(hidden.map(titleKey));return jobTitleOptions(values).filter(v=>!keys.has(titleKey(v)));}
function catalogJobTitles(config){
 const legacy=config?.hrOrgOptionsV1,extended=config?.hrOrgOptionsV2;
 if(!legacy||!Array.isArray(legacy.jobTitles))throw Error('未取得正式人資職稱清單');
 if(extended?.hiddenJobTitles!==undefined&&!Array.isArray(extended.hiddenJobTitles))throw Error('人資職稱設定格式錯誤');
 return visibleJobTitles(legacy.jobTitles,catalogHiddenJobTitles(config));
}
function filterValue(e,kind){
 if(kind==='person')return key(e?.empId||e?.employeeId||e?.id);
 if(kind==='groups')return norm(e?.group||e?.groupName||e?.team||e?.teamName);
 if(kind==='jobTitles')return jobTitle(e);
 return value(e,kind);
}
function matches(row,selection,lookup){
 if(!filterLevels.some(([k])=>selection?.[k]))return true;
 const person=resolve(row,lookup);if(!person)return false;
 return filterLevels.every(([k])=>!selection?.[k]||filterValue(person,k)===selection[k]);
}
function filterOptions(people,kind,selection={}){
 const at=filterLevels.findIndex(([k])=>k===kind),out=new Map();
 for(const e of people||[]){
  const id=filterValue(e,'person');
  if(!id||id==='ADMIN'||!filterLevels.slice(0,at).every(([k])=>!selection[k]||filterValue(e,k)===selection[k]))continue;
  const v=filterValue(e,kind);if(!v)continue;
  const label=kind==='person'?[norm(e.name||e.employeeName||e.empName),v].filter(Boolean).join('｜'):v;
  out.set(v,label);
 }
 return [...out].map(([value,label])=>({value,label})).sort((a,b)=>a.label.localeCompare(b.label,'zh-Hant',{numeric:true}));
}
function organization(e){return Object.fromEntries(levels.map(([k])=>[k,value(e,k)]));}
// Filter matching uses only authorized roster rows. Optional catalog reads add labels, never personnel or writes.
function configure(config){
 const win=window,doc=document;
 const selection=Object.fromEntries(filterLevels.map(([kind])=>[kind,'']));
 const getPeople=()=>{try{const rows=config.people?.();return Array.isArray(rows)?rows:[]}catch(e){return []}};
 let lookup=index([]),signature='',viewer='',bar=null,catalog=[],hiddenTitles=[],catalogVerified=false,catalogTask=null,catalogAttempted=false,catalogAt=0,catalogEpoch=0,catalogDirty=false,catalogScopeKey='',catalogRevision=0;
 function session(){
  try{
   const u=JSON.parse(sessionStorage.getItem('port79_user_session')||'null'),a=JSON.parse(sessionStorage.getItem('admin_session')||'null');
   if(u?.punchOnly||sessionStorage.getItem('port79_entry_mode')==='punch')return null;
   if(['admin','superadmin'].includes(norm(u?.adminRole||u?.role).toLowerCase()))return u;
   return sessionStorage.getItem('aqc_admin_logged_in')==='1'&&!a?.punchOnly&&['admin','superadmin'].includes(norm(a?.adminRole||a?.role).toLowerCase())?a:null;
  }catch(e){return null}
 }
 function clear(){for(const [k]of filterLevels)selection[k]='';signature=''}
 function fullCatalogAllowed(){
  const s=session();return !!s&&norm(s.adminRole||s.role).toLowerCase()==='superadmin'&&!config.historical;
 }
 function hasOrgRestriction(){return filterLevels.some(([kind])=>kind!=='jobTitles'&&selection[kind]);}
 function catalogCredentials(){
  const s=session();if(!s||!config.catalogRequest)return null;
  try{
   const request=config.catalogRequest();if(!request?.gasUrl||!request?.token)return null;
   return {request,scope:JSON.stringify([key(s.empId||s.employeeId||s.id),norm(s.adminRole||s.role).toLowerCase(),String(request.gasUrl),String(request.token)])};
  }catch(_){return null;}
 }
 function resetCatalog(scope=''){
  catalogRevision++;catalogScopeKey=scope;catalog=[];hiddenTitles=[];catalogVerified=false;catalogAttempted=false;catalogAt=0;catalogEpoch++;catalogTask=null;catalogDirty=false;signature='';
 }
 function jobTitlePolicyReady(){return !config.catalogRequest||(catalogVerified&&!!catalogScopeKey&&catalogCredentials()?.scope===catalogScopeKey);}
 function isJobTitleVisible(v){
  return jobTitlePolicyReady()&&!hiddenTitles.includes(titleKey(v))&&(!config.visibleChoice||config.visibleChoice('jobTitles',v));
 }
 function choicesForJobs(values,includeCatalog=false){
  return jobTitleOptions(values,includeCatalog&&fullCatalogAllowed()&&!hasOrgRestriction()?catalog:[]).filter(isJobTitleVisible);
 }
 async function refreshCatalog(force=false){
  const credentials=catalogCredentials();
  if(!credentials){if(catalogScopeKey)resetCatalog();return false;}
  const {request,scope}=credentials;
  if(catalogScopeKey!==scope)resetCatalog(scope);
  if(force)catalogDirty=true;
  if(doc.visibilityState==='hidden')return false;
  if(catalogTask)return catalogTask;
  if(!catalogDirty&&catalogAttempted&&Date.now()-catalogAt<60000)return jobTitlePolicyReady();
  catalogAttempted=true;catalogDirty=false;catalogAt=Date.now();
  const epoch=catalogEpoch,identity=request.token,controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  const task=(async()=>{
   try{
    const url=new URL(request.gasUrl);
    url.searchParams.set('action','hrGetOrgOptions');url.searchParams.set('token',identity);url.searchParams.set('gcToken',identity);
    url.searchParams.set('fresh','1');url.searchParams.set('_',String(Date.now()));
    const response=await fetch(url.toString(),{cache:'no-store',redirect:'follow',signal:controller.signal});
    if(!response.ok)throw Error('人資讀取失敗');
    const data=await response.json();
    if(data?.ok!==true||data.fromCache===true||data.retryable)throw Error('人資清單未核對');
    const next=catalogJobTitles(data.config),nextHidden=catalogHiddenJobTitles(data.config);
    if(epoch!==catalogEpoch||catalogCredentials()?.scope!==scope||catalogScopeKey!==scope)return false;
    const changed=!catalogVerified||JSON.stringify(next)!==JSON.stringify(catalog)||JSON.stringify(nextHidden)!==JSON.stringify(hiddenTitles);
    catalog=next;hiddenTitles=nextHidden;catalogVerified=true;
    if(changed){catalogRevision++;signature='';sync();render();}
    return true;
   }catch(_){/* Keep the last verified same-session policy; unverified title menus remain empty, not the roster. */return false;}
   finally{clearTimeout(timeout);}
  })();catalogTask=task;try{return await task}finally{if(catalogTask===task){catalogTask=null;if(catalogDirty&&doc.visibilityState!=='hidden')void refreshCatalog();}}
 }
 function render(){config.render?.();win.dispatchEvent(new CustomEvent('p79:org-filter',{detail:{system:config.system,selection:{...selection}}}))}
 function mount(){
  if(bar)return;
  const host=config.container?.()||doc.querySelector('main');if(!host)return;
  bar=doc.createElement('section');bar.id='p79OrganizationScope';bar.className='p79-org-scope';bar.hidden=true;
  bar.setAttribute('aria-label','人員與組織篩選');
  const controls=doc.createElement('div');controls.className='p79-org-controls';
  for(const [kind,label] of filterLevels){
   const wrapper=doc.createElement('label');wrapper.textContent=label;
   const select=doc.createElement('select');select.dataset.orgLevel=kind;select.setAttribute('aria-label','篩選：'+label);
   select.addEventListener('change',()=>{
    selection[kind]=select.value;
    const at=filterLevels.findIndex(([k])=>k===kind);
    for(const [k]of filterLevels.slice(at+1))selection[k]='';
    signature='';sync();render();
   });
   wrapper.append(select);controls.append(wrapper);
  }
  const button=doc.createElement('button');button.type='button';button.dataset.orgClear='';button.textContent='清除篩選';
  button.addEventListener('click',()=>{clear();sync();render()});controls.append(button);bar.append(controls);
  const note=doc.createElement('div');note.className='p79-org-note';note.dataset.orgSummary='';note.setAttribute('aria-live','polite');bar.append(note);
  host.prepend(bar);
 }
 function sync(){
  const people=getPeople(),s=session();
  lookup=index(people);
  const who=s?key(s.empId)+'|'+norm(s.adminRole||s.role)+'|'+String(sessionStorage.getItem('port79_user_token')||sessionStorage.getItem('port79_admin_token')||''):'';
  if(viewer!==who){viewer=who;clear();resetCatalog()}
  if(config.catalogRequest&&catalogScopeKey&&(catalogCredentials()?.scope||'')!==catalogScopeKey)resetCatalog();
  if(!s){if(bar){bar.hidden=true;for(const el of bar.querySelectorAll('[data-org-level]'))el.replaceChildren();bar.querySelector('[data-org-summary]').textContent=''}return}
  mount();if(!bar)return;bar.hidden=false;
  const supplied=config.choices?.()||{};
  const choices={...supplied,jobTitles:jobTitleOptions(supplied.jobTitles,fullCatalogAllowed()?catalog:[])};
  if(!catalogAttempted||catalogDirty||Date.now()-catalogAt>=60000)void refreshCatalog();
  if(selection.jobTitles&&!isJobTitleVisible(selection.jobTitles)){selection.jobTitles='';selection.person='';signature='';}
  const next=JSON.stringify([selection,choices,hiddenTitles,catalogVerified,people.map(e=>[norm(e.name||e.employeeName||e.empName),...filterLevels.map(([k])=>filterValue(e,k))])]);
  if(next===signature)return;signature=next;
  for(const [kind,label]of filterLevels){
   const select=bar.querySelector('[data-org-level="'+kind+'"]');
   const options=filterOptions(people,kind,selection);
   // A flat HR catalog cannot prove parent-child relationships. Offer empty configured
   // choices only without upstream restrictions; scoped options still come from actual people.
   const at=filterLevels.findIndex(([k])=>k===kind);
   if(!filterLevels.slice(0,at).some(([k])=>selection[k])&&Array.isArray(choices[kind])){
    for(const v of choices[kind])if(typeof v==='string'&&v.trim()&&!options.some(o=>o.value===v))options.push({value:v,label:v});
   }
   for(let i=options.length-1;i>=0;i--)if(kind==='jobTitles'?!isJobTitleVisible(options[i].value):config.visibleChoice&&!config.visibleChoice(kind,options[i].value))options.splice(i,1);
   options.sort((a,b)=>a.label.localeCompare(b.label,'zh-Hant',{numeric:true}));
   const all=doc.createElement('option');all.value='';all.textContent=kind==='jobTitles'&&!jobTitlePolicyReady()?'全部職稱（人資設定待核對）':'全部'+label;
   const nodes=[all];
   for(const item of options){const el=doc.createElement('option');el.value=item.value;el.textContent=item.label;nodes.push(el)}
   if(selection[kind]&&!options.some(o=>o.value===selection[kind])){const el=doc.createElement('option');el.value=selection[kind];el.textContent=selection[kind]+'（目前無符合資料）';nodes.push(el)}
   select.replaceChildren(...nodes);select.value=selection[kind]||'';
  }
  const authorized=people.filter(e=>filterValue(e,'person')&&filterValue(e,'person')!=='ADMIN');
  bar.querySelector('[data-org-summary]').textContent=(config.historical?'依歷史快照':'依已載入人員主檔')+'｜符合篩選 '+authorized.filter(e=>matches(e,selection,lookup)).length+' / '+authorized.length+' 位';
 }
 const context={jobTitleChoices:choicesForJobs,jobTitlePolicyReady,jobTitleRevision:()=>catalogRevision,isJobTitleVisible,refreshJobTitles:refreshCatalog,matches:row=>matches(row,selection,lookup),person:row=>resolve(row,lookup),value:(row,kind)=>value(resolve(row,lookup)||row,kind),filter:rows=>(rows||[]).filter(row=>matches(row,selection,lookup)),sync,selection:()=>({...selection}),organization:row=>organization(resolve(row,lookup)||row)};
 win.p79OrgScope=context;
 sync();
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',sync,{once:true});
 const timer=setInterval(()=>{if(doc.visibilityState!=='hidden')sync()},1500);
 win.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
 if(config.catalogRequest){
  win.addEventListener('focus',()=>{if(catalogDirty||!catalogAttempted||Date.now()-catalogAt>=60000)void refreshCatalog(true)});
  win.addEventListener('storage',event=>{if(event.key==='p79_hr_org_options_changed_v1')void refreshCatalog(true)});
 }
 return context;
}
return{levels,filterLevels,filterValue,filterOptions,fields,value,index,resolve,matches,organization,jobTitle,jobTitleOptions,catalogJobTitles,catalogHiddenJobTitles,visibleJobTitles,configure};
});
