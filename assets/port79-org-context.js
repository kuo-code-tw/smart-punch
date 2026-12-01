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
function filterValue(e,kind){
 if(kind==='person')return key(e?.empId||e?.employeeId||e?.id);
 if(kind==='groups')return norm(e?.group||e?.groupName||e?.team||e?.teamName);
 if(kind==='jobTitles'){
  const role=norm(e?.role);
  return norm(e?.jobTitle||e?.deptDetail||e?.position)||(!/^(admin|superadmin|employee)$/i.test(role)?role:'');
 }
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
// Display filters operate only on the existing page roster; no cloud request or write.
function configure(config){
 const win=window,doc=document;
 const selection=Object.fromEntries(filterLevels.map(([kind])=>[kind,'']));
 const getPeople=()=>{try{const rows=config.people?.();return Array.isArray(rows)?rows:[]}catch(e){return []}};
 let lookup=index([]),signature='',viewer='',bar=null;
 function session(){
  try{
   const u=JSON.parse(sessionStorage.getItem('port79_user_session')||'null'),a=JSON.parse(sessionStorage.getItem('admin_session')||'null');
   if(u?.punchOnly||sessionStorage.getItem('port79_entry_mode')==='punch')return null;
   if(['admin','superadmin'].includes(norm(u?.adminRole||u?.role).toLowerCase()))return u;
   return sessionStorage.getItem('aqc_admin_logged_in')==='1'&&!a?.punchOnly&&['admin','superadmin'].includes(norm(a?.adminRole||a?.role).toLowerCase())?a:null;
  }catch(e){return null}
 }
 function clear(){for(const [k]of filterLevels)selection[k]='';signature=''}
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
  if(viewer!==who){viewer=who;clear()}
  if(!s){if(bar){bar.hidden=true;for(const el of bar.querySelectorAll('[data-org-level]'))el.replaceChildren();bar.querySelector('[data-org-summary]').textContent=''}return}
  mount();if(!bar)return;bar.hidden=false;
  const choices=config.choices?.()||{};
  const next=JSON.stringify([selection,choices,people.map(e=>[norm(e.name||e.employeeName||e.empName),...filterLevels.map(([k])=>filterValue(e,k))])]);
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
   if(config.visibleChoice)for(let i=options.length-1;i>=0;i--)if(!config.visibleChoice(kind,options[i].value))options.splice(i,1);
   options.sort((a,b)=>a.label.localeCompare(b.label,'zh-Hant',{numeric:true}));
   const all=doc.createElement('option');all.value='';all.textContent='全部'+label;
   const nodes=[all];
   for(const item of options){const el=doc.createElement('option');el.value=item.value;el.textContent=item.label;nodes.push(el)}
   if(selection[kind]&&!options.some(o=>o.value===selection[kind])){const el=doc.createElement('option');el.value=selection[kind];el.textContent=selection[kind]+'（目前無符合資料）';nodes.push(el)}
   select.replaceChildren(...nodes);select.value=selection[kind]||'';
  }
  const authorized=people.filter(e=>filterValue(e,'person')&&filterValue(e,'person')!=='ADMIN');
  bar.querySelector('[data-org-summary]').textContent=(config.historical?'依歷史快照':'依已載入人員主檔')+'｜符合篩選 '+authorized.filter(e=>matches(e,selection,lookup)).length+' / '+authorized.length+' 位';
 }
 const context={matches:row=>matches(row,selection,lookup),person:row=>resolve(row,lookup),value:(row,kind)=>value(resolve(row,lookup)||row,kind),filter:rows=>(rows||[]).filter(row=>matches(row,selection,lookup)),sync,selection:()=>({...selection}),organization:row=>organization(resolve(row,lookup)||row)};
 win.p79OrgScope=context;
 sync();
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',sync,{once:true});
 const timer=setInterval(()=>{if(doc.visibilityState!=='hidden')sync()},1500);
 win.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
 return context;
}
return{levels,filterLevels,filterValue,filterOptions,fields,value,index,resolve,matches,organization,configure};
});
