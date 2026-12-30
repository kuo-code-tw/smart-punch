'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('work-hours/index.html','utf8');
const start=html.indexOf('        function p79AcceptConfirmedDeleteRoster(month,fresh,token){'),end=html.indexOf('\nasync function p79ComparisonOutput(',start);assert(start>=0&&end>start);
async function run(fn,mode){
 const date='2026-11-27',month=date.slice(0,7),row={empId:'E1',name:'測試人員',rosterDate:date,reportVerified:true,overtimeReport:{id:'R1'}},button={disabled:false,textContent:'刪除加班'};
 const history=[],nodes=new Map();let panel=null,deleted=false,writes=0,reads=0;
 const node=()=>({style:{},dataset:{},hidden:true,textContent:'',value:0,remove(){if(panel===this)panel=null;},setAttribute(){},focus(){},querySelector(key){if(!nodes.has(key))nodes.set(key,node());return nodes.get(key)}});
 const document={getElementById:()=>panel,createElement:()=>node(),body:{appendChild(p){panel=p;}}};
 const state=new Map(),busy={ok:false,retryable:true,rejectedBeforeWrite:true,retryAfterMs:1500,error:'busy'};
 const snapshot=()=>({ok:true,revision:'V1',overtimeLinkedDelete:true,schedules:mode==='missing'&&deleted?[]:[{empId:'E1',schedule:{__meta:{[date]:deleted&&mode!=='still-there'?{}:{overtimeReport:{id:'R1'}}}}}]});
 const record=()=>history.push({percent:panel?.querySelector('progress').value,label:panel?.querySelector('[data-progress-label]').textContent,detail:panel?.querySelector('[data-progress-detail]').textContent,active:panel?.dataset.active});
 const env={document,p79CanDeleteOvertime:()=>true,p79PlannedBulkBusy:false,p79CanExcludeOvertimeEstimate:()=>false,p79WorkOvertimeIsUnconfirmedPlan:()=>false,confirm:()=>true,alert:()=>{throw Error('unexpected modal alert')},currentPort79SsoToken:()=> 'T',crypto:{randomUUID:()=> 'C'},getActiveGasUrl:()=> 'https://fixture.invalid',AbortController:class{abort(){}},setTimeout:(f,ms)=>{if(ms<10000){record();f()}return 1},clearTimeout(){},localStorage:{setItem(){}},schedules:[],records:[],p79WorkOvertimeMonths:state,p79OvertimeCalculationCache:null,p79LoadWorkOvertimeMonths:()=>{record();state.set(month,{ready:mode!=='sync-fail',promise:Promise.resolve()})},renderOvertimeStats(){},fetch:async(url,opts)=>{
  record();let data;if(opts.method==='POST'){
   const {action}=JSON.parse(opts.body);
   if(action==='scheduleAcquireEditLock')data={ok:true,mine:true};
   else if(action==='scheduleReleaseEditLock')data={ok:true};
   else if(action==='deleteOvertimeAssignment'){writes++;if(mode==='timeout')throw new TypeError('Failed to fetch');if(mode==='retry'&&writes===1)data=busy;else{deleted=true;data={ok:true,affectedEmployeeIds:['E1']}}}
  }else{reads++;data=snapshot()}
  return {ok:true,json:async()=>data}
 }};
 const f=new Function('env','with(env){'+fn+';return p79DeleteOvertimeRecord;}')(env);
 await f(row,button);record();
 return {history,panel,button,writes,reads,nodes};
}
async function check(fn,assert){
 const ok=await run(fn,'ok');assert(ok.panel.dataset.state==='success','success state');assert(ok.nodes.get('progress').value===100,'complete only after verified sync');assert(ok.history.some(x=>x.percent===40)&&ok.history.some(x=>x.percent===60)&&ok.history.some(x=>x.percent===80),'real milestones');assert(ok.history.slice(0,-1).every(x=>x.percent<100),'no early 100%');assert(ok.nodes.get('[data-progress-close]').hidden===false,'terminal panel dismissible');
 const retry=await run(fn,'retry');assert(retry.writes===2&&retry.history.some(x=>x.detail.includes('自動重試 1/5')),'retry progress is visible');
 for(const mode of ['timeout','still-there','missing']){const r=await run(fn,mode);assert(r.panel.dataset.state==='error'&&r.nodes.get('progress').value<100,mode+' remains unconfirmed');assert(r.writes===1,mode+' no repeated write');}
 const sync=await run(fn,'sync-fail');assert(sync.panel.dataset.state==='warning'&&sync.nodes.get('progress').value===80,'confirmed deletion but sync failure separately shown');assert(sync.nodes.get('[data-progress-detail]').textContent.includes('不需再次刪除'),'avoid repeated deletion');assert(!sync.button.disabled,'button restored');
}
check(html.slice(start,end),assert).then(()=>console.log('PASS deletion progress is based on actual write/readback/sync; retry and uncertain results visible')).catch(e=>{console.error(e);process.exitCode=1});
