(function(){
'use strict';

// The homepage statistics iframe is a reader, not an attendance queue owner.
// Its fetch guard rejects writes; starting a worker here would count those
// refusals against real pending drafts shared with the attendance page.
if(window.P79HomeOvertimeCountOnly)return;

/*
  PORT79 Attendance V5 Clean Core
  核心原則：
  1. 畫面立即改（optimistic）
  2. 所有雲端寫入只走一條序列佇列
  3. Delta 只做增量，不做整月覆蓋
  4. 待同步本機修改永遠優先於雲端舊快照
  5. 狀態明確：待同步→同步中→已同步/失敗
*/

const OUTBOX_KEY='port79_attendance_v5_outbox';
const STATE_KEY='port79_attendance_v5_state';
const ACTIVE_MS=30000;
const IDLE_MS=60000;
const MAX_BACKOFF=15000;
// Keep the legacy queue writer before the V5 bridge replaces the public name.
if(!window.p79LegacyFlushCloudOutbox&&typeof window.flushCloudOutbox==='function'){
  window.p79LegacyFlushCloudOutbox=window.flushCloudOutbox;
}
// 刪除失敗不應每 15 秒重新佔用 GAS；保留資料並採漸進退避（5分鐘至1小時）。
function p79ExplicitPrewriteBusy(error){
  const data=error?.serverData;
  return error?.retryable!==false&&data?.ok===false&&data.retryable===true&&data.rejectedBeforeWrite===true&&
    /^雲端目前正在處理其他資料，請稍後自動重試$/.test(String(data.error||''));
}
function p79AttendanceRetryDelay(payload, attempts, error=null) {
  if((p79ExplicitPrewriteBusy(error)||error?.attendancePreflightBusy===true)&&['updateRecord','editRecord','deleteRecord'].includes(String(payload?.action||''))){
    return Math.max(Number(error?.serverData?.retryAfterMs)||0,Math.min(60000,15000*Math.pow(2,Math.min(Math.max(0,attempts-1),2))));
  }
  if(String(payload?.action||'')==='deleteRecord'){
    return Math.min(3600000, Math.max(300000, 300000*Math.pow(2,Math.min(Math.max(0,attempts-1),4))));
  }
  if (['updateRecord','editRecord'].includes(String(payload?.action||''))) {
    if(p79TransientAttendanceError(error))return Math.min(60000,Math.max(Number(error?.serverData?.retryAfterMs)||0,15000*Math.pow(2,Math.min(Math.max(0,attempts-1),2))));
    return Math.min(3600000,300000*Math.pow(2,Math.min(Math.max(0,attempts-1),4)));
  }
  if(['addRecord','queueEmployeePunch','persistEmployeePunch'].includes(String(payload?.action||''))) {
    // 新打卡重試採 8→16→30 秒，避免過去最多 120 秒的等待；每次仍只走一條寫入佇列。
    return Math.min(30000,8000*Math.pow(2,Math.min(Math.max(0,attempts-1),2)));
  }
  return Math.min(120000,15000*Math.pow(2,Math.min(Math.max(0,attempts-1),3)));
}

const ATTENDANCE_WRITE_ACTIONS = new Set([
  'addRecord','updateRecord','editRecord','deleteRecord',
  'queueEmployeePunch','persistEmployeePunch',
  'syncRecords','repairAttendanceRecords'
]);
function isV5AttendanceWrite(payload){
  return ATTENDANCE_WRITE_ACTIONS.has(String(payload?.action||''));
}


let writing=false;
let deltaBusy=false;
let deltaTimer=null;
let deltaResetRepairBusy=false;
let lastDeltaResetRepairAt=0;
let lastCloudStatusUiSignature='';
// V5.11：每次頁面生命週期從 0 開始追最新 Delta，避免舊 sessionStorage 游標高於雲端最新序號後永遠收不到事件。
let lastSeq=0;
try{sessionStorage.setItem('port79_attendance_v5_delta_seq','0')}catch(e){}
let lastDoneAt=0;
let currentOpText='準備同步';
let activeSyncRecordId='';
let syncBatchTotal=0;
let syncBatchDone=0;
let syncBatchStartedAt=0;
let lastStatusUiSignature='';
const rejectedPunchById=new Map();
const p79LocalFirstEditCallbacks=new Map();

function token(){
  return String(
    sessionStorage.getItem('port79_user_token') ||
    sessionStorage.getItem('port79_admin_token') ||
    sessionStorage.getItem('port79_gc_superadmin_token') ||
    ''
  ).trim();
}
function gasUrl(){
  try{return typeof getActiveGasUrl==='function'?getActiveGasUrl():String(sysConfig?.gasUrl||'')}catch(e){return ''}
}
const EMERGENCY_OUTBOX_KEY=OUTBOX_KEY+'_emergency';
let queueOverlay=null,queueStorage='local';
let withdrawalArchiveRaw=null,withdrawalArchiveByKey=new Map();
function p79ExcludeWithdrawnQueueItems(q){
  // The verified archive is also a durable cancellation marker. A stale
  // tab/session fallback or delayed worker must not resurrect that exact intent.
  // A genuinely newer edit (including explicit restore) has a newer generation.
  try{
    const raw=localStorage.getItem(WITHDRAWN_DRAFTS_KEY)||'[]';
    if(raw!==withdrawalArchiveRaw){
      const archive=JSON.parse(raw);
      if(!Array.isArray(archive))return q;
      const index=new Map();
      for(const saved of archive){
        if(!['withdrawn','cloud-confirmed','restored'].includes(saved?.state)||!saved.item?.key||!saved.item?.payload)continue;
        const at=Number(saved.withdrawnAt);
        // Older releases restored with the original createdAt. Preserve such
        // explicitly restored drafts rather than treating them as withdrawn.
        if(!(at>0)||(saved.state==='restored'&&!(Number(saved.restoredGeneration)>at)))continue;
        const key=saved.item.key+'|'+JSON.stringify(saved.item.payload);
        index.set(key,Math.max(at,index.get(key)||0));
      }
      withdrawalArchiveByKey=index;withdrawalArchiveRaw=raw;
    }
    return q.filter(item=>{
      const cutoff=withdrawalArchiveByKey.get(item?.key+'|'+JSON.stringify(item?.payload));
      return cutoff===undefined||Number(item.createdAt||0)>cutoff;
    });
  }catch(_){return q;} // Never delete unknown data if the archive is unreadable.
}
function readQueue(){
  if(queueOverlay)return p79ExcludeWithdrawnQueueItems(queueOverlay.slice());
  try{const raw=sessionStorage.getItem(EMERGENCY_OUTBOX_KEY);if(raw){const a=JSON.parse(raw);if(Array.isArray(a)){queueStorage='session';return p79ExcludeWithdrawnQueueItems(a);}}}catch(e){}
  try{const a=JSON.parse(localStorage.getItem(OUTBOX_KEY)||'[]');return Array.isArray(a)?p79ExcludeWithdrawnQueueItems(a):[]}catch(e){return []}
}
function saveQueue(q){
  q=p79ExcludeWithdrawnQueueItems(q);
  // Never truncate or silently discard unconfirmed punches when storage is full.
  queueOverlay=q.slice();
  const raw=JSON.stringify(q);
  try{
    localStorage.setItem(OUTBOX_KEY,raw);queueStorage='local';queueOverlay=null;
    try{sessionStorage.removeItem(EMERGENCY_OUTBOX_KEY)}catch(e){}
  }catch(error){
    try{sessionStorage.setItem(EMERGENCY_OUTBOX_KEY,raw);queueStorage='session';queueOverlay=null;}
    catch(backupError){queueStorage='memory';console.error('考勤待傳資料只能暫留目前頁面，請勿關閉，正在持續重試雲端',backupError);}
  }
  updateUi();
  // Same-tab storage events do not fire; notify the open inspector immediately.
  try{window.dispatchEvent?.(new Event('p79-attendance-outbox-updated'));}catch(_){ }
  return queueStorage!=='memory';
}
function opKey(payload){
  const a=String(payload?.action||'');
  const id=String(payload?.record?.id ?? payload?.id ?? '');
  if(id&&['updateRecord','editRecord'].includes(a)){
    const r=payload.record||{},person=String(r.attNo||r.empId||r.name||'').trim().toUpperCase();
    const m=String(payload.originalTimeStr||r.timeStr||'').match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if(person&&m){
      const day=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
      return `updateRecord:${id}:${encodeURIComponent(person)}:${day}:${encodeURIComponent(String(r.status||''))}`;
    }
  }
  return `${a}:${id||JSON.stringify(payload||{})}`;
}
function desc(payload){
  try{
    if(typeof getCloudPayloadDescription==='function')return getCloudPayloadDescription(payload)
  }catch(e){}
  const a=String(payload?.action||'');
  const n=String(payload?.record?.name||'');
  if(a==='updateRecord'||a==='editRecord')return `修改考勤 ${n}`;
  if(a==='addRecord')return `新增考勤 ${n}`;
  if(a==='deleteRecord')return `刪除考勤`;
  return a||'考勤資料';
}
function enqueue(payload){
  const q=readQueue();
  const key=opKey(payload);
  const item={
    key,payload,
    createdAt:Date.now(),
    attempts:0,
    nextRetryAt:0,
    state:'pending'
  };
  const isEdit=p=>['updateRecord','editRecord'].includes(String(p?.action||''));
  const sameEdit=x=>isEdit(x?.payload)&&isEdit(payload)&&opKey(x.payload)===key;
  const matches=x=>x.key===key||sameEdit(x);
  const previous=q.find(x=>matches(x)&&samePayload(x.payload,payload));
  const next=q.filter(x=>!matches(x));
  next.push(previous||item);
  saveQueue(next);
  return next.length;
}
// Persist all punches belonging to one displayed shift as one durable local intent.
// Network operations still run through the existing sequential V5 outbox, which
// preserves unconfirmed entries for retry rather than silently omitting a side.
function enqueueDeleteGroup(ids){
  const wanted=Array.isArray(ids)
    ? [...new Set(ids.map(id=>String(id??'').trim()).filter(Boolean))]
    : [];
  if(!wanted.length)return {ok:false,error:'沒有可刪除的考勤 ID'};
  const prior=readQueue();
  const next=prior.slice();
  for(const id of wanted){
    const payload={action:'deleteRecord',id};
    const key=opKey(payload);
    if(!next.some(item=>item?.key===key&&samePayload(item.payload,payload))){
      next.push({key,payload,createdAt:Date.now(),attempts:0,nextRetryAt:0,state:'pending'});
    }
  }
  // For destructive paired operations, an in-memory-only queue is not durable.
  // Refuse to send ANY request unless the entire group is saved together.
  if(!saveQueue(next)||queueStorage==='memory'){
    saveQueue(prior);
    return {ok:false,error:'上下班刪除佇列無法持久保存'};
  }
  const verified=readQueue();
  if(!wanted.every(id=>verified.some(item=>
    item?.key===opKey({action:'deleteRecord',id})&&
    String(item?.payload?.action||'')==='deleteRecord'&&
    String(item?.payload?.id??'')===id))){
    saveQueue(prior);
    return {ok:false,error:'上下班刪除佇列核對未通過'};
  }
  updateUi();
  return {ok:true,count:wanted.length,ids:wanted};
}

function samePayload(a,b){return JSON.stringify(a)===JSON.stringify(b)}
function p79ClearMatchingLegacyEdit(payload){
 if(!['updateRecord','editRecord'].includes(String(payload?.action||'')))return;
 try{
  const raw=localStorage.getItem('sp_cloud_outbox_v1');if(!raw)return;
  const q=JSON.parse(raw);if(!Array.isArray(q))return;
  const keep=q.filter(item=>{
   const old=item?.payload;if(!['updateRecord','editRecord'].includes(String(old?.action||'')))return true;
   if(!cloudRecordConfirmsItem({payload:old},payload.record))return true;
   return false;
  });
  if(keep.length!==q.length)localStorage.setItem('sp_cloud_outbox_v1',JSON.stringify(keep));
 }catch(e){console.warn('舊版考勤待傳核對未完成，原內容保留',e);}
}
function p79NotifyAttendanceWrite(payload){
 p79ClearMatchingLegacyEdit(payload);
 try{localStorage.setItem('port79_attendance_sync_notice_v1',JSON.stringify({id:payloadRecordId(payload),action:payload.action,at:Date.now()}));}catch(e){}
}
window.addEventListener('storage',event=>{
 if(event.key===OUTBOX_KEY||event.key===WITHDRAWN_DRAFTS_KEY){updateUi();try{window.dispatchEvent?.(new Event('p79-attendance-outbox-updated'));}catch(_){}return;}
 if(event.key==='port79_attendance_sync_notice_v1')scheduleDelta(100);
});
function remove(key,payload){
  const q=readQueue(),next=q.filter(x=>x.key!==key||(payload&&!samePayload(x.payload,payload)));
  if(next.length===q.length)return false;
  saveQueue(next);if(payload)p79NotifyAttendanceWrite(payload);return true;
}
function pendingForId(id){
  const s=String(id??'');
  return readQueue().some(x=>String(x?.payload?.record?.id ?? x?.payload?.id ?? '')===s);
}

function payloadRecordId(payload){
  return String(payload?.record?.id ?? payload?.id ?? '');
}

function queueInfoForId(id){
  const wanted=String(id??'');
  if(!wanted)return null;

  const q=readQueue();
  const idx=q.findIndex(x=>payloadRecordId(x?.payload)===wanted);
  if(idx>=0){
    const item=q[idx];
    return {
      index:idx+1,
      total:q.length,
      state:item.paused?'paused':String(item?.state||'pending'),
      paused:!!item.paused,
      description:desc(item?.payload),
      lastError:String(item?.lastError||'')
    };
  }

  if(writing && activeSyncRecordId===wanted){
    const total=Math.max(1,syncBatchTotal||1);
    const index=Math.min(total,Math.max(1,syncBatchDone+1));
    return {
      index,
      total,
      state:'syncing',
      description:currentOpText,
      lastError:''
    };
  }
  return null;
}

function normalizeCompareValue(value){
  const text=String(value==null?'':value).replace('T',' ').trim();
  const m=text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if(!m)return text;
  return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')+' '+m[4].padStart(2,'0')+':'+m[5].padStart(2,'0')+':'+String(m[6]||'0').padStart(2,'0');
}

function cloudRecordConfirmsItem(item, cloudRecord){
  const payload=item?.payload||{};
  const action=String(payload.action||'');
  if(action==='deleteRecord')return false;

  const local=payload.record||{};
  const localId=payloadRecordId(payload);
  const cloudId=String(cloudRecord?.id??'');
  if(!localId||localId!==cloudId)return false;

  // New punches must match the saved identity, time and IN/OUT status as well as ID.
  if(action==='addRecord'||action==='persistEmployeePunch'||action==='queueEmployeePunch'){
    for(const field of ['empId','attNo','timeStr','status']){
      if(local[field]!=null&&String(local[field]).trim()!==''&&normalizeCompareValue(local[field])!==normalizeCompareValue(cloudRecord?.[field]))return false;
    }
    return true;
  }

  // Confirm the actual employee/time/direction/content, not the edit timestamp.
  // Multiple retries of an already-saved intent do not require another write.
  if(action==='updateRecord'||action==='editRecord')return p79AttendanceEditAlreadySaved(payload,cloudRecord);

  return false;
}

function confirmCloudRecord(cloudRecord){
  try{if(typeof p79ConfirmWithdrawnAttendanceDrafts==='function')p79ConfirmWithdrawnAttendanceDrafts(cloudRecord)}catch(e){console.warn('撤回草稿核對狀態未保存，備份保留',e)}
  p79ClearMatchingLegacyEdit({action:'updateRecord',record:cloudRecord});
  const id=String(cloudRecord?.id??'');
  if(!id)return false;

  const q=readQueue();
  let removed=0;
  const keep=[];
  q.forEach(item=>{
    if(payloadRecordId(item?.payload)!==id){
      keep.push(item);
      return;
    }
    if(cloudRecordConfirmsItem(item,cloudRecord)){
      removed++;
    }else{
      keep.push(item);
    }
  });

  if(!removed)return false;

  saveQueue(keep);
  try{markRecentAttendanceMutationCloudConfirmed?.(id)}catch(e){}
  lastDoneAt=Date.now();
  currentOpText='同步完成';
  updateUi();
  return true;
}

function p79ArchiveObsoleteAttendanceEdits(items,reason){
 if(!items.length)return 0;
 const q=readQueue();
 const selected=items.filter(item=>q.some(current=>current.key===item.key&&samePayload(current.payload,item.payload)));
 if(!selected.length)return 0;
 const archive=JSON.parse(localStorage.getItem(WITHDRAWN_DRAFTS_KEY)||'[]');
 if(!Array.isArray(archive))throw new Error('舊修改備份格式異常，原佇列保留');
 const at=Date.now();
 const drafts=selected.map((item,i)=>({backupId:at+':obsolete:'+i+':'+item.key,state:'withdrawn',withdrawnAt:at,reason,item:JSON.parse(JSON.stringify(item))}));
 const raw=JSON.stringify([...archive,...drafts]);
 localStorage.setItem(WITHDRAWN_DRAFTS_KEY,raw);
 if(localStorage.getItem(WITHDRAWN_DRAFTS_KEY)!==raw)throw new Error('舊修改備份未完成，原佇列保留');
 const keep=q.filter(current=>!selected.some(item=>current.key===item.key&&samePayload(current.payload,item.payload)));
 if(!saveQueue(keep)){saveQueue(q);throw new Error('待同步狀態無法保存，原修改保留');}
 return selected.length;
}

function confirmCloudDelete(id){
  const wanted=String(id??'');
  if(!wanted)return false;

  p79ArchiveObsoleteAttendanceEdits(readQueue().filter(item=>payloadRecordId(item?.payload)===wanted&&['updateRecord','editRecord'].includes(String(item.payload?.action||''))),'cloud-delete-confirmed');
  const q=readQueue();
  let removed=0;
  const keep=[];
  q.forEach(item=>{
    const same=payloadRecordId(item?.payload)===wanted;
    const isDelete=String(item?.payload?.action||'')==='deleteRecord';
    if(same&&isDelete)removed++;
    else keep.push(item);
  });

  if(!removed)return false;
  saveQueue(keep);
  lastDoneAt=Date.now();
  currentOpText='同步完成';
  updateUi();
  return true;
}


// Legacy imports can create multiple physical rows carrying one punch ID.
// They must never be picked arbitrarily for editing. If every matching official
// row already equals the desired business values, an old edit is read-only ACK'd.
function p79EveryDuplicateAttendanceRowAlreadySaved(payload,sameId){
 if(!payload?.record||!Array.isArray(sameId)||sameId.length<2)return false;
 const expected=payload.record;
 const fullTime=/^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?$/;
 const expectedType=typeof getAttendanceRecordType==='function'?getAttendanceRecordType(expected):String(expected.status||'');
 return sameId.every(row=>
  p79PausedReviewIdentity(payload,row)&&
  (typeof getAttendanceRecordType==='function'?getAttendanceRecordType(row):String(row.status||''))===expectedType&&
  fullTime.test(String(row.timeStr||'').trim())&&
  p79AttendanceEditAlreadySaved(payload,row));
}
// Only a full, identical original event qualifies. Never infer identity from the visible table alone.
function p79IdenticalOriginalDuplicates(payload,rows){
 if(!payload?.record||!Array.isArray(rows)||rows.length<2)return false;
 const expected=payload.record,first=rows[0];
 const full=/^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?$/;
 const type=r=>typeof getAttendanceRecordType==='function'?getAttendanceRecordType(r):String(r.status||'');
 const stable=r=>JSON.stringify(Object.keys(r).sort().map(k=>[k,r[k]]));
 const month=v=>String(v||'').trim().replace(/^(\d{4})[-/](\d)(?=[-/])/,'$1-0$2').replace(/\//g,'-').match(/^\d{4}-(?:0[1-9]|1[0-2])(?=-)/)?.[0];
 if(!full.test(String(first.timeStr||''))||!full.test(String(payload.originalTimeStr||''))||
    !full.test(String(expected.timeStr||''))||!month(first.timeStr)||month(first.timeStr)!==month(expected.timeStr)||
    !String(first.empId||'').trim()||!String(first.attNo||'').trim()||
    !['empId','attNo','id'].every(k=>String(expected[k]??'').trim()&&normalizeCompareValue(first[k])===normalizeCompareValue(expected[k]))||
    !payload.originalPunchType||String(payload.originalPunchType)!==type(first)||type(expected)!==type(first)||
    normalizeCompareValue(payload.originalTimeStr)!==normalizeCompareValue(first.timeStr))return false;
 return rows.every(row=>stable(row)===stable(first));
}
async function p79ReadAttendanceEditCloud(id,signal,context=null,allowIdenticalRepair=false){
 const url=gasUrl();if(!url)throw new Error('未設定 GAS URL');
 const expected=context?.record||context;
 const months=[...new Set([context?.originalTimeStr,expected?.timeStr].map(value=>String(value||'').trim().replace(/^(\d{4})[-/](\d)(?=[-/])/,'$1-0$2').replace(/\//g,'-').match(/^\d{4}-(?:0[1-9]|1[0-2])(?=-)/)?.[0]).filter(Boolean))];
 if(expected&&['empId','attNo'].some(k=>String(expected[k]??'').trim())&&months.length){
  if(expected.id!=null&&String(expected.id)!==String(id))throw new Error('考勤編號與原始紀錄不同，修改草稿已保留');
  const batches=await Promise.all(months.map(async month=>{
   const response=await fetch(url+(url.includes('?')?'&':'?')+'action=getAttendanceMainDirect&editVerify=1&ids='+encodeURIComponent(id)+'&month='+encodeURIComponent(month)+'&token='+encodeURIComponent(token())+'&t='+Date.now(),{cache:'no-store',signal});
   const full=await response.json();
   if(!response.ok||!full?.ok||String(full.month)!==month||!Array.isArray(full.records))throw new Error(full?.error||'正式主表核對失敗，修改草稿已保留');
   if(full.editVerifyVersion!==1)throw new Error('正式年度月份核對服務未更新，修改草稿已保留');
   return full.records;
  }));
  const rows=batches.flat(),sameId=rows.filter(r=>String(r.id)===String(id));
  if(sameId.some(r=>r.p79EditSourceWritable===false)){
   // Identical values already saved in the real annual row and every leftover
   // main row can be acknowledged, but no cross-source repair is permitted.
   if(sameId.some(r=>r.p79EditSourceWritable!==false)&&typeof p79EveryDuplicateAttendanceRowAlreadySaved==='function'&&
      p79EveryDuplicateAttendanceRowAlreadySaved(context?.record?context:{record:expected},sameId))return sameId.find(r=>r.p79EditSourceWritable!==false);
   throw Object.assign(new Error('考勤尚未歸入正確正式月份，修改草稿已保留，不強制重送'),{retryable:false});
  }
  const matches=sameId.filter(r=>['empId','attNo'].every(k=>!String(expected[k]??'').trim()||normalizeCompareValue(r[k])===normalizeCompareValue(expected[k]))&&((typeof getAttendanceRecordType==='function')?getAttendanceRecordType(r)===getAttendanceRecordType(expected):String(r.status)===String(expected.status)));
  const unique=[...new Map(matches.map(r=>[JSON.stringify(r),r])).values()];
  // Different employee or IN/OUT rows with the same ID are collisions.
  if(sameId.length===1&&unique.length===1&&/^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?$/.test(String(unique[0].timeStr||'').trim()))return unique[0];
  if(sameId.length>1&&typeof p79EveryDuplicateAttendanceRowAlreadySaved==='function'&&
    p79EveryDuplicateAttendanceRowAlreadySaved(context?.record?context:{record:expected},sameId))return unique[0];
  if(allowIdenticalRepair&&typeof p79IdenticalOriginalDuplicates==='function'&&p79IdenticalOriginalDuplicates(context,sameId)){
   return {...sameId[0],p79IdenticalDuplicateCount:sameId.length};
  }
  if(!sameId.length)throw Object.assign(new Error('正式月份主表已無此紀錄，舊修改已停止送出'),{retryable:false,recordAbsent:true,checkedMonths:months});
  if(sameId.length>1)throw Object.assign(new Error('正式主表有多筆共用紀錄編號的考勤，無法唯一確認班次或時間。請在待同步明細查看各筆雲端時間，原修改草稿保留；不得強制重送'),{retryable:false,ambiguousRecords:true});
  throw Object.assign(new Error('正式主表找不到身分及完整時間相符的考勤，修改草稿已保留'),{retryable:false});
 }
 const response=await fetch(url+(url.includes('?')?'&':'?')+'action=getAttendanceWriteStatus&ids='+encodeURIComponent(id)+'&token='+encodeURIComponent(token())+'&t='+Date.now(),{cache:'no-store',signal});
 const data=await response.json();
 if(!response.ok||!data?.ok||!data.found||typeof data.found!=='object')throw new Error(data?.error||'無法核對雲端考勤，請稍後再試');
 const record=data.found[String(id)];
 if(!record||String(record.id)!==String(id))throw Object.assign(new Error('雲端正式主表仍找不到這筆考勤，可能已刪除；修改草稿保留，可撤回這筆修改'),{retryable:false});
 // Older status replies can contain a date without its clock time. Never use
 // that truncated value as the compare-and-swap baseline for a correction.
 if(/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(String(record.timeStr||'').trim())){
  const month=String(record.timeStr||'').trim().replace(/^(\d{4})[-/](\d)(?=[-/])/,'$1-0$2').replace(/\//g,'-').match(/^\d{4}-(?:0[1-9]|1[0-2])(?=-)/)?.[0];
  if(!month)throw Object.assign(new Error('正式考勤日期格式無法辨識，修改草稿已保留'),{retryable:false});
  const fullResponse=await fetch(url+(url.includes('?')?'&':'?')+'action=getAttendanceMainDirect&editVerify=1&ids='+encodeURIComponent(id)+'&month='+encodeURIComponent(month)+'&token='+encodeURIComponent(token())+'&t='+Date.now(),{cache:'no-store',signal});
  const full=await fullResponse.json();
  if(!fullResponse.ok||!full?.ok||String(full.month)!==month||!Array.isArray(full.records))throw new Error(full?.error||'正式主表核對失敗，修改草稿已保留');
   if(full.editVerifyVersion!==1)throw new Error('正式年度月份核對服務未更新，修改草稿已保留');
  if(full.records.some(r=>String(r.id)===String(id)&&r.p79EditSourceWritable===false))throw Object.assign(new Error('考勤尚未歸入正確正式月份，修改草稿已保留'),{retryable:false});
  const matches=full.records.filter(r=>String(r.id)===String(id)&&['empId','attNo','status'].every(k=>String(r[k]??'').trim()===String(record[k]??'').trim()));
  if(matches.length!==1||!/^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?$/.test(String(matches[0].timeStr||'').trim()))throw Object.assign(new Error('雲端這筆考勤只有日期、缺少完整打卡時間，無法核對原時間；修改草稿已保留，請管理員先修復正式主表的時間欄位後重新核對'),{retryable:false});
  return matches[0];
 }
 return record;
}
async function p79PrepareAttendanceEdit(id,context=null){
 const info=queueInfoForId(id);
 if(info&&!info.paused)throw new Error('這筆考勤尚在同步，請等同步完成後再修改');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{return await p79ReadAttendanceEditCloud(id,controller.signal,context);}finally{clearTimeout(timer);}
}
function p79AttendanceEditAlreadySaved(payload,cloud){
 const local=payload.record||{};
 if(String(local.id)!==String(cloud.id))return false;
 if(!['timeStr','status','empId','attNo'].every(key=>normalizeCompareValue(local[key])===normalizeCompareValue(cloud[key])))return false;
 // These are generated provenance labels, not a user-authored correction.
 // A blank cloud note must not keep an otherwise identical punch in conflict.
 const note=r=>{
  const text=String(r?.note||'').trim();
  return /^(管理員手動補刷|管理員手動補卡)$/.test(text)?'':text;
 };
 return note(local)===note(cloud);
}

function p79PausedReviewItem(key,payload){
 const item=readQueue().find(x=>x.key===key&&x.paused&&['updateRecord','editRecord'].includes(String(x.payload?.action||'')));
 if(!item||(payload&&!samePayload(item.payload,payload)))throw new Error('這筆待同步修改已變更，請重新開啟明細核對');
 return item;
}
function p79PausedReviewIdentity(payload,cloud){
 const record=payload.record||{};
 if(String(record.id)!==String(cloud.id))return false;
 const fields=['empId','attNo'].filter(k=>String(record[k]??'').trim());
 return fields.length>0&&fields.every(k=>normalizeCompareValue(record[k])===normalizeCompareValue(cloud[k]));
}
const WITHDRAWN_DRAFTS_KEY='port79_attendance_withdrawn_drafts_v1';
function p79ReadWithdrawnAttendanceDrafts(){
 const items=JSON.parse(localStorage.getItem(WITHDRAWN_DRAFTS_KEY)||'[]');
 if(!Array.isArray(items))throw new Error('撤回草稿備份格式異常，原資料保留');
 return items.filter(x=>x.state==='withdrawn');
}
function p79ConfirmWithdrawnAttendanceDrafts(cloud){
 const raw=localStorage.getItem(WITHDRAWN_DRAFTS_KEY);if(!raw)return 0;
 const items=JSON.parse(raw);if(!Array.isArray(items))throw new Error('撤回草稿備份格式異常');
 let count=0;
 for(const saved of items){
  if(saved.state!=='withdrawn'||!p79PausedReviewIdentity(saved.item?.payload||{},cloud)||!p79AttendanceEditAlreadySaved(saved.item.payload,cloud))continue;
  saved.state='cloud-confirmed';saved.confirmedAt=Date.now();count++;
 }
 if(count)localStorage.setItem(WITHDRAWN_DRAFTS_KEY,JSON.stringify(items));
 return count;
}
async function p79CheckWithdrawnAttendanceDraft(backupId){
 if(typeof requireAdminAction!=='function'||!requireAdminAction('attendanceEdit','核對撤回草稿'))throw new Error('沒有考勤核對權限');
 const saved=p79ReadWithdrawnAttendanceDrafts().find(x=>x.backupId===backupId);
 if(!saved)throw new Error('這份草稿已完成或狀態已變更，請重新查看明細');
 const snapshot=JSON.stringify(saved);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{
  const cloud=await p79ReadAttendanceEditCloud(payloadRecordId(saved.item.payload),controller.signal,saved.item.payload);
  const current=p79ReadWithdrawnAttendanceDrafts().find(x=>x.backupId===backupId);
  if(!current||JSON.stringify(current)!==snapshot)throw new Error('核對期間草稿已變更，請重新查看明細');
  if(!p79PausedReviewIdentity(saved.item.payload,cloud))throw new Error('雲端員工身分不符，草稿保留');
  if(p79AttendanceEditAlreadySaved(saved.item.payload,cloud)){
   p79ConfirmWithdrawnAttendanceDrafts(cloud);return {state:'saved'};
  }
  return {state:'different',cloud,draft:saved.item.payload.record,backupId};
 }finally{clearTimeout(timer);}
}

function p79WithdrawPausedAttendanceWrites(expectedItems){
 if(typeof requireAdminAction!=='function'||!requireAdminAction('attendanceEdit','撤回暫停的考勤修改'))throw new Error('沒有考勤修改權限');
 if(writing)throw new Error('目前仍有考勤正在送出，請完成後再撤回');
 if(!Array.isArray(expectedItems)||!expectedItems.length)throw new Error('沒有可撤回的暫停修改');
 const q=readQueue(),selected=new Set();
 for(const expected of expectedItems){
  if(!expected?.payload)throw new Error('缺少待同步修改快照，請重新開啟明細');
  p79PausedReviewItem(expected.key,expected.payload);selected.add(expected.key);
 }
 const archive=JSON.parse(localStorage.getItem(WITHDRAWN_DRAFTS_KEY)||'[]');
 if(!Array.isArray(archive))throw new Error('撤回草稿備份格式異常，原佇列保留');
 const at=Date.now(),drafts=q.filter(x=>selected.has(x.key)).map((item,i)=>({backupId:at+':'+i+':'+item.key,state:'withdrawn',withdrawnAt:at,item:JSON.parse(JSON.stringify(item))}));
 const serialized=JSON.stringify([...archive,...drafts]);
 // Persist and verify recovery data before touching the outbox. No cloud write.
 localStorage.setItem(WITHDRAWN_DRAFTS_KEY,serialized);
 if(localStorage.getItem(WITHDRAWN_DRAFTS_KEY)!==serialized)throw new Error('草稿備份未完成，待同步修改仍保留');
 if(!saveQueue(q.filter(x=>!selected.has(x.key)))){saveQueue(q);throw new Error('撤回狀態無法保存，原修改仍保留');}
 currentOpText='已撤回 '+drafts.length+' 筆修改（草稿已備份，雲端未變更）';updateUi();
 return {ok:true,count:drafts.length};
}
function p79RestoreWithdrawnAttendanceDraft(backupId){
 if(typeof requireAdminAction!=='function'||!requireAdminAction('attendanceEdit','恢復撤回的考勤草稿'))throw new Error('沒有考勤修改權限');
 if(writing)throw new Error('目前仍有考勤正在送出，請完成後再恢復');
 const archive=JSON.parse(localStorage.getItem(WITHDRAWN_DRAFTS_KEY)||'[]');
 if(!Array.isArray(archive))throw new Error('撤回草稿備份格式異常');
 const saved=archive.find(x=>x.backupId===backupId&&x.state==='withdrawn');
 if(!saved)throw new Error('找不到這份撤回草稿，請重新開啟明細');
 const q=readQueue();if(q.some(x=>x.key===saved.item.key))throw new Error('這筆已有待同步修改，請先核對，不會覆蓋');
 const item={...saved.item,createdAt:Math.max(Date.now(),Number(saved.withdrawnAt||0)+1),paused:true,state:'paused',nextRetryAt:Number.MAX_SAFE_INTEGER,lastError:'由撤回備份恢復，等待核對；不會自動送出'};
 if(!saveQueue([...q,item])){saveQueue(q);throw new Error('無法保存恢復的草稿，備份仍保留');}
 saved.state='restored';saved.restoredAt=Date.now();saved.restoredGeneration=item.createdAt;
 try{localStorage.setItem(WITHDRAWN_DRAFTS_KEY,JSON.stringify(archive));}catch(e){/* The queued copy and original backup both remain recoverable. */}
 updateUi();return {ok:true};
}

// 只讀核對全部暫停修改：同月份的正式主表只抓取一次，避免重新開窗才核對下一筆。
// Never POST an old draft here; unresolved identity/time conflicts stay paused.
async function p79AuditPausedAttendanceQueue(reportProgress,options={}){
 const candidates=readQueue()
  .filter(x=>(x?.paused||options.includePending===true)&&['updateRecord','editRecord','deleteRecord'].includes(String(x?.payload?.action||'')))
  .map(x=>({key:x.key,paused:!!x.paused,payload:JSON.parse(JSON.stringify(x.payload))}));
 const summary={total:candidates.length,checked:0,confirmed:0,archived:0,needsReview:0,pending:0,errors:0,lastError:'',verifiedConflicts:[],ambiguousConflicts:[]};
 if(!candidates.length){try{reportProgress?.({...summary})}catch(_){ }return summary;}
 const base=gasUrl(),access=token();
 if(!base||!access){
  summary.errors=candidates.length;summary.checked=candidates.length;
  summary.lastError='登入已失效或尚未設定正式考勤來源，原修改全部保留';
  try{reportProgress?.({...summary})}catch(_){ }
  return summary;
 }
 // Bound the entire interactive audit, not only each monthly fetch. A stalled
 // response/body must never keep the modal busy or count as an empty month.
 const auditDeadline=Date.now()+Math.min(30000,Math.max(1,Number(options.maxWaitMs)||30000));
 const monthCache=new Map();
 const monthIds=new Map();
 for(const x of candidates){
  if(x.payload.action==='deleteRecord')continue;
  const rid=payloadRecordId(x.payload);
  if(!rid)continue;
  for(const month of [x.payload.originalTimeStr,x.payload.record?.timeStr].map(v=>String(v||'').trim().replace(/^(\d{4})[-/](\d)(?=[-/])/,'$1-0$2').replace(/\//g,'-').match(/^\d{4}-(?:0[1-9]|1[0-2])(?=-)/)?.[0]).filter(Boolean)){
   if(!monthIds.has(month))monthIds.set(month,new Set());
   monthIds.get(month).add(rid);
  }
 }

 let deleteStatusRead=null;
 function officialDeleteStatus(){
  if(!deleteStatusRead)deleteStatusRead=(async()=>{
   const ids=[...new Set(candidates.filter(x=>x.payload.action==='deleteRecord').map(x=>payloadRecordId(x.payload)).filter(Boolean))];
   const found=Object.create(null);
   for(let offset=0;offset<ids.length;offset+=25){
    const remaining=Math.min(15000,auditDeadline-Date.now());
    if(remaining<=0)throw Error('刪除核對已逾時，待同步保留');
    const controller=new AbortController();let timer;
    try{
     const read=(async()=>{
      const url=base+(base.includes('?')?'&':'?')+'action=getAttendanceWriteStatus&ids='+encodeURIComponent(ids.slice(offset,offset+25).join(','))+'&token='+encodeURIComponent(access)+'&t='+Date.now();
      const response=await fetch(url,{cache:'no-store',signal:controller.signal});
      const data=await response.json();
      if(!response.ok||data?.ok!==true||!data.found||typeof data.found!=='object'||Array.isArray(data.found))throw Error(data?.error||'正式刪除狀態核對失敗');
      return data.found;
     })();
     Object.assign(found,await Promise.race([read,new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('刪除核對已逾時，待同步保留'));controller.abort();},remaining);})]));
    }finally{clearTimeout(timer);}
   }
   return found;
  })();
  return deleteStatusRead;
 }
 function officialMonth(month){
  if(!monthCache.has(month)){
   monthCache.set(month,(async()=>{
    const remaining=Math.min(25000,auditDeadline-Date.now());
    if(remaining<=0)throw Error('正式資料核對已逾時，原修改保留');
    const controller=new AbortController();
    let timer;
    try{
     const read=(async()=>{
      const ids=[...(monthIds.get(month)||[])],rows=[];
      if(!ids.length)throw new Error('沒有正式核對的紀錄編號，保留原修改');
      for(let offset=0;offset<ids.length;offset+=25){
       const url=base+(base.includes('?')?'&':'?')+'action=getAttendanceMainDirect&editVerify=1&ids='+encodeURIComponent(ids.slice(offset,offset+25).join(','))+'&month='+encodeURIComponent(month)+'&token='+encodeURIComponent(access)+'&t='+Date.now();
       const response=await fetch(url,{cache:'no-store',signal:controller.signal});
       const data=await response.json();
       if(!response.ok||!data?.ok||data.editVerifyVersion!==1||String(data.month)!==month||!Array.isArray(data.records))
        throw new Error(data?.error||month+' 正式月份核對服務未完成，原修改保留');
       rows.push(...data.records);
      }
      return rows;
     })();
     const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>{
       reject(Error('正式資料核對已逾時，原修改保留'));
       controller.abort();
      },remaining);
     });
     return await Promise.race([read,timeout]);
    }finally{clearTimeout(timer);}
   })());
  }
  return monthCache.get(month);
 }
 for(const candidate of candidates){
  try{
   const payload=candidate.payload,expected=payload.record||{},id=payloadRecordId(payload);
   if(payload.action==='deleteRecord'){
    if(!id){summary.needsReview++;continue;}
    const found=await officialDeleteStatus();
    if(token()!==access||gasUrl()!==base)throw Error('登入或正式資料來源已變更，原刪除請求保留');
    if(!readQueue().some(x=>x.key===candidate.key&&JSON.stringify(x.payload)===JSON.stringify(payload))){
     // The ordinary write/delta path already settled this item. This read
     // does not itself certify deletion.
     continue;
    }
    const row=found[id];
    summary.pending++;
    summary.deletePending=Number(summary.deletePending||0)+1;
    if(row&&String(row.id??'')===id)summary.deleteStillExists=Number(summary.deleteStillExists||0)+1;
    else summary.deleteUnconfirmed=Number(summary.deleteUnconfirmed||0)+1;
    // Missing status is not a permanent deletion receipt. Keep the intent
    // until the existing authoritative delete ACK or delta confirms it.
    continue;
   }
   const months=[...new Set([payload.originalTimeStr,expected.timeStr]
    .map(v=>String(v||'').trim().replace(/^(\d{4})[-/](\d)(?=[-/])/,'$1-0$2').replace(/\//g,'-').match(/^\d{4}-(?:0[1-9]|1[0-2])(?=-)/)?.[0]).filter(Boolean))];
   if(!id||(expected.id!=null&&String(expected.id)!==id)||
      !['empId','attNo'].some(k=>String(expected[k]??'').trim())||!months.length){
    summary.needsReview++;continue;
   }
   const records=(await Promise.all(months.map(officialMonth))).flat();
   if(token()!==access||gasUrl()!==base)throw Error('登入或正式資料來源已變更，原修改保留');
   // A user may withdraw a paused edit while this read-only audit awaits the cloud.
   if(!readQueue().some(x=>x.key===candidate.key&&JSON.stringify(x.payload)===JSON.stringify(payload)))continue;
   const sameId=records.filter(row=>String(row.id)===id);
   if(sameId.some(row=>row.p79EditSourceWritable===false)&&
      !(sameId.some(row=>row.p79EditSourceWritable!==false)&&typeof p79EveryDuplicateAttendanceRowAlreadySaved==='function'&&p79EveryDuplicateAttendanceRowAlreadySaved(payload,sameId))){
    summary.needsReview++;summary.lastError='考勤尚未歸入正確正式月份，原修改保留';continue;
   }
   const matches=sameId.filter(row=>['empId','attNo'].every(k=>
     !String(expected[k]??'').trim()||normalizeCompareValue(row[k])===normalizeCompareValue(expected[k]))&&
     (typeof getAttendanceRecordType==='function'
       ?getAttendanceRecordType(row)===getAttendanceRecordType(expected)
       :String(row.status)===String(expected.status)));
   const unique=[...new Map(matches.map(row=>[JSON.stringify(row),row])).values()];
   if(!candidate.paused){
    const live=readQueue().find(x=>x.key===candidate.key&&JSON.stringify(x.payload)===JSON.stringify(payload));
    if(live&&!live.paused&&live.state!=='syncing'&&sameId.length===1&&unique.length===1&&
      /^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?$/.test(String(unique[0].timeStr||'').trim())&&
      p79PausedReviewIdentity(payload,unique[0])&&p79AttendanceEditAlreadySaved(payload,unique[0])){
      if(remove(candidate.key,payload)){
       try{markRecentAttendanceMutationCloudConfirmed?.(unique[0].id)}catch(_){}
       if(typeof p79CompleteLocalFirstEdit==='function')p79CompleteLocalFirstEdit(live,{ok:true,alreadySaved:true});
       lastDoneAt=Date.now();summary.confirmed++;continue;
      }
    }
    summary.pending++;continue;
   }
   if(!sameId.length){
    const current=p79PausedReviewItem(candidate.key,payload);
    if(p79ArchiveObsoleteAttendanceEdits([current],'official-main-month-verified-absent')!==1)
      throw new Error('舊修改備份或佇列更新未確認，原資料保留');
    summary.archived++;continue;
   }
   // A single row can be ACK'd directly. Multiple rows require ALL
   // corresponding official records to match the original intended edit.
   const allDuplicatesSaved=typeof p79EveryDuplicateAttendanceRowAlreadySaved==='function'&&p79EveryDuplicateAttendanceRowAlreadySaved(payload,sameId);
   if((sameId.length===1&&unique.length===1&&/^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?$/.test(String(unique[0].timeStr||'').trim())&&
      p79PausedReviewIdentity(payload,unique[0])&&p79AttendanceEditAlreadySaved(payload,unique[0]))||allDuplicatesSaved){
    p79PausedReviewItem(candidate.key,payload);
    if(typeof p79ConfirmWithdrawnAttendanceDrafts==='function')
     p79ConfirmWithdrawnAttendanceDrafts(unique[0]);
    if(!remove(candidate.key,payload))throw new Error('佇列已變更，請重新核對');
    try{markRecentAttendanceMutationCloudConfirmed?.(unique[0].id)}catch(_){ }
    lastDoneAt=Date.now();
    summary.confirmed++;continue;
   }
   // Expose verified one-row differences for a single explicit user choice.
   // Read-only: this NEVER archives or posts the user's conflicting draft.
   // Ambiguous ID, identity, direction or incomplete time remain individual-only.
   if(sameId.length===1&&unique.length===1&&/^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?$/.test(String(unique[0].timeStr||'').trim())&&
      p79PausedReviewIdentity(payload,unique[0])){
    p79PausedReviewItem(candidate.key,payload);
    const live=unique[0];
    summary.verifiedConflicts.push({
     key:candidate.key,id,
     name:String(expected.name||live.name||expected.empId||live.empId||''),
     originalTimeStr:String(payload.originalTimeStr||''),
     cloudTimeStr:String(live.timeStr||''),
     desiredTimeStr:String(expected.timeStr||''),
     cloudStatus:String(live.status||''),
     desiredStatus:String(expected.status||''),
     cloudNote:String(live.note||''),
     desiredNote:String(expected.note||'')
    });
   }
   if(sameId.length>1){
    // Display only bounded comparison fields, not credentials or entire records.
    p79PausedReviewItem(candidate.key,payload);
    summary.ambiguousConflicts.push({
     key:candidate.key,id,name:String(expected.name||expected.empId||''),
     originalTimeStr:String(payload.originalTimeStr||''),
     desiredTimeStr:String(expected.timeStr||''),
     desiredStatus:String(expected.status||''),
     candidates:sameId.map(row=>({
      empId:String(row.empId||''),attNo:String(row.attNo||''),
      name:String(row.name||''),timeStr:String(row.timeStr||''),
      status:String(row.status||''),note:String(row.note||''),
      source:String(row.source||''),manuallyEditedAt:String(row.manuallyEditedAt||'')
     })).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
    });
   }
   // Unknown identity, duplicate IDs or changed values must remain visible
   // until explicitly reviewed; never silently discard intended corrections.
   summary.needsReview++;
  }catch(error){
   summary.errors++;summary.lastError=String(error?.message||error||'雲端核對失敗');
  }finally{
   summary.checked++;
   try{reportProgress?.({...summary})}catch(_){ }
  }
 }
 updateUi();
 return summary;
}

async function p79ReviewPausedAttendanceWrite(key){
 const item=p79PausedReviewItem(key),payload=JSON.parse(JSON.stringify(item.payload));
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try {
  const cloud=await p79ReadAttendanceEditCloud(payloadRecordId(payload),controller.signal,payload);
  p79PausedReviewItem(key,payload);
  if(!p79PausedReviewIdentity(payload,cloud))throw new Error('雲端紀錄的員工身分無法確認，草稿保留，請核對人員與紀錄 ID');
  if(p79AttendanceEditAlreadySaved(payload,cloud)){
   if(typeof p79ConfirmWithdrawnAttendanceDrafts==='function')p79ConfirmWithdrawnAttendanceDrafts(cloud);
   if(!remove(key,payload))throw new Error('待同步修改已變更，請重新核對');
   try{markRecentAttendanceMutationCloudConfirmed?.(cloud.id)}catch(e){}
   lastDoneAt=Date.now();updateUi();
   return {state:'saved',cloud};
  }
  return {state:'review',key,payload,cloud};
 } catch(error){
  if(error?.recordAbsent===true){
   const current=p79PausedReviewItem(key,payload);
   p79ArchiveObsoleteAttendanceEdits([current],'official-month-record-absent');
   updateUi();return {state:'obsolete',id:payloadRecordId(payload)};
  }
  throw error;
 } finally {clearTimeout(timer);}
}
async function p79ApplyPausedAttendanceReview(review){
 if(typeof requireAdminAction!=='function'||!requireAdminAction('attendanceEdit','核對並套用考勤修改'))throw new Error('沒有考勤修改權限');
 if(review?.state!=='review')throw new Error('請先核對雲端與草稿');
 p79PausedReviewItem(review.key,review.payload);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 let cloud;
 try{cloud=await p79ReadAttendanceEditCloud(payloadRecordId(review.payload),controller.signal,review.payload);}finally{clearTimeout(timer);}
 p79PausedReviewItem(review.key,review.payload);
 if(!p79PausedReviewIdentity(review.payload,cloud)||!p79AttendanceEditAlreadySaved({record:review.cloud},cloud)||String(review.cloud.manuallyEditedAt||'')!==String(cloud.manuallyEditedAt||''))throw new Error('核對後雲端又有變更，未送出修改；請重新核對，草稿仍保留');
 const record={...review.payload.record,manuallyEdited:true,manuallyEditedAt:new Date().toISOString()};
 const payload={...review.payload,record,originalTimeStr:cloud.timeStr,originalPunchType:typeof getAttendanceRecordType==='function'?getAttendanceRecordType(cloud):cloud.status};
 // The user reviewed both values. Queue replacement and the normal CAS write remain serialized.
 const result=await submitAttendanceWrite(payload,'考勤修改已核對並同步雲端');
 if(result?.ok&&!result.queued){
  // If the reviewed edit moved across a day/month, its original outbox key can
  // differ from the newly verified CAS write. Remove ONLY that exact original
  // paused payload after cloud confirmation; never erase a newer user edit.
  const old=readQueue().find(x=>x.key===review.key&&x.paused&&samePayload(x.payload,review.payload));
  if(old&&!remove(review.key,review.payload))throw new Error('雲端已確認修改，但舊草稿清理未完成；請再次核對，勿重送');
  const index=records.findIndex(r=>String(r.id)===String(record.id)&&(typeof getAttendanceRecordType!=='function'||getAttendanceRecordType(r)===getAttendanceRecordType(cloud)));
  if(index>=0)records[index]={...records[index],...record};
  try{saveRecords?.();p79RenderOnlyVisibleAttendanceView?.()}catch(e){}
 }
 return result;
}

async function send(payload,timeout=25000,assertCurrent=null){
  const url=gasUrl();
  if(!url) throw new Error('未設定 GAS URL');
  const body={...payload};
  delete body.p79LocalFirst;
  const tk=token();
  if(tk&&!body.token)body.token=tk;

  const ctrl=new AbortController();
  let timer=setTimeout(()=>ctrl.abort(),timeout);
  try{
    if(['updateRecord','editRecord'].includes(String(payload.action||''))){
      let cloud;
      try{
        cloud=await p79ReadAttendanceEditCloud(payloadRecordId(payload),ctrl.signal,payload,true);
      }catch(error){
        // Read-only preflight refusal: no attendance mutation has been sent.
        if(error?.retryable!==false&&String(error?.message||error)==='雲端目前正在處理其他資料，請稍後自動重試')
          throw Object.assign(new Error('上傳前核對：'+error.message),{retryable:true,attendancePreflightBusy:true});
        throw error;
      }
      if(p79AttendanceEditAlreadySaved(payload,cloud))return {ok:true,alreadySaved:true};
      if(normalizeCompareValue(payload.originalTimeStr)!==normalizeCompareValue(cloud.timeStr)||
         (payload.originalPunchType&&String(payload.originalPunchType)!==(typeof getAttendanceRecordType==='function'?getAttendanceRecordType(cloud):String(cloud.status)))){
        throw Object.assign(new Error('雲端時間與編輯時不同（目前：'+String(cloud.timeStr||'')+' '+String(cloud.status||'')+'）；修改草稿已保留，請重新開啟此筆核對後儲存'),{retryable:false});
      }
      // Normalize only equivalent date formatting; never rebase a changed cloud time.
      body.originalTimeStr=cloud.timeStr;
      if(cloud.p79IdenticalDuplicateCount>=2){
        // Dedicated route: legacy GAS rejects the unknown action without writing.
        // Never fall back to normal updateRecord for duplicated physical rows.
        body.action='p79RepairIdenticalAttendanceEditV1';
        body.expectedDuplicateCount=cloud.p79IdenticalDuplicateCount;
      }
      clearTimeout(timer);timer=setTimeout(()=>ctrl.abort(),Math.max(timeout,60000));
    }
    assertCurrent?.(); // The queue may have changed while the preflight awaited cloud.
    const r=await fetch(url,{
      method:'POST',
      headers:{'Content-Type':'text/plain;charset=utf-8'},
      body:JSON.stringify(body),
      cache:'no-store',
      signal:ctrl.signal
    });
    const text=await r.text();
    let data=null;
    try{data=JSON.parse(text)}catch(e){throw new Error('GAS 回傳不是 JSON')}
    if(!data?.ok){
      if(body.action==='p79RepairIdenticalAttendanceEditV1'&&/未知操作|unknown action|unsupported/i.test(String(data?.error||'')))
        throw Object.assign(new Error('相同考勤重複修復尚未部署至雲端，修改草稿保留'),{retryable:false});
      const err=new Error(String(data?.error||'雲端寫入失敗'));
      err.retryable=data?.retryable!==false;
      err.serverData=data;
      err.duplicatePunch=data?.duplicatePunch===true;
      throw err;
    }
    if(body.action==='p79RepairIdenticalAttendanceEditV1'&&
       (data.identicalAttendanceEditConfirmed!==true||String(data.id||'')!==payloadRecordId(payload)))
      throw Object.assign(new Error('重複考勤尚未收到正式修復確認，修改草稿保留'),{retryable:false});
    const action=String(payload?.action||'');
    const employeePunch=['queueEmployeePunch','persistEmployeePunch'].includes(action)||
      (action==='addRecord'&&String(payload?.record?.source||'').toLowerCase().includes('employee'));
    if(employeePunch){
      const id=payloadRecordId(payload);
      if(String(data.id||'')!==id)throw new Error('雲端回覆紀錄 ID 不符，尚未確認正式打卡');
      // V49 flushes the official row and original journal before issuing this receipt.
      if(data.punchWriteConfirmed===true && (data.fastLane===true || data.persisted===true))return data;
      const check=await fetch(url+(url.includes('?')?'&':'?')+'action=getAttendanceWriteStatus&ids='+encodeURIComponent(id)+'&token='+encodeURIComponent(tk),{cache:'no-store',signal:ctrl.signal});
      const verified=await check.json();
      if(!check.ok||verified?.ok!==true||!cloudRecordConfirmsItem({payload},verified?.found?.[id])){
        throw new Error('雲端正式主表尚未核對到同一筆打卡，原始時間與待傳紀錄保留');
      }
    }
    return data;
  }finally{
    clearTimeout(timer);
  }
}

// Coordinate the actual preflight + write across attendance/home/work-hours tabs.
async function p79SendAttendanceInBrowserLane(payload,timeout,expectedKey=null){
  const locks=typeof navigator!=='undefined'?navigator.locks:null;
  const access=expectedKey!==null?token():null,endpoint=expectedKey!==null?gasUrl():null;
  const deferred=message=>Object.assign(new Error(message),{retryable:true,browserLaneDeferred:true});
  const assertCurrent=()=>{
    // Another tab may have completed, replaced or paused this intent while
    // we waited. Never send a stale payload or one under a changed session.
    if(expectedKey!==null){
      if(token()!==access||gasUrl()!==endpoint)throw deferred('登入或雲端位置已變更，保留修改等待重新核對');
      const latest=readQueue().find(x=>x.key===expectedKey);
      if(!latest||latest.paused||!samePayload(latest.payload,payload))throw deferred('待同步修改已變更，重新核對佇列');
    }
  };
  const transmit=()=>{assertCurrent();return send(payload,timeout,assertCurrent);};
  if(!locks||typeof locks.request!=='function')return transmit();
  const correction=['updateRecord','editRecord','deleteRecord'].includes(String(payload?.action||''));
  // Existing queued corrections, including deletes, wait for the same
  // exclusive lane instead of repeatedly racing other tabs. Punch path unchanged.
  if(correction&&typeof AbortController==='function'){
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),10000);
    let acquired=false;
    try{
      return await locks.request('port79-attendance-cloud-write-v1',{mode:'exclusive',signal:ctl.signal},async lock=>{
        if(!lock)throw deferred('考勤同步通道忙碌，等待其他分頁完成');
        acquired=true;clearTimeout(timer);return transmit();
      });
    }catch(error){
      if(!acquired&&ctl.signal.aborted)throw deferred('考勤同步通道忙碌，等待其他分頁完成');
      throw error;
    }finally{clearTimeout(timer);}
  }
  return locks.request('port79-attendance-cloud-write-v1',{mode:'exclusive',ifAvailable:true},lock=>{
    if(!lock)throw deferred('考勤同步通道忙碌，其他分頁正在同步');
    return transmit();
  });
}
function p79TransientAttendanceError(error){
  if(error?.retryable===false)return false;
  const message=String(error?.message||error||'');
  if(/CONFLICT|STALE_RECORD|原時間|原始時間|身分|權限|登入|已被|已由|已刪除|找不到|不存在|缺少/i.test(message))return false;
  return /雲端目前正在處理其他資料|Failed to fetch|NetworkError|network request failed|Load failed|雲端.*忙碌|考勤同步通道忙碌|讀取逾時|寫入逾時/i.test(message)||error?.name==='AbortError';
}
function p79TrackAttendanceCloudFailure(item,error){
 if(error?.browserLaneDeferred===true)return false;
 if(error?.attendancePreflightBusy===true){
  // Retain earlier ambiguous-write history; a refused read is not a failed write.
  item.retryHold=false;delete item.retryRecoveryAt;return false;
 }
 if(p79ExplicitPrewriteBusy(error)){
  item.cloudFailureStreak=0;item.retryHold=false;delete item.retryRecoveryAt;return false;
 }
 if(!['updateRecord','editRecord'].includes(String(item?.payload?.action||'')))return false;
 const prior=Number.isFinite(item.cloudFailureStreak)?item.cloudFailureStreak:
  (/考勤同步通道忙碌/.test(String(item.lastError||''))?0:Math.min(5,Math.max(0,Number(item.attempts||0)-1)));
 item.cloudFailureStreak=p79TransientAttendanceError(error)?prior+1:0;
 item.retryHold=item.cloudFailureStreak>=6;
 if(item.retryHold)item.retryRecoveryAt=Date.now()+15*60*1000;
 else delete item.retryRecoveryAt;
 return item.retryHold;
}
function p79PauseAttendanceWrite(payload,error,attempts){
  if(p79ExplicitPrewriteBusy(error)||error?.attendancePreflightBusy===true)return false;
  const edit=['updateRecord','editRecord'].includes(String(payload?.action||''));
  const conflict=/原時間不符|原始時間不符|已由其他分頁修改|已被其他.*修改|TIME_CONFLICT|STALE_RECORD/i.test(String(error?.message||error||''));
  return edit && (conflict || error?.retryable===false || (attempts>=3&&!p79TransientAttendanceError(error)));
}
function p79PunchUploadPriority(item){
  const action=String(item?.payload?.action||'');
  // 新打卡優先於管理員修改與整批修復；僅調整待送出順序，不提前宣告成功。
  if(['addRecord','queueEmployeePunch','persistEmployeePunch'].includes(action))return 0;
  if(['updateRecord','editRecord'].includes(action))return 2;
  if(['syncRecords','repairAttendanceRecords'].includes(action))return 4;
  return 3;
}
function p79OrderedReadyQueue(q,force,now,attempted=null){
  const sharedBusyUntil=q.reduce((until,x)=>Math.max(until,Number(x?.prewriteBusyUntil||0)),0);
  if(sharedBusyUntil>now)return [];
  // A shared busy response briefly cools the transport; its individual
  // backoff must not become the entire queue's backoff. Forced sync also
  // respects explicit server refusals (including old persisted queue entries).
  const ready=q.filter(x=>!x.paused&&(!attempted||!attempted.has(x.key+'|'+JSON.stringify(x.payload)))&&
    (Number(x.nextRetryAt||0)<=now||(force&&!Number(x.prewriteBusyUntil||0))));
  // Keep the ordering of eligible operations on the same record while
  // rotating independent records. Use the oldest eligible item's attempts
  // as the rank for the same record and priority, not a nontransitive sort.
  const groups=new Map();
  return ready.map((item,index)=>{
      const priority=p79PunchUploadPriority(item);
      const id=String(item.payload?.record?.id??item.payload?.id??'');
      const group=id?priority+'|record:'+id:priority+'|entry:'+index;
      if(!groups.has(group))groups.set(group,{attempts:Math.max(0,Number(item.attempts)||0),index});
      return {item,index,priority,rank:groups.get(group)};
    })
    .sort((a,b)=>a.priority-b.priority||a.rank.attempts-b.rank.attempts||a.rank.index-b.rank.index||a.index-b.index)
    .map(x=>x.item);
}

async function drain(force=false){
  if(writing)return false;
  if(navigator.onLine===false){updateUi();return false}
  let q=readQueue();
  if(!q.length){updateUi();return true}
  if(!p79OrderedReadyQueue(q,force,Date.now()).length){updateUi();return false}

  writing=true;
  syncBatchTotal=Math.max(1,q.length);
  syncBatchDone=0;
  syncBatchStartedAt=Date.now();
  const attempted=new Set();
  try{
    while(true){
      q=readQueue();
      if(!q.length)break;
      const now=Date.now();
      const item=p79OrderedReadyQueue(q,force,now,attempted)[0];
      if(!item)break;
      attempted.add(item.key+'|'+JSON.stringify(item.payload));

      currentOpText=desc(item.payload);
      activeSyncRecordId=payloadRecordId(item.payload);
      item.state='syncing';
      saveQueue(q.map(x=>x.key===item.key?item:x));
      updateUi();

      try{
        const data=await p79SendAttendanceInBrowserLane(item.payload,45000,item.key);
        // 寫入 ACK 不能跳過其他人尚未讀取的 Delta；游標只由讀取結果推進。

        const rid=item?.payload?.record?.id ?? item?.payload?.id;
        const latestConfirmed=remove(item.key,item.payload);
        if(rid!=null&&latestConfirmed){
          try{markRecentAttendanceMutationCloudConfirmed?.(rid)}catch(e){}
        }
        if(String(item?.payload?.action||'')==='deleteRecord'){
            try{confirmCloudDelete(rid);window.p79ApplyConfirmedAttendanceDelete?.(rid)}catch(e){}
        }
        if(String(item?.payload?.action||'')==='addRecord' &&
            String(item?.payload?.record?.source||'').toLowerCase().includes('employee')){
            try{window.p79ConfirmMobilePunchCloudRecord?.(item?.payload?.record?.id);}catch(e){}
        }
        syncBatchDone++;
        lastDoneAt=Date.now();
        currentOpText='同步完成';
        activeSyncRecordId='';

        try{p79RenderOnlyVisibleAttendanceView?.()}catch(e){}

        if(latestConfirmed&&typeof p79CompleteLocalFirstEdit==='function')p79CompleteLocalFirstEdit(item,data);
        if(typeof item.payload?._v5Success==='function'){
          try{item.payload._v5Success(data)}catch(e){}
        }
      }catch(err){
        q=readQueue();
        const cur=q.find(x=>x.key===item.key);
        if(!cur||cur.paused||!samePayload(cur.payload,item.payload))continue;

        const nonRetryable = err?.retryable === false;
        const serverData = err?.serverData || {};
        const rid = cur?.payload?.record?.id ?? cur?.payload?.id;

        if(nonRetryable && err?.duplicatePunch===true && String(cur?.payload?.action||'')!=='deleteRecord' && !['updateRecord','editRecord'].includes(String(cur?.payload?.action||''))){
          // V5.10.17：雲端判定為重複刷卡時不可一直重試，
          // 並把剛才 optimistic 加入的本機那一筆回滾。
          remove(cur.key,cur.payload);
          if(rid!=null){
            const ridText=String(rid);
            rejectedPunchById.set(ridText, String(err?.message||'重複刷卡已阻擋'));
            try{window.p79HandleRejectedPunch?.(ridText,String(err?.message||''));}catch(e){}
            records=(Array.isArray(records)?records:[]).filter(r=>String(r?.id??'')!==ridText);
            try{removeAttendanceRecordsFromArchive?.([ridText])}catch(e){}
            try{forgetRecentAttendanceMutation?.(ridText)}catch(e){}
            try{
              if(typeof window.p79ScheduleAttendancePersist==='function')window.p79ScheduleAttendancePersist();
              else saveRecords?.();
            }catch(e){}
          }
          try{updateHomeClockInButtonState?.()}catch(e){}
          try{renderEmpHistoryTable?.()}catch(e){}
          try{p79RenderOnlyVisibleAttendanceView?.()}catch(e){}
          try{showToast(String(err?.message||'重複刷卡已阻擋'),'warning')}catch(e){}
          syncBatchDone++;
          activeSyncRecordId='';
          currentOpText='重複刷卡已阻擋';
          updateUi();
          continue;
        }

        const attempts=Number(cur.attempts||0)+(err?.browserLaneDeferred===true?0:1);
        cur.attempts=attempts;
        cur.state='pending';
        const retryHold=p79TrackAttendanceCloudFailure(cur,err);        cur.lastError=String(err?.message||err||'失敗');
        cur.lastFailureRetryable=err?.retryable!==false;
        cur.prewriteBusyUntil=(p79ExplicitPrewriteBusy(err)||err?.attendancePreflightBusy===true)?Date.now()+Math.max(5000,Number(err?.serverData?.retryAfterMs)||0):0;
        cur.paused=err?.browserLaneDeferred!==true&&(retryHold||p79PauseAttendanceWrite(cur.payload,err,attempts));
        cur.nextRetryAt=cur.paused?Number.MAX_SAFE_INTEGER:Date.now()+(err?.browserLaneDeferred===true?5000+Math.floor(Math.random()*5000):p79AttendanceRetryDelay(cur.payload,attempts,err));
        saveQueue(q.map(x=>x.key===cur.key?cur:x));
        activeSyncRecordId='';
        currentOpText=cur.paused?'已暫停，等待核對':'等待重試';
        updateUi();
        // A record-specific conflict must not block unrelated records. A shared
        // transport/lock failure yields instead of flooding the busy cloud.
        if(!cur.paused&&(err?.browserLaneDeferred===true||p79TransientAttendanceError(err)))break;
      }
    }
  }finally{
    writing=false;
    if(lastDoneAt)scheduleDelta(100);
    activeSyncRecordId='';
    updateUi();
  }
  return !readQueue().length;
}

// V6.0.12：管理員手動按「快速同步」時使用。
// 同一 record id 絕不並行；不同 record id 最多 4 筆同時送。
async function drainFast(force=true, concurrency=4){
  // All writers share a server lock, even when Web Locks are unavailable.
  return drain(force);
}
async function p79LegacyParallelDrain(force=true, concurrency=4){
  if(writing)return false;
  if(navigator.onLine===false){updateUi();return false}

  let q=readQueue();
  if(!q.length){updateUi();return true}
  if(!p79OrderedReadyQueue(q,force,Date.now()).length){updateUi();return false}

  writing=true;
  syncBatchTotal=Math.max(1,q.length);
  syncBatchDone=0;
  syncBatchStartedAt=Date.now();
  const attempted=new Set();

  const processOne=async(item)=>{
    try{
      const data=await p79SendAttendanceInBrowserLane(item.payload,45000,item.key);

      // 保留未讀 Delta，讓其他人的同時修改仍可同步。

      const rid=item?.payload?.record?.id ?? item?.payload?.id;
      const latestConfirmed=remove(item.key,item.payload);
      if(rid!=null&&latestConfirmed){
        try{markRecentAttendanceMutationCloudConfirmed?.(rid)}catch(e){}
      }
      if(String(item?.payload?.action||'')==='deleteRecord'){
        try{confirmCloudDelete(rid);window.p79ApplyConfirmedAttendanceDelete?.(rid)}catch(e){}
      }
      syncBatchDone++;
      lastDoneAt=Date.now();

      if(latestConfirmed&&typeof p79CompleteLocalFirstEdit==='function')p79CompleteLocalFirstEdit(item,data);
      if(typeof item.payload?._v5Success==='function'){
        try{item.payload._v5Success(data)}catch(e){}
      }
      return {ok:true,item};
    }catch(err){
      const current=readQueue();
      const cur=current.find(x=>x.key===item.key);
      if(!cur||cur.paused||!samePayload(cur.payload,item.payload))return {ok:false,item,error:err,removed:true};

      const nonRetryable=err?.retryable===false;
      const rid=cur?.payload?.record?.id ?? cur?.payload?.id;

      if(nonRetryable && err?.duplicatePunch===true && String(cur?.payload?.action||'')!=='deleteRecord' && !['updateRecord','editRecord'].includes(String(cur?.payload?.action||''))){
        remove(cur.key,cur.payload);
        if(rid!=null){
          const ridText=String(rid);
          rejectedPunchById.set(ridText,String(err?.message||'重複刷卡已阻擋'));
          records=(Array.isArray(records)?records:[]).filter(r=>String(r?.id??'')!==ridText);
          try{removeAttendanceRecordsFromArchive?.([ridText])}catch(e){}
          try{forgetRecentAttendanceMutation?.(ridText)}catch(e){}
        }
        syncBatchDone++;
        return {ok:false,item,error:err,nonRetryable:true};
      }

      const attempts=Number(cur.attempts||0)+(err?.browserLaneDeferred===true?0:1);
      cur.attempts=attempts;
      cur.state='pending';
      const retryHold=p79TrackAttendanceCloudFailure(cur,err);      cur.lastError=String(err?.message||err||'失敗');
        cur.lastFailureRetryable=err?.retryable!==false;
        cur.prewriteBusyUntil=(p79ExplicitPrewriteBusy(err)||err?.attendancePreflightBusy===true)?Date.now()+Math.max(5000,Number(err?.serverData?.retryAfterMs)||0):0;
      cur.paused=err?.browserLaneDeferred!==true&&(retryHold||p79PauseAttendanceWrite(cur.payload,err,attempts));
        cur.nextRetryAt=cur.paused?Number.MAX_SAFE_INTEGER:Date.now()+(err?.browserLaneDeferred===true?5000+Math.floor(Math.random()*5000):p79AttendanceRetryDelay(cur.payload,attempts,err));
      saveQueue(current.map(x=>x.key===cur.key?cur:x));
      return {ok:false,item,error:err,retryable:!cur.paused&&(err?.browserLaneDeferred===true||p79TransientAttendanceError(err))};
    }
  };

  try{
    while(true){
      q=readQueue();
      if(!q.length)break;

      const now=Date.now();
      const eligible=p79OrderedReadyQueue(q,force,now,attempted);
      if(!eligible.length)break;

      const group=[];
      const usedIds=new Set();
      let hasBulk=false;

      for(const item of eligible){
        if(group.length>=Math.max(1,Number(concurrency)||4))break;

        const action=String(item?.payload?.action||'');
        const rid=payloadRecordId(item?.payload);
        const bulk=action==='syncRecords'||action==='repairAttendanceRecords';
        // Administrative edits share the GAS write lock; parallel edits only compete with each other.
        const edit=['updateRecord','editRecord'].includes(action);
        if(group.length&&(edit||group.some(x=>['updateRecord','editRecord'].includes(String(x.payload?.action||'')))))break;

        if(bulk){
          if(group.length===0){
            group.push(item);
            hasBulk=true;
          }
          break;
        }

        if(hasBulk)break;
        const identity=rid||item.key;
        if(usedIds.has(identity))continue;
        usedIds.add(identity);
        group.push(item);
      }

      if(!group.length)break;

      currentOpText=group.length>1
        ? '快速同步 '+group.length+' 筆'
        : desc(group[0]?.payload);
      activeSyncRecordId=group.length===1?payloadRecordId(group[0]?.payload):'';
      updateUi();

      for(const item of group)attempted.add(item.key+'|'+JSON.stringify(item.payload));
      const results=await Promise.all(group.map(processOne));
      if(results.some(r=>r?.retryable===true))break;

      await new Promise(resolve=>setTimeout(resolve,0));
    }
  }finally{
    writing=false;
    if(lastDoneAt)scheduleDelta(100);
    activeSyncRecordId='';
    currentOpText=readQueue().length?(readQueue().every(x=>x.paused)?'已暫停，等待核對':'等待重試'):'同步完成';
    try{p79RenderOnlyVisibleAttendanceView?.()}catch(e){}
    updateUi();
  }

  return !readQueue().length;
}

function mergeDeltaEvent(event){
  const kind=String(event?.kind||'').toLowerCase();
  if(kind==='reset') return false;
  if(kind==='delete'){
    const id=String(event?.id??'');
    if(!id)return false;
    confirmCloudDelete(id);
    if(pendingForId(id))return false;
    const before=records.length;
    records=records.filter(r=>String(r?.id??'')!==id);
    try{forgetRecentAttendanceMutation?.(id)}catch(e){}
    // A repeated tombstone is an acknowledgement, not a new UI change.
    return records.length!==before;
  }
  const rec=event?.record;
  if(!rec)return false;
  const id=String(rec?.id??'');
  if(id){
    confirmCloudRecord(rec);
    if(pendingForId(id))return false;
  }

  const nr=typeof normalizeAttendanceRecordIdentifiers==='function'
    ? normalizeAttendanceRecordIdentifiers(rec)
    : rec;

  // V6.0.14：本機已刪除的事件，在雲端 delete 尚未完全傳播前可能仍出現在 Delta。
  // tombstone 存在時直接忽略 stale upsert，禁止復活。
  if(typeof isLocallyDeletedAttendanceRecord==='function' && isLocallyDeletedAttendanceRecord(nr)){
    return false;
  }

  // V5.10.35：舊雲端資料可能讓上班與下班共用同一 id。
  // V5 Delta 只能覆蓋「同 id + 同 IN/OUT 類型」的紀錄，避免 OUT 被 IN 吃掉。
  const nrType=typeof getAttendanceRecordType==='function'?getAttendanceRecordType(nr):'';
  const idx=records.findIndex(r=>{
    if(String(r?.id??'')!==String(nr?.id??''))return false;
    if(typeof getAttendanceRecordType!=='function')return true;
    return getAttendanceRecordType(r)===nrType;
  });
  if(idx>=0){
    const precise=typeof p79AttendancePreciseVersion==='function'?p79AttendancePreciseVersion(records[idx],nr):null;
    const currentEdit=Date.parse(String(records[idx].manuallyEditedAt||''))||0;
    const incomingEdit=Date.parse(String(nr.manuallyEditedAt||''))||0;
    const staleEdit=currentEdit>incomingEdit;
    const next=precise||(staleEdit?records[idx]:{...records[idx],...nr});
    if(JSON.stringify(next)===JSON.stringify(records[idx]))return false;
    records[idx]=next;
  }
  else records.unshift(nr);
  return true;
}

async function pollDelta(force=false){
  if(deltaBusy||writing)return false;
  if(navigator.onLine===false)return false;
  if(document.hidden&&!force)return false;
  const url=gasUrl();
  if(!url)return false;

  deltaBusy=true;
  let changed=false;
  try{
    const tk=token();
    let u=url+(url.includes('?')?'&':'?')+
      'action=getAttendanceDelta&since='+encodeURIComponent(String(lastSeq||0))+
      '&limit=100&tail=30&t='+Date.now();
    if(tk)u+='&token='+encodeURIComponent(tk);

    const ctrl=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),25000);
    try{
      const r=await fetch(u,{cache:'no-store',signal:ctrl.signal});
      const data=await r.json();
      if(!data?.ok)throw new Error(data?.error||'Delta 失敗');

      // V5.11：Delta reset/cursor 回退必須立即做權威月份修復。
      const latestSeq=Math.max(0,Number(data.latestSeq??data.deltaSeq??0)||0);
      const resetRequired=data.resetRequired===true || (lastSeq>0 && latestSeq>0 && latestSeq<lastSeq);
      if(resetRequired){
        lastSeq=0;
        try{sessionStorage.setItem('port79_attendance_v5_delta_seq','0')}catch(e){}
        // Some GAS versions repeat resetRequired on every poll. Repair once per
        // ten minutes, while still processing fresh Delta events normally.
        const now=Date.now();
        if(!deltaResetRepairBusy && now-lastDeltaResetRepairAt>=600000){
          lastDeltaResetRepairAt=now;
          deltaResetRepairBusy=true;
          setTimeout(async()=>{
            try{
              if(typeof window.p79AttendanceForceRepair==='function') await window.p79AttendanceForceRepair({showMessage:false,boundary:false});
              else if(typeof loadAttendanceCoreSyncData==='function') await loadAttendanceCoreSyncData(false);
            }catch(e){
              console.warn('[PORT79 V5.11] Delta reset 權威修復失敗',e);
            }finally{
              deltaResetRepairBusy=false;
            }
          },0);
        }
      }

      const events=Array.isArray(data.events)?data.events:[];
      for(const ev of events) changed=mergeDeltaEvent(ev)||changed;

      const seq=Math.max(0,Number(data.deltaSeq??data.latestSeq??0)||0);
      if(seq>0){
        lastSeq=Math.max(lastSeq,seq);
        sessionStorage.setItem('port79_attendance_v5_delta_seq',String(lastSeq));
      }

      if(changed){
        try{saveRecords?.()}catch(e){}
        try{p79RenderOnlyVisibleAttendanceView?.()}catch(e){}
      }
    }finally{clearTimeout(timer)}
  }catch(e){
    // Delta 失敗只留待下一輪，不整月重抓，不洗畫面。
  }finally{
    deltaBusy=false;
  }
  return changed;
}
function scheduleDelta(ms){
  clearTimeout(deltaTimer);
  deltaTimer=setTimeout(async()=>{
    const changed=await pollDelta(false);
    scheduleDelta(changed?ACTIVE_MS:IDLE_MS);
  },ms);
}
function startDelta(){
  if(deltaTimer)return true;
  scheduleDelta(500);
  return true;
}

function ensurePanel(){
  let el=document.getElementById('p79AttendanceV5Status');
  if(el)return el;
  el=document.createElement('div');
  el.id='p79AttendanceV5Status';
  el.className='mt-2 flex flex-wrap items-center gap-2 text-[10px] font-black';
  const sync=document.getElementById('cloudSyncStatus');
  if(sync?.parentElement)sync.parentElement.appendChild(el);
  else document.body.prepend(el);
  return el;
}
function p79LatestCloudActivityAt(){
  let readAt=0;
  try{
    readAt=Number(typeof lastCloudLoadSuccessAt!=='undefined'?lastCloudLoadSuccessAt:0)||0;
  }catch(e){}
  return Math.max(Number(lastDoneAt||0),readAt);
}

function updateUi(){
  const el=ensurePanel();
  const q=readQueue();
  const paused=q.filter(x=>x.paused).length;
  const pending=q.length-paused;
  const latestAt=p79LatestCloudActivityAt();
  const latestText=latestAt
    ? new Date(latestAt).toLocaleTimeString('zh-TW',{hour12:false})
    : '--';

  const total=Math.max(
    1,
    Number(syncBatchTotal||0),
    Number(syncBatchDone||0)+pending+(writing?1:0)
  );
  const currentIndex=Math.min(total,Math.max(1,Number(syncBatchDone||0)+1));
  const nextDescription=pending?desc(q.find(x=>!x.paused)?.payload):'';

  const storageWarning=queueStorage==='memory'?'⚠ 儲存空間不足：待傳資料僅留目前頁面，請勿關閉':queueStorage==='session'?'⚠ 已使用分頁備援保留待傳資料，請等待雲端確認':'';
  const mainState = writing
    ? `✍️ 寫入中 ${currentIndex}/${total}｜${currentOpText}`
    : (pending
        ? `🟠 等待寫入 ${pending} 筆｜下一筆：${nextDescription}`
        : (paused?`🟠 ${paused} 筆已暫停｜等待人工核對，不會自動重送`:(latestAt
            ? `✅ 已同步｜${latestText}`
            : '● 待命｜尚未完成首次雲端作業')));

  const html=`
    ${storageWarning?'<strong class="text-red-700">'+storageWarning+'</strong>':''}
    <span class="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-emerald-700">⚡ V5 即時核心</span>
    <span class="rounded-full border ${(pending||paused)?'border-amber-200 bg-amber-50 text-amber-700':'border-emerald-200 bg-emerald-50 text-emerald-700'} px-2 py-1">${pending?`📤 同步佇列 ${pending} 筆`:paused?`🟠 待核對 ${paused} 筆`:'📤 同步佇列已清空'}</span>
    <span class="rounded-full border ${writing?'border-indigo-200 bg-indigo-50 text-indigo-700':((pending||paused)?'border-amber-200 bg-amber-50 text-amber-700':'border-emerald-200 bg-emerald-50 text-emerald-700')} px-2 py-1">${mainState}</span>
    <span class="rounded-full border border-sky-200 bg-sky-50 px-2 py-1 text-sky-700">📡 即時同步 ${deltaBusy?'讀取中':`監聽正常｜Seq ${lastSeq}`}</span>`;

  const signature=[pending,paused,writing,currentOpText,activeSyncRecordId,syncBatchTotal,syncBatchDone,deltaBusy,lastSeq,latestAt].join('|');
  if(signature!==lastStatusUiSignature){
    el.innerHTML=html;
    lastStatusUiSignature=signature;
  }

  // Status-only timers should never force the header to rerender unchanged.
  // Keep the timeout transition observable even without a data change.
  const opState=window.p79AttendanceOperationState||{};
  const readTimeout=opState.busy===true&&opState.mode==='read'&&
    Date.now()-Number(opState.updatedAt||0)>=90000;
  const cloudSignature=[signature,opState.mode,opState.busy,opState.updatedAt,readTimeout].join('|');
  if(cloudSignature===lastCloudStatusUiSignature)return;
  lastCloudStatusUiSignature=cloudSignature;
  try{
    if(typeof setCloudSyncStatus==='function'){
      const readBusy = opState.busy === true && opState.mode === 'read';
      const readTimedOut = readBusy && (Date.now() - Number(opState.updatedAt || 0) >= 90000);
      // 讀取逾時不可永久佔住「更新中」，失敗也不能顯示假成功。
      if(readTimedOut){
        setCloudSyncStatus('雲端考勤讀取逾時，請重新整理後重試','error','error');
      }else if(readBusy){
        // 有效讀取中由 GET 更新狀態。
      }else if(writing){
        setCloudSyncStatus(`第 ${currentIndex}/${total} 筆｜${currentOpText}`,'loading','write');
      }else if(pending){
        setCloudSyncStatus(`待同步 ${pending} 筆｜下一筆：${nextDescription}`,'warning','idle');
      }else if(paused){
        setCloudSyncStatus(`${paused} 筆修改已暫停，等待核對；不會自動重送`,'warning','idle');
      }else if(opState.mode === 'error'){
        // 最近同步失敗時保留錯誤，直到新的 GET/POST 確實成功。
      }else if(latestAt){
        const prevMode=String(opState.mode||'');
        if(prevMode==='write'){
          setCloudSyncStatus(`雲端考勤已寫入｜${latestText}`,'success','write');
        }else{
          setCloudSyncStatus(`雲端考勤已更新｜${latestText}`,'success','read');
        }
      }else{
        setCloudSyncStatus('目前沒有讀取或寫入','idle','idle');
      }
    }
  }catch(e){}
}

// ---- replace legacy sync API with V5 ----
window.p79V5Enqueue=enqueue;
window.p79V5EnqueueDeleteGroup=enqueueDeleteGroup;
window.p79V5Drain=drain;
window.p79V5DrainFast=drainFast;
window.p79V5StartDelta=startDelta;
window.p79V5PollDelta=pollDelta;
window.p79V5PendingForId=pendingForId;
window.p79V5PrepareAttendanceEdit=p79PrepareAttendanceEdit;
window.p79V5ReviewPausedWrite=p79ReviewPausedAttendanceWrite;
window.p79V5AuditPausedQueue=p79AuditPausedAttendanceQueue;
window.p79V5WithdrawPausedWrites=p79WithdrawPausedAttendanceWrites;
window.p79V5ReadWithdrawnDrafts=p79ReadWithdrawnAttendanceDrafts;
window.p79V5CheckWithdrawnDraft=p79CheckWithdrawnAttendanceDraft;
window.p79V5RestoreWithdrawnDraft=p79RestoreWithdrawnAttendanceDraft;
window.p79V5ApplyPausedReview=p79ApplyPausedAttendanceReview;
window.p79V5QueueInfoForId=queueInfoForId;
window.p79V5ConfirmCloudRecord=confirmCloudRecord;
window.p79V5ConfirmCloudDelete=confirmCloudDelete;
window.p79V5RefreshStatus=updateUi;
window.p79V5ReadPendingQueue=()=>readQueue().map(item=>!writing&&item.state==='syncing'?{...item,state:'pending'}:item);
window.p79V5GetStatus=()=>({
  queueStorage,
  writing,
  pending:readQueue().length,
  runnable:readQueue().filter(x=>!x.paused).length,
  paused:readQueue().filter(x=>x.paused).length,
  currentOpText,
  activeSyncRecordId,
  syncBatchTotal,
  syncBatchDone,
  deltaBusy,
  lastSeq,
  lastDoneAt,
  cloudActivityAt:p79LatestCloudActivityAt()
});


function p79CompleteLocalFirstEdit(item,data){
  const callback=p79LocalFirstEditCallbacks.get(item.key);
  if(!callback||!samePayload(callback.payload,item.payload))return;
  p79LocalFirstEditCallbacks.delete(item.key);
  try{callback.onSuccess?.(data)}catch(e){}
  if(callback.successMsg)try{showToast(callback.successMsg,'success')}catch(e){}
}
async function submitAttendanceWrite(payload,successMsg,onSuccess,onError){
  const recordId = payload?.record?.id ?? payload?.id;

  // 非考勤寫入交還舊系統；V5 只接管考勤。
  if(!isV5AttendanceWrite(payload)){
    if(typeof window.p79LegacyPostToCloud==='function'){
      return window.p79LegacyPostToCloud(payload,successMsg,onSuccess,onError);
    }
    return {ok:false,error:'非考勤寫入未由 V5 處理'};
  }

  const pausedItem=readQueue().find(x=>x.paused&&x.key===opKey(payload)&&samePayload(x.payload,payload));
  if(pausedItem){
    const reason=String(pausedItem.lastError||'此修改已暫停，請核對雲端時間後重新修改');
    if(typeof onError==='function')try{onError(reason)}catch(e){}
    updateUi();return {ok:false,queued:true,paused:true,error:reason};
  }
  // Manual UI corrections already applied the local record. Persist an immutable
  // intent first, return the queued receipt immediately, and verify in the drain.
  // Imports, explicit reconciliation and live employee punches keep their ACK path.
  if(payload?.p79LocalFirst===true&&['updateRecord','editRecord'].includes(String(payload.action||''))){
    const snapshot=JSON.parse(JSON.stringify(payload));
    enqueue(snapshot);
    const key=opKey(snapshot);
    const queued=readQueue().some(x=>x.key===key&&samePayload(x.payload,snapshot));
    if(!queued||(typeof queueStorage!=='undefined'&&queueStorage==='memory')){
      const reason='本機儲存空間不足，修改暫留目前頁面；請勿關閉，系統仍會嘗試同步';
      try{showToast(reason,'warning')}catch(e){}
      if(!writing)setTimeout(()=>drain(false),0);
      if(typeof onError==='function')try{onError(reason)}catch(e){}
      return {ok:false,queued,localSaved:false,error:reason};
    }
    p79LocalFirstEditCallbacks.set(key,{payload:snapshot,onSuccess,successMsg});
    currentOpText='本機已儲存，等待背景同步';
    updateUi();
    if(!writing)setTimeout(()=>drain(false),0);
    return {ok:true,queued:true,localSaved:true,cloudConfirmed:false};
  }
  // 沒有其他 writer 時直接送 GAS。
  if(!writing && navigator.onLine !== false&&
      !readQueue().some(x=>Number(x.prewriteBusyUntil||0)>Date.now()||(!x.paused&&x.key===opKey(payload)&&samePayload(x.payload,payload)&&Number(x.nextRetryAt||0)>Date.now()))&&
      !p79OrderedReadyQueue(readQueue(),false,Date.now()).some(x=>p79PunchUploadPriority(x)<p79PunchUploadPriority({payload}))){
    enqueue(payload);
    writing=true;
    syncBatchTotal=Math.max(1,readQueue().length);
    syncBatchDone=0;
    syncBatchStartedAt=Date.now();
    activeSyncRecordId=recordId!=null?String(recordId):'';
    currentOpText=desc(payload);
    updateUi();

    try{
      const data=await p79SendAttendanceInBrowserLane(payload,45000,opKey(payload));
      const latestConfirmed=remove(opKey(payload),payload);
      // 保留未讀 Delta，讓其他人的同時修改仍可同步。

      if(recordId!=null&&latestConfirmed){
        try{markRecentAttendanceMutationCloudConfirmed?.(recordId)}catch(e){}
      }

      if(String(payload?.action||'')==='deleteRecord'){
        try{confirmCloudDelete(recordId);window.p79ApplyConfirmedAttendanceDelete?.(recordId)}catch(e){}
      }
      syncBatchDone++;
      lastDoneAt=Date.now();
      currentOpText='同步完成';
      activeSyncRecordId='';

      const renderConfirmedViews=()=>{
        try{p79RenderOnlyVisibleAttendanceView?.()}catch(e){}
        try{renderAdminRecordsTable?.()}catch(e){}
        try{renderAdminLiveTable?.()}catch(e){}
      };
      const employeePunch=['queueEmployeePunch','persistEmployeePunch'].includes(String(payload?.action||'')) ||
        (String(payload?.action||'')==='addRecord' && ['employee-punch','mobile-punch'].includes(String(payload?.record?.source||'').toLowerCase()));
      if(employeePunch){
        // send() has already validated the actual cloud receipt. Paint it before large tables.
        if(typeof onSuccess==='function')try{onSuccess(data)}catch(e){}
        if(successMsg)try{showToast(successMsg,'success')}catch(e){}
        if(typeof window!=='undefined' && typeof window.requestAnimationFrame==='function'){
          window.requestAnimationFrame(()=>setTimeout(renderConfirmedViews,0));
        }else setTimeout(renderConfirmedViews,0);
      }else{
        renderConfirmedViews();
        if(successMsg)try{showToast(successMsg,'success')}catch(e){}
        if(typeof onSuccess==='function')try{onSuccess(data)}catch(e){}
      }

      // 直送完成後再補傳之前失敗的考勤。
      setTimeout(()=>drain(false),0);
      return data;
    }catch(err){
      const reason=String(err?.message||err||'雲端寫入失敗');
      const current=readQueue().find(x=>x.key===opKey(payload));
      if(current&&(current.paused||!samePayload(current.payload,payload)))return {ok:false,queued:true,error:reason};

      if(err?.retryable===false && err?.duplicatePunch===true){
        remove(opKey(payload),payload);
        const rid=recordId!=null?String(recordId):'';
        if(rid){
          rejectedPunchById.set(rid, reason);
          try{window.p79HandleRejectedPunch?.(rid,reason);}catch(e){}
          records=(Array.isArray(records)?records:[]).filter(r=>String(r?.id??'')!==rid);
          try{removeAttendanceRecordsFromArchive?.([rid])}catch(e){}
          try{forgetRecentAttendanceMutation?.(rid)}catch(e){}
          try{
            if(typeof window.p79ScheduleAttendancePersist==='function')window.p79ScheduleAttendancePersist();
            else saveRecords?.();
          }catch(e){}
        }
        try{updateHomeClockInButtonState?.()}catch(e){}
        try{renderEmpHistoryTable?.()}catch(e){}
        try{p79RenderOnlyVisibleAttendanceView?.()}catch(e){}
        currentOpText='重複刷卡已阻擋';
        updateUi();
        if(typeof onError==='function'){
          try{onError(reason)}catch(e){}
        }else{
          try{showToast(reason,'warning')}catch(e){}
        }
        return {ok:false,queued:false,duplicatePunch:err?.duplicatePunch===true,error:reason};
      }

      // 直送前已持久化；失敗時不能用舊 payload 覆蓋使用者後續修改。
      if(current){
        current.attempts=Number(current.attempts||0)+(err?.browserLaneDeferred===true?0:1);
        const retryHold=p79TrackAttendanceCloudFailure(current,err);
        current.lastError=reason;current.lastFailureRetryable=err?.retryable!==false;current.state='pending';
        current.prewriteBusyUntil=(p79ExplicitPrewriteBusy(err)||err?.attendancePreflightBusy===true)?Date.now()+Math.max(5000,Number(err?.serverData?.retryAfterMs)||0):0;
        current.paused=err?.browserLaneDeferred!==true&&(retryHold||p79PauseAttendanceWrite(payload,err,current.attempts));
        current.nextRetryAt=current.paused?Number.MAX_SAFE_INTEGER:Date.now()+(err?.browserLaneDeferred===true?5000+Math.floor(Math.random()*5000):p79AttendanceRetryDelay(payload,current.attempts,err));
        saveQueue(readQueue().map(x=>x.key===current.key&&samePayload(x.payload,payload)?current:x));
      }
      currentOpText=current?.paused?'已暫停，等待核對':'等待自動重試';
      updateUi();

      if(typeof onError==='function'){
        try{onError(reason)}catch(e){}
      }else{
        try{showToast(current?.paused?'修改已暫停；請核對雲端時間後重新修改，原修改內容保留':'雲端暫時未完成，這筆考勤已保留並會自動重試','warning')}catch(e){}
      }
      return {ok:false,queued:true,paused:!!current?.paused,error:reason};
    }finally{
      writing=false;
      if(lastDoneAt)scheduleDelta(100);
      activeSyncRecordId='';
      updateUi();
    }
  }

  // 已有另一筆考勤寫入中，才排入唯一 V5 outbox。
  enqueue(payload);
  if(!writing)setTimeout(()=>drain(false),0);
  currentOpText='等待前一筆完成';
  updateUi();
  return {ok:true,queued:true};
}

window.p79V5SubmitAttendanceWrite=submitAttendanceWrite;

// Preserve the original non-attendance writer before replacing the global entry point.
if(!window.p79LegacyPostToCloud && typeof window.postToCloud==='function'){
  window.p79LegacyPostToCloud=window.postToCloud;
}
window.postToCloud=async function(payload,successMsg,onSuccess,onError){
  return submitAttendanceWrite(payload,successMsg,onSuccess,onError);
};

window.flushCloudOutbox=function(force=false){return drain(force)};
window.startAttendanceRevisionWatch=function(){return startDelta()};
window.checkAttendanceCloudRevision=async function(){return false};
window.pollAttendanceDelta=pollDelta;
window.startAttendanceDeltaWatch=startDelta;

// 一般員工手機打卡也統一進 V5 單一寫入通道。


// 舊版佇列已不負責寫入，但仍保留內容供人工安全核對。
// 不能在每次進入考勤頁時清除舊版待同步資料，以免未核對的補卡遺失。

// PORT79 V5 已核實刪除請求一次性整理（2026-10-10）。
// 以上 5 個 ID 已在正式 GPS考勤資料庫驗證：
// 「考勤永久刪除保護索引」有 ID、「考勤紀錄」主表沒有 ID。
// 只解除這 5 筆已完成的 deleteRecord 本機重試，不觸碰其他雲端/個人 Drive。
// 歷史歸檔實體清除狀態仍須由後端維護，不以這段本機整理冒充已清除歷史歸檔。
const PORT79_VERIFIED_DELETED_IDS_20261010 = new Set(["1791597999970","1791599671136","1791597605356","1791599649935","1791597922198"]);
function p79PruneVerifiedDeletedRecordRetries20261010(){
  if(writing)return 0;
  try{
    const raw=localStorage.getItem(OUTBOX_KEY);
    if(!raw)return 0;
    const queue=JSON.parse(raw);
    if(!Array.isArray(queue))return 0;  // 格式異常時絕不覆寫
    const keep=queue.filter(item=>{
      const payload=item?.payload;
      return !(String(payload?.action||'')==='deleteRecord' &&
        PORT79_VERIFIED_DELETED_IDS_20261010.has(String(payload?.id??payload?.record?.id??'').trim()));
    });
    const removed=queue.length-keep.length;
    if(!removed)return 0;
    localStorage.setItem(OUTBOX_KEY,JSON.stringify(keep));
    lastDoneAt=Date.now();
    currentOpText='已核實刪除的舊請求已整理';
    console.info('[PORT79] 已從本機同步佇列移除經正式永久刪除索引核對的請求：'+removed+' 筆');
    updateUi();
    return removed;
  }catch(e){
    console.warn('[PORT79] 已核實刪除佇列整理未完成，保留所有原始待同步資料',e);
    return 0;
  }
}
window.p79PruneVerifiedDeletedRecordRetries20261010=p79PruneVerifiedDeletedRecordRetries20261010;

function p79ResumeTransientAttendanceEdits(){
  const q=readQueue();let changed=false;
  for(const item of q){
    if(!item?.paused||item.retryHold===true||!['updateRecord','editRecord'].includes(String(item.payload?.action||'')))continue;
    // Only known transport/lock failures. Unknown, withdrawn and conflict drafts stay paused.
    if(item.lastFailureRetryable===false||!p79TransientAttendanceError(item.lastError))continue;
    if(!/^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}/.test(String(item.payload.originalTimeStr||'')))continue;
    item.paused=false;item.state='pending';item.nextRetryAt=Date.now()+1500;
    item.autoResumedTransientAt=Date.now();changed=true;
  }
  if(changed)saveQueue(q);
}
// Recheck held transport errors, at most one guarded retry per cooldown.
function p79RearmHeldAttendanceEdit(now=Date.now()){
 const q=readQueue();
 const item=q.find(x=>x?.paused&&x.retryHold===true&&
  ['updateRecord','editRecord'].includes(String(x.payload?.action||''))&&
  x.lastFailureRetryable!==false&&p79TransientAttendanceError(x.lastError)&&
  /^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}/.test(String(x.payload?.originalTimeStr||''))&&
  Number(x.retryRecoveryAt||0)<=now);
 if(!item)return false;
 item.cloudFailureStreak=Math.max(6,Number(item.cloudFailureStreak)||0);
 item.retryRecoveryAt=now+15*60*1000;
 item.paused=false;item.state='pending';item.nextRetryAt=now;
 saveQueue(q);return true;
}
let p79DuplicateRecoveryBusy=false,p79DuplicateProbeAt=0;
async function p79ResumeIdenticalDuplicateEdits(){
 if(p79DuplicateRecoveryBusy||writing||navigator.onLine===false||!token()||!gasUrl()||Date.now()<p79DuplicateProbeAt)return false;
 const eligible=x=>x?.paused&&['updateRecord','editRecord'].includes(String(x.payload?.action||''))&&
  /正式主表有多筆共用紀錄編號|相同考勤重複修復尚未部署至雲端/.test(String(x.lastError||''))&&
  x.duplicateRecoveryVersion!=='20261126-v3';
 if(!readQueue().some(eligible))return false;
 p79DuplicateRecoveryBusy=true;p79DuplicateProbeAt=Date.now()+5*60*1000;
 const endpoint=gasUrl(),access=token(),ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);
 try{
  const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'pingPost'}),cache:'no-store',signal:ctrl.signal});
  const data=await response.json();
  if(!response.ok||data?.ok!==true||Number(data.attendanceIdenticalEditVersion)<1||!Number.isFinite(Number(data.attendanceIdenticalEditVersion))||gasUrl()!==endpoint||token()!==access||writing)return false;
  const q=readQueue(),item=q.find(eligible);if(!item)return false;
  // send() still reads all physical records and rejects non-identical collisions.
  item.duplicateRecoveryVersion='20261126-v3';
  item.paused=false;item.state='pending';item.nextRetryAt=Date.now();
  saveQueue(q);return true;
 }catch(_){return false}finally{clearTimeout(timer);p79DuplicateRecoveryBusy=false;}
}
async function p79RecoverBlockedAttendanceEdits(){
 if(writing||navigator.onLine===false||!token()||!gasUrl())return;
 if(p79RearmHeldAttendanceEdit()){void drain(false);return;}
 if(await p79ResumeIdenticalDuplicateEdits())void drain(false);
}
function p79ShortenTransientEditRetryWait(){
  const q=readQueue(),now=Date.now();let changed=false;
  for(const item of q){
    if(item?.paused||item?.state==='syncing'||!['updateRecord','editRecord'].includes(String(item?.payload?.action||'')))continue;
    if(item.lastFailureRetryable===false||!p79TransientAttendanceError(item.lastError))continue;
    if(Number(item.nextRetryAt||0)>now+30000){item.nextRetryAt=now+30000;changed=true;}
  }
  if(changed)saveQueue(q);
}
function p79ShortenOldPunchRetryWait(){
  // 只修正舊版留下的過長 nextRetryAt；保留所有 payload/ID/attempts，不重送 paused 項目。
  const q=readQueue(), now=Date.now();
  let updated=false;
  for(const item of q){
    const action=String(item?.payload?.action||'');
    if(item?.paused || !['addRecord','queueEmployeePunch','persistEmployeePunch'].includes(action))continue;
    if(Number(item.nextRetryAt||0)>now+30000){item.nextRetryAt=now+30000;updated=true;}
  }
  if(updated)saveQueue(q);
}
document.addEventListener('DOMContentLoaded',()=>{
  p79PruneVerifiedDeletedRecordRetries20261010();
  p79ResumeTransientAttendanceEdits();
  void p79RecoverBlockedAttendanceEdits();
  p79ShortenTransientEditRetryWait();
  p79ShortenOldPunchRetryWait();
  updateUi();
  startDelta();
  drain(false);
  setInterval(()=>{if(document.visibilityState==='visible')updateUi();},15000);
},{once:true});
window.addEventListener('online',()=>{drain(true);pollDelta(true)});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){p79ShortenTransientEditRetryWait();drain(false);pollDelta(true)}
});
setInterval(()=>{if(!writing&&readQueue().some(x=>!x.paused))drain(false)},5000);
setInterval(()=>{if(!document.hidden)void p79RecoverBlockedAttendanceEdits();},60000);


// ----- V5.4 HARD BRIDGE -----
// 保留非考勤舊 API；任何考勤寫入若繞過 postToCloud，仍會被攔回 V5。
if(!window.p79LegacyPerformCloudRequest && typeof window.performCloudRequest==='function'){
  window.p79LegacyPerformCloudRequest=window.performCloudRequest;
}
if(!window.p79LegacyEnqueueCloudOperation && typeof window.enqueueCloudOperation==='function'){
  window.p79LegacyEnqueueCloudOperation=window.enqueueCloudOperation;
}
window.performCloudRequest=async function(payload,timeoutMs=0){
  if(isV5AttendanceWrite(payload)){
    return submitAttendanceWrite(payload,'',null,null);
  }
  if(typeof window.p79LegacyPerformCloudRequest==='function'){
    return window.p79LegacyPerformCloudRequest(payload,timeoutMs);
  }
  return {ok:false,error:'無可用雲端 API'};
};

window.enqueueCloudOperation=function(payload,scheduleRetry=true){
  if(isV5AttendanceWrite(payload)){
    enqueue(payload);
    if(scheduleRetry) setTimeout(()=>drain(false),0);
    return true;
  }
  if(typeof window.p79LegacyEnqueueCloudOperation==='function'){
    return window.p79LegacyEnqueueCloudOperation(payload,scheduleRetry);
  }
  return false;
};

window.flushCloudOutbox=async function(force=false){
  // The badge aggregates both queues. Drain legacy work first, then V5, so
  // tapping the badge cannot report "nothing pending" for a V5-only queue.
  const legacy=window.p79LegacyFlushCloudOutbox;
  if(typeof legacy==='function'&&legacy!==window.flushCloudOutbox){
    const legacyDone=await legacy(force);
    if(legacyDone===false)return false;
  }
  return drain(force);
};

window.postRealtimePunchToCloud=function(record,successMsg,onPersistSuccess,onError){
  return submitAttendanceWrite(
    {action:'addRecord',record},
    successMsg,
    data=>{try{onPersistSuccess?.(data)}catch(e){}},
    onError
  );
};

})();


// Immediate, visible feedback for the existing guarded punch flow; never claims persistence.
(function installPunchInstantFeedback(){
 if(window.p79PunchInstantFeedbackInstalled || typeof window.p79SetPunchProgress!=='function')return;
 window.p79PunchInstantFeedbackInstalled=true;
 const original=window.p79SetPunchProgress;
 window.p79SetPunchProgress=function(message){
  const result=original.apply(this,arguments);
  let banner=document.getElementById('p79PunchInstantFeedback');
  if(message && !banner){
   banner=document.createElement('div');banner.id='p79PunchInstantFeedback';
   banner.setAttribute('role','status');banner.setAttribute('aria-live','polite');
   banner.style.cssText='position:fixed;top:max(12px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:10000;width:max-content;max-width:calc(100vw - 24px);padding:14px 18px;border-radius:14px;background:#312e81;color:#fff;box-shadow:0 8px 30px #0004;font-size:16px;font-weight:700;line-height:1.5;pointer-events:none';
   document.body.appendChild(banner);
  }
  if(banner){banner.textContent=message?'打卡處理中｜'+message:'';banner.style.display=message?'block':'none';}
  return result;
 };
})();
