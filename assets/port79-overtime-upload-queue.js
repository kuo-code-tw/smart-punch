/* Persistent, account-scoped local outbox for existing planned overtime reviews.
 * No credentials on disk. Never replay an uncertain POST. */
(function(g){
 'use strict';
 if(g.P79OvertimeUploadQueue||g.P79HomeOvertimeCountOnly)return;
 const d=g.document,PREFIX='p79_overtime_review_outbox_v1:',DB='p79_overtime_review_outbox_v2',STORE='rows';
 let running=false,panel=null,notice='',scheduled=false,paintSeq=0,liveProgress=null,paintOwner='';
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
  await put(row);void paint();return row;
 }
 async function cleanup(s){
  await g.navigator.locks.request(s.prefix+'enqueue',async()=>{
   if(!same(s))return;
   const done=(await list(s)).filter(r=>r.state==='done');
   for(const row of done.slice(0,Math.max(0,done.length-12)))await remove(row.key);
  });
 }
 function add(tag,text,parent){const el=d.createElement(tag);if(text)el.textContent=text;if(parent)parent.appendChild(el);return el;}
 function button(text,fn,parent){const b=add('button',text,parent);b.type='button';b.style.cssText='border:1px solid #a8c4de;background:white;color:#17466f;border-radius:6px;padding:4px 8px;font-size:12px;cursor:pointer';b.onclick=fn;return b;}
 function ensurePanel(){
  if(panel)return panel;
  panel=add('aside','',d.body);panel.id='p79OvertimeUploadPanel';
  panel.style.cssText='position:fixed;right:16px;bottom:108px;width:min(350px,calc(100vw - 32px));max-height:55vh;overflow:auto;z-index:12990;padding:12px;border:1px solid #9bbbd8;border-radius:13px;box-shadow:0 5px 24px #143a5a29;background:#f5faff;color:#15334e;font:13px/1.5 system-ui,"Microsoft JhengHei",sans-serif';
  panel.setAttribute('aria-label','加班背景上傳');return panel;
 }
 async function paint(){
  if(!d.body)return;
  const ticket=++paintSeq;
  let s=identity(),rows=[];
  const owner=s?.prefix||'';if(owner!==paintOwner){if(paintOwner)notice='';paintOwner=owner;if(panel)panel.hidden=true;}
  try{rows=s?await list(s):[];}catch(_){if(s)notice='本機申報資料庫暫時無法讀取；保留原資料，未重新送出';}
  if(ticket!==paintSeq||s&&!same(s))return;
  if(!s||(!rows.length&&!notice)){if(panel)panel.hidden=true;return;}
  if(liveProgress)rows=rows.map(r=>r.key===liveProgress.key&&r.state==='checking'?{...r,detail:liveProgress.detail}:r);
  const p=ensurePanel(),done=rows.filter(r=>r.state==='done').length,failed=rows.filter(r=>['failed','review'].includes(r.state)).length,active=rows.find(r=>['checking','writing','confirming'].includes(r.state));
  p.hidden=false;p.replaceChildren();
  const heading=add('strong','加班背景上傳｜'+(active?'處理中':failed?'有待核對項目':done===rows.length?'已完成':'等待上傳'),p);
  heading.style.fontSize='14px';
  add('div','正式完成 '+done+'/'+rows.length+' 筆'+(failed?'｜待處理 '+failed+' 筆':''),p);
  const bar=add('progress','',p);bar.max=rows.length;bar.value=done;bar.style.cssText='width:100%;height:8px;accent-color:#1984dc';
  for(const row of [...rows.filter(r=>r.state!=='done'),...rows.filter(r=>r.state==='done').slice(-3)]){
   const line=add('div','',p);line.style.cssText='border-top:1px solid #d6e5f3;padding:6px 0;display:flex;gap:6px;align-items:flex-start';
   const copy=add('div','',line);copy.style.flex='1';
   add('div',row.empId+'｜'+row.date+'｜'+(labels[row.state]||row.state),copy);
   if(row.detail)add('small',row.detail,copy).style.color=row.state==='failed'||row.state==='review'?'#9c3b22':'#375d7a';
   if(row.state==='failed')button('重試核對',()=>void action(row.key,'retry'),line);
   if(row.state==='review')button('讀回核對',()=>void action(row.key,'check'),line);
   if(['queued','failed'].includes(row.state))button('取消',()=>void action(row.key,'cancel'),line);
  }
  if(active){
   const stages={checking:1,writing:2,confirming:3};
   add('small','本筆步驟 '+stages[active.state]+'/4｜'+active.detail,p);
   const stepBar=add('progress','',p);stepBar.max=4;stepBar.value=stages[active.state];stepBar.style.cssText='width:100%;height:6px;accent-color:#1984dc';
  }
  if(notice)add('small',notice,p).style.color='#9c3b22';
  add('small','已保存於本機；未收到雲端確認不算正式申報。離開本頁後，下次進入加班管理將接續核對。',p);
  if(rows.length&&done===rows.length)button('關閉完成通知',()=>void action('','clear'),p);
 }
 function announce(row,result,s){
  if(!same(s))return;
  try{g.dispatchEvent(new CustomEvent('p79-overtime-report-saved',{detail:{draft:row.draft,result}}));}catch(_){}
 }
 async function finish(row,result,s){
  const next={key:row.key,empId:row.empId,date:row.date,createdAt:row.createdAt,updatedAt:Date.now(),state:'done',posted:true,detail:'雲端已確認原申報編號'};
  await put(next);announce(row,result,s);await cleanup(s);void paint();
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
   if(prior&&prior.state!=='done')throw Error('此筆已在背景上傳清單，請查看右下角進度，避免重複送出');
   if((await list(s)).filter(r=>r.state!=='done').length>=50)throw Error('待處理清單已滿，請先核對現有申報');
   // Only after committed IndexedDB persistence may the form close.
   await put({key,empId:String(safe.empId),date:safe.date,createdAt:Date.now(),state:'queued',posted:false,detail:'已保存電腦，等待雲端',draft:safe});
  });
  notice='';void paint();wake();return true;
 }
 async function drain(){
  const s=identity();if(!s||running||!g.P79Overtime?.runQueuedReview||g.P79Overtime.outboxWriteAheadV2!==true||g.p79OvertimeContext?.outboxWriteAheadV2!==true)return;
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
    try{const result=await g.P79Overtime.checkQueuedReview(JSON.parse(JSON.stringify(row.draft)),()=>same(s));if(same(s))await finish(row,result,s);}
    catch(e){const current=await parse(row.key)||row;if(current.state!=='done')await update(current,'review',String(e?.message||e));}
   }
   notice='';paint();
  });}catch(e){notice=String(e?.message||e);paint();}
  wake();
 }
 function boot(){void paint();wake();g.addEventListener('online',wake);g.addEventListener('storage',e=>{if(!e.key||e.key.startsWith(PREFIX)){void paint();wake();}});g.setInterval(()=>{void paint();if(!running&&identity())wake();},4000);}
 g.P79OvertimeUploadQueue={available:()=>!!identity(),enqueue};
 if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})(window);