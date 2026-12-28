/* Persistent, account-scoped local outbox for existing planned overtime reviews.
 * No credentials on disk. Never replay an uncertain POST. */
(function(g){
 'use strict';
 if(g.P79OvertimeUploadQueue||g.P79HomeOvertimeCountOnly)return;
 const d=g.document,PREFIX='p79_overtime_review_outbox_v1:',DB='p79_overtime_review_outbox_v2',STORE='rows';
 let running=false,modal=null,notice='',scheduled=false,paintSeq=0,liveProgress=null,paintOwner='',paintToken='',recovering=false,dismissedNotice='';
 const tracked=new Map(),dismissed=new Set();
 const labels={queued:'等待上傳',checking:'核對正式資料',writing:'寫入雲端',confirming:'確認儲存結果',done:'正式儲存成功',failed:'尚未寫入／待處理',review:'寫入結果待核對'};
 function identity(){
  try{
   const c=g.p79OvertimeContext,x=c?.uploadIdentity?.(),token=c?.token?.(),url=c?.gasUrl?.();
   if(!x?.owner||!token||!url||!c.canReport?.()||!g.navigator?.locks?.request)return null;
   return {owner:x.owner,scope:x.scope,url,token,prefix:PREFIX+encodeURIComponent(JSON.stringify([x.owner,x.scope,url]))+':'};
  }catch(_){return null;}
 }
 function same(s){const x=identity();return !!x&&x.prefix===s.prefix&&x.token===s.token;}
 // IndexedDB transactions, not request success, are the persistence boundary.
 function openDb(){
  return new Promise((resolve,reject)=>{
   if(!g.indexedDB)return reject(Error('此瀏覽器無法使用本機申報資料庫'));
   let settled=false,req;
   const fail=()=>{if(settled)return;settled=true;g.clearTimeout(timer);reject(Error('本機申報資料庫暫時無法開啟，請保留申報視窗後重試'));};
   const timer=g.setTimeout(fail,8000);
   try{req=g.indexedDB.open(DB,1);
    req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(STORE)){const store=db.createObjectStore(STORE,{keyPath:'key'});store.createIndex('scopeKey','scopeKey',{unique:false});}};
    req.onblocked=req.onerror=fail;
    req.onsuccess=()=>{if(settled){req.result.close();return;}settled=true;g.clearTimeout(timer);resolve(req.result);};
   }catch(_){fail();}
  });
 }
 async function io(mode,request){
  const db=await openDb();
  try{return await new Promise((resolve,reject)=>{
   let tx,req,settled=false;
   const fail=()=>{if(settled)return;settled=true;g.clearTimeout(timer);reject(Error('本機申報資料尚未確認保存，請保留原資料後重試'));};
   const timer=g.setTimeout(()=>{try{tx?.abort();}catch(_){}fail();},10000);
   try{
    tx=db.transaction(STORE,mode);req=request(tx.objectStore(STORE));
    tx.oncomplete=()=>{if(settled)return;settled=true;g.clearTimeout(timer);resolve(req.result);};
    tx.onabort=tx.onerror=fail;
   }catch(_){try{tx?.abort();}catch(_){}fail();}
  });}finally{db.close();}
 }
 const parse=k=>io('readonly',store=>store.get(k));
 async function list(s){
  if(!s)return [];
  const rows=await io('readonly',store=>store.index('scopeKey').getAll(s.prefix));
  return rows.filter(r=>r?.key?.startsWith(s.prefix)).sort((a,b)=>a.createdAt-b.createdAt);
 }
 function put(row){return io('readwrite',store=>store.put({...row,scopeKey:row.key.slice(0,row.key.lastIndexOf(':')+1)}));}
 function remove(key){return io('readwrite',store=>store.delete(key));}
 function legacy(s){
  const rows=[];
  for(let i=0;i<g.localStorage.length;i++){
   const key=g.localStorage.key(i);if(!key?.startsWith(s.prefix))continue;
   const raw=g.localStorage.getItem(key);if(raw===null)continue;
   let row;try{row=JSON.parse(raw);}catch(_){throw Error('舊版待申報資料無法解析，已保留原資料，未送出');}
   if(!row||row.key!==key||!Object.hasOwn(labels,row.state)||
      (row.state!=='done'&&(!row.draft?.id||key!==s.prefix+encodeURIComponent(String(row.draft.id))||row.draft.gasUrl!==s.url)))
    throw Error('舊版待申報資料無法核對身分或原申報編號，已保留原資料，未送出');
   rows.push({key,raw,row});
  }
  return rows;
 }
 // Use both existing v1 locks so older tabs cannot write/replay while a
 // legacy row is copied. Never remove an unverified original or resolve a
 // conflicting copy by timestamp. A conflict stops this scope for review.
 async function migrateLocked(s){
  await g.navigator.locks.request(s.prefix+'enqueue',async()=>{
   if(!same(s))throw Error('登入已變更，未移轉');
   for(const {key,raw,row} of legacy(s)){
    if(!same(s))throw Error('登入已變更，已保留原資料');
    const prior=await parse(key);
    if(prior){const {scopeKey,...original}=prior;if(JSON.stringify(original)!==JSON.stringify(row))throw Error('本機有兩份不同的原申報待同步資料，已保留兩份，請核對原申報（勿重複送出）');}
    else await put(row);
    if(!same(s)||g.localStorage.getItem(key)!==raw)throw Error('移轉期間申報資料已變更，已保留原資料，未送出');
    // Only remove this exact duplicate after transaction commit. If removal
    // fails, block rather than leaving an old tab able to replay the row.
    g.localStorage.removeItem(key);
    if(g.localStorage.getItem(key)!==null)throw Error('舊版申報副本尚未安全移轉，請保留原資料');
   }
  });
 }
 async function update(row,state,detail=''){
  row={...row,state,detail:String(detail).slice(0,240),updatedAt:Date.now(),posted:row.posted===true||state==='writing'||state==='confirming'};
  await put(row);const s=identity();if(s&&row.key.startsWith(s.prefix))remember(s,row);void paint();return row;
 }
 async function cleanup(s){
  await g.navigator.locks.request(s.prefix+'enqueue',async()=>{
   if(!same(s))return;
   const done=(await list(s)).filter(r=>r.state==='done');
   for(const row of done.slice(0,Math.max(0,done.length-12)))await remove(row.key);
  });
 }
 // Reuse exactly the batch filing progress dialog. The view is a snapshot
 // of this session's pending IDs, not the retained historical done receipts.
 function resetView(s){
  const owner=s?.prefix||'',token=s?.token||'';
  if(owner===paintOwner&&token===paintToken)return;
  if(paintOwner)notice='';
  const previous=modal;modal=null;tracked.clear();dismissed.clear();dismissedNotice='';
  paintOwner=owner;paintToken=token;
  if(previous?.dialog?.open)previous.dialog.close();
 }
 function remember(s,row){
  if(!same(s))return;
  resetView(s);
  if(!dismissed.has(row.key))tracked.set(row.key,row);
 }
 function openAgain(s,keys){
  if(!same(s))return;
  resetView(s);
  for(const key of keys)dismissed.delete(key);
 }
 async function paint(){
  if(!d.body)return;
  const ticket=++paintSeq,s=identity();
  resetView(s);
  if(!s||recovering)return;
  let rows=[];
  try{rows=await list(s);}catch(_){
   if(ticket!==paintSeq||!same(s))return;
   if(tracked.size)notice='本機申報資料庫暫時無法讀取；保留原資料，未重新送出';
  }
  if(ticket!==paintSeq||!same(s)||recovering)return;
  for(const row of rows)if(!dismissed.has(row.key)&&(row.state!=='done'||tracked.has(row.key)))tracked.set(row.key,row);
  if(liveProgress&&tracked.has(liveProgress.key)){
   const row=tracked.get(liveProgress.key);
   if(row.state==='checking')tracked.set(row.key,{...row,detail:liveProgress.detail});
  }
  // If another (batch/monthly) progress window is open, wait for it to close.
  // Never create a second element with the same dialog ID.
  if(!modal){
   let legacyPending=false;
   if(notice)try{for(let i=0;i<g.localStorage.length;i++)if(g.localStorage.key(i)?.startsWith(s.prefix)){legacyPending=true;break;}}catch(_){}
   if((!tracked.size&&(!legacyPending||dismissedNotice===notice))||d.getElementById('p79MonthlyRestPreplanProgress'))return;
   const show=g.P79MonthlyRest?.showPreplanProgress;
   if(typeof show!=='function')return;
   const keys=[...tracked.keys()];
   let ui;try{ui=show(d.body,keys.length,'report');}catch(_){return;}
   const dialog=d.getElementById('p79MonthlyRestPreplanProgress');
   if(!dialog)return;
   const view={ui,dialog,keys,finished:false,confirmed:0};
   modal=view;
   dialog.addEventListener('close',()=>{
    if(modal!==view)return;
    modal=null;
    for(const key of keys){dismissed.add(key);tracked.delete(key);}
    if(!keys.length)dismissedNotice=notice;
    void paint();
   },{once:true});
  }
  const {ui,keys}=modal,items=keys.map(key=>tracked.get(key)).filter(Boolean);
  const done=items.filter(r=>r.state==='done').length;
  if(modal.finished){
   // An offline/paused dialog may remain open while automatic sync resumes.
   // Only advance its terminal result when every original ID is confirmed.
   if(done===keys.length&&done>modal.confirmed){modal.confirmed=done;ui.finish(done,'');}
   return;
  }
  const problems=items.filter(r=>['failed','review'].includes(r.state));
  const active=items.find(r=>['checking','writing','confirming'].includes(r.state));
  const waiting=items.some(r=>r.state==='queued');
  const label=r=>r.empId+'｜'+r.date+'｜'+(labels[r.state]||r.state)+(r.detail?'：'+r.detail:'');
  const offline=g.navigator.onLine===false;
  const issues=problems.map(label).concat(notice?[notice]:[],offline&&waiting?['目前離線，已保存本機，連線後接續核對。']:[]).join('\n');
  const status=active?label(active):waiting?(offline?'目前離線，已保存於本機，連線後接續核對':'已保存電腦，等待雲端核對'):'已完成本次核對';
  ui.update(status,done,done+problems.length,issues,active?1:0);
  if(!active&&(!waiting||offline||notice)||notice&&!running){
   const view=modal;view.finished=true;view.confirmed=done;
   const notes=done===keys.length&&!notice?'':'尚未收到雲端確認的申報仍保存在本機；已送出但結果不明者僅可讀回核對，勿重複送出。';
   const retryKeys=items.filter(r=>r.state!=='done').map(r=>r.key);
   ui.finish(done,issues,notes,retryKeys.length?()=>void resume(s,view,retryKeys):null);
  }
 }
 // The existing batch dialog continue button is the sole recovery entry.
 // A previously posted/uncertain row is checked read-only, never re-enqueued.
 async function resume(s,view,keys){
  if(!same(s))return;
  if(modal===view)modal=null;
  openAgain(s,keys);recovering=true;
  try{
   await g.navigator.locks.request(s.prefix+'worker',{ifAvailable:true},async lock=>{
    if(!lock||!same(s)){notice='目前正在處理另一筆申報，請稍後核對。';return;}
    await migrateLocked(s);
    for(const key of keys){
     if(!same(s))return;
     const row=await parse(key);
     if(!row)continue;
     remember(s,row);if(row.state==='done')continue;
     if(row.state==='review')await checkRow(s,row);
     else if(row.state==='failed'&&!row.posted)await update(row,'queued','重新排入核對');
    }
    notice='';
   });
  }catch(e){notice=String(e?.message||e);}
  finally{recovering=false;openAgain(s,keys);void paint();wake();}
 }
 async function checkRow(s,row){
  try{const result=await g.P79Overtime.checkQueuedReview(JSON.parse(JSON.stringify(row.draft)),()=>same(s));if(same(s))await finish(row,result,s);}
  catch(e){const current=await parse(row.key)||row;if(current.state!=='done')await update(current,'review',String(e?.message||e));}
 }
 function announce(row,result,s){
  if(!same(s))return;
  try{g.dispatchEvent(new CustomEvent('p79-overtime-report-saved',{detail:{draft:row.draft,result}}));}catch(_){}
 }
 async function finish(row,result,s){
  const next={key:row.key,empId:row.empId,date:row.date,createdAt:row.createdAt,updatedAt:Date.now(),state:'done',posted:true,detail:'雲端已確認原申報編號'};
  await put(next);remember(s,next);announce(row,result,s);await cleanup(s);void paint();
 }
 function wake(){if(scheduled)return;scheduled=true;g.setTimeout(()=>{scheduled=false;void drain();},50);}
 async function enqueue(draft){
  const s=identity();if(!s)throw Error('本機上傳佇列尚未取得登入權限，請保留申報視窗');
  if(g.P79Overtime?.outboxWriteAheadV2!==true||g.p79OvertimeContext?.outboxWriteAheadV2!==true)throw Error('加班申報程式版本尚未一致，請保留申報內容，勿重複送出');
  const safe=JSON.parse(JSON.stringify(draft));
  if(!safe.id||safe.plannedReview!==true||safe.preventReplace!==true||safe.leaveHandoffId||safe.forEmpId||safe.gasUrl!==s.url||safe.date!==safe.overtimeDate||safe.date!==safe.coverDate)throw Error('此申報不支援本機背景上傳');
  const key=s.prefix+encodeURIComponent(String(safe.id));
  // Normal staging does not wait for network work in another tab. The
  // one-time migration must, however, share the old worker/enqueue locks.
  if(legacy(s).length)await g.navigator.locks.request(s.prefix+'worker',{ifAvailable:true},async lock=>{
   if(!lock)throw Error('舊版申報正在處理中，請保留視窗稍後重試');
   await migrateLocked(s);
  });
  await g.navigator.locks.request(s.prefix+'enqueue',async()=>{
   if(!same(s))throw Error('登入已變更，未保存');
   if(legacy(s).length)throw Error('舊版待申報尚未完成移轉，請保留視窗稍後重試');
   const prior=await parse(key);
   if(prior&&prior.state!=='done'){openAgain(s,[key]);remember(s,prior);void paint();throw Error('此筆已在背景上傳清單，請查看申報進度視窗，避免重複送出');}
   if((await list(s)).filter(r=>r.state!=='done').length>=50)throw Error('待處理清單已滿，請先核對現有申報');
   // Only after committed IndexedDB persistence may the form close.
   const row={key,empId:String(safe.empId),date:safe.date,createdAt:Date.now(),state:'queued',posted:false,detail:'已保存電腦，等待雲端',draft:safe};
   await put(row);openAgain(s,[key]);remember(s,row);
  });
  notice='';void paint();wake();return true;
 }
 async function drain(){
  const s=identity();if(!s||running||recovering||!g.P79Overtime?.runQueuedReview||g.P79Overtime.outboxWriteAheadV2!==true||g.p79OvertimeContext?.outboxWriteAheadV2!==true)return;
  running=true;
  try{await g.navigator.locks.request(s.prefix+'worker',{ifAvailable:true},async lock=>{
   if(!lock||!same(s))return;
   await migrateLocked(s);
   if(g.navigator.onLine===false)return;
   notice='';
   for(let row of await list(s)){
    if(!same(s)||g.navigator.onLine===false)break;
    if(['checking','writing','confirming'].includes(row.state)){
     // If another tab was holding the worker lock, we could not acquire it.
     // Therefore a persisted active state here is an interrupted task.
     row=await update(row,row.posted||row.state==='writing'||row.state==='confirming'?'review':'queued',row.posted||row.state==='writing'||row.state==='confirming'?'上次上傳中斷，僅允許讀回核對':'上次核對中斷，尚未寫入');
    }
    if(row.state!=='queued')continue;
   if(row.posted){await update(row,'review','先前寫入結果待核對，禁止重新送出');continue;}
    try{
     row=await update(row,'checking','核對加班換算及出勤');
     const draft=JSON.parse(JSON.stringify(row.draft));
     const result=await g.P79Overtime.runQueuedReview(draft,(phase,detail)=>{
      if(!same(s))throw Error('登入已變更');
      if(phase==='checking'){liveProgress={key:row.key,detail:String(detail).slice(0,240)};void paint();return;}
      // This Promise is awaited by the shared writer before any POST.
      liveProgress=null;return update(row,phase,detail).then(next=>{row=next;});
     },()=>same(s));
     if(!same(s))throw Error('登入已變更，結果待核對');
     await finish(row,result,s);
    }catch(e){
     const current=await parse(row.key)||row;
     if(current.state!=='done')await update(current,current.posted?'review':'failed',String(e?.message||e));
    }
   }
  });}catch(e){notice=String(e?.message||e);paint();}
  finally{running=false;liveProgress=null;void paint();}
 }
 async function action(key,kind){
  const s=identity();if(!s)return;
  try{await g.navigator.locks.request(s.prefix+'worker',{ifAvailable:true},async lock=>{
   if(!lock||!same(s)){notice='目前正在處理另一筆申報，可繼續操作，完成後再核對此筆。';paint();return;}
   await migrateLocked(s);
   const row=key&&await parse(key);
   if(!same(s))return;
   if(kind==='clear'){await g.navigator.locks.request(s.prefix+'enqueue',async()=>{for(const r of await list(s))if(same(s)&&r.state==='done')await remove(r.key);});void paint();return;}
   if(!row||!key.startsWith(s.prefix))return;
   if(kind==='cancel'&&['queued','failed'].includes(row.state)&&!row.posted&&g.confirm('取消此筆本機待上傳？原正式申報不會更動。')&&same(s))await remove(key);
   if(kind==='retry'&&row.state==='failed'&&!row.posted)await update(row,'queued','重新排入核對');
   if(kind==='check'&&row.state==='review'){
    await checkRow(s,row);
   }
   notice='';paint();
  });}catch(e){notice=String(e?.message||e);paint();}
  wake();
 }
 function boot(){void paint();wake();g.addEventListener('online',wake);g.addEventListener('storage',e=>{if(!e.key||e.key.startsWith(PREFIX)){void paint();wake();}});g.setInterval(()=>{void paint();if(!running&&identity())wake();},4000);}
 g.P79OvertimeUploadQueue={available:()=>!!identity(),enqueue};
 if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})(window);