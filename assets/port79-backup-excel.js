/* One-click readable cloud + current-computer Excel backup. No credentials exported. */
(function(g){
'use strict';
const d=g.document;
let readyDownload=null,boundDownload=null;
const EXCEL_RETRY_DELAYS=[3000,8000],EXCEL_STEP_BUDGET=180000,EXCEL_WORKERS=2;
const downloadLockedTitle='全部備份及壓縮檔檢查完成後才能下載';
function downloadButton(){
 let b=d.getElementById('p79BackupDownload');
 if(!b){b=d.createElement('button');b.id='p79BackupDownload';b.type='button';b.textContent='下載';d.getElementById('p79AllBackupButton')?.insertAdjacentElement('afterend',b);}
 if(b!==boundDownload){
  boundDownload=b;
  b.addEventListener('click',()=>{
   if(!refreshDownload())return;
   const a=d.createElement('a');a.href=readyDownload.url;a.download=readyDownload.name;d.body.append(a);a.click();a.remove();
   state('雲端Excel：已保存｜電腦端：已開始下載 '+readyDownload.name+'，請以瀏覽器下載完成為準；可再次按「下載」。');
  });
 }
 return b;
}
function syncDownload(){
 const enabled=!!readyDownload&&!g.Port79AllBackup?.isBusy?.();
 for(const b of [downloadButton(),d.getElementById('p79BackupDialogDownload')]){
  if(b){b.hidden=false;b.disabled=!enabled;b.title=enabled?readyDownload.name:downloadLockedTitle;}
 }
 return enabled;
}
function clearDownload(){
 if(readyDownload)g.URL.revokeObjectURL(readyDownload.url);
 readyDownload=null;syncDownload();
 const diagnostic=d.getElementById('p79BackupErrorDetails');if(diagnostic)diagnostic.hidden=true;
}
function refreshDownload(){
 if(!allowed()||(readyDownload&&!readyDownload.same())){clearDownload();return false;}
 return syncDownload();
}
function offerDownload(blob,c){
 clearDownload();
 const name='79號碼頭完整備份_'+stamp()+'.zip',url=g.URL.createObjectURL(blob);
 readyDownload={url,name,same:c.same};
 refreshDownload();
}
async function validateArchive(blob){
 if(!blob||blob.size<22)throw Error('壓縮檔尚未完整產生，未提供下載');
 const data=await blob.arrayBuffer(),head=new Uint8Array(data,0,4);if(head[0]!==80||head[1]!==75||head[2]!==3||head[3]!==4)throw Error('壓縮檔格式錯誤，未提供下載');
 const check=await g.JSZip.loadAsync(data,{checkCRC32:true}),files=Object.values(check.files).filter(f=>!f.dir);
 if(!files.length||files.some(f=>!/^20\d{2}-(?:0[1-9]|1[0-2])\.xlsx$/.test(f.name)))throw Error('壓縮檔內容不完整，未提供下載');
 return check;
}
const labels={personnel:'人資',attendance:'出勤',schedule:'排班',leave:'請假',overtime:'加班',workhours:'工時',efficiency:'作業效率',vessel:'船舶',sailing:'船期',audit:'系統稽核',gate:'碼頭進出站',routes:'碼頭航線',yard:'碼頭儲量'};
const columns={empId:'工號',name:'姓名',date:'日期',month:'月份',year:'年度',records:'明細',shipMasters:'船舶主檔',employees:'人員',schedules:'班表',schedule:'排班',assignments:'人員分組',groups:'組別',workDate:'作業日期',workingNo:'作業編號',vessel:'船名',shift:'班別',startTime:'開始時間',endTime:'結束時間',containers:'櫃量',hours:'時數',rows:'資料列',data:'資料',fileName:'檔名',updatedAt:'更新時間',savedAt:'保存時間',systemEmployees:'系統人員'};
function allowed(){try{const s=JSON.parse(g.sessionStorage.getItem('port79_user_session')||'null');return !!s&&!s.punchOnly&&String(s.adminRole||s.role).toLowerCase()==='superadmin';}catch(_){return false;}}
function secret(k){return /密碼|password|passhash|salt|token|secret|credential|apiKey|cookie/i.test(k);}
function clean(x){if(Array.isArray(x))return x.map(clean);if(x&&typeof x==='object'){const out={};for(const k of Object.keys(x))if(!secret(k))out[k]=clean(x[k]);return out;}return x;}
function state(text){let n=d.getElementById('p79BackupExcelStatus');if(!n){n=d.createElement('div');n.id='p79BackupExcelStatus';n.setAttribute('role','status');d.getElementById('p79AllBackupFeedback')?.append(n);}n.textContent=text;const dialogStatus=d.getElementById('p79BackupDialogExcelStatus');if(dialogStatus){dialogStatus.hidden=!text;dialogStatus.textContent=text;}}
function stamp(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date()).replace(/[-: ]/g,'');}
function bytes(s){return Uint8Array.from(g.atob(s),c=>c.charCodeAt(0));}
function base64(b){let s='';const v=new Uint8Array(b);for(let i=0;i<v.length;i+=16384)s+=String.fromCharCode(...v.subarray(i,i+16384));return g.btoa(s);}
async function hash(b){return Array.from(new Uint8Array(await g.crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');}
async function prepare(){
 clearDownload();
 if(!allowed())throw Error('僅超級管理員可查看及執行備份');
 if(!g.XLSX||!g.JSZip)throw Error('Excel備份元件尚未載入，請稍後再試');
 state('正在準備本次雲端與電腦端Excel備份…');
 // Do not create an empty destination file before a long cloud backup finishes.
 return {handle:null};
}
function errorScope(payload){const category=payload.phase==='local'?'電腦端資料':labels[payload.type]||'備份資料';const steps={local:'上傳本機Excel雲端副本',list:'讀取雲端Excel來源清單',complete:'核對雲端Excel完成結果'};return category+'｜'+(steps[payload.phase]||'雲端匯出及下載Excel')+(Number.isInteger(payload.index)?'｜第'+(payload.index+1)+(payload._total?'/'+payload._total:'')+'份檔案':'');}
function rawError(error){return String(error?.message||error).replace(/([?&](?:gcToken|token|key|access_token)=)[^&\s]+/gi,'$1[已隱藏]').replace(/Bearer\s+[^\s]+/gi,'Bearer [已隱藏]').slice(0,1400);}
function diagnose(payload,error,attempt){
 const at=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'short',timeStyle:'medium'}).format(new Date());
 const scope=errorScope(payload),raw=rawError(error);let details=d.getElementById('p79BackupErrorDetails');
 if(!details){details=d.createElement('details');details.id='p79BackupErrorDetails';details.setAttribute('data-p79-raw-error','true');const title=d.createElement('summary');title.textContent='備份錯誤明細（分類、步驟及原始回應）';details.append(title);d.getElementById('p79AllBackupFeedback')?.append(details);}
 details.hidden=false;let pre=details.querySelector('pre');if(!pre){pre=d.createElement('pre');pre.style.whiteSpace='pre-wrap';details.append(pre);}pre.textContent='時間：'+at+'（台灣時間）\n位置：'+scope+'\n狀態：'+(attempt?'準備自動重試 '+attempt+'/'+EXCEL_RETRY_DELAYS.length:'已停止，尚未確認完成')+'\n錯誤類型：'+String(error.name||'Error')+(error.httpStatus?'\nHTTP：'+error.httpStatus:'')+'\n原始錯誤：'+raw;
 error.backupScope=scope;return scope+'｜'+raw;
}
async function callOnce(c,payload,timeout=EXCEL_STEP_BUDGET){
 if(!c.same())throw Error('登入已變更，已停止Excel備份');
 const ctrl=new AbortController();let timer;
 const deadline=new Promise((_,reject)=>{timer=g.setTimeout(()=>{reject(Object.assign(Error('Excel 雲端連線逾時，原備份保留'),{name:'TimeoutError',transient:true}));ctrl.abort();},timeout);});
 try{return await Promise.race([(async()=>{
  const r=await g.fetch(c.endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({...payload,action:'historyBackupExcel',gcToken:c.token}),signal:ctrl.signal,redirect:'follow',cache:'no-store'});
  let result;try{result=await r.json();}catch(e){throw Object.assign(Error('雲端回應未完整傳回，將重新核對相同Excel'),{transient:true,httpStatus:r.status});}if(!c.same())throw Error('登入已變更，未套用備份結果');
  if(!r.ok||result.ok!==true)throw Object.assign(Error(String(result.error||'Excel備份未完成')),{httpStatus:r.status,serverRejected:result.ok===false,transient:[408,429,500,502,503,504].includes(r.status)});
  return result;
 })(),deadline]);}finally{g.clearTimeout(timer);}
}
function transient(error){
 if(error.serverRejected&&!error.transient)return /Excel正在產生|Excel備份正在準備|備份資料夾正在準備/.test(error.message);
 return !!error.transient||['AbortError','TimeoutError','TypeError'].includes(error.name)||/Failed to fetch|NetworkError|Load failed|網路連線失敗|連線逾時|網路連線中斷|回應未完整傳回/i.test(error.message);
}
async function call(c,payload,total,notify=state,mayContinue=()=>true){
 const scopePayload={...payload,_total:total},started=Date.now();
 for(let attempt=0;;attempt++){
  try{return await callOnce(c,payload,Math.max(1,EXCEL_STEP_BUDGET-(Date.now()-started)));}catch(error){
   if(!c.same()||!allowed())throw error;
   // A full timeout is not a reason to wait another three minutes, repeatedly.
   // The server's immutable source receipt protects the same file on continuation.
   const delay=EXCEL_RETRY_DELAYS[attempt],retry=error.name!=='TimeoutError'&&transient(error)&&
    Number.isFinite(delay)&&Date.now()-started+delay<EXCEL_STEP_BUDGET&&mayContinue();
   diagnose(scopePayload,error,retry?attempt+1:0);if(!retry)throw error;
   notify(errorScope(scopePayload)+'｜'+delay/1000+'秒後自動重試（'+(attempt+1)+'/'+EXCEL_RETRY_DELAYS.length+'），已完成項目保留…');
   await new Promise(resolve=>g.setTimeout(resolve,delay));
   if(!c.same()||!allowed())throw Error('登入已變更，已停止Excel備份');
   if(!mayContinue()||Date.now()-started>=EXCEL_STEP_BUDGET)throw error;
  }
 }
}
async function localData(c){
 if(!allowed()||!c.same())throw Error('僅超級管理員可讀取本機備份資料');
 const out={備份說明:[{備份時間:new Date().toISOString(),登入工號:c.actor,資料範圍:'雲端完整備份另列；本檔包含目前瀏覽器的本機資料與待同步資料，不含其他電腦未上傳資料。'}]};
 const cache=g.Port79DataCache;
 if(cache?.all){const viewer=cache.viewerKey();for(const row of await cache.all()){
  if(!row?.key?.startsWith(viewer+'|')||!['api','system'].includes(row.kind)||!row.data||row.cacheEndpoint&&row.cacheEndpoint!==c.endpoint)continue;
  out['快取_'+(labels[row.system]||({hr:'人資',history:'歷史資料'}[row.system])||'系統')+'_'+Object.keys(out).length]=clean(row.data);
 }}
 const keys={gc_groups_v1:'船舶組別',gc_assign_v1:'船舶人員分組',gc_records_v1:'船舶作業明細',gc_ship_masters_v1:'船舶主檔',gc_system_employees_v2:'船舶系統人員',gc_ship_manual_overrides_v3:'船舶手動設定',gc_monthly_manual_corrections_v1:'船舶月報修正',gc_queue_v1:'船舶待同步資料',sp_config_v5:'系統設定'};
 for(const [key,label] of Object.entries(keys)){const raw=g.localStorage.getItem(key);if(raw){try{out[label]=clean(JSON.parse(raw));}catch(_){throw Error(label+'無法解析，未標記電腦端完整備份');}}}
 const suffix=encodeURIComponent(String(c.actor).slice(0,120));
 if(g.Port79YardAccountSync?.read){const yard=await g.Port79YardAccountSync.read(suffix);if(yard)out.碼頭儲量=clean(yard);}
 for(const [prefix,label] of [['p79_yard_private_v1_','碼頭儲量'],['p79_yard_capacity_overrides_v1_','碼頭容量'],['p79_yard_allowed_container_counts_v1_','碼頭容許櫃量']]){
  const raw=g.localStorage.getItem(prefix+suffix);if(raw){try{const data=clean(JSON.parse(raw));if(label==='碼頭儲量'&&out[label]){if(JSON.stringify(out[label])!==JSON.stringify(data))out.碼頭儲量舊快取=data;}else out[label]=data;}catch(_){throw Error(label+'本機資料無法解析');}}
 }
 if(g.localStorage.getItem('gc_queue_storage_v2')==='indexeddb'&&!g.indexedDB?.databases)throw Error('此瀏覽器無法完整核對待同步資料，未標記電腦端完成');
 if(g.indexedDB?.databases){const dbs=await g.indexedDB.databases();if(dbs.some(x=>x.name==='port79_efficiency_durable_v1')){
  const queue=await new Promise((resolve,reject)=>{const r=g.indexedDB.open('port79_efficiency_durable_v1');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result;try{const tx=db.transaction('state','readonly'),q=tx.objectStore('state').get('pending-queue');q.onerror=()=>{db.close();reject(q.error);};q.onsuccess=()=>{db.close();resolve(clean(q.result||[]));};}catch(e){db.close();reject(e);}};});
  if(out.船舶待同步資料&&JSON.stringify(out.船舶待同步資料)!==JSON.stringify(queue))out.船舶待同步資料舊快取=out.船舶待同步資料;
  out.船舶待同步資料=queue;
 }}
 if(!c.same())throw Error('登入已變更，未匯出本機資料');return out;
}
function workbook(data){
 const X=g.XLSX,book=X.utils.book_new(),long=[];let seq=0;
 function append(name,rows){
  if(rows.length>1048576)throw Error('本機資料超出單一Excel工作表容量，未截斷資料');
  rows=rows.map((row,r)=>row.map((value,c)=>{const s=value==null?'':typeof value==='object'?JSON.stringify(value):value;if(typeof s==='string'&&s.length>32000){for(let i=0;i<s.length;i+=30000)long.push([name,r+1,c+1,i/30000+1,s.slice(i,i+30000)]);return '完整內容請見「長文字明細」';}return s;}));
  const sh=X.utils.aoa_to_sheet(rows);sh['!cols']=Array.from({length:rows.reduce((n,r)=>Math.max(n,r.length),1)},()=>({wch:22}));X.utils.book_append_sheet(book,sh,(String(++seq)+'_'+name).replace(/[\[\]*?:/\\]/g,'_').slice(0,31));
 }
 function flat(obj,prefix='',result={}){for(const [k,v]of Object.entries(obj||{})){const key=prefix+(columns[k]||k);if(v&&typeof v==='object'&&!Array.isArray(v))flat(v,key+'・',result);else result[key]=Array.isArray(v)?JSON.stringify(v):v;}return result;}
 function add(name,value){
  if(Array.isArray(value)){const list=value.map(x=>x&&typeof x==='object'&&!Array.isArray(x)?flat(x):{資料:x});const cols=[...new Set(list.flatMap(Object.keys))];append(name,[cols.length?cols:['資料']].concat(list.map(r=>cols.map(k=>r[k]??''))));}
  else if(value&&typeof value==='object'){const scalars=[];for(const [k,v]of Object.entries(value)){if(v&&typeof v==='object')add(name+'_'+(columns[k]||k),v);else scalars.push([columns[k]||k,v]);}if(scalars.length)append(name,[['欄位','內容'],...scalars]);}
  else append(name,[['內容'],[value]]);
 }
 for(const [name,value]of Object.entries(clean(data)))add(name,value);
 if(long.length)append('長文字明細',[['來源','列號','欄號','分段','完整文字'],...long]);
 return new Uint8Array(X.write(book,{bookType:'xlsx',type:'array',compression:true}));
}
// GAS rejects a single oversized base64 workbook before reading its content.
// Split an oversized readable workbook into multiple valid, smaller XLSX files;
// never silently discard sheets, rows, or long-text continuations.
const LOCAL_EXCEL_PART_LIMIT=4*1024*1024;
function localWorkbookParts(source){
 const original=source instanceof Uint8Array?source:new Uint8Array(source);
 if(original.length<=LOCAL_EXCEL_PART_LIMIT)return [original];
 const X=g.XLSX;
 if(typeof X.read!=='function'||typeof X.utils.sheet_to_json!=='function')throw Error('Excel分冊元件尚未載入，未建立不完整備份');
 const book=X.read(original,{type:'array'});
 const pending=book.SheetNames.map(name=>({name,rows:X.utils.sheet_to_json(book.Sheets[name],{header:1,raw:true,defval:''})}));
 if(!pending.length)throw Error('本機Excel沒有可核對的工作表');
 const pieces=[];
 function encode(group){
  const part=X.utils.book_new(),used=new Set();
  group.forEach((fragment,index)=>{
   const base=String(fragment.name||'本機資料').replace(/[\[\]*?:/\\]/g,'_').slice(0,31);
   let name=base,n=1;
   while(used.has(name)){n++;name=base.slice(0,27)+'_'+n;}
   used.add(name);
   X.utils.book_append_sheet(part,X.utils.aoa_to_sheet(fragment.rows),name);
  });
  return new Uint8Array(X.write(part,{bookType:'xlsx',type:'array',compression:true}));
 }
 let scans=0;
 while(pending.length){
  if(++scans>1024)throw Error('本機Excel分冊超出安全處理上限，資料保留未上傳');
  const frag=pending.shift(),file=encode([frag]);
  if(file.length<=LOCAL_EXCEL_PART_LIMIT){pieces.push(frag);continue;}
  // Every split repeats its column heading, and otherwise preserves every row.
  if(frag.rows.length<=2)throw Error('本機Excel單列資料超過雲端上傳限制，資料保留未上傳');
  const half=Math.floor((frag.rows.length-1)/2),header=frag.rows[0];
  pending.unshift({name:frag.name,rows:[header,...frag.rows.slice(1+half)]});
  pending.unshift({name:frag.name,rows:[header,...frag.rows.slice(1,1+half)]});
 }
 const parts=[];let current=[];
 for(const piece of pieces){
  if(!current.length){current=[piece];continue;}
  const candidate=encode([...current,piece]);
  if(candidate.length>LOCAL_EXCEL_PART_LIMIT){parts.push(encode(current));current=[piece];}
  else current.push(piece);
 }
 if(current.length)parts.push(encode(current));
 if(!parts.length||parts.length>128||parts.some(p=>p.length>LOCAL_EXCEL_PART_LIMIT))throw Error('本機Excel分冊數量或大小超出安全限制，資料保留未上傳');
 return parts;
}
const monthFields=['月份','資料年月','完整考勤時間','考勤時間','作業日期','工作日期','加班日期','出勤日期','刷卡日期','進出站日期','日期','起始日期','開始日期','請假開始日期','靠泊日期','到港日期','預計到港','實際到港','ETA','ETB','異動時間','修改時間','刪除時間','時間'];
function exportMonth(value){
 if(value instanceof Date&&!Number.isNaN(value.getTime()))return value.toISOString().slice(0,7);
 const raw=String(value??'').trim();
 const snapshot=raw.match(/^(20\d{2})(0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])-\d{6}$/);
 if(snapshot)return snapshot[1]+'-'+snapshot[2];
 const m=raw.match(/^(?:民國\s*)?(\d{2,4})[-/年](0?[1-9]|1[0-2])(?=$|[-/月\sT])/);
 if(!m)return '';
 const year=Number(m[1])+(m[1].length<4?1911:0);
 return year>=2000&&year<=2099?year+'-'+m[2].padStart(2,'0'):'';
}
function monthsForRow(headers,row,sheetMonth,snapshotMonth){
 const start=['起始日期','開始日期','請假開始日期'].map(h=>headers.indexOf(h)).find(i=>i>=0);
 const end=['結束日期','終止日期','請假結束日期'].map(h=>headers.indexOf(h)).find(i=>i>=0);
 let from=start===undefined?'':exportMonth(row[start]),to=end===undefined?'':exportMonth(row[end]);
 if(from&&to&&from<=to){
  const months=[];
  for(let i=0;from<=to&&i<120;i++){
   months.push(from);const [y,m]=from.split('-').map(Number);
   from=m===12?(y+1)+'-01':y+'-'+String(m+1).padStart(2,'0');
  }
  if(from<=to)throw Error('跨月日期範圍超過十年，請先核對來源');
  return months;
 }
 for(const field of monthFields){
  const i=headers.indexOf(field);
  if(i>=0){const month=exportMonth(row[i]);if(month)return [month];}
 }
 return [sheetMonth||snapshotMonth];
}
function addMonthRows(months,label,key,title,headers,rows,sheetMonth,snapshotMonth){
 for(const row of rows){
  if(!row.some(v=>v!==''&&v!=null))continue;
  for(const month of monthsForRow(headers,row,sheetMonth,snapshotMonth)){
   if(!month)throw Error(label+'資料月份無法確認');
   if(!months.has(month))months.set(month,new Map());
   const tables=months.get(month);
   if(!tables.has(key))tables.set(key,{name:label+'_'+title,rows:[headers]});
   tables.get(key).rows.push(row);
  }
 }
}
function addCategoryMonths(X,files,label,snapshotMonth,months){
 const read=bytes=>X.read(bytes,{type:'array',cellDates:true});
 const rows=(book,name)=>X.utils.sheet_to_json(book.Sheets[name],{header:1,blankrows:true,defval:''});
 const index=(book)=>{
  if(!book.Sheets['完整資料索引'])throw Error(label+'備份缺少完整資料索引');
  const sheet=book.Sheets['完整資料索引'];
  const parseId=value=>/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)(?:[/?#]|$)/.exec(String(value??'').trim())?.[1];
  return rows(book,'完整資料索引').slice(1).flatMap((r,i)=>{
   if(!r[0]||!r[1])return [];
   // The native Sheets export can keep a friendly file name as the
   // displayed value and put the real URL in the XLSX hyperlink.
   // Use the exact hyperlink, never infer from the file name.
   const displayed=parseId(r[4]),target=sheet['E'+(i+2)]?.l?.Target,linked=parseId(target);
   const sourceId=displayed||linked;
   if(!sourceId||(target&&!linked)||(displayed&&linked&&displayed!==linked))
    throw Error(label+'備份來源連結無法核對（完整資料索引 E'+(i+2)+'：'+String(r[1])+'）');
   return [{key:JSON.stringify([r[0],r[1]]),title:String(r[1]),id:sourceId,fresh:String(r[2]).startsWith('新增或異動')}];
  });
 };
 const authoritative=new Map(),firstBook=read(files[0]);
 for(const item of index(firstBook)){
  if(authoritative.has(item.key))throw Error(label+'有重複來源識別，未合併');
  authoritative.set(item.key,item);
 }
 const seen=new Set();
 for(const [i,file] of files.entries()){
  const book=i===0?firstBook:read(file),fresh=index(book).filter(item=>item.fresh);
  const numbered=book.SheetNames.filter(name=>/^\d+_/.test(name));
  if(numbered.length!==fresh.length)throw Error(label+'備份分頁與索引數量不同');
  for(const name of numbered){
   const item=fresh[Number(name.split('_',1)[0])-1];
   if(!item)throw Error(label+'備份分頁序號不完整');
   if(authoritative.get(item.key)?.id!==item.id)continue;
   if(seen.has(item.key))throw Error(label+'重複讀到同一份正式來源');
   seen.add(item.key);
   const sheet=rows(book,name),heading=sheet[0]?.[0];
   if(typeof heading!=='string'||!heading.endsWith('：'+item.title)||!sheet[3]?.some(Boolean))throw Error(label+'備份分頁標題與欄位無法核對');
   const headers=sheet[3].map(x=>String(x).trim());
   const reportedMonth=item.title.match(/(?:^|[^0-9])((?:20)?\d{2,3}[-/年](?:0[1-9]|1[0-2]))(?=[^0-9]|$)/)?.[1];
   const sheetMonth=exportMonth(reportedMonth);
   addMonthRows(months,label,JSON.stringify([label,item.key]),item.title,headers,sheet.slice(4),sheetMonth,snapshotMonth);
  }
 }
 if(seen.size!==authoritative.size)throw Error(label+'尚有歷史來源未讀回，未提供月份下載');
}
function writeMonthlyWorkbooks(X,zip,months){
 for(const [month,tables] of [...months.entries()].sort(([a],[b])=>a.localeCompare(b))){
  const book=X.utils.book_new(),used=new Set();
  const order=['本機',...Object.values(labels)];
  for(const [,table] of [...tables].sort(([a],[b])=>order.indexOf(JSON.parse(a)[0])-order.indexOf(JSON.parse(b)[0]))){
   const base=table.name.replace(/[\[\]*?:/\\]/g,'_').slice(0,31);
   let name=base,n=1;
   while(used.has(name)){const suffix='_'+(++n);name=base.slice(0,31-suffix.length)+suffix;}
   used.add(name);
   const sheet=X.utils.aoa_to_sheet(table.rows);
   sheet['!cols']=table.rows[0].map(x=>({wch:Math.min(30,Math.max(13,String(x).length*2+4))}));
   X.utils.book_append_sheet(book,sheet,name);
  }
  zip.file(month+'.xlsx',X.write(book,{bookType:'xlsx',type:'array',compression:true}));
 }
}
// Source-specific invalidation: keep verified unrelated cloud exports, remove only
// tables and download buffers belonging to a superseded yard or local snapshot.
function invalidateSources(batch,{yard=false,local=false}={}){
 const data=batch.excelState;if(!data)return;
 if(data.months)for(const [month,tables] of data.months){
  for(const [key] of tables){const owner=JSON.parse(key)[0];if((local&&owner==='本機')||(yard&&owner===labels.yard))tables.delete(key);}
  if(!tables.size)data.months.delete(month);
 }
 if(yard){delete data.completed?.yard;for(const key of Object.keys(data.downloaded||{}))if(key.startsWith('yard|'))delete data.downloaded[key];}
 if(local){data.local=false;delete data.localBytes;delete data.localParts;delete data.localUploaded;}
 data.cloud=false;data.zip=new g.JSZip();
}
async function run(batch,c){
 clearDownload();
 if(!allowed()||!c.same())throw Error('僅超級管理員可取得Excel備份');
 const stateData=batch.excelState||(batch.excelState={zip:new g.JSZip(),completed:{},local:false,cloud:false});
 const zip=stateData.zip;
 const downloaded=stateData.downloaded||(stateData.downloaded={});
 const months=stateData.months||(stateData.months=new Map());
 try{
  if(!stateData.local){
   state('雲端分類備份已確認；正在產生目前電腦的Excel…');
   if(!stateData.localBytes)stateData.localBytes=workbook(await localData(c));
   if(!stateData.localParts)stateData.localParts=localWorkbookParts(stateData.localBytes);
   const parts=stateData.localParts,uploaded=stateData.localUploaded||(stateData.localUploaded={});
   for(let i=0;i<parts.length;i++){
    const b=parts[i];
    if(uploaded[i])continue;
    state('雲端分類備份已確認；正在上傳目前電腦Excel（'+(i+1)+'/'+parts.length+'）…');
    const digest=await hash(b);
    const receipt=await call(c,{phase:'local',base64:base64(b),hash:digest,partIndex:i,partTotal:parts.length});
    if(receipt.verified!==true||receipt.hash!==digest)throw Error('本機Excel第'+(i+1)+'份雲端回條不完整');
    uploaded[i]=true;
   }
   const localBook=g.XLSX.read(stateData.localBytes,{type:'array',cellDates:true});
   const localMonth=stamp().replace(/^(\d{4})(\d{2}).*$/,'$1-$2');
   for(const name of localBook.SheetNames){
    const [headers,...rows]=g.XLSX.utils.sheet_to_json(localBook.Sheets[name],{header:1,defval:''});
    if(headers?.length)addMonthRows(months,'本機',JSON.stringify(['本機',name]),name,headers.map(x=>String(x).trim()),rows,'',localMonth);
   }
   stateData.local=true;
  }
  const items=batch.items.filter(x=>x.type!=='yardFile'),active=new Map();
  let next=0,failure=null;
  const remaining=items.filter(x=>!stateData.completed[x.type]);
  const progress=()=>{
   const count=items.filter(x=>stateData.completed[x.type]).length;
   state('Excel 已完成 '+count+'/'+items.length+'｜'+([...active.values()].join('；')||'正在整理')+'｜可關閉視窗繼續操作，請保留首頁分頁。');
  };
  async function exportItem(item){
   if(!item.result?.verified)throw Error('仍有雲端分類未核對，未標記Excel完成');
   const label=labels[item.type],id=item.result.backupId;
   const step=text=>{active.set(item.type,label+'：'+text);progress();};
   const keepGoing=()=>!failure;
   if(failure)return;
   step('讀取來源清單…');
   const list=await call(c,{phase:'list',type:item.type,backupId:id},undefined,step,keepGoing);
   if(!Number.isInteger(list.total)||list.total<1||list.total>1000)throw Error('Excel來源清單不完整');
   for(let i=0;i<list.total;i++){
    const key=item.type+'|'+id+'|'+i;if(downloaded[key])continue;
    if(failure)return;
    step('取得及核對來源 '+(i+1)+'/'+list.total+'…');
    const r=await call(c,{type:item.type,backupId:id,index:i},list.total,step,keepGoing);
    if(!r.verified||r.backupId!==id||r.index!==i||(r.total!==undefined&&r.total!==list.total)||!r.file||!/^[^\\/:*?"<>|]+\.xlsx$/.test(r.file.name))throw Error('Excel檔案回條不完整');
    const b=bytes(r.file.base64);if(await hash(b)!==r.file.hash)throw Error('Excel下載內容校驗不符');
    downloaded[key]=b;
   }
   if(failure)return;
   step('核對雲端檔案…');
   const done=await call(c,{phase:'complete',type:item.type,backupId:id},undefined,step,keepGoing);if(done.verified!==true||(done.files!==undefined&&done.files!==list.total))throw Error('雲端Excel尚未確認完整');
   const snapshotMonth=exportMonth(item.result.backupAt);
   if(!snapshotMonth)throw Error(label+'備份日期無法確認');
   const files=Array.from({length:list.total},(_,i)=>downloaded[item.type+'|'+id+'|'+i]);
   step('按月份合併…');
   const categoryMonths=new Map();
   addCategoryMonths(g.XLSX,files,label,snapshotMonth,categoryMonths);
   for(const [month,tables] of categoryMonths){
    if(!months.has(month))months.set(month,new Map());
    for(const [key,table] of tables)months.get(month).set(key,table);
   }
   files.forEach((_,i)=>delete downloaded[item.type+'|'+id+'|'+i]);
   stateData.completed[item.type]=done;
  }
  // Only two independent categories at a time. No parallel duplicate source,
  // no extra requests, and no new category is started after a failed request.
  async function worker(){while(!failure&&next<remaining.length){
   const item=remaining[next++];try{await exportItem(item);}catch(error){if(!failure)failure=error;}
   finally{active.delete(item.type);progress();}
  }}
  await Promise.all(Array.from({length:Math.min(EXCEL_WORKERS,remaining.length)},worker));
  if(failure)throw failure;
  stateData.cloud=true;
  state('分類均已核對；正在建立 '+months.size+' 份月份 Excel 並打包…');
  writeMonthlyWorkbooks(g.XLSX,zip,months);
  const blob=await zip.generateAsync({type:'blob',compression:'STORE',mimeType:'application/zip'});if(!c.same())throw Error('登入已變更，未提供備份下載');
  state('雲端Excel：已保存｜正在檢查壓縮檔完整性…');
  await validateArchive(blob);if(!c.same())throw Error('登入已變更，未提供備份下載');
  offerDownload(blob,c);const diagnostic=d.getElementById('p79BackupErrorDetails');if(diagnostic)diagnostic.hidden=true;
  const completedAt=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date());
  state('雲端Excel：全部保存完成｜壓縮檔完整性檢查通過｜請按旁邊「下載」儲存到電腦；目前尚未下載｜'+completedAt+'（台灣時間）。重新整理或關閉本頁前請先下載。');
  batch.excelComplete=true;g.Port79SharedBackupStatus?.refresh?.();
 }catch(e){if(readyDownload)clearDownload();state((stateData.cloud?'雲端Excel：已保存':'雲端Excel：尚未全部完成')+'｜電腦端：尚未完成；'+(e.backupScope?e.backupScope+'｜':'')+rawError(e)+'。已完成項目保留，可按原按鈕繼續。');throw e;}
}
g.Port79BackupExcel={prepare,run,invalidateSources,reportBlocked:state,workbook,localWorkbookParts,addCategoryMonths,writeMonthlyWorkbooks,clean,allowed,localData,validateArchive,refreshDownload,clearDownload};
})(window);
