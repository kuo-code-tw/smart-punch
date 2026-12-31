'use strict';
const fs=require('fs'),vm=require('vm'),a=require('assert/strict'),crypto=require('crypto');
const code=fs.readFileSync('assets/port79-all-backup.js','utf8');
function progressIDB(saved,failWrites=false,originals=new Map()){
 const later=fn=>queueMicrotask(fn);
 return {open(name){const req={};later(()=>{
  req.result={objectStoreNames:{contains:()=>true},close(){},transaction(store){
   const tx={abort(){tx.onabort?.();},objectStore(){return {
    get(key){const r={};later(()=>{r.result=saved.get(key);r.onsuccess?.();tx.oncomplete?.();});return r;},
    getAll(){const r={};later(()=>{r.result=store==='imports'?[...originals.values()].map(v=>structuredClone(v)):[];r.onsuccess?.();tx.oncomplete?.();});return r;},
    put(value,key){const r={};later(()=>{if(failWrites){tx.error=Error('QuotaExceededError');tx.onerror?.();return;}if(store==='imports')originals.set(value.id,structuredClone(value));else saved.set(key,structuredClone(value));r.onsuccess?.();tx.oncomplete?.();});return r;}
   };}};return tx;
  }};req.onsuccess?.();
 });return req;}};
}
function setup(options={}){
 const store=options.session||new Map([['port79_user_session',JSON.stringify({empId:'FIXTURE',adminRole:'superadmin',systemPermissions:{history:'manage'}})],['port79_user_token','fixture-token'],['port79_gas_url','https://script.google.com/macros/s/fixture/exec']]);const local=options.local||new Map(),nodes=new Map(),requests=[];let fail=options.fail,hold=null,excelRuns=0,serverErrorType=options.serverErrorType||'',receiptState=options.receiptState||'complete';const attempts=new Map();
 const node=(tag='')=>({tag,setAttribute(){},querySelector(t){let found=this.children.find(x=>x.tag===t);if(!found){found=node(t);this.children.push(found);}return found;},hidden:false,disabled:false,textContent:'',children:[],append(...v){this.children.push(...v.flatMap(x=>x.tag==='fragment'?x.children:[x]));},appendChild(v){this.children.push(v);},replaceChildren(...v){this.children=[];this.append(...v);},addEventListener(k,fn){this['on'+k]=fn;}});
 const window={document:{readyState:options.ready?'complete':'loading',addEventListener(){},getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);},createElement:node,createDocumentFragment:()=>node('fragment')},sessionStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>{if(options.sessionQuota&&k.startsWith('p79_backup_progress'))throw Error('QuotaExceededError');store.set(k,v);},removeItem:k=>store.delete(k)},localStorage:{getItem:k=>local.get(k)||null,setItem:(k,v)=>{if(options.quota)throw Error('QuotaExceededError');local.set(k,v);},removeItem:k=>local.delete(k)},indexedDB:options.idb,crypto:{subtle:crypto.webcrypto.subtle,randomUUID:crypto.randomUUID},setTimeout:(fn,ms)=>options.stalledYard&&ms===180000?setTimeout(fn,5):options.busy&&ms<=15000?(Promise.resolve().then(()=>{if(options.changeDuringWait)store.set('port79_user_token','changed-during-wait');fn();}),0):setTimeout(fn,ms),clearTimeout,btoa:s=>Buffer.from(s,'binary').toString('base64'),fetch:async(url,init)=>{
  const u=new URL(url);const payload=init.body?JSON.parse(init.body):{action:u.searchParams.get('action'),type:u.searchParams.get('type'),requestId:u.searchParams.get('requestId')};requests.push(payload);if(hold)await hold;
  if(options.stalledYard&&init.body&&payload.type==='yard')return {ok:true,json:()=>new Promise(()=>{})};
  if(payload.action==='historyBackupReceipt'&&payload.requestId===options.yardPriorId&&receiptState!=='complete')return {ok:true,json:async()=>({ok:true,state:receiptState})};
  if(payload.action==='historyBackupReceipt'&&options.serverErrorType===payload.type&&receiptState!=='complete')return {ok:true,json:async()=>({ok:true,state:receiptState})};
  if(payload.action==='historyBackupReceipt'&&options.lookupPendingType===payload.type)return {ok:true,json:async()=>({ok:true,state:'pending'})};
  if(payload.action==='historyBackupReceipt')return {ok:true,json:async()=>({ok:true,state:'complete',receipt:{ok:true,verified:true,sourceUnchanged:true,type:payload.type,requestId:options.wrongReceipt?'different-request':payload.requestId,backupId:'fixture-file',backupUrl:'https://docs.google.com/spreadsheets/d/fixture-file/edit',rows:2}})};
  if(init.body&&serverErrorType===payload.type)return {ok:true,json:async()=>({ok:false,error:"We're sorry, a server error occurred. Please wait a bit and try again."})};
  if(init.body&&options.completionBusy)return {ok:true,json:async()=>({ok:false,error:'備份檔已寫入但完成紀錄尚未取得，請稍後重試'})};
  if(init.body&&options.recover)throw new TypeError('Failed to fetch');
  if(!init.body)return {ok:true,json:async()=>({ok:true,allSystemsBackupVersion:options.old?undefined:1,backupReceiptLookupVersion:options.recover||options.lookup||options.completionBusy||options.serverErrorType||options.stalledYard?1:undefined,groups:window.Port79AllBackup.types,excelBackupVersion:options.excel&&!options.noExcelService?1:undefined})};
  if(init.body&&options.busy&&['efficiency','vessel','sailing','routes'].includes(payload.type)){const n=(attempts.get(payload.type)||0)+1;attempts.set(payload.type,n);if(n<=(options.permanentBusy?100:2))return {ok:true,json:async()=>({ok:false,error:'其他資料正在儲存，請重試此分類'})};}
  if(payload.type===fail)return {ok:true,json:async()=>({ok:false,error:'測試分類未完成'})};
  return {ok:true,json:async()=>({ok:true,verified:!options.unverified,unchanged:!!options.unchanged,sourceUnchanged:true,type:payload.type,requestId:payload.requestId,backupId:'fixture-file',backupUrl:options.badLink?'https://untrusted.invalid/leak':'https://docs.google.com/spreadsheets/d/fixture-file/edit',rows:2})};
 }};if(options.excel)window.Port79BackupExcel={prepare:async()=>{if(options.prepareFailure)throw Error('元件未載入');return {fixture:true};},run:async batch=>{excelRuns++;a(batch.items.every(i=>i.result?.verified));if(options.excelFailure)throw Error('電腦端Excel大小無效');batch.excelComplete=true;}};const context={window,URL,AbortController,TextEncoder,console};vm.runInNewContext(code,context);return {window,store,local,nodes,requests,fail:v=>fail=v,hold:v=>hold=v,serverError:v=>serverErrorType=v,receiptState:v=>receiptState=v,excelRuns:()=>excelRuns};
}
(async()=>{
 const homepage=fs.readFileSync('index.html','utf8');
 const historyPosition=homepage.indexOf('id="cardHistory"');
 const backupPosition=homepage.indexOf('id="p79AllBackupPanel"');
 const preservePosition=homepage.indexOf('class="p79-modern-home-preserve"');
 a(backupPosition>=0&&backupPosition<homepage.indexOf('船舶作業總覽',backupPosition),'backup remains above the vessel overview');
 a.equal((homepage.match(/id="p79AllBackupButton"/g)||[]).length,1,'only one backup button remains');
 a.match(homepage,/<button type="button" id="p79AllBackupButton">備份資料庫<\/button>/,'the requested concise button label is exact');
 a(!homepage.includes('p79AllBackupHeading'),'old backup title and note card removed');
 a.match(homepage,/id="p79AllBackupFeedback" hidden/,'no notes, progress or results before the backup button is clicked');
 a.match(code,/if\(feedback\)feedback.hidden=false/,'click reveals verified feedback without adding default homepage notes');
 a.match(homepage,/id="p79AllBackupProgress" value="0" max="11"/,'progress max matches eleven visible indicators');
 a.match(code,/function showCard\(item\)\{return !\['sailing','audit','yardFile'\]/,'unsynced Yard originals belong to secondary progress rather than adding a twelfth visible light');
 let t=setup();t.window.Port79AllBackup.show();a.equal(t.nodes.get('p79AllBackupResults').children.length,11,'homepage initially displays eleven cards');await t.window.Port79AllBackup.start();a.equal(t.nodes.get('p79AllBackupResults').children.length,11,'completed homepage keeps eleven cards');for(const type of ['sailing','audit'])a.equal(t.requests.filter(r=>r.type===type).length,1,'hidden category still receives a backup request');a.equal(t.requests.length,14);a.equal(new Set(t.requests.slice(1).map(x=>x.type)).size,13);a.match(t.nodes.get('p79AllBackupStatus').textContent,/全部備份完成 · 11\/11.*其他備份 2\/2/);
 a.equal(t.nodes.get('p79AllBackupProgress').max,11,'homepage progress tracks only the visible 11 cards');
 a.equal(t.nodes.get('p79BackupDialogPercent').textContent,'100%');
 a.equal(t.nodes.get('p79BackupDialogCategories').children.length,13);
 a(t.nodes.get('p79BackupDialogCategories').children.every(row=>row.children[0].children[1].textContent==='100%'&&row.children[1].textContent==='備份完成，已核對'));
 t=setup({unchanged:true});await t.window.Port79AllBackup.start();a(t.nodes.get('p79BackupDialogCategories').children.every(row=>row.children[1].textContent==='無異動，已核對既有備份'));
 t=setup({excel:true,prepareFailure:true});await t.window.Port79AllBackup.start();a.match(t.nodes.get('p79BackupDialogStatus').textContent,/準備 Excel 備份元件未完成：元件未載入/);a.equal(t.requests.length,0);
 t=setup({fail:'leave'});await t.window.Port79AllBackup.start();a.match(t.nodes.get('p79AllBackupStatus').textContent,/10\/11.*其他備份 2\/2/);const id=t.requests.find(x=>x.type==='leave').requestId;t.fail('');await t.window.Port79AllBackup.start();a.equal(t.requests.filter(x=>x.type==='leave').length,2);a.equal(t.requests.at(-1).requestId,id);a.equal(t.requests.filter(x=>x.type==='attendance').length,1);a.match(t.nodes.get('p79AllBackupStatus').textContent,/全部備份完成 · 11\/11.*其他備份 2\/2/);
 t=setup({fail:'audit'});await t.window.Port79AllBackup.start();
 a.equal(t.nodes.get('p79AllBackupProgress').value,11,'hidden audit failure must not distort 11-card progress');
 a.match(t.nodes.get('p79AllBackupStatus').textContent,/11\/11.*其他備份 1\/2.*可重試/,'hidden failure remains visible and retryable');
 a.doesNotMatch(t.nodes.get('p79AllBackupStatus').textContent,/全部備份完成/,'hidden failure cannot claim all backups are complete');
 t.fail('');await t.window.Port79AllBackup.start();
 a.match(t.nodes.get('p79AllBackupStatus').textContent,/全部備份完成 · 11\/11.*其他備份 2\/2/);
 t=setup({old:true});await t.window.Port79AllBackup.start();a.equal(t.requests.length,1);a.match(t.nodes.get('p79AllBackupStatus').textContent,/尚未啟用/);
 t=setup({badLink:true});await t.window.Port79AllBackup.start();a.doesNotMatch(t.nodes.get('p79AllBackupStatus').textContent,/全部備份完成/);
 t=setup({unverified:true});await t.window.Port79AllBackup.start();a.equal(t.nodes.get('p79AllBackupProgress').value,0);
 t=setup();let release;t.hold(new Promise(r=>release=r));const first=t.window.Port79AllBackup.start();await t.window.Port79AllBackup.start();a.equal(t.requests.length,1);t.store.set('port79_user_token','different-token');release();await first;a.equal(t.requests.length,1,'account change stops all writes');
 t=setup();t.store.set('port79_user_session',JSON.stringify({empId:'FIXTURE',adminRole:'superadmin',systemPermissions:{}}));t.window.Port79AllBackup.refresh();a.equal(t.nodes.get('p79AllBackupPanel').hidden,false,'legacy superadmin session without history field must show backup panel');await t.window.Port79AllBackup.start();a.equal(t.requests.length,14,'legacy authorized superadmin may request the guarded all-system backup');
 t=setup();t.store.set('port79_user_session',JSON.stringify({empId:'FIXTURE',adminRole:'admin',systemPermissions:{history:'manage'}}));t.window.Port79AllBackup.refresh();a.equal(t.nodes.get('p79AllBackupPanel').hidden,true,'non-superadmin must not see backup data or entry');a.equal(t.nodes.get('p79AllBackupRunButton').disabled,true,'non-superadmin cannot run full backup');await t.window.Port79AllBackup.start();a.equal(t.requests.length,0,'admin must not issue backup request');
 t=setup();t.store.set('port79_user_session',JSON.stringify({empId:'FIXTURE',adminRole:'employee'}));await t.window.Port79AllBackup.start();a.equal(t.requests.length,0);
 t.window.Port79AllBackup.refresh();a.equal(t.nodes.get('p79AllBackupPanel').hidden,true,'regular staff must not see the full database backup');
 a.match(fs.readFileSync('index.html','utf8'),/if\(role==='superadmin'\)return\{[^\n]*history:'manage'/,'homepage normalized superadmin session includes history.manage');
 t=setup();t.local.set('p79_yard_private_v1_OTHER',JSON.stringify({rows:[{date:'2026-11-01',heavyTotal:99}]}));t.local.set('p79_yard_private_v1_FIXTURE',JSON.stringify({rows:[{date:'2026-11-02',heavyTotal:2}],fileName:'fixture.xlsx',updatedAt:'fixture'}));await t.window.Port79AllBackup.start();const yard=t.requests.find(x=>x.type==='yard').yard;a.equal(yard.rows.length,1);a.equal(yard.rows[0].heavyTotal,2);a.equal(t.local.has('port79_user_token'),false);
 t=setup({recover:true});await t.window.Port79AllBackup.start();a.equal(t.nodes.get('p79AllBackupProgress').value,11,'13 server receipts are preserved while visible progress shows 11');a.equal(t.requests.filter(x=>x.action==='historyBackupMonth').length,13,'receipt recovery does not duplicate a write');a.equal(t.requests.filter(x=>x.action==='historyBackupReceipt').length,13);
 t=setup({stalledYard:true,excel:true});await t.window.Port79AllBackup.start();
 a.equal(t.window.Port79AllBackup.isBusy(),false,'an unresponsive response body cannot freeze the backup button');
 a.equal(t.requests.filter(p=>p.action==='historyBackupMonth'&&p.type==='yard').length,1,'timed-out POST is not repeated');
 a.equal(t.requests.filter(p=>p.action==='historyBackupReceipt'&&p.type==='yard').length,1,'exact yard receipt recovers the stalled response');
 a.equal(t.nodes.get('p79BackupDialogPercent').textContent,'100%');a.equal(t.excelRuns(),1);
 t=setup({completionBusy:true});await t.window.Port79AllBackup.start();a.equal(t.nodes.get('p79AllBackupProgress').value,11);a.equal(t.requests.filter(x=>x.action==='historyBackupMonth').length,13,'completion contention must lookup instead of repeating writes');a.equal(t.requests.filter(x=>x.action==='historyBackupReceipt').length,13);
 t=setup({serverErrorType:'personnel',receiptState:'complete',excel:true});await t.window.Port79AllBackup.start();
  a.equal(t.nodes.get('p79AllBackupProgress').value,11,'generic Apps Script error with authenticated receipt must not make the personnel backup red');
  a.equal(t.requests.filter(x=>x.action==='historyBackupMonth'&&x.type==='personnel').length,1,'generic server error must not trigger a duplicate personnel write');
  a.equal(t.requests.filter(x=>x.action==='historyBackupReceipt'&&x.type==='personnel').length,1,'exact request is verified once after the server error');
  a.equal(t.excelRuns(),1,'Excel runs only after the recovered personnel receipt is verified');
  t=setup({serverErrorType:'personnel',receiptState:'pending',excel:true});await t.window.Port79AllBackup.start();
  a.equal(t.nodes.get('p79AllBackupProgress').value,10,'unknown personnel backup remains unconfirmed and red');
  a.match(t.nodes.get('p79AllBackupStatus').textContent,/有備份未完成 · 10\/11.*其他備份 2\/2/);
  a.equal(t.requests.filter(x=>x.action==='historyBackupMonth').length,13,'all other categories were completed independently');
  a.equal(t.excelRuns(),0,'never report Excel completion with an unconfirmed personnel backup');
  t.receiptState('complete');t.serverError('');await t.window.Port79AllBackup.start();
  a.equal(t.requests.filter(x=>x.action==='historyBackupMonth'&&x.type==='personnel').length,1,'manual retry must check prior request receipt before any new POST');
  a.equal(t.nodes.get('p79AllBackupProgress').value,11,'personnel confirmed without rerunning twelve completed categories');
  a.equal(t.excelRuns(),1,'only complete verified backup generates Excel');
 t=setup({excel:true,fail:'leave'});await t.window.Port79AllBackup.start();a.match(t.nodes.get('p79BackupExcelStatus').textContent,/尚未產生/);
 t=setup({recover:true,wrongReceipt:true});await t.window.Port79AllBackup.start();a.equal(t.nodes.get('p79AllBackupProgress').value,0,'another request receipt cannot mark any category complete');
 t=setup({busy:true});await t.window.Port79AllBackup.start();a.equal(t.nodes.get('p79AllBackupProgress').value,11,'11 visible items recover after pre-write lock refusals');for(const type of ['efficiency','vessel','sailing','routes']){const attempts=t.requests.filter(r=>r.type===type);a.equal(attempts.length,3);a.equal(new Set(attempts.map(r=>r.requestId)).size,1,'retries preserve request identity');}a.equal(t.requests.filter(r=>r.type==='personnel').length,1);
 t=setup({busy:true,permanentBusy:true});await t.window.Port79AllBackup.start();a.equal(t.nodes.get('p79AllBackupProgress').value,8);a.match(t.nodes.get('p79AllBackupStatus').textContent,/其他備份 1\/2/,'hidden sailing failure is shown in secondary count');a.equal(t.requests.filter(r=>r.type==='vessel').length,8,'persistent lock conflicts have a bounded retry budget');
 t=setup({busy:true,changeDuringWait:true});await t.window.Port79AllBackup.start();a.equal(t.requests.filter(r=>r.type==='efficiency').length,1,'identity change during wait stops resubmission');
 t=setup({excel:true,excelFailure:true});await t.window.Port79AllBackup.start();a.equal(t.nodes.get('p79AllBackupRunButton').textContent,'繼續完成Excel備份','all 13 green receipts expose Excel-only continuation');a.equal(t.requests.filter(p=>p.action==='historyBackupMonth').length,13,'Excel failure preserves all verified cloud backups');
 t=setup({excel:true});await t.window.Port79AllBackup.start();a.equal(t.excelRuns(),1,'one button creates Excel only after all cloud receipts');a.equal(t.requests.length,14);
 t=setup({excel:true,fail:'leave'});await t.window.Port79AllBackup.start();a.equal(t.excelRuns(),0,'incomplete cloud backup cannot be reported as complete Excel');
 t=setup({excel:true,noExcelService:true});await t.window.Port79AllBackup.start();a.equal(t.requests.length,1,'missing server Excel capability blocks writes before starting');
 const savedProgress=new Map();
 t=setup({fail:'leave',local:savedProgress});await t.window.Port79AllBackup.start();
 const originalIds=new Map(t.requests.filter(r=>r.requestId).map(r=>[r.type,r.requestId]));
 a.equal(savedProgress.size,1,'incomplete progress survives page lifetime');
 a(![...savedProgress.values()].join('').includes('fixture-token'),'checkpoint never stores authentication token');
 const resumed=setup({local:savedProgress,lookup:true,lookupPendingType:'leave'});await resumed.window.Port79AllBackup.start();
 a.equal(resumed.requests.filter(r=>r.action==='historyBackupMonth').length,1,'reload does not repeat twelve confirmed writes');
 a.equal(resumed.requests.find(r=>r.action==='historyBackupMonth').requestId,originalIds.get('leave'),'remaining category retains its original request ID');
 a.equal(resumed.requests.filter(r=>r.action==='historyBackupReceipt').length,13,'all saved categories are revalidated by the authenticated server');
 a([...savedProgress.values()].every(v=>JSON.parse(v).complete===true),'successful completed batch records a completion tombstone');
 const full=new Map([['gc_queue_v1','unsynced-fixture'],['unrelated_cache','keep-me']]),durable=new Map();
 let q=setup({local:full,quota:true,idb:progressIDB(durable),fail:'leave'});
 await q.window.Port79AllBackup.start();
 a.equal(q.requests.filter(r=>r.action==='historyBackupMonth').length,13,'localStorage quota does not prevent cloud backups with IndexedDB');
 a.equal(full.get('gc_queue_v1'),'unsynced-fixture');a.equal(full.get('unrelated_cache'),'keep-me');
 const journal=[...durable.values()][0];a.equal(journal.items.length,13);a(!JSON.stringify(journal).includes('fixture-token'));
 const leaveId=journal.items.find(i=>i.type==='leave').id;
 q=setup({local:full,quota:true,idb:progressIDB(durable),lookup:true,lookupPendingType:'leave'});
 await q.window.Port79AllBackup.start();
 a.equal(q.requests.filter(r=>r.action==='historyBackupMonth').length,1);
 a.equal(q.requests.find(r=>r.action==='historyBackupMonth').requestId,leaveId);
 a.equal([...durable.values()][0].complete,true);
 // Fallback survives reload in the same tab when both durable storage writes and Web Storage quota fail.
 const broken=new Map();q=setup({local:full,quota:true,idb:progressIDB(broken,true),fail:'leave'});
 await q.window.Port79AllBackup.start();a.equal(q.requests.filter(r=>r.action==='historyBackupMonth').length,13);
 const session=q.store;
 q=setup({session,local:full,quota:true,idb:progressIDB(broken,true),lookup:true,lookupPendingType:'leave'});
 await q.window.Port79AllBackup.start();a.equal(q.requests.filter(r=>r.action==='historyBackupMonth').length,1);
 q=setup({local:full,quota:true,sessionQuota:true,idb:progressIDB(new Map(),true)});
 await q.window.Port79AllBackup.start();a.equal(q.requests.filter(r=>r.action==='historyBackupMonth').length,0,'no unjournaled server writes when storage is entirely unavailable');
 a.match(q.nodes.get('p79BackupDialogStatus').textContent,/本機備份進度儲存空間不足/);
 // Migrate a legacy journal, then resume without replaying confirmed POSTs.
 const legacy=new Map();q=setup({local:legacy,fail:'leave'});await q.window.Port79AllBackup.start();
 const migrated=new Map();q=setup({local:legacy,quota:true,idb:progressIDB(migrated),lookup:true,lookupPendingType:'leave'});
 await q.window.Port79AllBackup.start();a.equal(q.requests.filter(r=>r.action==='historyBackupMonth').length,1);a.equal(legacy.size,0);a.equal([...migrated.values()][0].complete,true);
 // Reproduce the production 0% freeze after local yard changes between sessions.
 const yardKey='p79_yard_private_v1_FIXTURE';
 const setYard=(map,n)=>map.set(yardKey,JSON.stringify({rows:[{date:'2026-12-20',heavyTotal:n}],updatedAt:'fixture-'+n}));
 const changedLocal=new Map();setYard(changedLocal,1);
 const oldBatch=setup({local:changedLocal,fail:'leave'});await oldBatch.window.Port79AllBackup.start();
 const oldJournal=[...changedLocal].find(([k])=>k.startsWith('p79_backup_progress'))[0];
 const savedOld=JSON.parse(changedLocal.get(oldJournal));const oldYard=savedOld.items.find(i=>i.type==='yard').id;
 const oldLeave=savedOld.items.find(i=>i.type==='leave').id;
 setYard(changedLocal,2);
 const changed=setup({local:changedLocal,lookup:true,lookupPendingType:'leave',excel:true});await changed.window.Port79AllBackup.start();
 const posts=changed.requests.filter(r=>r.action==='historyBackupMonth');
 a.deepEqual(posts.map(x=>x.type),['leave','yard'],'only unfinished leave and changed yard receive POST');
 a.equal(posts[0].requestId,oldLeave);a.notEqual(posts[1].requestId,oldYard);a.equal(posts[1].yard.rows[0].heavyTotal,2);
 a(changed.requests.some(r=>r.action==='historyBackupReceipt'&&r.requestId===oldYard));a.equal(changed.excelRuns(),1);a.equal(changed.nodes.get('p79BackupDialogPercent').textContent,'100%');
 a.equal(JSON.parse(changedLocal.get(oldJournal)).yardHistory[0].id,oldYard);
 a.equal(JSON.parse(changedLocal.get(oldJournal)).yardHistory[0].state,'complete');
 // An in-flight prior yard version must not block unrelated categories or be replayed.
 const runningLocal=new Map([[oldJournal,JSON.stringify(savedOld)]]);setYard(runningLocal,3);
 const running=setup({local:runningLocal,lookup:true,lookupPendingType:'leave',yardPriorId:oldYard,receiptState:'running',excel:true});await running.window.Port79AllBackup.start();
 a.deepEqual(running.requests.filter(r=>r.action==='historyBackupMonth').map(x=>x.type),['leave']);a.equal(running.excelRuns(),0);
 a.match(running.nodes.get('p79BackupDialogCategories').children.at(-1).children[1].textContent,/上一版本儲量仍在雲端備份/);
 a.match(running.nodes.get('p79BackupDialogExcelStatus').textContent,/尚未產生/);
 const runningJournal=JSON.parse(runningLocal.get(oldJournal));const nextId=runningJournal.items.find(i=>i.type==='yard').id;
 running.receiptState('complete');await running.window.Port79AllBackup.start();
 a.equal(running.requests.filter(r=>r.action==='historyBackupMonth'&&r.type==='yard').length,1);a.equal(running.requests.find(r=>r.action==='historyBackupMonth'&&r.type==='yard').requestId,nextId);a.equal(running.excelRuns(),1);
 // Previously pending/failed yard IDs are retained as unverified, never reused.
 for(const priorState of ['pending','failed']){const l=new Map([[oldJournal,JSON.stringify(savedOld)]]);setYard(l,4);const t=setup({local:l,lookup:true,yardPriorId:oldYard,receiptState:priorState});await t.window.Port79AllBackup.start();a.equal(t.requests.filter(r=>r.action==='historyBackupMonth').length,1);a.notEqual(t.requests.find(r=>r.action==='historyBackupMonth').requestId,oldYard);a.equal(JSON.parse(l.get(oldJournal)).yardHistory[0].state,priorState);}
 // New original files are appended by identity, even without a yard fingerprint change.
 const originalStore=new Map(),progressStore=new Map([[oldJournal,savedOld]]),l=new Map();setYard(l,1);
 originalStore.set('FIXTURE|new',{id:'FIXTURE|new',actor:'FIXTURE',name:'new.xlsx',hash:'fixture',bytes:new Uint8Array([1,2,3]).buffer});
 originalStore.set('OTHER|private',{id:'OTHER|private',actor:'OTHER',name:'other.xlsx',hash:'fixture',bytes:new Uint8Array([4]).buffer});
 const newOriginal=setup({local:l,idb:progressIDB(progressStore,false,originalStore),lookup:true,lookupPendingType:'leave'});await newOriginal.window.Port79AllBackup.start();
 a.deepEqual(newOriginal.requests.filter(r=>r.action==='historyBackupMonth').map(x=>x.type),['yardFile','leave']);a.equal(newOriginal.requests.find(r=>r.type==='yardFile').original.name,'new.xlsx');a(originalStore.get('FIXTURE|new').receipt);a(!originalStore.get('OTHER|private').receipt);
 console.log('PASS changed-yard resume preserves other request IDs, waits for old running version, appends newly imported files, and resumes Excel');
 const background=setup({ready:true,excel:true});
 const dlg=background.nodes.get('p79HistoryArchiveDialog');dlg.open=true;dlg.close=()=>{dlg.open=false;};
 let releaseBackground;background.hold(new Promise(r=>releaseBackground=r));
 background.nodes.get('p79AllBackupRunButton').onclick();
 a.equal(dlg.open,false,'starting backup immediately closes the blocking dialog');
 a.equal(background.window.Port79AllBackup.isBusy(),true,'dialog close does not cancel authenticated backup');
 a.equal(background.nodes.get('p79AllBackupButton').textContent,'背景備份中（查看進度）');
 releaseBackground();for(let i=0;i<100&&background.window.Port79AllBackup.isBusy();i++)await new Promise(r=>setTimeout(r,5));
 a.equal(background.window.Port79AllBackup.isBusy(),false);a.equal(background.excelRuns(),1);
 a.equal(background.nodes.get('p79AllBackupButton').textContent,'備份資料庫');
 const navCode=homepage.slice(homepage.indexOf('function p79NavigateWhileBackingUp('),homepage.indexOf('function launchSystem('));
 let navClick,opened=0,stopped=false;
 const loc={href:'https://fixture.invalid/',origin:'https://fixture.invalid',pathname:'/',search:''};
 const navWindow={Port79AllBackup:{isBusy:()=>true},open:()=>{opened++;return {};},addEventListener(){}};
 vm.runInNewContext(navCode,{window:navWindow,location:loc,URL,document:{addEventListener:(kind,fn)=>{if(kind==='click')navClick=fn;}},alert:()=>{throw Error('unexpected popup refusal');}});
 const event={button:0,target:{closest:()=>({href:'https://fixture.invalid/schedule/',target:'',hasAttribute:()=>false})},preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){stopped=true;}};
 navClick(event);a.equal(opened,1);a(stopped,'capture stops the sidebar second navigation handler');a.equal(loc.href,'https://fixture.invalid/','backup owner page remains alive while other system opens');
 const idleCode=fs.readFileSync('assets/port79-session-timeout.js','utf8');
 const clocks=idleCode.slice(idleCode.indexOf('function sharedActivityKey()'),idleCode.indexOf('function observeLogin()'));
 const activityStore=new Map();let now=100000;
 function clock(identity){const tabStore=new Map();return vm.runInNewContext(clocks+';({timestamp,setTimestamp})',{fingerprint:()=>identity,ACTIVITY_KEY:'activity',Date:{now:()=>now},sessionStorage:{getItem:k=>tabStore.get(k),setItem:(k,v)=>tabStore.set(k,v)},localStorage:{getItem:k=>activityStore.get(k),setItem:(k,v)=>activityStore.set(k,v)}});}
 const ownerClock=clock('same-login'),otherClock=clock('same-login'),strangerClock=clock('other-login');
 ownerClock.setTimestamp(now);now+=120000;otherClock.setTimestamp(now);a.equal(ownerClock.timestamp(),now,'activity in other system keeps backup tab same-session clock current');a.equal(strangerClock.timestamp(),0,'another identity cannot renew this session');
 now+=301000;a(now-ownerClock.timestamp()>=300000,'all tabs still expire after five minutes with no real activity');
 console.log('PASS all-system client: all categories, old-backend guard, verified-only success, retry only failed with stable IDs, double-click/account guards, safe links and account-scoped yard data');
})().catch(e=>{console.error(e);process.exit(1);});
