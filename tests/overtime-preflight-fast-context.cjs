'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('assets/port79-overtime-report.js','utf8');
const page=fs.readFileSync('work-hours/index.html','utf8');
const group=fs.readFileSync('assets/port79-overtime-group.js','utf8');
const config={overtimeConversionRowsV1:[['國','國08-16',8,8,'','','08','16','full']],
 overtimeReportTypesV1:[['國定假日加班','國']],overtimeDeletedBuiltinTypesV1:[],
 overtimeArchivedRuleKeysV1:[],overtimeManagerHiddenRuleKeysV1:[]};
const date='2026-12-28',request=()=>({empId:'FIXTURE',date});
const cloud={ok:true,revision:'R1',records:[],schedules:[{empId:'FIXTURE',schedule:{}}],config};
async function preflight(mode){
 let token='TEST',calls=[],controller=new AbortController();
 const c={console,Date,AbortController,setTimeout,clearTimeout,sessionStorage:{getItem:()=>null},
  p79OvertimeContext:{token:()=>token,gasUrl:()=> 'https://fixture.invalid'},
  fetch:async(url,opt)=>{calls.push(url.includes('getOvertimeReportContext')?'context':'rules');
   if(mode==='cancel'){controller.abort();assert(opt.signal.aborted);}
   const data=url.includes('getOvertimeReportContext')?{...cloud,config:mode==='legacy'?{overtimeConversionRowsV1:config.overtimeConversionRowsV1}:config}:{ok:true,config};
   return {ok:true,json:async()=>data};}};
 c.window=c;vm.createContext(c);vm.runInContext(source,c);
 const draft=request();
 const promise=c.P79Overtime.prepareSaveValidation(draft,true,undefined,{signal:controller.signal,maxAttempts:3});
 if(mode==='cancel'){await assert.rejects(promise,/停止/);assert.deepEqual(calls,['context']);assert.equal(c.P79Overtime.takeSaveContext(draft),null);return;}
 const validation=await promise;
 assert.equal(validation.rules.rows[0][1],'國08-16');
 assert.deepEqual(calls,mode==='legacy'?['context','rules']:['context']);
 assert.equal(c.P79Overtime.takeSaveContext(draft).revision,'R1');
 assert.equal(c.P79Overtime.takeSaveContext(draft),null);
 const archived={...cloud,config:{...config,overtimeArchivedRuleKeysV1:['builtin:國定假日加班|國08-16']}};
 const rule=c.P79Overtime.rulesFromContext(archived);
 assert.equal(c.P79Overtime.activeReportRows(rule.rows,rule.config).length,0,'archived rule never revived');
 assert.equal(c.P79Overtime.rulesFromContext({...cloud,config:{...config,overtimeManagerHiddenRuleKeysV1:null}}),null);
}
async function quota(){
 const begin=page.indexOf('async function p79FilingQuotaSnapshot('),end=page.indexOf('async function p79SaveWorkOvertimeDraft(',begin);
 const scope=new Map(),calls=[],progress=[],token='TEST',url='https://fixture.invalid';let returnEvidence=false;
 let release;const evidence={token,endpoint:url,month:'2026-12',meta:{version:'FAKE'}};
 const preview={token,url,revision:'R1',pending:true,promise:new Promise(r=>release=r),snapshot:null};
 scope.set('2026-12',preview);
 const fn=new Function('p79AssertDirectReportActive','currentPort79SsoToken','getActiveGasUrl','p79CanReportOvertime','p79MainBulkQuotaPreviews','window',page.slice(begin,end)+'return p79FilingQuotaSnapshot;')(
  op=>{if(op?.stopped)throw Error('stopped')},()=>token,()=>url,()=>true,scope,{p79MonthlyRestContext:{snapshot:async(...args)=>{calls.push(args);return {ok:true,...(returnEvidence?{preplanEvidence:evidence}:{})}}}});
 const operation={stopped:false},draft={directOperation:operation,onProgress:v=>progress.push(v)};
 const waiting=fn('2026-12',cloud,token,url,draft,true);
 assert.equal(calls.length,0,'join existing monthly read before starting own validation');
 preview.pending=false;preview.snapshot={preplanEvidence:evidence};release();await waiting;
 assert.equal(calls.length,1);const options=calls[0][6];
 assert.equal(options.prior,evidence);assert.equal(options.receiptRevision,'R1');assert.equal(options.specialDatesVerified,true);
 assert.equal(options.operation,operation);assert.equal(options.capture,true);
 await fn('2026-12',{...cloud,revision:'R2'},token,url,draft,true);
 assert.equal(calls[1][6].prior,undefined,'different revision requires full fresh audit');
 assert.equal(calls[1][6].capture,false);
 returnEvidence=true;const bulkDraft={...draft,batchReview:true};await fn('2026-12',{...cloud,revision:'R2'},token,url,bulkDraft,true);assert.equal(calls[2][6].capture,true);
 await fn('2026-12',{...cloud,revision:'R3'},token,url,bulkDraft,true);assert.equal(calls[3][6].prior,evidence);assert.equal(calls[3][6].receiptRevision,'R3');
 operation.stopped=true;await assert.rejects(fn('2026-12',cloud,token,url,draft,true),/stopped/);assert.equal(calls.length,4);
 assert(page.includes('p79FilingQuotaSnapshot(month,cloud,token,url,draft,specialDatesVerified)'));
 assert(page.includes('reusableAttendance(meta)')&&page.includes('sameKeys(prior.meta,meta'));
 assert(page.includes('await p79RunDirectReport(')&&page.includes('limit=90000'), 'keep 90-second watchdog');
}
async function grouped(mode){
 let ruleGets=0,gets=0,posts=0;
 const window={P79Overtime:{rulesFromContext:c=>c.config?{config:c.config,rows:[]}:null,loadRules:async()=>{ruleGets++;return {rows:[]}}}};
 const items=[{empId:'F1',date,kind:'new'},{empId:'F2',date,kind:'new'}];
 const fetch=async(url,opt)=>{if(opt.method==='POST'){posts++;return {ok:true,json:async()=>({ok:true,results:items.map(i=>({ok:true,id:i.empId}))})};}
  gets++;return {ok:true,json:async()=>({ok:true,contexts:items.map((i,n)=>({ok:true,empId:i.empId,date,revision:'R1',config:mode==='mismatch'&&n?{...config,other:true}:config}))})};};
 vm.runInNewContext(group,{window,fetch,AbortController,URLSearchParams,performance:{now:()=>0},console:{info(){}},setTimeout,clearTimeout});
 await window.P79OtGroup.run(items,async(i,ch)=>{const reply=await ch.post({id:i.empId,empId:i.empId,date});assert.equal(reply.id,i.empId);},()=>true,'https://fixture.invalid','TEST');
 assert.equal(posts,1);assert.equal(gets,1);assert.equal(ruleGets,mode==='mismatch'?1:0);
}
(async()=>{for(const mode of ['complete','legacy','cancel'])await preflight(mode);await quota();for(const mode of ['same','mismatch'])await grouped(mode);
 console.log('PASS scoped cloud context 2->1 GET, incomplete config fallback, cancellation, quota in-flight join + revision-proven reuse, batch group 2->1 GET, unchanged 90s watchdog');})().catch(e=>{console.error(e);process.exitCode=1});
