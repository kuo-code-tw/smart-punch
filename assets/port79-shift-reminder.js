/* Independent Port79 read-only shift reminder. No punch write/guard changes. */
(function(root){const api=(function reminderEngine(){
 const H=3600000,M=60000;
 function config(raw){const v=raw||{},n=(x,min,d)=>Number.isInteger(x)&&x>=min&&x<=1440?x:d;return {enabled:v.enabled===true,inEnabled:v.inEnabled!==false,outEnabled:v.outEnabled!==false,inMinutes:n(v.inMinutes,0,10),outMinutes:n(v.outMinutes,0,15),repeatEnabled:v.repeatEnabled!==false,repeatMinutes:n(v.repeatMinutes,1,30)};}
 function collect({periods,rows,settings,now,complete}){
  const c=config(settings);
  if(!complete||!c.enabled||!Number.isFinite(now)||!Array.isArray(periods)||!Array.isArray(rows))return [];
  const p=periods.filter(x=>x&&typeof x.id==='string'&&Number.isFinite(x.start)&&Number.isFinite(x.end)&&x.end>x.start&&x.end-x.start<=24*H).map(x=>({...x,in:false,out:false,uncertain:false}));
  const seen=new Set();
  for(const r of rows){
   if(!r||!['REGULAR','OVERTIME'].includes(r.channel))continue;
   const a=Number.isFinite(r.in)?r.in:null,b=Number.isFinite(r.out)?r.out:null;
   if(a===null&&b===null)continue;
   if(a!==null&&b!==null&&(b<=a||b-a>24*H))continue;
   const key=String(r.inId||'')+'|'+String(r.outId||'');
   if(key==='|'||seen.has(key))continue;
   seen.add(key);
   const candidates=p.filter(x=>x.channel===r.channel||
     (x.channel==='EITHER'&&['REGULAR','OVERTIME'].includes(r.channel))).filter(x=>a!==null?a>=x.start-4*H&&a<x.end:b>=x.start&&b<=x.end+4*H)
     .map(x=>({x,score:a!==null?Math.abs(a-x.start)+(b!==null?Math.abs(b-x.end)*0.5:0):Math.abs(b-x.end)})).sort((x,y)=>x.score-y.score);
   if(!candidates.length)continue;
   // Near ties or multiple independent cards in one slot are review cases, not missing evidence.
   if(candidates.length>1&&candidates[1].score-candidates[0].score<30*M){candidates.forEach(v=>v.x.uncertain=true);continue;}
   const x=candidates[0].x;
   if((x.in&&a!==null)||(x.out&&b!==null)){x.uncertain=true;continue;}
   x.in=x.in||a!==null;x.out=x.out||b!==null;
  }
  // A single regular session must never satisfy multiple distinct slots.
  // Overlapping official slots that cannot be separated are not reliable absence evidence.
  for(let i=0;i<p.length;i++)for(let j=i+1;j<p.length;j++){
   const a=p[i],b=p[j];
   if(a.start<b.end&&b.start<a.end&&(a.channel===b.channel||a.channel==='EITHER'||b.channel==='EITHER')){a.uncertain=true;b.uncertain=true;}
  }
  // Port operations may cancel a scheduled shift without any attendance.
  // A wholly cardless period is treated as rest for this reminder only;
  // retain the single missing-card warning and never alter official records.
  return p.filter(x=>!x.uncertain&&(x.in||x.out)).flatMap(x=>{
   const missing=[];
   if(c.inEnabled&&!x.in&&now>=x.start+c.inMinutes*M)missing.push('上班簽到');
   if(c.outEnabled&&!x.out&&now>=x.end+c.outMinutes*M)missing.push('下班簽退');
   return missing.length?[{id:x.id,date:x.date,label:x.label,start:x.start,end:x.end,missing,hasIn:x.in,hasOut:x.out}]:[];
  }).sort((a,b)=>b.start-a.start);
 }
 return {config,collect};
})();if(typeof module!=='undefined'&&module.exports)module.exports=api;if(root){root.P79ShiftReminder=api;(function reminderRuntime(root,api){
 if(!root||!root.document)return;
 let busy=false,plan=null,planAt=0,owner='',sessionToken='',lastTry=0,retryAfter=0,failures=0,acks=new Map(),displayKey='';
 const doc=root.document;
 const close=()=>{doc.getElementById('p79ShiftReminderDialog')?.remove();displayKey='';};
 // Explicit read-only state: settings being enabled is not proof that a plan was read.
 let lastSnapshot=0,noticeState={code:'idle',text:'',at:0};
 const status=(code,text='')=>{
  noticeState={code,text,at:Date.now()};
  let el=doc.getElementById('p79ShiftReminderStatus');
  if(!text){el?.remove();return;}
  const anchor=doc.getElementById('empExtraInfoDisplay');if(!anchor)return;
  if(!el){el=doc.createElement('div');el.id='p79ShiftReminderStatus';el.className='text-[11px] mt-2 text-indigo-100';el.setAttribute('role','status');anchor.insertAdjacentElement('afterend',el);}
  if(el.textContent!==text)el.textContent=text;
 };
 api.getStatus=()=>({...noticeState});
 const clear=()=>{close();status('idle');};
 const same=(id,token)=>typeof currentEmp!=='undefined'&&String(currentEmp?.empId||'').trim().toUpperCase()===id&&String(sessionStorage.getItem('port79_user_token')||'')===token&&typeof p79IsPunchEntryMode==='function'&&p79IsPunchEntryMode();
 const fmt=t=>new Date(t+8*3600000).toISOString().slice(0,16).replace('T',' ');
 function draw(items,c,now,emp){
  const key=items.map(x=>x.id+':'+x.start+':'+x.end+':'+x.missing.join(',')).join('|');
  if(!key){close();acks.clear();return;}
  const ack=acks.get(key);
  if(ack!==undefined&&(!c.repeatEnabled||now-ack<c.repeatMinutes*60000)){close();return;}
  if(key===displayKey&&doc.getElementById('p79ShiftReminderDialog'))return;
  close();
  const node=(tag,classes,text)=>{const e=doc.createElement(tag);e.className=classes;if(text!==undefined)e.textContent=text;return e;};
  // Non-blocking backdrop; existing punch buttons stay usable. Never submit or synthesize punches.
  const overlay=node('div','fixed inset-0 z-[130] flex items-center justify-center px-4 py-6 pointer-events-none');
  overlay.id='p79ShiftReminderDialog';
  const card=node('div','pointer-events-auto w-full max-w-md rounded-3xl border border-amber-400 bg-white p-5 shadow-2xl dark:bg-slate-800');
  card.setAttribute('role','alertdialog');card.setAttribute('aria-label','未完成打卡提醒');card.setAttribute('aria-modal','false');
  card.appendChild(node('h2','text-lg font-black text-amber-700 dark:text-amber-300','⚠ '+String(emp.name||'')+'，請確認未完成打卡'));
  const list=node('div','mt-3 max-h-56 space-y-2 overflow-y-auto');
  for(const x of items){
   const e=node('div','rounded-xl border border-amber-200 p-3 text-sm dark:border-amber-800');
   e.appendChild(node('div','font-bold',x.date+'　'+x.label));
   e.appendChild(node('div','text-xs',fmt(x.start)+' ～ '+fmt(x.end)));
   e.appendChild(node('div','text-rose-600 font-bold','尚未收到：'+x.missing.join('、')));
   list.appendChild(e);
  }
  card.appendChild(list);
  card.appendChild(node('p','mt-3 text-xs text-slate-500','若仍在臨時加班或已離線打卡，請先確認實際出勤；不會自動補卡。'));
  const button=node('button','mt-4 w-full rounded-xl bg-indigo-600 px-4 py-3 font-bold text-white','我知道了，繼續打卡');
  button.type='button';button.addEventListener('click',()=>{acks.set(key,Date.now());close();});
  card.appendChild(button);overlay.appendChild(card);doc.body.appendChild(overlay);displayKey=key;
 }
 async function tick(){
  try{
   if(doc.hidden){close();return;}
   if(typeof currentEmp==='undefined'||!currentEmp||typeof p79IsPunchEntryMode!=='function'||!p79IsPunchEntryMode()){clear();plan=null;owner='';sessionToken='';acks.clear();return;}
   const emp=currentEmp,id=String(emp.empId||'').trim().toUpperCase(),token=String(sessionStorage.getItem('port79_user_token')||'');
   if(id!==owner||token!==sessionToken){clear();plan=null;planAt=0;lastTry=0;retryAfter=0;failures=0;lastSnapshot=0;acks.clear();owner=id;sessionToken=token;}
   if(!id||!token){close();status('identity','漏打卡提醒：等待本人身分驗證');return;}
   if(root.p79PunchInProgress===true){close();status('punch','漏打卡提醒：打卡處理中，暫停核對');return;}
   if(!navigator.onLine){close();status('offline','漏打卡提醒：離線，尚未確認雲端資料');return;}
   if(busy)return;
   // Existing fast official punch snapshot is reused; never call the punch write or refresh functions.
   if(!p79MobileHasOfficial(emp)||Date.now()-p79MobileOfficial.verifiedAt>90000){close();status('attendance','漏打卡提醒：等待本人正式考勤更新');return;}
   const now=Date.now(),day=new Date(now+8*3600000).toISOString().slice(0,10);
   if(!plan||plan.day!==day||now-planAt>=120000){
    if(now-lastTry<60000||now<retryAfter){close();if(failures)status('plan-error','漏打卡提醒：雲端班表／請假核對未完成，稍後重試');return;}
    busy=true;lastTry=now;status('plan','漏打卡提醒：正在核對本人班表與請假');
    try{
     const url=new URL(getActiveGasUrl());
     if(url.protocol!=='https:'||url.hostname!=='script.google.com')throw Error('invalid GAS');
     url.searchParams.set('action','getMyPunchReminderPlanV1');url.searchParams.set('token',token);url.searchParams.set('t',String(now));
     const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),15000);
     let data;try{const res=await fetch(url.toString(),{cache:'no-store',signal:ctl.signal});if(!res.ok)throw Error('HTTP '+res.status);data=await res.json();}finally{clearTimeout(timer);}
     if(!same(id,token))return;
     if(data?.ok!==true||data.empId!==id||data.day!==day||data.complete!==true||!Array.isArray(data.periods)||!Array.isArray(data.previousRecords)||!data.settings)throw Error('提醒資料未讀齊');
     plan=data;planAt=Date.now();failures=0;retryAfter=0;
    }catch(e){if(!same(id,token))return;plan=null;failures=Math.min(failures+1,4);retryAfter=Date.now()+Math.min(300000,60000*Math.pow(2,failures-1))+Math.floor(Math.random()*10000);close();status('plan-error','漏打卡提醒：雲端班表／請假核對未完成，稍後重試');return;}finally{busy=false;}
   }
   if(doc.hidden||!plan||root.p79PunchInProgress===true||!same(id,token)){close();return;}
   if(plan.day!==new Date(Date.now()+8*3600000).toISOString().slice(0,10)||!p79MobileHasOfficial(emp)||Date.now()-p79MobileOfficial.verifiedAt>90000){close();status('attendance','漏打卡提醒：等待本人正式考勤更新');return;}
   const c=api.config(plan.settings);
   if(!c.enabled){close();acks.clear();status('disabled','漏打卡提醒：系統未啟用');return;}
   // Any pending local punch for this employee means absence is not yet proven.
   const legacyQueue=typeof readCloudOutbox==='function'?readCloudOutbox():[];
   const pending=[...(root.p79V5ReadPendingQueue?.()||[]),...legacyQueue].some(q=>{
    const r=q?.payload?.record;
    return r&&String(r.empId||'').trim().toUpperCase()===id;
   });
   if(pending){close();status('pending','漏打卡提醒：打卡尚待同步，暫不判定');return;}
   const records=[...plan.previousRecords,...p79MobileOfficial.rows].filter(r=>String(r.empId||'').trim().toUpperCase()===id||(!r.empId&&String(r.attNo||'')===String(emp.attNo||'')&&String(r.name||'').replace(/\s/g,'')===String(emp.name||'').replace(/\s/g,'')));
   const unique=[...new Map(records.filter(r=>r.id!=null&&String(r.id)!=='').map(r=>[String(r.id),r])).values()];
   // Independent reminder pairing only: original engine is called on copies, not replaced.
   const rows=[];
   for(const channel of ['REGULAR','OVERTIME']){
    const source=unique.filter(r=>getPunchChannel(r.status)===channel&&getPunchTypeFromStatus(r.status));
    if(channel==='REGULAR'){
     for(const r of buildDailyAttendanceRows(source.map(x=>({...x})))){
      rows.push({channel,in:r.clockIn?getAttendanceTimestamp(r.clockIn):null,out:r.clockOut?getAttendanceTimestamp(r.clockOut):null,inId:r.clockIn?.id,outId:r.clockOut?.id});
     }
    }else{
     let a=null;
     for(const r of source.sort((x,y)=>getAttendanceTimestamp(x)-getAttendanceTimestamp(y))){
      if(getPunchTypeFromStatus(r.status)==='IN'){
       if(a)rows.push({channel,in:getAttendanceTimestamp(a),inId:a.id});
       a=r;
      }else{
       const end=getAttendanceTimestamp(r);
       if(a&&end>getAttendanceTimestamp(a)&&end-getAttendanceTimestamp(a)<=24*3600000){rows.push({channel,in:getAttendanceTimestamp(a),out:end,inId:a.id,outId:r.id});a=null;}
       else rows.push({channel,out:end,outId:r.id});
      }
     }
     if(a)rows.push({channel,in:getAttendanceTimestamp(a),inId:a.id});
    }
   }
   const items=api.collect({periods:plan.periods,rows,settings:c,now:Date.now(),complete:true});
   lastSnapshot=p79MobileOfficial.verifiedAt;
   status(items.length?'missing':plan.periods.length?'ready':'no-plan',items.length?'漏打卡提醒：有 '+items.length+' 筆待確認':plan.periods.length?'漏打卡提醒：目前無符合提醒條件的單邊漏卡':'漏打卡提醒：目前無可核對的班次');
   draw(items,c,Date.now(),emp);
  }catch(e){close();status('error','漏打卡提醒：資料核對未完成，稍後重試');console.warn('漏打卡提醒已安全暫停',e);}
 }
 // Spread shift-change traffic; keep the one-minute local checks and two-minute plan refresh.
 const stagger=Math.floor(Math.random()*20000);
 const wake=()=>root.setTimeout(tick,2500+(plan?0:stagger));
 root.setTimeout(()=>{tick();root.setInterval(tick,60000);},4000+stagger);
 root.addEventListener('pageshow',wake);
 doc.addEventListener('visibilitychange',()=>{if(!doc.hidden)wake();else close();});
 // Hide a previously displayed notice immediately when a punch starts or identity changes.
 root.setInterval(()=>{
  if(doc.hidden||typeof currentEmp==='undefined'||!currentEmp||!same(owner,sessionToken)){clear();return;}
  if(root.p79PunchInProgress===true){close();return;}
  // A new formal punch snapshot can immediately clear an obsolete reminder.
  // Re-evaluate an already verified, still-fresh plan locally only; this cannot
  // cause a new cloud call or increase plan-query traffic.
  const stamp=typeof p79MobileOfficial!=='undefined'?p79MobileOfficial.verifiedAt:0;
  if(!busy&&plan&&plan.day===new Date(Date.now()+8*3600000).toISOString().slice(0,10)&&Date.now()-planAt<120000&&p79MobileHasOfficial(currentEmp)&&stamp&&stamp!==lastSnapshot){lastSnapshot=stamp;void tick();}
 },1000);
})(root,api);}})(typeof window!=='undefined'?window:null);
