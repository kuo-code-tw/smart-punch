/* Personnel statistics reference dashboard. Data comes solely from the existing canonical WORKING REPORT renderer. */
(function(){
  'use strict';
  const fmt=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:0});
  const n=v=>Number.isFinite(Number(v))?Number(v):0;
  const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const put=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=String(value)};
  const h=v=>n(v).toFixed(1);
  const f=v=>n(v).toFixed(2);
  const kpis=[['p79prPeople','作業人數'],['p79prCount','作業筆數'],['p79prHours','總作業時數'],['p79prDisc','卸櫃 DISC'],['p79prLoad','裝櫃 LOAD'],['p79prHC','H/C'],['p79prContainers','作業櫃數'],['p79prEff','整體效率']];
  function rank(list){
    const sorted=[...list].sort((a,b)=>{
      const x=n(a.hours)>0?Number(n(a.eff).toFixed(2)):-Infinity;
      const y=n(b.hours)>0?Number(n(b.eff).toFixed(2)):-Infinity;
      return y-x||String(a.name||'').localeCompare(String(b.name||''),'zh-Hant');
    });
    let rankValue=0,last=null;
    return sorted.map((p,i)=>{
      const score=n(p.hours)>0?Number(n(p.eff).toFixed(2)):null;
      if(score===null)return {...p,refRank:null};
      if(score!==last)rankValue=i+1;
      last=score;return {...p,refRank:rankValue};
    });
  }
  const groupLabel=g=>g==='組長'?g:g+' 組';
  function renderGroups(persons,groupCode){
    const host=document.getElementById('p79prGroups');if(!host)return;
    const groups=['A','B','C','D','組長'];
    // Keep each group's independent scroll position when filters or live data re-render.
    const scrollPositions=new Map(Array.from(host.querySelectorAll('.p79pr-group-scroll')).map(el=>[el.dataset.group,el.scrollTop]));
    host.innerHTML=groups.map((g,idx)=>{
      const list=rank(persons.filter(p=>groupCode(p.group)===g));
      const total=list.reduce((a,p)=>{a.hours+=n(p.hours);a.containers+=n(p.containers);a.hc+=n(p.hc);return a},{hours:0,containers:0,hc:0});
      const eff=total.hours>0?(total.containers+total.hc)/total.hours:null;
      // Display every matching employee, not only the top three; keep ranking order.
      return '<section class="p79pr-group" aria-label="'+groupLabel(g)+'">'+
        '<header class="p79pr-group-head"><b>♟ '+groupLabel(g)+'</b><span>'+list.length+' 人</span></header>'+
        '<div class="p79pr-gstats"><div><div class="num">'+fmt.format(total.containers)+'</div><div class="lbl">櫃數</div></div>'+
        '<div><div class="num">'+h(total.hours)+'</div><div class="lbl">時數</div></div>'+
        '<div><div class="num">'+fmt.format(total.hc)+'</div><div class="lbl">H/C</div></div></div>'+
        '<div class="p79pr-eff"><span>組別平均效率</span><strong>'+(eff===null?'—':f(eff))+'</strong></div>'+
        '<div class="p79pr-group-scroll" data-group="'+g+'" role="region" tabindex="0" aria-label="'+groupLabel(g)+'完整人員名單，可使用滑鼠滾輪上下捲動">'+
        '<table><thead><tr><th>姓名</th><th>櫃數</th><th>時數</th><th>效率</th></tr></thead><tbody>'+
        (list.length?list.map(p=>'<tr><td title="'+safe(p.name)+'">'+safe(p.name)+'</td><td>'+fmt.format(p.containers)+'</td><td>'+h(p.hours)+'</td><td>'+(n(p.hours)>0?f(p.eff):'—')+'</td></tr>').join(''):'<tr><td colspan="4">此條件沒有作業人員資料</td></tr>')+
        '</tbody></table></div><div class="p79pr-scroll-hint">↕ 往下捲動查看全部 '+list.length+' 人</div></section>';
    }).join('');
    host.querySelectorAll('.p79pr-group-scroll').forEach(el=>{el.scrollTop=scrollPositions.get(el.dataset.group)||0;});
    const extra=persons.filter(p=>!groupCode(p.group));
    const warning=document.getElementById('p79prGroupWarning');
    if(warning){warning.hidden=!extra.length;warning.textContent=extra.length?'組別待核對：'+extra.length+' 人尚未能對應正式 A／B／C／D／組長 排班組別，仍納入上方總數與作業明細。':'';}
  }
  // Separate annual chart: never aggregate different people or depend on the page's monthly filters.
  const annual={owner:'',year:'',state:'idle',rows:[],error:'',epoch:0,loadedAt:0,missingMonths:[]};
  const trendKey=p=>p.empId?'EMP:'+String(p.empId).trim().toUpperCase():'NAME:'+String(p.name||'').trim().normalize('NFKC');
  function trendPeople(persons,code,group){
    const unique=new Map(),ambiguous=new Set();
    for(const p of persons||[]){
      if(!p||!String(p.name||'').trim()||!Array.isArray(p.rows))continue;
      const key=trendKey(p),g=code(p.group)||'unverified';
      if(unique.has(key)){ambiguous.add(key);continue;}
      unique.set(key,{key,person:p,group:g});
    }
    return [...unique.values()].filter(x=>!ambiguous.has(x.key)&&(!group||x.group===group)).sort((a,b)=>String(a.person.name).localeCompare(String(b.person.name),'zh-Hant')||a.key.localeCompare(b.key));
  }
  // Identity and monthly group assignment are separate. Historical work for a
  // positively identified employee must not disappear when the old roster is unavailable.
  function completeAnnualPeople(source,view,official,metric,code,groupFor,normalizeName,eligible,monthLookup){
    const normId=v=>String(v||'').trim().toUpperCase(),normName=v=>normalizeName(String(v||''));
    const realId=v=>{const id=normId(v);return id&&!id.startsWith('NAME:')?id:'';};
    const identity=e=>realId(e?.empId||e?.employeeId||e?.id||e?.['工號']||e?.attNo||e?.attendanceNo);
    const aliases=e=>[identity(e),e?.attNo,e?.attendanceNo,e?.attendanceId,e?.['考勤號碼']].map(realId).filter(Boolean);
    const byId=new Map(),byName=new Map(),approved=new Map(),people=new Map();
    const add=(map,key,id)=>{if(!key)return;if(!map.has(key))map.set(key,new Set());map.get(key).add(id);};
    for(const e of official||[]){
      const id=identity(e),name=normName(e?.name||e?.employeeName||e?.['姓名']);
      if(!id||!name)continue;
      for(const alias of aliases(e))add(byId,alias,id);
      add(byName,name,id);
      if(!approved.has(id))approved.set(id,{name,display:e.name||e.employeeName||e['姓名'],ok:!!eligible(e)});
      else{const prev=approved.get(id);if(prev.name!==name||prev.ok!==!!eligible(e))prev.ok=false;}
    }
    for(const p of view?.persons||[]){
      const id=realId(p.empId);if(!id)continue;
      // An explicit current inactive/other-job employee is never inferred to be active.
      if(approved.has(id)&&!approved.get(id).ok)continue;
      const name=normName(p.name);
      if(approved.has(id)&&approved.get(id).name!==name)continue;
      people.set(id,{...p,rows:[],groupDate:String(p.groupDate||''),hasVerifiedGroup:!!code(p.group)});
      add(byId,id,id);
    }
    for(const [id,e] of approved)if(e.ok&&!people.has(id))
      people.set(id,{empId:id,name:e.display,group:'',groupDate:'',hasVerifiedGroup:false,rows:[]});
    const known=new Set(),claimed=new Map(),unmatchedMonths=new Set();
    const recordKey=r=>String(r.id||'').trim()||JSON.stringify([r.workingNo,r.wharf,r.workDate,r.number||r.gcNo,r.name,r.empId,r.startTime,r.endTime,r.disc,r.load,r.hatches]);
    // The existing verified monthly view has priority; it resolves attendance aliases safely.
    for(const p of view?.persons||[]){
      const id=realId(p.empId);if(!people.has(id))continue;
      for(const row of p.rows||[]){const k=recordKey(row);if(!claimed.has(k))claimed.set(k,id);else if(claimed.get(k)!==id)claimed.set(k,null);}
    }
    for(const r of source||[]){
      const k=recordKey(r);if(known.has(k))continue;known.add(k);
      const month=String(r.workDate||'').slice(0,7),name=normName(r.name);
      const raw=realId(r.empId||r.employeeId),candidate=raw?byId.get(raw):byName.get(name);
      let id=claimed.get(k);
      if(claimed.has(k)&&!id){unmatchedMonths.add(month);continue;}
      if(!id&&candidate?.size===1)id=[...candidate][0];
      // Never use a same-name guess to replace a real but different employee ID.
      const p=people.get(id);
      if(!p||normName(p.name)!==name||(raw&&byId.has(raw)&&byId.get(raw).size!==1)){
        unmatchedMonths.add(month);continue;
      }
      const monthly=monthLookup?monthLookup(r):null;
      if(monthly&&(['conflict','ambiguous','not-aqc'].includes(monthly.status)||(monthly.status==='ok'&&realId(monthly.empId)&&realId(monthly.empId)!==id))){
        unmatchedMonths.add(month);continue;
      }
      const row={...r,empId:id,name:p.name},g=groupFor(row),date=String(row.workDate||'');
      if(code(g)&&(!p.hasVerifiedGroup||date>=p.groupDate)){p.group=g;p.groupDate=date;p.hasVerifiedGroup=true;}
      p.rows.push(row);
    }
    // Keep actual source quantities, not inferred employment or guessed group assignments.
    const persons=[...people.values()].filter(p=>p.rows.length).map(p=>{
      const totals=p.rows.reduce((a,r)=>{const m=metric(r);a.containers+=n(m.containers);a.hc+=n(m.hc);a.hours+=n(m.hours);return a;},{containers:0,hc:0,hours:0});
      return {...p,...totals,eff:totals.hours>0?(totals.containers+totals.hc)/totals.hours:0};
    });
    // Name-only identities from a verified roster with no employee ID retain their existing verified rows.
    for(const p of view?.persons||[])if(!realId(p.empId)&&p.rows?.length)persons.push(p);
    return {...view,verified:!!(view?.verified||persons.length),persons,unmatchedMonths:[...unmatchedMonths].filter(Boolean).sort()};
  }
  function annualMonthsToRead(year,rows,today){
    const have=new Set((rows||[]).map(r=>String(r.workDate||'').slice(0,7)));
    return Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0')).filter(m=>m<=today.slice(0,7)&&!have.has(m));
  }
  function monthlyTrendData(rows,metric,year){
    const months=Array.from({length:12},(_,i)=>({month:year+'-'+String(i+1).padStart(2,'0'),count:0,containers:0,hc:0,hours:0}));
    for(const row of rows||[]){
      const date=String(row.workDate||'').slice(0,10);
      if(!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(date)||!date.startsWith(year+'-'))continue;
      const m=months[Number(date.slice(5,7))-1],v=metric(row);
      m.count++;m.containers+=n(v.containers);m.hc+=n(v.hc);m.hours+=n(v.hours);
    }
    return months.map(m=>({...m,eff:m.count&&m.hours>0?(m.containers+m.hc)/m.hours:null}));
  }
  function renderTrend(rows,metric,year,personName){
    const host=document.getElementById('p79prDailyChart');if(!host)return;
    const data=monthlyTrendData(rows,metric,year),W=660,H=220,L=46,R=47,T=24,B=31,w=W-L-R,h=H-T-B;
    const maxC=Math.max(1,...data.map(d=>d.containers)),maxE=Math.max(1,...data.map(d=>d.eff??0)),step=w/12,barW=Math.min(26,step*.60);
    let svg='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+safe(personName)+' '+year+' 年個人每月作業櫃數及效率">';
    svg+='<text x="'+L+'" y="12" fill="#527da5" font-size="10">櫃數</text><text x="'+(W-R)+'" y="12" text-anchor="end" fill="#14845d" font-size="10">效率</text>';
    for(let k=0;k<=4;k++){const y=T+h*k/4;svg+='<line x1="'+L+'" y1="'+y+'" x2="'+(W-R)+'" y2="'+y+'" stroke="#e5edf7"/><text x="'+(L-6)+'" y="'+(y+3)+'" fill="#527da5" font-size="10" text-anchor="end">'+fmt.format(Math.round(maxC*(1-k/4)))+'</text><text x="'+(W-R+5)+'" y="'+(y+3)+'" fill="#14845d" font-size="10">'+f(maxE*(1-k/4))+'</text>';}
    let segment=[];
    const flush=()=>{if(segment.length>1)svg+='<polyline points="'+segment.map(p=>p.x.toFixed(1)+','+p.y.toFixed(1)).join(' ')+'" fill="none" stroke="#13a36d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';segment=[];};
    const points=[];
    data.forEach((d,i)=>{
      const x=L+(i+.5)*step,bh=d.containers/maxC*h;
      const label=(i+1)+'月';
      if(d.count)svg+='<rect x="'+(x-barW/2).toFixed(1)+'" y="'+(T+h-bh).toFixed(1)+'" width="'+barW+'" height="'+Math.max(d.containers===0?1:0,bh).toFixed(1)+'" rx="2" fill="#86bceb"><title>'+label+'：'+fmt.format(d.containers)+' 櫃｜H/C '+fmt.format(d.hc)+'｜'+hText(d.hours)+' 小時</title></rect>';
      svg+='<text x="'+x.toFixed(1)+'" y="'+(H-9)+'" fill="#72859c" text-anchor="middle" font-size="10">'+label+'</text>';
      if(d.eff===null){flush();return;}
      const p={x,y:T+h-d.eff/maxE*h,eff:d.eff,label};segment.push(p);points.push(p);
    });flush();
    points.forEach(p=>{svg+='<circle cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="3" fill="#12a16a" stroke="#fff" stroke-width=".8"><title>'+p.label+'：效率 '+f(p.eff)+'</title></circle>';});
    host.innerHTML='<div class="p79pr-legend"><span><i></i>作業櫃數（左軸）</span><span><i class="line"></i>效率含 H/C（右軸）</span></div><div class="p79pr-chart">'+svg+'</svg></div>';
  }
  const hText=v=>n(v).toFixed(2);
  function renderPersonalTrend(metric,code,force=false){
    const group=document.getElementById('p79prTrendGroup'),person=document.getElementById('p79prTrendPerson'),host=document.getElementById('p79prDailyChart'),reload=document.getElementById('p79prTrendReload');
    if(!group||!person||!host)return;
    const status=document.getElementById('p79prTrendStatus');
    const year=typeof getPort79Year==='function'?String(getPort79Year()):'',owner=typeof gcToken==='undefined'?'':String(gcToken||'');
    put('p79prTrendYear',year?year+' 年（1～12月）':'所選年度');
    const empty=(msg)=>{if(status)status.textContent=msg;host.innerHTML='<div class="p79pr-trend-empty">'+safe(msg)+'</div>';};
    const freeze=(msg,loading=false)=>{group.disabled=true;person.disabled=true;if(reload)reload.disabled=loading;group.onchange=null;person.onchange=null;empty(msg);};
    if(!owner||!/^20\d{2}$/.test(year)||typeof requireEfficiencyAccess!=='function'||!requireEfficiencyAccess()){annual.epoch++;annual.owner='';annual.year='';annual.rows=[];annual.state='idle';person.replaceChildren(new Option('請選擇人員',''));freeze('尚未取得年度資料查閱權限');return;}
    if(annual.owner!==owner||annual.year!==year){annual.epoch++;annual.owner=owner;annual.year=year;annual.state='idle';annual.rows=[];annual.error='';annual.loadedAt=0;annual.missingMonths=[];person.replaceChildren(new Option('請選擇人員',''));}
    if(reload)reload.onclick=()=>renderPersonalTrend(metric,code,true);
    if(annual.state!=='loading'&&(force||annual.state==='idle')){
      const epoch=++annual.epoch;annual.state='loading';annual.rows=[];annual.missingMonths=[];
      freeze('正在讀取 '+year+' 年完整 WORKING REPORT…',true);
      const current=()=>annual.epoch===epoch&&String(gcToken||'')===owner&&String(getPort79Year())===year&&requireEfficiencyAccess();
      Promise.resolve().then(async()=>{
        let d=null;try{d=await apiGetQuick('gcGetData',{year},GC_FULL_READ_TIMEOUT_MS);}catch(e){if(!current())return;}
        if(!current())return;
        const validRows=rows=>(Array.isArray(rows)?rows:[]).filter(r=>r?.source==='working-report'&&String(r.workDate||'').startsWith(year+'-'));
        let source=validRows(d?.records),masters=Array.isArray(d?.shipMasters)?d.shipMasters.slice():[];
        const today=typeof isoTodayLocal==='function'?isoTodayLocal():new Date().toISOString().slice(0,10);
        const missing=annualMonthsToRead(year,source,today),failed=[];
        // Archived files can exist even when gcGetData returns a nonempty current month.
        for(let i=0;i<missing.length;i+=3){
          if(!current())return;
          if(status)status.textContent='補讀歷史月份 '+Math.min(i+3,missing.length)+'／'+missing.length+'…';
          const batch=missing.slice(i,i+3);
          const results=await Promise.allSettled(batch.map(async month=>{
            let archive=null,live=null;
            try{archive=await apiGetQuick('historyGetMonthData',{type:'vessel',month},GC_FULL_READ_TIMEOUT_MS);}catch(e){}
            if(!current())return null;
            if(!validRows(archive?.records).some(r=>String(r.workDate).startsWith(month)))try{live=await apiGetQuick('gcGetData',{month},GC_FULL_READ_TIMEOUT_MS);}catch(e){}
            if(!archive&&!live)throw Error('月份未取得');
            const rs=[...validRows(archive?.records),...validRows(live?.records)].filter(r=>String(r.workDate).startsWith(month));
            const ms=[...(Array.isArray(archive?.shipMasters)?archive.shipMasters:[]),...(Array.isArray(live?.shipMasters)?live.shipMasters:[])];
            if(!rs.length&&!Array.isArray(live?.records)&&!Array.isArray(archive?.records))throw Error('月份格式未確認');
            return {rs,ms};
          }));
          if(!current())return;
          results.forEach((result,k)=>{if(result.status==='fulfilled'&&result.value){source.push(...result.value.rs);masters.push(...result.value.ms);}else failed.push(batch[k]);});
        }
        if(!current())return;
        annual.rows=typeof p79PruneVerifiedCorrectedVesselRecords==='function'?p79PruneVerifiedCorrectedVesselRecords(masters,source).records:source;
        annual.missingMonths=failed;annual.state='ready';annual.loadedAt=Date.now();annual.error='';
      }).catch(err=>{if(annual.epoch===epoch){annual.state='error';annual.error=String(err?.message||err);annual.rows=[];}}).finally(()=>{
        if(annual.epoch!==epoch||String(gcToken||'')!==owner||String(getPort79Year())!==year)return;
        if(typeof activeEfficiencyTabName==='function'&&activeEfficiencyTabName()!=='weekly')return;
        renderPersonalTrend(metric,code);
      });
      return;
    }
    if(annual.state==='loading'){freeze('正在讀取 '+year+' 年完整 WORKING REPORT…',true);return;}
    if(annual.state==='error'){freeze('年度資料讀取未完成，請按更新重新讀取。');return;}
    if(reload)reload.disabled=false;
    const source=canonicalOperationalRecords(annual.rows.filter(r=>!window.p79OrgScope||window.p79OrgScope.matches(r)));
    if(!source.length){freeze('此年度尚無符合權限範圍的 WORKING REPORT 資料');return;}
    const todayMonth=(typeof isoTodayLocal==='function'?isoTodayLocal():new Date().toISOString().slice(0,10)).slice(0,7);
    const monthStore=typeof currentOperationScheduleStore==='function'?currentOperationScheduleStore():null;
    // Prioritize the current roster before enqueuing historical assignments.
    ensureOperationScheduleGroups([{workDate:todayMonth+'-01'}]);
    ensureOperationScheduleGroups(source);
    const baseView=p79VerifiedAqcReportView(source);
    const hr=typeof p79AqcRosterOwner!=='undefined'&&p79AqcRosterOwner===owner&&typeof p79AqcRosterVerifiedResponse!=='undefined'?p79AqcRosterVerifiedResponse?.employees:null;
    const snap=typeof p79AnnualTrendCurrentRoster!=='undefined'?p79AnnualTrendCurrentRoster:null;
    const official=Array.isArray(hr)&&hr.length?hr.map(normalizeCloudEmployee).filter(Boolean):snap?.owner===owner&&snap.month===todayMonth?snap.employees:[];
    const view=completeAnnualPeople(source,baseView,official,metric,code,operationGroupForRecord,
      v=>normalizePersonName(displayPersonName(v)),e=>p79AqcEmploymentKnown(e)&&isAqcEmployee(e)&&(!window.p79OrgScope||window.p79OrgScope.matches(e)),
      r=>{const m=String(r.workDate||'').slice(0,7);return operationScheduleReads.get(m)?.status==='ready'?monthStore?.lookup(m,{empId:String(r.empId||r.employeeId||''),name:r.name}):null;});
    if(!view.verified){freeze('年度正式人員名冊尚待核對，暫不顯示個人效率');return;}
    group.disabled=false;person.disabled=false;
    const persons=view.persons||[],priorGroup=group.value,priorPerson=person.value,groups=['A','B','C','D','組長'];
    if(persons.some(p=>!code(p.group)))groups.push('unverified');
    group.replaceChildren(new Option('全部組別',''),...groups.map(g=>new Option(g==='unverified'?'組別待核對':groupLabel(g),g)));
    group.value=groups.includes(priorGroup)?priorGroup:'';
    const redraw=()=>{
      const item=trendPeople(persons,code,group.value).find(x=>x.key===person.value);
      if(!item){empty('此組別無符合的個人年度作業資料');return;}
      const p=item.person,g=item.group==='unverified'?'組別待核對':groupLabel(item.group);
      if(status){
        const actual=monthlyTrendData(p.rows,metric,year).filter(m=>m.count).length;
        status.textContent=g+'｜'+p.name+'｜'+p.rows.length+' 筆｜'+actual+' 個月有作業'+(annual.missingMonths.length?'｜來源讀取待核：'+annual.missingMonths.map(m=>m.slice(5)+'月').join('、'):'')+(view.unmatchedMonths.length?'｜部分歷史人員身分待核對':'');
      }
      renderTrend(p.rows,metric,year,p.name);
    };
    const populate=preferred=>{
      const list=trendPeople(persons,code,group.value);
      person.replaceChildren(new Option('請選擇人員',''),...list.map(x=>new Option(x.person.name+(list.some(y=>y.key!==x.key&&y.person.name===x.person.name)&&x.person.empId?'（'+x.person.empId+'）':''),x.key)));
      person.value=list.some(x=>x.key===preferred)?preferred:(list[0]?.key||'');
      person.disabled=!list.length;redraw();
    };
    group.onchange=()=>populate(person.value);person.onchange=redraw;
    populate(priorPerson);
  }
  function renderCompare(persons,groupCode){
    const host=document.getElementById('p79prCompareChart');if(!host)return;
    const groups=['A','B','C','D','組長'].map(g=>{const list=persons.filter(p=>groupCode(p.group)===g),hours=list.reduce((v,p)=>v+n(p.hours),0),containers=list.reduce((v,p)=>v+n(p.containers),0),hc=list.reduce((v,p)=>v+n(p.hc),0);return {g,hours,eff:hours>0?(containers+hc)/hours:null};});
    const max=Math.max(1,...groups.map(x=>x.eff||0));
    const colors=['#368bd7','#26ad9a','#9161bf','#e6a14b','#64748b'];
    let svg='<svg viewBox="0 0 350 220" role="img" aria-label="A 至 D 與組長加權效率比較">';
    for(let i=0;i<=4;i++){const yy=190-i*38;svg+='<line x1="34" x2="332" y1="'+yy+'" y2="'+yy+'" stroke="#e9eff6"/><text x="30" y="'+(yy+3)+'" font-size="10" fill="#7f91a9" text-anchor="end">'+f(max*i/4)+'</text>';}
    groups.forEach((d,i)=>{const bh=(d.eff||0)/max*138,x=49+i*59,y=190-bh;svg+='<rect x="'+x+'" y="'+y.toFixed(1)+'" width="39" height="'+bh.toFixed(1)+'" rx="4" fill="'+colors[i]+'"/><text x="'+(x+19.5)+'" y="'+(y-7).toFixed(1)+'" font-size="12" font-weight="800" text-anchor="middle" fill="#215478">'+(d.eff===null?'—':f(d.eff))+'</text><text x="'+(x+19.5)+'" y="209" text-anchor="middle" font-size="12" fill="#536d89">'+groupLabel(d.g)+'</text>';});
    host.innerHTML='<div class="p79pr-chart">'+svg+'</svg></div>';
  }
  function renderRanking(persons,groupCode){
    const body=document.getElementById('p79prRankBody');if(!body)return;
    const list=rank(persons).filter(p=>p.refRank!==null&&p.refRank<=5);
    body.innerHTML=list.length?list.map(p=>'<tr><td><span class="p79pr-rank '+(p.refRank===1?'gold':'')+'">'+p.refRank+'</span></td><td>'+safe(p.name)+'</td><td>'+safe(groupCode(p.group)||'待核')+'</td><td>'+fmt.format(p.containers)+'</td><td>'+f(p.eff)+'</td></tr>').join(''):'<tr><td colspan="5">沒有具有效時數的排名資料</td></tr>';
  }
  function render({rows,sourceRows,persons,metrics,groupCode,period,rosterVerified=false,rosterSource='hr',rosterCount=0,excludedRows=0}={}){
    if(!document.getElementById('p79prGroups'))return;
    const fresh=document.getElementById('p79prFreshness');
    const original=Array.isArray(sourceRows)?sourceRows:Array.isArray(rows)?rows:[];
    const ps=Array.isArray(persons)?persons:[],metric=typeof metrics==='function'?metrics:()=>({}),code=typeof groupCode==='function'?groupCode:()=>'';
    // Source counters and date trends belong to WORKING REPORT, and are not an
    // inference about whether the named workers are still employed.
    const total=original.reduce((a,r)=>{const m=metric(r);a.hours+=n(m.hours);a.disc+=n(m.disc);a.load+=n(m.load);a.hc+=n(m.hc);return a;},{hours:0,disc:0,load:0,hc:0});
    const containers=total.disc+total.load,eff=total.hours>0?(containers+total.hc)/total.hours:null;
    put('p79prPeople',rosterVerified?fmt.format(ps.length):'—');
    put('p79prCount',fmt.format(original.length));
    put('p79prHours',h(total.hours));
    put('p79prDisc',fmt.format(total.disc));
    put('p79prLoad',fmt.format(total.load));
    put('p79prHC',fmt.format(total.hc));
    put('p79prContainers',fmt.format(containers));
    put('p79prEff',eff===null?'—':f(eff));
    renderPersonalTrend(metric,code);
    if(!rosterVerified){
      const groups=document.getElementById('p79prGroups');
      if(groups)groups.innerHTML='<div class="p79pr-group-alert" role="status">歷史 WORKING REPORT 作業量已正常顯示。正在核對當月正式排班 AQC 編組與在職人員，暫不顯示未經確認的名單。</div>';
      const compare=document.getElementById('p79prCompareChart');
      if(compare)compare.innerHTML='<div class="p79pr-group-alert" role="status">正式排班編組讀取中，暫不計算組別效率。</div>';
      const ranking=document.getElementById('p79prRankBody');
      if(ranking)ranking.innerHTML='<tr><td colspan="5">正式排班 AQC 編組讀取中，排名暫不顯示。</td></tr>';
      const warning=document.getElementById('p79prGroupWarning');if(warning)warning.hidden=true;
      if(fresh)fresh.textContent='WORKING REPORT 歷史作業統計：'+fmt.format(original.length)+' 筆｜正式排班編組讀取中；人資正式名冊待核對（原始作業資料保留）';
      return;
    }
    renderGroups(ps,code);renderCompare(ps,code);renderRanking(ps,code);
    if(fresh)fresh.textContent=(rosterSource==='schedule'?'已核對正式排班表 AQC ':'已核對人資在職 AQC ')+fmt.format(rosterCount)+' 人｜現職期間有作業 '+fmt.format(ps.length)+' 人｜WORKING REPORT 歷史資料 '+fmt.format(original.length)+' 筆'+(excludedRows?'｜已排除 '+fmt.format(excludedRows)+' 筆非現職或身分待核對紀錄，不列入現職人員名單（原始作業統計保留）':'');
  }
  window.P79PersonnelReference={render,monthlyTrendData,trendPeople,completeAnnualPeople,annualMonthsToRead};
  window.addEventListener('load',function(){
    if(document.querySelector('#view-weekly:not(.hidden)') && typeof window.renderWeeklyEfficiency==='function')
      window.renderWeeklyEfficiency();
  });
})();
