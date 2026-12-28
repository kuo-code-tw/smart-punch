'use strict';
const fs=require('node:fs'),vm=require('node:vm'),a=require('node:assert/strict');
const html=fs.readFileSync('work-hours/index.html','utf8'),source=fs.readFileSync('assets/port79-overtime-status.js','utf8');
const start=html.indexOf('window.p79MonthlyRestContext={'),end=html.indexOf('\n};',start)+3;
const month='2026-11',months=['2026-10',month,'2026-12'],people=[{empId:'FIXTURE',name:'測試員工',dept:'測試部門',jobTitle:'TEST'}];
const requests=[],viewer='fixture',token='TEST';let schedule=1,attendance=1,scope='scope',hold=null,metaUnavailable=false,identity='initial',rawFailure='',rawNoRevision=false,builds=0,audits=0,pairedInputs=[];
const revisions=()=>({schema:'1',dualDate:'1',apiVersion:'1',month,viewer,scope,employees:'employees',attendance:String(attendance),attendanceDelta:String(attendance),schedule:String(schedule),leave:'1'});
const window={Port79DataCache:{viewerKey:()=>viewer+'@fixture'},p79OvertimeStatusContext:{canOpen:()=>true},P79SchedulePunchRestore:{buildAttendanceShifts:()=>[]},P79ScheduleRestEvidence:{create:ctx=>({refresh:async()=>{audits++;await Promise.all(months.map(m=>ctx.read(m,token)));return {complete:true,absenceAuditReady:true,days:{}};}})}};
const ctx={window,Intl,Date,Map,Set,URL,AbortController,setTimeout,clearTimeout,p79StatusReadIdentity:()=>identity,currentPort79SsoToken:()=>token,p79CanReportOvertime:()=>true,p79CanExportOvertimeApplication:()=>true,p79SaveWorkOvertimeDraft:()=>{},p79EmploymentStartDate:()=>'',p79WorkRestMonths:()=>months,getActiveGasUrl:()=> 'https://fixture.invalid',p79WorkOvertimeMonths:new Map(),p79OvertimeCalculationCache:null,p79DirectAttendanceTimestamp:()=>0,p79WorkRestLeaveDates:()=>new Set(),mergeAttendanceRecordCollections:(a,b)=>a.concat(b),p79BuildWorkRestAttendance:(m,r,rows)=>{builds++;pairedInputs=rows;return {employees:people,allowed:new Set(['FIXTURE']),sessions:[],attendanceEvidence:{complete:true,month,days:{}},pairs:[]}},fetch:async(url,opt)=>{
 const p=new URL(url).searchParams,action=p.get('action'),mon=p.get('month');requests.push(action);
 a(!opt?.method||opt.method==='GET');a.equal(p.get('token'),token);
 if(hold===action)await new Promise((resolve,reject)=>{opt.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});});
 let data;if(action==='getOvertimeReportCacheMeta')data=metaUnavailable?{ok:false,error:'unsupported'}:{ok:true,cacheSchemaVersion:1,month,viewer,version:JSON.stringify(revisions()),revisions:revisions()};
 else if(action==='getScheduleDataSecure')data={ok:true,month:mon,revision:[schedule,1,'employees',mon].join(':'),schedules:[{empId:'FIXTURE',month:mon,schedule:{__meta:{}}}],leaveRecords:[],overtimeRevocationVersion:1};
 else if(['getAttendanceMonthRaw','getAttendanceMainDirect'].includes(action)){
  data=action==='getAttendanceMonthRaw'&&mon===rawFailure?{ok:false,error:'fixture source unavailable'}:{ok:true,month:mon,records:[],revision:String(attendance),deltaSeq:String(attendance)};
  if(action==='getAttendanceMonthRaw'&&rawNoRevision){delete data.revision;delete data.deltaSeq;}
 }
 else throw Error(action);
 return {ok:true,json:async()=>data};
}};
window.fetch=ctx.fetch;window.setTimeout=setTimeout;window.Intl=Intl;vm.createContext(ctx);vm.runInContext(source,ctx);vm.runInContext(html.slice(start,end),ctx);
const snap=(prior,extra={})=>window.p79MonthlyRestContext.snapshot(month,true,true,true,false,false,{statusRead:true,signal:new AbortController().signal,prior,...extra});
const count=x=>requests.filter(y=>y===x).length;
const tick=()=>new Promise(r=>setImmediate(r));
async function audit(){
 let early=false;const first=await snap(null,{onRoster:()=>{early=true;a.equal(count('getAttendanceMainDirect'),0);}});
 a(early&&first.preplanEvidence);a.equal(requests.length,9);a.equal(ctx.p79WorkOvertimeMonths.size,0);
 requests.length=0;const previousBuilds=builds,previousAudits=audits;const second=await snap(first.preplanEvidence);a(second.preplanEvidence);a.equal(builds,previousBuilds,'no repeat month pairing');a.equal(audits,previousAudits,'no repeat dual-source audit');a.deepEqual(requests,['getOvertimeReportCacheMeta','getOvertimeReportCacheMeta']);
 requests.length=0;schedule++;const third=await snap(second.preplanEvidence);a(third.preplanEvidence);a.equal(requests.length,3);a.equal(count('getScheduleDataSecure'),1);
 requests.length=0;attendance++;const fourth=await snap(third.preplanEvidence);a(fourth.preplanEvidence);a.equal(requests.length,8);a.equal(count('getScheduleDataSecure'),0);
 requests.length=0;scope='different';let invalidated=false;const fifth=await snap(fourth.preplanEvidence,{onInvalidate:()=>invalidated=true});a(invalidated&&fifth.preplanEvidence);a.equal(requests.length,9);
 requests.length=0;metaUnavailable=true;const legacy=await snap(fifth.preplanEvidence);a.equal(legacy.preplanEvidence,null);a.equal(count('getScheduleDataSecure'),1);a.equal(count('getAttendanceMonthRaw'),3);metaUnavailable=false;
 // A report-authorized manager without accounting export receives the
 // same attendance audit; it does not elevate their export permission.
 requests.length=0;const reporter=await window.p79MonthlyRestContext.snapshot(month,true,false,true,true,false,{statusRead:true,signal:new AbortController().signal});a.equal(reporter.attendanceEvidence.absenceAuditReady,true);a.equal(count('getAttendanceMonthRaw'),3);
 // Cached source membership is independently revision-matched by statusInputs.
 requests.length=0;let inputs=0;
 window.P79WorkhoursCache={enabled:()=>true,statusInputs:async()=>{inputs++;return {roster:fifth.preplanEvidence.roster,
  raw:Object.fromEntries(months.map(m=>[m,{ok:true,month:m,records:[{id:'R-'+m}],revision:String(attendance),deltaSeq:String(attendance)}])),
  direct:Object.fromEntries(months.map(m=>[m,{ok:true,month:m,records:[{id:'D-'+m}]}]))};}};
 const disk=await snap(null);a(disk.preplanEvidence);a.equal(inputs,1);a.deepEqual(requests,['getOvertimeReportCacheMeta','getOvertimeReportCacheMeta']);a.equal(pairedInputs.length,6,'positive punches from both independent sources');delete window.P79WorkhoursCache;
 requests.length=0;rawNoRevision=true;const legacyRaw=await snap(null);a.equal(legacyRaw.preplanEvidence,null);a.equal(legacyRaw.attendanceEvidence.absenceAuditReady,true);a.equal(count('getScheduleDataSecure'),1,'unknown revision is fresh-only, not repeated version conflict');rawNoRevision=false;
 requests.length=0;rawFailure=months[0];const partial=await snap(null);a(partial.readOnlyDueAttendance);a.equal(partial.preplanEvidence,null);a.match(partial.detailWarning,new RegExp(months[0]));a.equal(count('getAttendanceMainDirect'),3,'one unavailable raw month cannot discard all official reads');rawFailure='';
 requests.length=0;hold='getScheduleDataSecure';const ctl=new AbortController(),p=snap(null,{signal:ctl.signal});await tick();a.deepEqual(requests,['getOvertimeReportCacheMeta','getScheduleDataSecure']);ctl.abort();await a.rejects(p);await tick();a.equal(requests.length,2,'queued raw reads must not start after cancellation');hold=null;
 console.log('PASS simulated request counts: baseline 7 data GETs; cold 9 incl. 2 metadata; unchanged 2, schedule-only 3, attendance-only 8; scope and legacy fallback; cancelled queued GETs never start');
}
// Minimal DOM fixture exercises actual dialog event handlers, not just source text.
async function dialog(){
 let last=null,calls=[],pending=[],token='fixture',all=0;
 const node=()=>({value:'',disabled:false,textContent:'',innerHTML:'',checked:false,options:[],dataset:{},setAttribute(){},dispatchEvent(e){this["on"+e.type]?.(e);},querySelector(){return this.span||(this.span=node());},click(){if(!this.disabled)return this.onclick?.();}});
 const doc={body:{appendChild(x){last=x;}},getElementById(id){return id==='p79OvertimeStatus'&&last&&!last.removed?last:null;},createElement(){const nodes=new Map(),tabs=['all','attention','amended','review','unverified','revoked'].map(state=>({...node(),dataset:{state}}));const el={style:{},querySelector(s){if(!nodes.has(s))nodes.set(s,node());return nodes.get(s);},querySelectorAll(s){if(s==='[data-state]')return tabs;return [...nodes.values(),...tabs];},showModal(){},focus(){},addEventListener(name,fn){this[name]=fn;},close(){this.onclose?.();},remove(){this.removed=true;}};el.querySelector('#osMonth').value=month;return el;}};
 const make=(id,m=month)=>({schedules:[{empId:'FIXTURE',schedule:{__meta:{[m+'-01']:{overtimeReport:{id,category:'休',declaredHours:8}}}}}]});
 const ui={window:null,document:doc,Intl,Date,AbortController,Event,console,setTimeout,clearTimeout,P79OvertimeReason:{classify:()=>({}),amended:()=>null},p79OvertimeStatusContext:{canOpen:()=>true,canRevoke:()=>true,canExport:()=>true,account:()=>token,session:()=>token,month:()=>month,employees:()=>people,balance:()=>{throw Error('fixture')},preview:async()=>make('LOCAL'),snapshot:(m,opts)=>{calls.push(m);return new Promise(resolve=>pending.push({resolve,opts,m}));}}};ui.window=ui;vm.runInNewContext(source,ui);
 ui.P79OvertimeStatus.open({state:'all'});const el=last,q=s=>el.querySelector(s);await tick();
 a.match(q('#osRows').innerHTML,/測試員工/);a.match(q('#osRows').innerHTML,/本機紀錄：已申報/);a.match(q('#osMessage').textContent,/唯讀/);a.equal(q('[data-close]').disabled,false);a.equal(q('#osDept').disabled,false);a.equal(q('#osAccountingExport').disabled,true);a.equal(q('#osRevoke').disabled,true);
 ui.P79OvertimeStatus.open({state:'all'});q('#osLoad').click();a.equal(calls.length,1,'join same open dialog without another cloud audit');
 q('#osMonth').value='2026-12';q('#osMonth').onchange();a(pending[0].opts.signal.aborted);a.equal(calls.length,2);
 pending[0].resolve(make('OLD'));await tick();a.equal(q('#osMonth').value,'2026-12');
 q('[data-close]').click();a(el.removed);a(pending[1].opts.signal.aborted);
 const before=q('#osMessage').textContent;pending[1].opts.onRoster(make('LATE','2026-12'));pending[1].resolve(make('LATE','2026-12'));await tick();a.equal(q('#osMessage').textContent,before);
 const api=ui.P79OvertimeStatus;
 a.equal(api.filingLabel({id:'R',report:{planned:true},issue:'incomplete'}),'已預排・未正式申報');
 a.equal(api.filingLabel({id:'R',report:{},issue:'incomplete'}),'已申報');
 const blank=Array.from({length:100},(_,i)=>({empId:'N'+i,name:'TEST'+i}));
 let ledgers=0;const rows=api.collect({schedules:blank.map(e=>({empId:e.empId,schedule:{__meta:{}}})),attendanceEvidence:{complete:true,month}},blank,month,()=>{ledgers++;throw Error('unnecessary');});a.equal(ledgers,0);a.equal(rows.rows.length,0);
 console.log('PASS local preview, separate saved filing and audit status, no needless ledger for 100 no-report employees, existing close enabled, filters usable, export/revoke blocked, duplicate open shares read, month change and close abort, late responses ignored');
}
async function localDisk(){
 const apiSource=fs.readFileSync('assets/port79-workhours-cache.js','utf8'),url='https://script.google.com/macros/s/FIXTURE/exec';
 const session={systemPermissions:{workhours:'view'},dataScope:{units:['A']},dataScopeJobs:{}};
 let current=session,stamp='',viewer='fixture@scope',calls=0,puts=0;
 const localScope=JSON.stringify([session.systemPermissions,session.dataScope,session.dataScopeJobs]);
 const disk={savedAt:Date.now(),displayScope:localScope,data:{schema:1,attendanceSourcesVersion:7,month,viewer,url,localScope,version:'v',meta:{version:'v'},config:{ok:true,config:{}},roster:{ok:true,month,employees:people,schedules:[{empId:'FIXTURE',month,schedule:{__meta:{}}}]},raw:Object.fromEntries(months.map(m=>[m,{ok:true,month:m,records:[]}]))}};
 const w={sessionStorage:{getItem:k=>k==='port79_user_session'?JSON.stringify(current):stamp},Port79DataCache:{viewerKey:()=>viewer,get:async()=>JSON.parse(JSON.stringify(disk)),put:async()=>{puts++;}},P79WorkhoursCacheContext:{token:()=>token,url:()=>url,canRead:()=>true},fetch:async()=>{calls++;throw Error('no network allowed')}};
 vm.runInNewContext(apiSource,{window:w,URL,Intl,Date,Map,Set,Promise,JSON,setTimeout,clearTimeout});const api=w.P79WorkhoursCache;
 // The cache uses actual current date to determine whether the following month is needed.
 const b=await api.preview(month);a(b?.preview);a.equal(b.roster.schedules[0].empId,'FIXTURE');a.equal(calls,0);a.equal(puts,0);
 current={...session,dataScope:{units:['B']}};a.equal(await api.preview(month),null);
 current=session;stamp=String(disk.savedAt+1);a.equal(await api.preview(month),null);
 // A separate cold cache fixture contains independent source membership.
 stamp='';disk.data.meta={ok:true,month,viewer:'fixture',version:'v',revisions:revisions()};
 disk.data.roster.revision=[schedule,1,'employees',month].join(':');
 for(const m of months)Object.assign(disk.data.raw[m],{revision:String(attendance),deltaSeq:String(attendance),records:[{id:'raw-'+m},{id:'direct-'+m},{id:'supplement-'+m}],auditSources:{schema:1,raw:[0],direct:[1]}});
 const w2={...w};vm.runInNewContext(apiSource,{window:w2,URL,Intl,Date,Map,Set,Promise,JSON,setTimeout,clearTimeout});
 const input=await w2.P79WorkhoursCache.statusInputs(month,disk.data.meta);a(input.roster);a.equal(input.raw[month].records[0].id,'raw-'+month);a.equal(input.direct[month].records[0].id,'direct-'+month);a.equal(input.raw[month].records.length,1);
 const changed={...disk.data.meta,revisions:{...disk.data.meta.revisions,attendance:'changed'}};const freshRequired=await w2.P79WorkhoursCache.statusInputs(month,changed);a(freshRequired.roster);a.equal(Object.keys(freshRequired.raw).length,0);
 a.equal(calls,0);a.equal(puts,0);
 // Upgrade an old disk bundle without copying attendance records or
 // changing the original cache. Subsequent page loads use only indices.
 for(const d of Object.values(disk.data.raw))delete d.auditSources;
 let sidecar;
 const clone=x=>x==null?x:JSON.parse(JSON.stringify(x));
 const makeWindow=()=>({...w,Port79DataCache:{viewerKey:()=>viewer,get:async key=>clone(key.endsWith('|status-membership-v1')?sidecar:disk),put:async row=>{sidecar=clone(row);return true;}}});
 const loadCache=win=>{vm.runInNewContext(apiSource,{window:win,URL,Intl,Date,Map,Set,Promise,JSON,AbortController,setTimeout,clearTimeout});return win.P79WorkhoursCache;};
 const legacyCache=loadCache(makeWindow()),cacheMeta=disk.data.meta;
 const old=await legacyCache.statusInputs(month,cacheMeta);a(old.roster);a.equal(Object.keys(old.raw).length,0);
 const rawBatches=months.map(m=>({ok:true,month:m,records:[{id:'raw-'+m}],revision:String(attendance),deltaSeq:String(attendance)}));
 const directBatches=new Map(months.map(m=>[m,{ok:true,month:m,records:[{id:'direct-'+m}]}]));
 a(await legacyCache.rememberStatusSources(month,cacheMeta,rawBatches,directBatches));a(!JSON.stringify(sidecar).includes('raw-'+month));a(!disk.data.raw[month].auditSources);
 const reopened=loadCache(makeWindow()),saved=await reopened.statusInputs(month,cacheMeta);a.equal(saved.raw[month].records[0].id,'raw-'+month);a.equal(saved.direct[month].records[0].id,'direct-'+month);
 disk.savedAt+=1;const changedDisk=loadCache(makeWindow());a.equal(Object.keys((await changedDisk.statusInputs(month,cacheMeta)).raw).length,0,'membership is bound to exact saved bundle');
 console.log('PASS IndexedDB preview is scoped, stale mutation stamp rejected, zero cloud reads and zero storage writes');
}
async function generatedMembership(){
 const apiSource=fs.readFileSync('assets/port79-workhours-cache.js','utf8'),url='https://script.google.com/macros/s/FIXTURE/exec',disk=new Map(),calls=[];
 const meta={ok:true,month,viewer:'fixture',version:'generated-v',revisions:revisions(),cacheSchemaVersion:1};
 const win={sessionStorage:{getItem:()=>''},Port79DataCache:{viewerKey:()=>viewer+'@scope',get:async k=>disk.get(k),put:async row=>{disk.set(row.key,row);return true;}},P79WorkhoursCacheContext:{token:()=>token,url:()=>url,canRead:()=>true,scopeRecords:rows=>rows},
 fetch:async url=>{const p=new URL(url).searchParams,action=p.get('action'),m=p.get('month');calls.push(action);
  const data=action==='getOvertimeReportCacheMeta'?meta:action==='getScheduleDataSecure'?{ok:true,month:m,revision:[schedule,1,'employees',m].join(':'),employees:people,schedules:[{empId:'FIXTURE',month:m,schedule:{}}]}:action==='getOvertimeConfig'?{ok:true,config:{}}:{ok:true,month:m,revision:String(attendance),deltaSeq:String(attendance),records:[{id:action,empId:'FIXTURE',timeStr:m+'-01 08:00:00'}]};
  return {ok:true,json:async()=>data};
 }};
 vm.runInNewContext(apiSource,{window:win,URL,Intl,Date,Map,Set,Promise,JSON,AbortController,setTimeout,clearTimeout});
 const api=win.P79WorkhoursCache,b=await api.load(month,{persist:true});a(b.raw[month].auditSources);const n=calls.length;
 const proof=await api.statusInputs(month,meta);a.equal(proof.raw[month].records[0].id,'getAttendanceMonthRaw');a.equal(proof.direct[month].records[0].id,'getAttendanceMainDirect');a.equal(calls.length,n);
 console.log('PASS normal workhours download generates compact independent raw/direct membership; no duplicate cloud fetch for status');
}
(async()=>{await audit();await dialog();await localDisk();await generatedMembership();})().catch(e=>{console.error(e);process.exitCode=1;});
