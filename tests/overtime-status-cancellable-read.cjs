'use strict';
const fs=require('node:fs'),vm=require('node:vm'),a=require('node:assert/strict');
const html=fs.readFileSync('work-hours/index.html','utf8'),source=fs.readFileSync('assets/port79-overtime-status.js','utf8');
const start=html.indexOf('window.p79MonthlyRestContext={'),end=html.indexOf('\n};',start)+3;
const month='2026-11',months=['2026-10',month,'2026-12'],people=[{empId:'FIXTURE',name:'測試員工',dept:'測試部門',jobTitle:'TEST'}];
const requests=[],viewer='fixture',token='TEST';let schedule=1,attendance=1,scope='scope',hold=null,metaUnavailable=false,identity='initial';
const revisions=()=>({schema:'1',dualDate:'1',apiVersion:'1',month,viewer,scope,employees:'employees',attendance:String(attendance),attendanceDelta:String(attendance),schedule:String(schedule),leave:'1'});
const window={Port79DataCache:{viewerKey:()=>viewer+'@fixture'},p79OvertimeStatusContext:{canOpen:()=>true},P79SchedulePunchRestore:{buildAttendanceShifts:()=>[]},P79ScheduleRestEvidence:{create:ctx=>({refresh:async()=>{await Promise.all(months.map(m=>ctx.read(m,token)));return {complete:true,absenceAuditReady:true,days:{}};}})}};
const ctx={window,Intl,Date,Map,Set,URL,AbortController,setTimeout,clearTimeout,p79StatusReadIdentity:()=>identity,currentPort79SsoToken:()=>token,p79CanReportOvertime:()=>true,p79CanExportOvertimeApplication:()=>true,p79SaveWorkOvertimeDraft:()=>{},p79EmploymentStartDate:()=>'',p79WorkRestMonths:()=>months,getActiveGasUrl:()=> 'https://fixture.invalid',p79WorkOvertimeMonths:new Map(),p79OvertimeCalculationCache:null,p79DirectAttendanceTimestamp:()=>0,p79WorkRestLeaveDates:()=>new Set(),mergeAttendanceRecordCollections:(a,b)=>a.concat(b),p79BuildWorkRestAttendance:()=>({employees:people,allowed:new Set(['FIXTURE']),sessions:[],attendanceEvidence:{complete:true,days:{}},pairs:[]}),fetch:async(url,opt)=>{
 const p=new URL(url).searchParams,action=p.get('action'),mon=p.get('month');requests.push(action);
 a(!opt?.method||opt.method==='GET');a.equal(p.get('token'),token);
 if(hold===action)await new Promise((resolve,reject)=>{opt.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});});
 let data;if(action==='getOvertimeReportCacheMeta')data=metaUnavailable?{ok:false,error:'unsupported'}:{ok:true,cacheSchemaVersion:1,month,viewer,version:JSON.stringify(revisions()),revisions:revisions()};
 else if(action==='getScheduleDataSecure')data={ok:true,month:mon,revision:[schedule,1,'employees',mon].join(':'),schedules:[{empId:'FIXTURE',month:mon,schedule:{__meta:{}}}],leaveRecords:[],overtimeRevocationVersion:1};
 else if(['getAttendanceMonthRaw','getAttendanceMainDirect'].includes(action))data={ok:true,month:mon,records:[],revision:String(attendance),deltaSeq:String(attendance)};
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
 requests.length=0;const second=await snap(first.preplanEvidence);a(second.preplanEvidence);a.deepEqual(requests,['getOvertimeReportCacheMeta','getOvertimeReportCacheMeta']);
 requests.length=0;schedule++;const third=await snap(second.preplanEvidence);a(third.preplanEvidence);a.equal(requests.length,3);a.equal(count('getScheduleDataSecure'),1);
 requests.length=0;attendance++;const fourth=await snap(third.preplanEvidence);a(fourth.preplanEvidence);a.equal(requests.length,8);a.equal(count('getScheduleDataSecure'),0);
 requests.length=0;scope='different';let invalidated=false;const fifth=await snap(fourth.preplanEvidence,{onInvalidate:()=>invalidated=true});a(invalidated&&fifth.preplanEvidence);a.equal(requests.length,9);
 requests.length=0;metaUnavailable=true;const legacy=await snap(fifth.preplanEvidence);a.equal(legacy.preplanEvidence,null);a.equal(count('getScheduleDataSecure'),1);a.equal(count('getAttendanceMonthRaw'),3);metaUnavailable=false;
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
 a.match(q('#osRows').innerHTML,/測試員工/);a.match(q('#osMessage').textContent,/唯讀/);a.equal(q('[data-close]').disabled,false);a.equal(q('#osDept').disabled,false);a.equal(q('#osAccountingExport').disabled,true);a.equal(q('#osRevoke').disabled,true);
 ui.P79OvertimeStatus.open({state:'all'});q('#osLoad').click();a.equal(calls.length,1,'join same open dialog without another cloud audit');
 q('#osMonth').value='2026-12';q('#osMonth').onchange();a(pending[0].opts.signal.aborted);a.equal(calls.length,2);
 pending[0].resolve(make('OLD'));await tick();a.equal(q('#osMonth').value,'2026-12');
 q('[data-close]').click();a(el.removed);a(pending[1].opts.signal.aborted);
 const before=q('#osMessage').textContent;pending[1].opts.onRoster(make('LATE','2026-12'));pending[1].resolve(make('LATE','2026-12'));await tick();a.equal(q('#osMessage').textContent,before);
 console.log('PASS local preview, existing close enabled, filters usable, export/revoke blocked, duplicate open shares read, month change and close abort, late responses ignored');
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
 console.log('PASS IndexedDB preview is scoped, stale mutation stamp rejected, zero cloud reads and zero storage writes');
}
(async()=>{await audit();await dialog();await localDisk();})().catch(e=>{console.error(e);process.exitCode=1;});
