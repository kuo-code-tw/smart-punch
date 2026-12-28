'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('assets/port79-overtime-upload-queue.js','utf8');
const report=fs.readFileSync('assets/port79-overtime-report.js','utf8');
const page=fs.readFileSync('work-hours/index.html','utf8');
new vm.Script(src);new vm.Script(report);
const prefix=(owner='QA',scope='scope1')=>'p79_overtime_review_outbox_v1:'+encodeURIComponent(JSON.stringify([owner,scope,'https://fixture.invalid']))+':';
const draft=(id='report-1')=>({id,empId:'E1',date:'2026-11-18',overtimeDate:'2026-11-18',coverDate:'2026-11-18',preventReplace:true,plannedReview:true,gasUrl:'https://fixture.invalid',rule:{category:'休',code:'休16-24'},note:'fixture'});
const v1=(id,state='queued',posted=false,owner='QA',scope='scope1')=>({key:prefix(owner,scope)+encodeURIComponent(id),empId:'E1',date:'2026-11-18',createdAt:1,state,posted,detail:'old',draft:draft(id)});
function fixture(shared={db:new Map(),local:new Map(),held:new Set()},withUI=false){
 let owner='QA',scope='scope1',token='TOKEN',online=true,mode='success',calls=0,posts=0,reads=0,failOpen=false,failState='',holdState='',release=null,localFull=false,removeFails=false;
 const stages=[],events=[],dialogs=[];
 const nodes=new Map(),document={readyState:'loading',body:null,addEventListener(){},getElementById:id=>nodes.get(id)||null};
 if(withUI){
  document.body={appendChild(el){nodes.set(el.id,el);dialogs.push(el);}};
  document.createElement=tag=>{assert.equal(tag,'dialog','only the actual shared dialog is created');const fields=new Map(),listeners=new Map();const node=()=>({textContent:'',style:{},setAttribute(){},focus(){}});return {...node(),dataset:{},open:false,fields,querySelector:key=>{if(!fields.has(key))fields.set(key,{...node(),disabled:key==='[data-dismiss]'||key==='[data-continue]',hidden:key==='[data-continue]'});return fields.get(key);},addEventListener:(key,fn)=>{const list=listeners.get(key)||[];list.push(fn);listeners.set(key,list);},showModal(){assert(!this.open);this.open=true;},close(){this.open=false;for(const fn of listeners.get('close')||[])fn();},remove(){if(nodes.get(this.id)===this)nodes.delete(this.id);}};};
 }
 const store={get length(){return shared.local.size},key:i=>[...shared.local.keys()][i],getItem:k=>shared.local.get(k)??null,setItem:(k,v)=>{if(localFull)throw Error('QuotaExceededError');shared.local.set(k,String(v))},removeItem:k=>{if(removeFails)throw Error('blocked');shared.local.delete(k)}};
 const locks={request:async(n,o,fn)=>{if(typeof o==='function'){fn=o;o={};}if(shared.held.has(n)){if(o.ifAvailable)return fn(null);throw Error('lock busy');}shared.held.add(n);try{return await fn({name:n});}finally{shared.held.delete(n);}}};
 const db={close(){},transaction(){
  const tx={abort(){this.aborted=true;this.onabort?.();}},clone=v=>v===undefined?undefined:structuredClone(v);
  function operation(read,write,row){
   const req={};queueMicrotask(()=>{
    if(tx.aborted)return;
    req.result=read?.(); // Request success alone is not a committed transaction.
    req.onsuccess?.();
    const commit=()=>{if(tx.aborted)return;if(row?.state===failState&&failState){tx.error=Error('quota');tx.onabort?.();return;}write?.();tx.oncomplete?.();};
    if(row?.state===holdState&&holdState)release=commit;else queueMicrotask(commit);
   });return req;
  }
  tx.objectStore=()=>({get:key=>operation(()=>clone(shared.db.get(key))),put:row=>operation(()=>row.key,()=>shared.db.set(row.key,clone(row)),row),delete:key=>operation(()=>undefined,()=>shared.db.delete(key)),index:()=>({getAll:p=>operation(()=>[...shared.db.values()].filter(r=>r.scopeKey===p).map(clone))})});return tx;
 }};
 const indexedDB={open(){const req={};queueMicrotask(()=>{if(failOpen){req.onerror?.();return;}req.result=db;req.onsuccess?.();});return req;}};
 const c={document,localStorage:store,indexedDB,navigator:{get onLine(){return online},locks},setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){},addEventListener(){},dispatchEvent:e=>events.push(e),confirm:()=>true,p79OvertimeContext:{outboxWriteAheadV2:true,uploadIdentity:()=>({owner,scope}),token:()=>token,gasUrl:()=> 'https://fixture.invalid',canReport:()=>true}};
 c.P79Overtime={outboxWriteAheadV2:true,runQueuedReview:async(draft,stage,guard)=>{
  calls++;assert(guard());stage('checking','核對出勤');stages.push('checking');
  if(mode==='prewrite')throw Error('雲端核對失敗');
  if(mode==='switch'){token='OTHER';await stage('writing','正式寫入');throw Error('must not reach');}
  await stage('writing','正式寫入');assert.equal(shared.db.get(prefix(owner,scope)+encodeURIComponent(draft.id)).state,'writing','POST after committed write-ahead journal');
  assert(guard());posts++;stages.push('writing');if(mode==='ambiguous')throw Error('連線中斷');
  await stage('confirming','核對結果');stages.push('confirming');return {ok:true,id:draft.id,directOvertimeSaved:true,report:{id:draft.id,planned:false}};
 },checkQueuedReview:async draft=>{reads++;return {ok:true,id:draft.id,directOvertimeSaved:true,report:{id:draft.id,planned:false}};}};
 if(withUI){const monthly=fs.readFileSync('assets/port79-monthly-rest-overtime.js','utf8'),start=monthly.indexOf('function showPreplanProgress('),end=monthly.indexOf('\nasync function open(',start);c.P79MonthlyRest={showPreplanProgress:new Function('document','g',monthly.slice(start,end)+'return showPreplanProgress;')(document,c)};}
 const ctx={window:c,CustomEvent:class{constructor(type,opts){this.type=type;this.detail=opts.detail}},JSON,Date,Set,Map,Array,Promise,Error,encodeURIComponent};vm.createContext(ctx);
 vm.runInContext(src.replace('enqueue};','enqueue,testDrain:drain,testAction:action,testPaint:paint};'),ctx);
 return{api:c.P79OvertimeUploadQueue,shared,c,stages,events,dialogs,nodes,rows:()=>[...shared.db.values()],mode:x=>mode=x,owner:x=>owner=x,scope:x=>scope=x,online:x=>online=x,failOpen:x=>failOpen=x,failState:x=>failState=x,holdState:x=>holdState=x,release:()=>release,localFull:x=>localFull=x,removeFails:x=>removeFails=x,calls:()=>calls,posts:()=>posts,reads:()=>reads};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(fn){for(let i=0;i<30;i++){if(fn())return;await tick();}assert.fail('fixture wait exceeded');}
async function run(){
 const a=fixture();a.localFull(true);a.shared.local.set('unrelated-cache','keep');await a.api.enqueue(draft());assert.equal(a.calls(),0);assert.equal(a.rows()[0].state,'queued');assert(!JSON.stringify(a.rows()).includes('TOKEN'));await assert.rejects(a.api.enqueue(draft()),/已在背景上傳/);await a.api.testDrain();assert.equal(a.rows()[0].state,'done');assert.equal(a.rows()[0].draft,undefined);assert.equal(a.events.length,1);assert.deepEqual(a.stages,['checking','writing','confirming']);assert.equal(a.shared.local.get('unrelated-cache'),'keep');
 const b=fixture();b.mode('prewrite');await b.api.enqueue(draft());await b.api.testDrain();assert.equal(b.rows()[0].state,'failed');assert.equal(b.rows()[0].posted,false);b.mode('success');await b.api.testAction(b.rows()[0].key,'retry');await b.api.testDrain();assert.equal(b.rows()[0].state,'done');
 const c=fixture();c.mode('ambiguous');await c.api.enqueue(draft());await c.api.testDrain();assert.equal(c.rows()[0].state,'review');const restarted=fixture(c.shared);await restarted.api.testDrain();assert.equal(restarted.posts(),0);await restarted.api.testAction(restarted.rows()[0].key,'check');assert.equal(restarted.reads(),1);assert.equal(restarted.posts(),0);assert.equal(restarted.rows()[0].state,'done');
 const d=fixture();await d.api.enqueue(draft());d.owner('OTHER');await d.api.testDrain();assert.equal(d.posts(),0);d.owner('QA');d.scope('scope2');await d.api.testDrain();assert.equal(d.posts(),0);d.scope('scope1');d.online(false);await d.api.testDrain();assert.equal(d.posts(),0);d.online(true);await d.api.testDrain();assert.equal(d.rows()[0].state,'done');
 const e=fixture();e.failOpen(true);await assert.rejects(e.api.enqueue(draft()),/資料庫/);assert.equal(e.rows().length,0);assert.equal(e.posts(),0);e.failOpen(false);e.failState('queued');await assert.rejects(e.api.enqueue(draft()),/尚未確認保存/);assert.equal(e.rows().length,0);
 const f=fixture();f.mode('switch');await f.api.enqueue(draft());await f.api.testDrain();assert.equal(f.rows()[0].state,'failed');assert.equal(f.rows()[0].posted,false);assert.equal(f.posts(),0);
 const h=fixture();const old=v1('old-writing','writing',true),old2=v1('old-checking','checking'),foreign=v1('foreign','queued',false,'OTHER');for(const row of [old,old2,foreign])h.shared.local.set(row.key,JSON.stringify(row));h.shared.local.set('unrelated','keep');h.localFull(true);h.online(false);await h.api.testDrain();assert.equal(h.rows().length,2);assert(h.shared.local.has(foreign.key));assert.equal(h.shared.local.get('unrelated'),'keep');assert(!h.shared.local.has(old.key));assert(!h.shared.local.has(old2.key));assert.equal(h.posts(),0);h.online(true);await h.api.testDrain();assert.equal(h.rows().find(r=>r.key===old.key).state,'review');assert.equal(h.rows().find(r=>r.key===old2.key).state,'done');assert.equal(h.posts(),1);
 // Failed migration commits leave originals, and no POST is allowed.
 const m=fixture();const pending=v1('migrate');m.shared.local.set(pending.key,JSON.stringify(pending));m.failState('queued');await m.api.testDrain();assert(m.shared.local.has(pending.key));assert.equal(m.rows().length,0);assert.equal(m.posts(),0);m.failState('');m.removeFails(true);await m.api.testDrain();assert(m.shared.local.has(pending.key));assert.equal(m.rows().length,1);assert.equal(m.posts(),0);m.removeFails(false);await m.api.testDrain();assert(!m.shared.local.has(pending.key));assert.equal(m.posts(),1);
 // A different copy must never be discarded or silently replayed.
 const conflict=fixture();await conflict.api.enqueue(draft());const different=v1('report-1');different.draft.note='different';conflict.shared.local.set(different.key,JSON.stringify(different));await conflict.api.testDrain();assert.equal(conflict.posts(),0);assert(conflict.shared.local.has(different.key));assert.equal(conflict.rows()[0].draft.note,'fixture');
 // The form cannot close before commit, and another tab cannot send while a
 // writing transaction is pending. A failed write-ahead gate sends zero POSTs.
 const q=fixture();q.holdState('queued');let closed=false;const enqueue=q.api.enqueue(draft()).then(()=>closed=true);await until(q.release);assert.equal(closed,false);assert.equal(q.rows().length,0);q.release()();await enqueue;assert.equal(closed,true);
 const w=fixture();await w.api.enqueue(draft());w.holdState('writing');const work=w.api.testDrain();await until(w.release);assert.equal(w.posts(),0);assert.equal(w.rows()[0].state,'checking');const other=fixture(w.shared);await other.api.testDrain();assert.equal(other.posts(),0);w.release()();await work;assert.equal(w.posts(),1);
 const z=fixture();await z.api.enqueue(draft());z.failState('writing');await z.api.testDrain();assert.equal(z.posts(),0);assert.equal(z.rows()[0].state,'failed');assert.equal(z.rows()[0].posted,false);
 const y=fixture();await y.api.enqueue(draft());y.failState('confirming');await y.api.testDrain();assert.equal(y.posts(),1);assert.equal(y.rows()[0].state,'review');const y2=fixture(y.shared);await y2.api.testDrain();assert.equal(y2.posts(),0);
 // Actual shared batch modal: queued local save remains 0%, only committed
 // cloud confirmation reaches 100%, no right-bottom panel and no idle reopen.
 const ui=fixture(undefined,true);await ui.api.enqueue(draft());await ui.api.testPaint();
 assert.equal(ui.dialogs.length,1);let dialog=ui.dialogs[0];
 assert.equal(dialog.id,'p79MonthlyRestPreplanProgress');assert.equal(dialog.fields.get('[data-percent]').textContent,'0%');assert.equal(dialog.fields.get('[data-dismiss]').disabled,true);
 await ui.api.testDrain();await ui.api.testPaint();assert.equal(dialog.fields.get('[data-percent]').textContent,'100%');assert.equal(dialog.dataset.state,'success');
 dialog.fields.get('[data-dismiss]').onclick();await ui.api.testPaint();assert.equal(ui.dialogs.length,1);
 const historic=fixture(ui.shared,true);await historic.api.testPaint();assert.equal(historic.dialogs.length,0);
 // Failed prewrite uses the existing continue button; an uncertain POST
 // can only read back and cannot issue another POST after the modal closes.
 const ambiguous=fixture(undefined,true);ambiguous.mode('ambiguous');await ambiguous.api.enqueue(draft());await ambiguous.api.testDrain();await ambiguous.api.testPaint();
 dialog=ambiguous.dialogs[0];assert.equal(dialog.dataset.state,'error');assert.equal(dialog.fields.get('[data-percent]').textContent,'0%');assert.equal(dialog.fields.get('[data-continue]').hidden,false);
 dialog.fields.get('[data-continue]').onclick();await until(()=>ambiguous.rows()[0].state==='done');await until(()=>ambiguous.dialogs.length===2);await ambiguous.api.testPaint();
 assert.equal(ambiguous.posts(),1);assert.equal(ambiguous.reads(),1);assert.equal(ambiguous.dialogs[1].dataset.state,'success');
 const failed=fixture(undefined,true);failed.mode('prewrite');await failed.api.enqueue(draft());await failed.api.testDrain();await failed.api.testPaint();failed.mode('success');
 failed.dialogs[0].fields.get('[data-continue]').onclick();await until(()=>failed.rows()[0].state==='queued');await until(()=>failed.dialogs.length===2);await failed.api.testDrain();await failed.api.testPaint();assert.equal(failed.posts(),1);assert.equal(failed.dialogs[1].dataset.state,'success');
 const offlineUi=fixture(undefined,true);offlineUi.online(false);await offlineUi.api.enqueue(draft());await offlineUi.api.testPaint();assert.equal(offlineUi.dialogs[0].dataset.state,'error');assert.match(offlineUi.dialogs[0].fields.get('[data-detail]').textContent,/離線/);offlineUi.dialogs[0].fields.get('[data-dismiss]').onclick();assert.equal(offlineUi.rows()[0].state,'queued');assert.equal(offlineUi.posts(),0);
 // Existing batch modal wins; no duplicate ID or competing overlay.
 const conflictUi=fixture(undefined,true);const bulk=conflictUi.c.P79MonthlyRest.showPreplanProgress(conflictUi.c.document.body,7,'report');await conflictUi.api.enqueue(draft());await conflictUi.api.testPaint();assert.equal(conflictUi.dialogs.length,1);bulk.finish(7,'');conflictUi.dialogs[0].fields.get('[data-dismiss]').onclick();await conflictUi.api.testPaint();assert.equal(conflictUi.dialogs.length,2);
 conflictUi.owner('OTHER');await conflictUi.api.testPaint();assert.equal(conflictUi.nodes.size,0);assert.equal(conflictUi.rows()[0].state,'queued');
 const skew=fixture();skew.c.p79OvertimeContext.outboxWriteAheadV2=false;await assert.rejects(skew.api.enqueue(draft()),/版本/);assert.equal(skew.posts(),0);
}
run().then(()=>{
 assert(report.indexOf('await global.P79OvertimeUploadQueue.enqueue(draft)')<report.indexOf('const validation=await prepareSaveValidation(validationRequest,true'));
 assert(report.includes("draft.beforeFormalWrite=async()=>{current();await stage('writing','正式寫入');current();}"));
 const writer=page.slice(page.indexOf('async function p79SaveWorkOvertimeDraft('),page.indexOf('window.p79OvertimeContext={'));
 assert(writer.includes("if(typeof draft.beforeFormalWrite==='function')await draft.beforeFormalWrite();"));
 assert(writer.indexOf('await draft.beforeFormalWrite()')<writer.indexOf("fetch(url,{method:'POST'"));
 assert(report.includes('verifySavedReport(draft,result)')&&report.includes('checkQueuedReview')&&report.includes('runQueuedReview'));
 assert(page.includes('port79-overtime-upload-queue.js?v=20261125-local-outbox-v1'));
 assert(page.includes("typeof operation?.guard==='function'&&!operation.guard()"));
 assert(!src.includes('p79OvertimeUploadPanel')&&src.includes('showPreplanProgress'));
 console.log('PASS Shared batch progress modal, close/reopen, identity, failure/readback, offline, and IndexedDB overtime outbox: full localStorage, durable commit barrier, migrated old states, no lost originals, identity, duplicate, cross-tab, failed commit, interrupted POST read-only recovery, version guard');
}).catch(e=>{console.error(e);process.exitCode=1});
