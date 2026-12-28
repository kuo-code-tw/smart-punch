(function(global){
 'use strict';
 const el=id=>document.getElementById(id);
 const escaped=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s);
 const key=x=>String(x??'').trim().toUpperCase();
 const job=p=>String(p?.jobTitle||p?.deptDetail||'').trim()||'未設定職稱';
 let serial=0,state=null;
 function days(start,end){
  if(!validDate(start)||!validDate(end)||start>end)return [];
  const a=Date.parse(start+'T12:00:00Z'),b=Date.parse(end+'T12:00:00Z'),dates=[];
  for(let v=a;v<=b&&dates.length<=62;v+=86400000)dates.push(new Date(v).toISOString().slice(0,10));
  return dates.length<=62?dates:[];
 }
 function close(){serial++;state=null;const host=el('p79LeaveCoverDailyRows');if(host){host.hidden=true;host.innerHTML='';}const box=el('p79LeaveCoverDefaultWorkers');if(box)box.hidden=false;}
 function manual(){if(state)state.manual=true;}
 function eligible(state){
  return state.people.filter(p=>global.P79LeaveCoverOrg?.sameUnit(p,state.target)&&key(p.empId)!==key(state.target.empId)&&p.empId&&!['resigned','離職','terminated','inactive','leave','loa','留停'].includes(String(p.employmentStatus||'active').toLowerCase()));
 }
 function optionList(state,selected,exclude,required){
  const stroke=new Intl.Collator('zh-TW-u-co-stroke',{numeric:true});
  const candidates=eligible(state).filter(p=>key(p.empId)!==key(exclude)).sort((a,b)=>stroke.compare(String(a.name||a.empId),String(b.name||b.empId))||String(a.empId).localeCompare(String(b.empId)));
  const placeholder=required?'請選擇代班人員':'不選第二位（單人代班 8 小時）';
  return '<option value="">'+placeholder+'</option>'+candidates.map(p=>'<option value="'+escaped(p.empId)+'"'+(key(p.empId)===key(selected)?' selected':'')+'>'+escaped(p.name||p.empId)+'｜'+escaped(job(p))+'</option>').join('');
 }
 function smartOptions(entry){
   return {people:state.people,target:state.target,date:entry.date,selected:[entry.first,entry.second].filter(Boolean),
     mode:entry.mode||'one',jobFilter:entry.filterJob||'',nameFilter:entry.filterName||'',advancedOpen:entry.advancedOpen===true,slotJobs:entry.slotJobs||[],rosters:state.rosters||null,leaves:state.leaves||[],covers:state.covers||[],excludeLeaveId:state.id,scope:'approved'};
 }
 function renderSmart(){
   const host=el('p79LeaveCoverDailyRows'),picker=global.P79SmartCoverPicker;
   if(!state||!host||!picker)return;
   state.entries.forEach(entry=>{
     if(entry.mode==='no-cover'){entry.first='';entry.second='';return;}
     const options=picker.candidates(smartOptions(entry));
     if(!options.some(x=>key(x.id)===key(entry.first)&&!x.disabled))entry.first='';
     if(!options.some(x=>key(x.id)===key(entry.second)&&!x.disabled)||key(entry.first)===key(entry.second))entry.second='';
     if(entry.mode!=='two')entry.second='';
   });
   const active=state.entries.find(e=>e.date===state.activeDate)||state.entries[0];
   if(!active){host.hidden=true;return;}
   state.activeDate=active.date;
   host.hidden=false;el('p79LeaveCoverDefaultWorkers').hidden=true;
   const tabs=state.entries.length===1?'':('<div class="p79-smart-cover-days" role="group" aria-label="每日代班">'+state.entries.map(e=>
    '<button type="button" data-approved-day="'+escaped(e.date)+'" aria-pressed="'+(e.date===active.date)+'">'+escaped(e.date.slice(5))+'｜'+(e.mode==='no-cover'?'無須代班':(e.first&&((e.mode||'one')==='one'||e.second))?'已選':'待選')+'</button>').join('')+'</div>');
   host.innerHTML=tabs+'<section class="p79-smart-cover-day"><strong>'+escaped(active.date)+'｜'+escaped(active.recommendation?.leaveShift||'班別待核')+'班次代班</strong>'+
     picker.render(smartOptions(active))+'</section>';
   host.querySelectorAll('[data-approved-day]').forEach(node=>node.onclick=()=>{state.activeDate=node.dataset.approvedDay;renderSmart();});
   picker.bind(host,action=>{
     const row=state.entries.find(e=>e.date===action.date);if(!row)return;
     if(action.kind==='advanced'){row.advancedOpen=action.value===true;return;}
     if(action.kind==='filter-job'){
       row.filterJob=action.value;row.filterName='';
       renderSmart();return;
     }
     if(action.kind==='filter-name'){
       row.filterName=action.value;
       renderSmart();return;
     }
     state.manual=true;
     if(action.kind==='mode'){
       row.mode=action.value==='no-cover'?'no-cover':action.value==='two'?'two':'one';
       if(row.mode==='no-cover'){row.first='';row.second='';row.slotJobs=[];}
       else if(row.mode==='one')row.second='';
     }else if(action.kind==='slot-job'){
       if(![0,1].includes(action.slot)||action.slot===1&&row.mode!=='two')return;
       const newJob=String(action.value||'');
       const oldId=action.slot===0?row.first:row.second;
       const options=picker.candidates(smartOptions(row));
       const previous=options.find(x=>x.id===oldId);
       row.slotJobs=Array.isArray(row.slotJobs)?[...row.slotJobs]:[];
       row.slotJobs[action.slot]=newJob;
       if(previous&&newJob&&picker.personJob(previous.person)!==newJob){
         if(action.slot===0){row.first='';row.second='';}
         else row.second='';
       }
     }else if(action.kind==='slot'){
       if(![0,1].includes(action.slot)||action.slot===1&&row.mode!=='two')return;
       const id=String(action.id||''),options=picker.candidates(smartOptions(row));
       if(id&&!options.some(x=>x.id===id&&!x.disabled)){
        el('p79LeaveCoverAutoStatus').textContent='此人員已有請假、代班或班別衝突，請重新選擇。';renderSmart();return;
       }
       if(action.slot===1&&!row.first){
        el('p79LeaveCoverAutoStatus').textContent='請先選擇第一位代班人員。';renderSmart();return;
       }
       if(id&&id===(action.slot===0?row.second:row.first)){
        el('p79LeaveCoverAutoStatus').textContent='兩位代班人員不能是同一人。';renderSmart();return;
       }
       if(action.slot===0){
        row.first=id;
        if(!row.first){row.first=row.second||'';row.second='';}
       }else row.second=id;
     }else if(action.kind==='recommend'){
       const ids=picker.recommend(smartOptions(row),row.mode);
       if(!ids.length){el('p79LeaveCoverAutoStatus').textContent='當天沒有符合已核對班別及休息條件的候選人，請人工選擇。';return;}
       row.first=ids[0]||'';row.second=row.mode==='two'?(ids[1]||''):'';
       row.slotJobs=[]; // Recommended workers may have different job titles.
     }else if(action.kind==='pick'){
       const options=picker.candidates(smartOptions(row));
       if(!options.some(x=>x.id===action.id&&!x.disabled))return;
       row.slotJobs=[]; // Advanced multi-select may choose mixed titles.
       if(!action.checked){if(row.first===action.id){row.first=row.second||'';row.second='';}else if(row.second===action.id)row.second='';}
       else if(row.first===action.id||row.second===action.id)return;
       else if(!row.first)row.first=action.id;
       else if(row.mode==='two'&&!row.second)row.second=action.id;
       else{el('p79LeaveCoverAutoStatus').textContent='已達代班人數上限，請先取消其他勾選。';return;}
     }
     renderSmart();
   });
 }
 function render(){
  if(state&&global.P79SmartCoverPicker)return renderSmart();
  const host=el('p79LeaveCoverDailyRows');if(!state||!host)return;
  const current=eligible(state);
  host.hidden=false;
  host.innerHTML=state.entries.map((entry,index)=>{
   if(!current.some(p=>key(p.empId)===key(entry.first)))entry.first='';
   if(!current.some(p=>key(p.empId)===key(entry.second))||key(entry.first)===key(entry.second))entry.second='';
   const result=entry.recommendation;
   const segment=result?.leaveShift==='晚'?'大夜班':result?.leaveShift==='早'?'早班':'班別待核對';
   const hint=result?.first&&result?.second?'排班建議：'+escaped(result.first.name||result.first.empId)+' '+escaped(result.slots[0].period)+'、'+escaped(result.second.name||result.second.empId)+' '+escaped(result.slots[1].period):escaped(result?.reason||'無法由班表安全推薦，請人工核對');
   const mustTwo=result?.leaveShift==='晚'||result?.leaveShift==='早';
   return '<div style="padding:11px;margin:10px 0;border:1px solid #b8c8d7;border-radius:10px">'+
    '<b>'+escaped(entry.date)+'｜'+segment+'請假</b>'+
    '<label>第一位代班人員</label><select data-cover-day="'+index+'" data-cover-person="first">'+optionList(state,entry.first,'',true)+'</select>'+
    '<label>第二位代班人員'+(mustTwo?'（4 小時支援）':'（可選）')+'</label><select data-cover-day="'+index+'" data-cover-person="second">'+optionList(state,entry.second,entry.first,mustTwo)+'</select>'+
    '<p class="note" style="font-size:12px">'+hint+'。'+(entry.second?'兩人各代 4 小時':'尚未選兩位（單人模式為 8 小時）')+'</p></div>';
  }).join('');
  host.querySelectorAll('select[data-cover-day]').forEach(select=>{
   select.onchange=()=>{
    if(!state)return;
    state.manual=true;
    const item=state.entries[Number(select.dataset.coverDay)];if(!item)return;
    item[select.dataset.coverPerson]=select.value;
    if(key(item.first)===key(item.second))item.second='';
    render();
   };
  });
 }
 function collect(){
  if(!state?.entries?.length)return null;
  const candidates=eligible(state);
  return state.entries.map(entry=>{
   if(entry.mode==='no-cover')return {date:entry.date,mode:'no-cover',workerIds:[]};
   const ids=[entry.first,entry.mode==='one'?'':entry.second].filter(Boolean);
   if(!entry.first||new Set(ids.map(key)).size!==ids.length)throw Error(entry.date+' 請選擇不同的代班人員');
   if(entry.mode==='two'&&ids.length!==2)throw Error(entry.date+' 兩人代班模式需選兩位各支援 4 小時');
   for(const id of ids)if(!candidates.some(p=>key(p.empId)===key(id)))
    throw Error(entry.date+' 選擇的人員不在同部門在職名單中，請重新選擇');
   return {date:entry.date,mode:entry.mode==='two'?'two':'one',workerIds:ids};
  });
 }
 async function open({leave,people,leaves=[],covers=[],fetchMonth}){
  close();
  const id=String(leave?.id||''),target=people.find(p=>key(p.empId)===key(leave?.empId));
  const start=String(leave?.startTime||leave?.startDate||'').slice(0,10).replaceAll('/','-'),
        end=String(leave?.endTime||leave?.endDate||start).slice(0,10).replaceAll('/','-');
  const dates=days(start,end),status=el('p79LeaveCoverAutoStatus'),helper=global.P79LeaveCoverSuggest,seq=++serial;
  if(!status)return;
  if(!id||!target||!dates.length){status.textContent='無法核對請假人員或日期；請先重新整理正式資料。';return;}
  if(!helper){status.textContent='推薦模組未載入，請重新整理。';return;}
  const existing=covers.filter(c=>String(c.leaveId)===id);
  const restore=existing.length>1||existing.some(c=>c.mode==='no-cover');
  if(existing.length&&!restore){status.textContent='原請假已有代班安排，保留既有紀錄，不自動更動。';return;}
  state={id,target,people,entries:[],manual:false,activeDate:dates[0],rosters:null,leaves,covers};
  status.textContent='正在讀取 '+dates.length+' 天正式班表與前後12小時休息條件…';
  try{
   const months=[...new Set(dates.flatMap(date=>helper.monthsFor(date)))];
   const results=await Promise.all(months.map(fetchMonth));
   const roster=helper.mergeRosters(results);
   if(seq!==serial||!state||state.id!==id||state.manual||el('p79LeaveCoverModal')?.hidden)return;
   state.rosters=roster;
   const allLeaves=[...leaves,...results.flatMap(r=>r.leaveRecords||[])],allCovers=[...covers,...results.flatMap(r=>r.leaveCoverAssignments||[])];
   state.leaves=allLeaves;state.covers=allCovers;
   if(seq!==serial||!state||state.id!==id||state.manual||el('p79LeaveCoverModal')?.hidden)return;
   if(!restore&&allCovers.some(c=>String(c.leaveId)===id)){status.textContent='雲端發現已有代班安排，已保留原紀錄；請先重新整理。';state=null;return;}
   const entries=dates.map(date=>{const suggestion=helper.suggest({people,rosters:roster,leaves:allLeaves,covers:allCovers,leaveEmpId:target.empId,date,periodMode:'same-day'});
    const saved=restore?existing.filter(c=>c.startDate<=date&&date<=c.endDate):[];
    if(saved.length===1&&['one','two','no-cover'].includes(saved[0].mode))return {date,recommendation:suggestion,first:saved[0].workerIds?.[0]||'',second:saved[0].workerIds?.[1]||'',mode:saved[0].mode};
    return {date,recommendation:suggestion,first:suggestion.first?.empId||'',second:suggestion.second?.empId||'',mode:suggestion.first&&suggestion.second?'two':'one'};
   });
   state.entries=entries;
   if(global.P79SmartCoverPicker){
    entries.forEach(entry=>{
     if(entry.first||entry.mode==='no-cover'||restore)return; // Keep verified 12-hour extension recommendations.
     const ids=global.P79SmartCoverPicker.recommend(smartOptions(entry),entry.mode);
     entry.first=ids[0]||'';entry.second=ids[1]||'';
    });
    el('p79LeaveCoverDefaultWorkers').hidden=true;
    render();
    const matched=entries.filter(item=>item.first&&((item.mode==='one')||item.second)).length;
    status.textContent='已查詢 '+entries.length+' 天正式班表；'+matched+' 天有初步建議。可依每天情況勾選不同代班人員，儲存前仍須核對加班。';
   }else if(entries.length===1){
    const item=entries[0],r=item.recommendation;
    if(!r.first||!r.second){status.textContent=r.reason||'沒有通過班表與休息時間檢查的兩名人員，可人工選擇。';state=null;return;}
    el('p79LeaveCoverMode').value='two';global.p79RefreshLeaveCoverMode?.();
    el('p79LeaveCoverJob').value=job(r.first);el('p79LeaveCoverSecondJob').value=job(r.second);
    global.p79FilterLeaveCoverPeople?.();
    const first=el('p79LeaveCoverFirst'),second=el('p79LeaveCoverSecond');
    if(![...first.options].some(o=>key(o.value)===key(r.first.empId)))throw Error('第一位建議人員不在選單中');
    first.value=String(r.first.empId);global.p79FilterLeaveCoverPeople?.();
    if(![...second.options].some(o=>key(o.value)===key(r.second.empId)))throw Error('第二位建議人員不在選單中');
    second.value=String(r.second.empId);
    state=null;
    status.textContent='正式班表已建議：'+r.first.name+'（'+r.slots[0].period+'）與'+r.second.name+'（'+r.slots[1].period+'），請核對再儲存。';
   }else{
    el('p79LeaveCoverDefaultWorkers').hidden=true;
    render();
    const matched=entries.filter(item=>item.first&&item.second).length;
    status.textContent='已逐日查詢 '+entries.length+' 天正式班表；'+matched+' 天找到兩位建議人員。缺少人選的日期保留空白，不會套用其他日期的人員。';
   }
  }catch(error){
   if(seq===serial&&status&&!el('p79LeaveCoverModal')?.hidden){
    state=null;
    el('p79LeaveCoverDefaultWorkers').hidden=false;el('p79LeaveCoverDailyRows').hidden=true;
    status.textContent='正式班表尚未讀取成功：'+String(error?.message||error)+'。未自動指定，請核對後手動安排。';
   }
  }
 }
 global.P79ApprovedCoverAuto={open,close,manual,collect,days};
})(typeof window==='undefined'?globalThis:window);
