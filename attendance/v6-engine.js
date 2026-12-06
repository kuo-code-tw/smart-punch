(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  if(root){ root.P79AttendanceV6=api; }
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const MAX_SHIFT_MS=24*60*60*1000;
  // V6.0.10: Preserve distinct shifts and unpaired punches.
  const NEAR_DUPLICATE_SIDE_MS=15*60*1000;

  function s(v){return String(v==null?'':v).trim();}
  function normAtt(v){const x=s(v).replace(/^0+/,'');return x||s(v);}
  function normEmp(v){return s(v).replace(/\s+/g,'').toUpperCase();}
  function normName(v){return s(v).replace(/\([^)]*\)\s*$/,'').replace(/\s+/g,'').toUpperCase();}
  function recordType(r){
    const x=s(r&&r.status||r&&r['出勤狀態']);
    if(x==='IN'||x.includes('上班簽到')||x==='簽到'||(x.includes('上班')&&!x.includes('未'))) return 'IN';
    if(x==='OUT'||x.includes('下班簽退')||x==='簽退'||(x.includes('下班')&&!x.includes('未'))) return 'OUT';
    return 'OTHER';
  }
  function normalizeTime(v){
    const original=s(v);
    // Convert an explicitly zoned ISO punch to Taiwan time before replacing
    // separators; the former path corrupted ISO into unpairable strings.
    if(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(original)){
      const t=Date.parse(original);if(Number.isFinite(t))return new Date(t+8*3600000).toISOString().slice(0,19).replace(/-/g,'/').replace('T',' ');
    }
    let x=original.replace(/-/g,'/').replace(/(\d)T(?=\d)/,'$1 ').replace(/\s+/g,' ');
    const m=x.match(/^(\d{2,4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if(!m){
      const date=x.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
      return date?`${date[1]}/${date[2].padStart(2,'0')}/${date[3].padStart(2,'0')}`:x;
    }
    let y=Number(m[1]); if(y<1911) y+=1911;
    const month=Number(m[2]),day=Number(m[3]),hour=Number(m[4]),minute=Number(m[5]),second=Number(m[6]||0);
    const date=new Date(y,month-1,day,hour,minute,second);
    if(date.getFullYear()!==y||date.getMonth()!==month-1||date.getDate()!==day||hour>23||minute>59||second>59)return x;
    return `${String(y).padStart(4,'0')}/${String(month).padStart(2,'0')}/${String(day).padStart(2,'0')} ${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:${String(second).padStart(2,'0')}`;
  }

  function ts(r){
    const n=normalizeTime(r&&r.timeStr||r&&r['出勤時間']);
    const m=n.match(/^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
    if(!m) return NaN;
    const d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]),Number(m[4]),Number(m[5]),Number(m[6]),0);
    return d.getFullYear()===Number(m[1])&&d.getMonth()===Number(m[2])-1&&d.getDate()===Number(m[3])&&d.getHours()===Number(m[4])&&d.getMinutes()===Number(m[5])&&d.getSeconds()===Number(m[6])?d.getTime():NaN;
  }
  function identity(r){
    // Display-only review identities keep conflicting worker IDs/attendance
    // numbers from being merged by the ordinary attendance-number priority.
    const isolated=s(r&&r.__p79PairIdentity);
    if(isolated)return 'REVIEW:'+isolated;
    const a=normAtt(r&&(r.attNo!=null?r.attNo:r['考勤號碼'])); if(a) return 'ATT:'+a;
    const e=normEmp(r&&(r.empId||r['自定義編號'])); if(e) return 'EMP:'+e;
    const n=normName(r&&(r.name||r['姓名'])); return n?'NAME:'+n:'';
  }
  function isManual(r){
    const source=s(r&&r.source).toLowerCase();
    const loc=s(r&&r.location);
    const note=s(r&&r.note);
    return r&&r.manuallyEdited===true || s(r&&r.manuallyEdited).toLowerCase()==='true' || source.includes('manual') || loc.includes('管理員手動') || note.includes('管理員手動');
  }
  function normalizedRecord(raw,index){
    const r={...raw};
    if(r.attNo==null) r.attNo=raw['考勤號碼'];
    if(!r.empId) r.empId=raw['自定義編號'];
    if(!r.name) r.name=raw['姓名'];
    if(!r.timeStr) r.timeStr=raw['出勤時間'];
    if(!r.status) r.status=raw['出勤狀態'];
    r.timeStr=normalizeTime(r.timeStr);
    r.__type=recordType(r); r.__ts=ts(r); r.__identity=identity(r); r.__index=index;
    return r;
  }
  function recency(r){
    const a=Date.parse(s(r&&r.manuallyEditedAt))||0;
    const b=Date.parse(s(r&&r.v5PairLinkedAt||r&&r.manualPairLinkedAt))||0;
    const idn=Number(r&&r.id)||0;
    return Math.max(a,b,idn);
  }
  function prefer(a,b){
    if(!b) return a;
    const am=isManual(a), bm=isManual(b); if(am!==bm) return am?a:b;
    const ar=recency(a), br=recency(b); if(ar!==br) return ar>br?a:b;
    return (a.__index||0)>(b.__index||0)?a:b;
  }
  function eventKey(r){
    const t=r.__type||recordType(r), i=r.__identity||identity(r), tm=normalizeTime(r.timeStr);
    return i&&t!=='OTHER'&&tm?`${i}|${t}|${tm}`:'';
  }
  function dedupe(records){
    const map=new Map(), loose=[];
    records.forEach(r=>{const k=eventKey(r); if(!k){loose.push(r);return;} map.set(k,prefer(r,map.get(k)));});
    return [...map.values(),...loose].sort((a,b)=>(a.__ts||0)-(b.__ts||0)||(a.__index||0)-(b.__index||0));
  }
  function accountingDateForSession(inRec,outRec){
    const base=inRec||outRec;
    const start=normalizeTime(base&&base.timeStr);
    const actualDate=start.slice(0,10).replace(/\//g,'-');
    // A completed ship-arrival shift entirely before 08:00 belongs to the
    // previous night-work date for ALL employees, regardless of department.
    // A lone early clock-in may instead be a normal day shift: never re-date
    // incomplete punches without their matching check-out.
    if(inRec&&outRec){
      const inTime=normalizeTime(inRec.timeStr),outTime=normalizeTime(outRec.timeStr);
      const inMatch=inTime.match(/^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
      const outMatch=outTime.match(/^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
      const inStamp=ts(inRec),outStamp=ts(outRec);
      if(inMatch&&outMatch&&inTime.slice(0,10)===outTime.slice(0,10)&&
         Number.isFinite(inStamp)&&Number.isFinite(outStamp)&&
         outStamp>inStamp&&outStamp-inStamp<=MAX_SHIFT_MS&&
         Number(inMatch[4])<8&&Number(outMatch[4])<8){
        const previous=new Date(Date.UTC(Number(inMatch[1]),Number(inMatch[2])-1,Number(inMatch[3])-1));
        return previous.getUTCFullYear()+'-'+String(previous.getUTCMonth()+1).padStart(2,'0')+'-'+String(previous.getUTCDate()).padStart(2,'0');
      }
    }
    // Overnight work that starts on the prior evening already has the correct
    // work date; normal daytime shifts keep their actual clock-in date.
    return actualDate;
  }
  function pairSession(inRec,outRec,reason,allRecords){
    const rawList=Array.isArray(allRecords)?allRecords:[inRec,outRec];
    const seen=new Set();
    const list=rawList.filter(Boolean).filter(r=>{if(seen.has(r))return false;seen.add(r);return true;});
    const base=inRec||outRec||list[0]||{};
    const baseTime=(inRec&&inRec.timeStr)||(outRec&&outRec.timeStr)||'';
    const actualDateKey=baseTime.slice(0,10).replace(/\//g,'-');
    const date=accountingDateForSession(inRec,outRec);
    const month=date.slice(0,7);
    const selectedCount=(inRec?1:0)+(outRec?1:0);
    const duplicateCount=Math.max(0,list.length-selectedCount);
    // V6.0.7：讓管理介面可直接讀取系統判斷標籤，不更動原有狀態及配對結果。
    // 缺少簽到/簽退、跨日、人工補卡與重複刷卡可同時顯示。
    const overnight=!!(inRec&&outRec&&normalizeTime(inRec.timeStr).slice(0,10)!==normalizeTime(outRec.timeStr).slice(0,10));
    // 僅以此班次實際採用的簽到／簽退判定補卡；鄰近重複刷卡與舊配對資料不可污染標籤。
    // 一般員工打卡即使曾由管理員修正時間，也不是「人工補卡」。
    const manual=[inRec,outRec].filter(Boolean).some(r=>{
      const source=s(r.source).toLowerCase();
      const loc=s(r.location);
      const note=s(r.note);
      return source==='manual-admin' || source==='manual-pair-recovery' ||
        source==='manual-punch' || loc.includes('管理員手動補卡') || note.includes('管理員手動補刷');
    });
    const attendanceCheckLabels=[];
    if(!inRec) attendanceCheckLabels.push('缺少簽到');
    else if(!outRec) attendanceCheckLabels.push('缺少簽退');
    else attendanceCheckLabels.push('正常配對');
    if(overnight) attendanceCheckLabels.push('跨日班次');
    if(manual) attendanceCheckLabels.push('人工補卡');
    if(duplicateCount>0) attendanceCheckLabels.push('重複刷卡已整合');
    return {
      attNo:base.attNo,empId:base.empId,name:base.name,dept:base.dept||'一般',unit:base.unit||'',jobTitle:base.jobTitle||'',
      clockIn:inRec||null,clockOut:outRec||null,records:list,
      key:`${identity(base)}|${inRec?inRec.timeStr:''}|${outRec?outRec.timeStr:''}`,
      dateKey:date,accountingDateKey:date,accountingMonthKey:month,actualDateKey,workDateAdjusted:date!==actualDateKey,
      attendanceStatus:inRec&&outRec
        ? (duplicateCount>0?'已整合｜同班次重複刷卡':'正常')
        : (inRec?'缺少簽退':'缺少簽到'),
      duplicateRecordCount:duplicateCount,
      attendanceCheckLabels,attendanceChecks:{overnight,manual,duplicateMerged:duplicateCount>0,missingIn:!inRec,missingOut:!outRec},
      noteText:[...new Set(list.map(x=>s(x.note)).filter(Boolean))].join(' / '),
      locationText:s((list.slice().sort((a,b)=>(b.__ts||0)-(a.__ts||0)).find(x=>s(x.location))||{}).location),
      sortTime:inRec?inRec.__ts:(outRec?outRec.__ts:0),v6PairReason:reason||''
    };
  }
  // Read-only explanation for a shift whose physical punch day differs from its
  // accounting day, or whose check-in/check-out straddle midnight.
  // Both attendance and work-hours pages use this same text.
  function shiftWorkdayNote(row){
    if(!row?.clockIn||!row?.clockOut)return null;
    const input=normalizeTime(row.clockIn.timeStr),output=normalizeTime(row.clockOut.timeStr);
    const inDay=input.slice(0,10).replace(/\//g,'-');
    const outDay=output.slice(0,10).replace(/\//g,'-');
    const workday=s(row.accountingDateKey||row.dateKey).replace(/\//g,'-');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(inDay)||
       !/^\d{4}-\d{2}-\d{2}$/.test(outDay)||
       !/^\d{4}-\d{2}-\d{2}$/.test(workday))return null;
    const overnight=inDay!==outDay;
    const reassigned=workday!==inDay;
    if(!overnight&&!reassigned)return null;
    const shortDate=workday.slice(5).replace('-','/');
    const label=reassigned?'凌晨歸前日':'跨日班次';
    const reason=reassigned
      ? '同日凌晨開始且在 08:00 前下班，依夜間工作日歸前一天'
      : '上下班跨越午夜，依上班開始日歸屬工作日';
    const displayTime=value=>s(value).replace(/-/g,'/').replace('T',' ');
    const tooltip=[
      label,
      '工作日：'+workday.replace(/-/g,'/'),
      '實際上班：'+displayTime(row.clockIn.timeStr),
      '實際下班：'+displayTime(row.clockOut.timeStr),
      '歸屬說明：'+reason
    ].join('\n');
    return {kind:reassigned?'PREVIOUS_DAY':'OVERNIGHT',
      label,workday,shortDate,reason,tooltip,summary:label+'・計入 '+shortDate};
  }

  function explicitTargetId(r){return s(r.v5PairTargetId);}
  function legacyTargetId(r){return r.__type==='OUT'?s(r.manualPairClockInId):r.__type==='IN'?s(r.manualPairClockOutId):'';}
  function explicitTargetTime(r){
    return r.__type==='OUT'
      ? normalizeTime(r.manualPairClockInTimeStr)
      : (r.__type==='IN' ? normalizeTime(r.manualPairClockOutTimeStr) : '');
  }
  function validPair(a,b){
    const i=a.__type==='IN'?a:b.__type==='IN'?b:null;
    const o=a.__type==='OUT'?a:b.__type==='OUT'?b:null;
    if(!i||!o) return false;
    // V6.0.3：明確禁止跨員工配對。舊資料可能有重複 record.id，
    // 只看 ID 會把 A 員工的人工 OUT 掛到 B 員工的 IN。
    if(i.__identity!==o.__identity) return false;
    const d=o.__ts-i.__ts; return Number.isFinite(d)&&d>=0&&d<=MAX_SHIFT_MS;
  }
  function sessionIdentity(session){
    const r=session&&((session.clockIn)||(session.clockOut)||(Array.isArray(session.records)?session.records[0]:null));
    return r?(r.__identity||identity(r)):'';
  }
  function uniqueSessionRecords(memberSessions){
    const out=[],seen=new Set();
    (Array.isArray(memberSessions)?memberSessions:[]).forEach(session=>{
      const rows=Array.isArray(session&&session.records)&&session.records.length
        ? session.records
        : [session&&session.clockIn,session&&session.clockOut];
      rows.filter(Boolean).forEach(r=>{if(!seen.has(r)){seen.add(r);out.push(r);}});
    });
    return out;
  }
  function mergedSession(memberSessions,reason){
    const records=uniqueSessionRecords(memberSessions);
    const ins=records.filter(r=>r.__type==='IN').sort((a,b)=>a.__ts-b.__ts||a.__index-b.__index);
    const outs=records.filter(r=>r.__type==='OUT').sort((a,b)=>a.__ts-b.__ts||a.__index-b.__index);
    let inRec=ins[0]||null, outRec=outs.length?outs[outs.length-1]:null;
    // Close duplicate pairs were previously widened to earliest IN/latest
    // OUT. Apply the same nearest-boundary rule to these 15-minute versions:
    // otherwise 07:31 wins over 07:35 against an 08:00 shift start.
    if((ins.length>1||outs.length>1)&&inRec&&outRec){
      const shift=nearestEightHourWindow(inRec.__ts);
      if(shift){
        const nearIn=ins.slice().sort((a,b)=>Math.abs(a.__ts-shift.anchor)-Math.abs(b.__ts-shift.anchor))[0];
        const nearOut=outs.slice().sort((a,b)=>Math.abs(a.__ts-shift.end)-Math.abs(b.__ts-shift.end))[0];
        if(Math.abs(nearOut.__ts-shift.end)<=SHIFT_ALIGN_TOLERANCE_MS&&validPair(nearIn,nearOut)){
          inRec=nearIn;outRec=nearOut;
        }
      }
    }
    if(inRec&&outRec&&!validPair(inRec,outRec)){
      // 理論上近重複合併不會跨過 24 小時；若舊髒資料真的發生，退回原班次避免誤合。
      return memberSessions[0];
    }
    return pairSession(inRec,outRec,reason,records);
  }
  function consolidateNearDuplicateSessions(inputSessions){
    const groups=new Map();
    (Array.isArray(inputSessions)?inputSessions:[]).forEach(session=>{
      const id=sessionIdentity(session);
      if(!id){groups.set('NOID:'+(groups.size+1),[session]);return;}
      if(!groups.has(id))groups.set(id,[]);
      groups.get(id).push(session);
    });

    const result=[];
    groups.forEach(list=>{
      const completeClusters=[];
      const orphans=[];

      // ① 完整班次只有 IN 與 OUT 都在 15 分鐘內才可彼此合併。
      list.forEach(session=>{
        if(!(session.clockIn&&session.clockOut)){orphans.push(session);return;}
        let bestIndex=-1,bestScore=Infinity;
        completeClusters.forEach((cluster,index)=>{
          const base=mergedSession(cluster,'near-duplicate-complete');
          if(!base.clockIn||!base.clockOut)return;
          const inDiff=Math.abs(base.clockIn.__ts-session.clockIn.__ts);
          const outDiff=Math.abs(base.clockOut.__ts-session.clockOut.__ts);
          // Two completed, non-overlapping shifts are separate work, even minutes apart.
          if(Math.max(base.clockIn.__ts,session.clockIn.__ts)>=Math.min(base.clockOut.__ts,session.clockOut.__ts))return;
          if(inDiff<=NEAR_DUPLICATE_SIDE_MS&&outDiff<=NEAR_DUPLICATE_SIDE_MS){
            const score=inDiff+outDiff;
            if(score<bestScore){bestScore=score;bestIndex=index;}
          }
        });
        if(bestIndex>=0)completeClusters[bestIndex].push(session);
        else completeClusters.push([session]);
      });

      // ② 孤立 IN/OUT 若靠近完整班次同側，吸收到該班。
      const remainingOrphans=[];
      orphans.forEach(session=>{
        const side=session.clockIn?'IN':(session.clockOut?'OUT':'');
        const sideRec=side==='IN'?session.clockIn:session.clockOut;
        if(!sideRec){remainingOrphans.push(session);return;}

        let bestIndex=-1,bestDiff=Infinity;
        completeClusters.forEach((cluster,index)=>{
          const base=mergedSession(cluster,'near-duplicate-side');
          const target=side==='IN'?base.clockIn:base.clockOut;
          if(!target)return;
          if(side==='IN'&&sideRec.__ts>=base.clockOut.__ts)return;
          if(side==='OUT'&&sideRec.__ts<=base.clockIn.__ts)return;
          const anchored=[explicitTargetId(sideRec),legacyTargetId(sideRec)].filter(Boolean);
          const opposite=side==='IN'?base.clockOut:base.clockIn;
          if(!anchored.length||!anchored.includes(s(opposite?.id)))return;
          const diff=Math.abs(target.__ts-sideRec.__ts);
          if(diff<=NEAR_DUPLICATE_SIDE_MS&&diff<bestDiff){bestDiff=diff;bestIndex=index;}
        });
        if(bestIndex>=0)completeClusters[bestIndex].push(session);
        else remainingOrphans.push(session);
      });

      completeClusters.forEach(cluster=>{
        result.push(mergedSession(
          cluster,
          cluster.length>1?'near-duplicate-merged':(cluster[0].v6PairReason||'paired')
        ));
      });

      // ③ Without a confirmed counterpart, different timestamps remain distinct.
      const bySide={IN:[],OUT:[]};
      remainingOrphans.forEach(session=>{
        const side=session.clockIn?'IN':(session.clockOut?'OUT':'');
        if(side)bySide[side].push(session);
        else result.push(session);
      });
      ['IN','OUT'].forEach(side=>{
        const sorted=bySide[side].sort((a,b)=>{
          const ar=(side==='IN'?a.clockIn:a.clockOut),br=(side==='IN'?b.clockIn:b.clockOut);
          return (ar&&ar.__ts||0)-(br&&br.__ts||0);
        });
        result.push(...sorted);
      });
    });

    return result;
  }

  // General eight-hour shift rule: use the completed pairing nearest to the
  // scheduled 00-08, 08-16 or 16-24 window. This affects the DISPLAY/derived
  // work-hours model only; never delete or rewrite cloud punch events.
  //
  // Require a completed shift close to BOTH anchors. Otherwise the conflicting
  // rows remain visible as "overlap pending", not a fabricated full shift.
  const SHIFT_ANCHORS=[0,8,16];
  const SHIFT_ALIGN_TOLERANCE_MS=90*60*1000;
  function nearestEightHourWindow(start){
    if(!Number.isFinite(start))return null;
    const date=new Date(start);let best=null;
    for(let offset=-1;offset<=1;offset++){
      for(const hour of SHIFT_ANCHORS){
        const anchor=new Date(date.getFullYear(),date.getMonth(),date.getDate()+offset,hour).getTime();
        const diff=Math.abs(start-anchor);
        if(!best||diff<best.diff)best={anchor,end:anchor+8*3600000,diff};
      }
    }
    return best&&best.diff<=SHIFT_ALIGN_TOLERANCE_MS?best:null;
  }
  function selectNearestShiftOverlaps(rows){
    const groups=new Map(),hidden=new Set(),chosen=new Map();
    (Array.isArray(rows)?rows:[]).forEach(row=>{
      if(!row?.clockIn||!row?.clockOut)return;
      const who=sessionIdentity(row),start=ts(row.clockIn),end=ts(row.clockOut);
      if(!who||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return;
      const shift=nearestEightHourWindow(start);
      if(!shift)return;
      const groupKey=who+'|'+shift.anchor;
      if(!groups.has(groupKey))groups.set(groupKey,[]);
      groups.get(groupKey).push({row,start,end,shift});
    });
    groups.forEach(items=>{
      items.sort((a,b)=>a.start-b.start||a.end-b.end);
      const clusters=[];
      items.forEach(item=>{
        // A legitimate back-to-back second shift never joins the first.
        let match=clusters.find(cluster=>
          cluster.every(x=>Math.abs(x.start-item.start)<=SHIFT_ALIGN_TOLERANCE_MS) &&
          cluster.some(x=>Math.max(x.start,item.start)<Math.min(x.end,item.end)));
        if(match)match.push(item);
        else clusters.push([item]);
      });
      clusters.forEach(cluster=>{
        if(cluster.length<2)return;
        const eligible=cluster.filter(x=>Math.abs(x.end-x.shift.end)<=SHIFT_ALIGN_TOLERANCE_MS);
        // A short/early-out conflicting pair must not be presented as an
        // eight-hour confirmed shift when no valid clock-out is near its end.
        if(!eligible.length)return;
        eligible.sort((a,b)=>{
          const ea=Math.abs(a.start-a.shift.anchor)+Math.abs(a.end-a.shift.end);
          const eb=Math.abs(b.start-b.shift.anchor)+Math.abs(b.end-b.shift.end);
          if(ea!==eb)return ea-eb;
          const ma=isManual(a.row.clockIn)||isManual(a.row.clockOut)?1:0;
          const mb=isManual(b.row.clockIn)||isManual(b.row.clockOut)?1:0;
          if(ma!==mb)return ma-mb;
          return s(a.row.key).localeCompare(s(b.row.key));
        });
        const primary=eligible[0],alternates=cluster.filter(x=>x!==primary);
        // An exact-score tie with different underlying punches is ambiguous;
        // keep both visible for review rather than silently choose.
        if(eligible.length>1){
          const next=eligible[1];
          const aScore=Math.abs(primary.start-primary.shift.anchor)+Math.abs(primary.end-primary.shift.end);
          const bScore=Math.abs(next.start-next.shift.anchor)+Math.abs(next.end-next.shift.end);
          if(aScore===bScore) return;
        }
        alternates.forEach(x=>hidden.add(x.row));
        chosen.set(primary.row,{
          ...primary.row,
          attendanceStatus:'正常｜已依班別時間擇近',
          attendanceCheckLabels:[...new Set([...(primary.row.attendanceCheckLabels||[]),'依班別時間選用最接近之上下班','其他同班重疊配對保留備查'])],
          shiftAligned:true,shiftAlignedAlternateCount:alternates.length,
          shiftAlignedAnchorStart:primary.shift.anchor,
          shiftAlignedAnchorEnd:primary.shift.end,
          // Keep original pairs available for audit; do not promote them to
          // duplicateRecordCount or the existing automatic cloud delete list.
          shiftAlignedAlternates:alternates.map(x=>x.row)
        });
      });
    });
    return rows.filter(row=>!hidden.has(row)).map(row=>chosen.get(row)||row);
  }

  // Read-only all-employee audit of COMPLETED sessions, after explicit pairing
  // and safe near-duplicate consolidation. Do not discard either record or
  // treat two overlapping intervals as two confirmed work/overtime periods.
  function markOverlappingCompletedSessions(rows){
    const byEmployee=new Map(),flags=new Map();
    (Array.isArray(rows)?rows:[]).forEach(row=>{
      if(!row?.clockIn||!row?.clockOut)return;
      const identityKey=sessionIdentity(row);
      const start=ts(row.clockIn),end=ts(row.clockOut);
      if(!identityKey||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return;
      if(!byEmployee.has(identityKey))byEmployee.set(identityKey,[]);
      byEmployee.get(identityKey).push({row,start,end});
    });
    byEmployee.forEach(sessions=>{
      sessions.sort((a,b)=>a.start-b.start||a.end-b.end);
      let active=[];
      sessions.forEach(current=>{
        active=active.filter(previous=>previous.end>current.start);
        active.forEach(previous=>{
          // Strictly positive physical overlap. Touching end/start is allowed;
          // 2 genuine non-overlapping shifts must never be collapsed.
          const minutes=Math.ceil((Math.min(previous.end,current.end)-Math.max(previous.start,current.start))/60000);
          if(minutes<=0)return;
          for(const [a,b] of [[previous,current],[current,previous]]){
            if(!flags.has(a.row))flags.set(a.row,{peers:new Set(),minutes:0});
            const info=flags.get(a.row);
            info.peers.add(b.row.key);
            info.minutes=Math.max(info.minutes,minutes);
          }
        });
        active.push(current);
      });
    });
    return rows.map(row=>{
      const hit=flags.get(row);
      if(!hit)return row;
      return {...row,overlapIssue:true,overlapPeerCount:hit.peers.size,
        overlapMinutes:hit.minutes,attendanceStatus:'同人班次重疊待核',
        attendanceCheckLabels:[...new Set([...(row.attendanceCheckLabels||[]),'同人班次時段重疊待核'])]};
    });
  }

  function isSyntheticManualPairRecovery(r){
    const source=s(r&&r.source).toLowerCase();
    const id=s(r&&r.id);
    const note=s(r&&r.note);
    const location=s(r&&r.location);
    return source==='manual-pair-recovery' ||
      /^PAIRREC_(IN|OUT)_/i.test(id) ||
      note.includes('由人工補卡配對資料自動還原') ||
      location.includes('系統自動修復');
  }
  function calendarDateKey(r){
    const t=normalizeTime(r&&r.timeStr);
    return t ? t.slice(0,10) : '';
  }
  function suppressReplacedSyntheticRecoveries(records){
    const list=Array.isArray(records)?records:[],realKeys=new Set(),byId=new Map(),manualReal=[];
    list.forEach(r=>{
      const id=s(r.id);if(id){if(!byId.has(id))byId.set(id,[]);byId.get(id).push(r);}
      if(isSyntheticManualPairRecovery(r))return;
      if(Number.isFinite(r.__ts))realKeys.add([r.__identity,r.__type,calendarDateKey(r)].join('|'));
      if(isManual(r))manualReal.push(r);
    });
    return list.filter(r=>{
      if(!isSyntheticManualPairRecovery(r))return true;
      const key=[r.__identity,r.__type,calendarDateKey(r)].join('|');
      if(realKeys.has(key))return false;
      // Only retire a stale synthetic side when its exact old counterpart and
      // a genuine manual correction both explicitly select the same replacement.
      // A same-day alternative alone is not evidence that a real punch is obsolete.
      const oldTargets=[explicitTargetId(r),legacyTargetId(r)].filter(Boolean);
      for(const real of manualReal){
        if(real.__identity!==r.__identity||real.__type===r.__type)continue;
        const targets=[explicitTargetId(real),legacyTargetId(real)].filter(Boolean);
        // An impossible old synthetic side is superseded when its exact real
        // counterpart explicitly selects a valid replacement, even across dates.
        // Never apply this to a genuine punch or an unlinked same-day alternative.
        if(oldTargets.includes(s(real.id))&&!validPair(r,real)){
          const replacements=targets.flatMap(id=>byId.get(id)||[]).filter(t=>
            t!==r&&!isSyntheticManualPairRecovery(t)&&t.__identity===r.__identity&&
            t.__type===r.__type&&validPair(t,real));
          if(new Set(replacements.map(t=>s(t.id))).size===1)return false;
        }
        if(!validPair(r,real))continue;
        for(const targetId of targets){
          if(targetId===s(r.id))continue;
          const replacements=(byId.get(targetId)||[]).filter(t=>t.__identity===r.__identity&&t.__type===r.__type&&calendarDateKey(t)===calendarDateKey(r)&&validPair(t,real));
          if(!replacements.length)continue;
          for(const oldId of oldTargets){
            const chained=(byId.get(oldId)||[]).some(old=>old.__identity===r.__identity&&old.__type===real.__type&&calendarDateKey(old)===calendarDateKey(real)&&validPair(r,old)&&[explicitTargetId(old),legacyTargetId(old)].includes(targetId));
            if(chained)return false;
          }
        }
      }
      return true;
    });
  }
  // All consumers resolve the same correction lineage, including intermediate
  // edited snapshots. Never merge unrelated records just because an imported ID
  // was reused on another date, or because two separate punches look similar.
  function correctionVersions(snapshots){
    const groups=new Map();
    const editStamp=r=>{const flag=r.manuallyEdited===true||s(r.manuallyEdited).toLowerCase()==='true';return flag?(Date.parse(s(r.manuallyEditedAt))||0):0;};
    const origin=r=>{
      const key=s(r.sourceEventKey);if(!key||key.includes('PAIRGRP')||key.includes('TYPE:'))return '';
      const match=key.match(/(\d{3,4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?)\|/);
      return match?normalizeTime(match[1]):'';
    };
    snapshots.forEach(r=>{
      if(!s(r.id)||!r.__identity||r.__type==='OTHER')return;
      const key=JSON.stringify([r.__identity,r.__type,s(r.id)]);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(r);
    });
    const superseded=new Set();
    // An explicit original event key also identifies copies reimported under
    // a different record ID. Scope by normalized employee and punch direction.
    const originIndex=new Map(),timeIndex=new Map();
    const put=(map,k,r)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(r);};
    const eventIdentity=(r,t)=>JSON.stringify([r.__identity,r.__type,t]);
    for(const r of snapshots){
      if(!r.__identity||r.__type==='OTHER'||r.__identity.startsWith('REVIEW:'))continue;
      if(r.timeStr)put(timeIndex,eventIdentity(r,r.timeStr),r);
      const root=origin(r);if(root)put(originIndex,eventIdentity(r,root),r);
    }
    for(const newer of snapshots){
      const root=origin(newer);
      if(!root||!editStamp(newer)||!Number.isFinite(newer.__ts)||!newer.__identity||newer.__identity.startsWith('REVIEW:'))continue;
      const k=eventIdentity(newer,root);
      const candidates=new Set([...(timeIndex.get(k)||[]),...(originIndex.get(k)||[])]);
      for(const older of candidates){
        if(older===newer||editStamp(older)>=editStamp(newer))continue;
        // Never treat a different explicitly identified original event as the
        // same punch just because its corrected time happens to equal the root.
        if(origin(older)&&origin(older)!==root)continue;
        superseded.add(older);
      }
    }
    groups.forEach(list=>{
      // A saved edit carries the original event key, even after a second edit.
      // Compare versions sharing that same origin, not just the first raw time.
      for(const newer of list){
        if(!editStamp(newer)||!Number.isFinite(newer.__ts))continue;
        const root=origin(newer);
        if(root)for(const older of list){
          if(older===newer||editStamp(older)>=editStamp(newer))continue;
          const oldRoot=origin(older);
          if((oldRoot&&oldRoot===root)||older.timeStr===root)superseded.add(older);
        }
      }
      // Older archived snapshots occasionally omit the original-event key.
      // Allow a narrowly scoped legacy correction only when one distinct older
      // timestamp and one latest edited timestamp exist on the same calendar
      // date for this employee, ID and direction. Ambiguous IDs stay visible.
      const byDay=new Map();
      for(const rec of list){
        if(superseded.has(rec)||!Number.isFinite(rec.__ts))continue;
        const day=rec.timeStr.slice(0,10);
        if(!byDay.has(day))byDay.set(day,[]);
        byDay.get(day).push(rec);
      }
      byDay.forEach(dayRows=>{
        const latest=Math.max(0,...dayRows.map(editStamp));if(!latest)return;
        const edited=dayRows.filter(r=>editStamp(r)===latest);
        const latestTimes=new Set(edited.map(r=>r.timeStr));
        if(latestTimes.size!==1)return;
        const winner=edited[0];
        const other=dayRows.filter(r=>r.timeStr!==winner.timeStr);
        if(new Set(other.map(r=>r.timeStr)).size!==1||other.some(r=>editStamp(r)>=latest))return;
        if(other.some(r=>Math.abs(r.__ts-winner.__ts)>90*60000))return;
        // If both sides identify different original physical events, do not
        // infer that they are versions of the same event.
        const root=origin(winner);
        if(other.some(r=>{const oldRoot=origin(r);return oldRoot&&root&&oldRoot!==root&&r.timeStr!==root;}))return;
        if(root&&other.some(r=>origin(r)||r.timeStr!==root))return;
        other.forEach(r=>superseded.add(r));
      });
    });
    return snapshots.filter(r=>!superseded.has(r));
  }
  // An incomplete date-only import can be superseded only by one precise
  // event with the same ID, worker, direction and calendar date. Reused IDs
  // and ambiguous multiple times must remain available for review.
  function suppressDateOnlyVersions(rows){
    const key=r=>{
      const recordId=s(r?.id),type=recordType(r),worker=identity(r);
      const employee=normEmp(r?.empId||r?.['自定義編號']);
      const time=normalizeTime(r?.timeStr||r?.['出勤時間']);
      if(!recordId||!worker||type==='OTHER'||!(/^\d{4}\/\d{2}\/\d{2}(?: |$)/.test(time)))return '';
      return JSON.stringify([recordId,worker,employee,type,time.slice(0,10)]);
    };
    const times=new Map();
    for(const row of rows){
      const k=key(row);if(!k||!Number.isFinite(ts(row)))continue;
      if(!times.has(k))times.set(k,new Set());
      times.get(k).add(normalizeTime(row.timeStr||row['出勤時間']));
    }
    return rows.filter(row=>{
      const time=normalizeTime(row?.timeStr||row?.['出勤時間']);
      return !/^\d{4}\/\d{2}\/\d{2}$/.test(time)||times.get(key(row))?.size!==1;
    });
  }
  function buildShifts(rawRecords){
    const snapshots=(Array.isArray(rawRecords)?rawRecords:[]).map(normalizedRecord);
    // Legacy imports reuse IDs across dates and even across shifts. IDs alone
    // must never collapse timed events. Remove only a date-only version whose
    // same employee/direction/ID/calendar date has exactly one precise time.
    const precisionKey=r=>s(r.id)&&/^\d{4}\/\d{2}\/\d{2}/.test(r.timeStr)
      ? [r.__identity,r.__type,s(r.id),r.timeStr.slice(0,10)].join('|') : '';
    const preciseTimes=new Map();
    snapshots.forEach(r=>{
      const key=precisionKey(r);if(!key||!Number.isFinite(r.__ts))return;
      if(!preciseTimes.has(key))preciseTimes.set(key,new Set());
      preciseTimes.get(key).add(r.__ts);
    });
    const currentVersions=correctionVersions(snapshots);
    const prepared=currentVersions.filter(r=>r.__type!=='OTHER'&&r.__identity).filter(r=>{
      if(Number.isFinite(r.__ts)||!/^\d{4}\/\d{2}\/\d{2}$/.test(r.timeStr))return true;
      return preciseTimes.get(precisionKey(r))?.size!==1;
    });
    const effective=suppressReplacedSyntheticRecoveries(prepared);
    const incomplete=effective.filter(r=>!Number.isFinite(r.__ts));
    const timed=effective.filter(r=>Number.isFinite(r.__ts));
    // V6.0.7：舊 manual-pair-recovery 若同人同日同側已有真正事件，先丟掉 synthetic recovery。
    // 例如 23:40 IN 曾被舊 recovery 01:02 OUT 綁住，但同日另有真正 07:51 OUT，
    // 必須讓 07:51 參與正式班次配對，不能讓舊 recovery 永久搶走上班。
    const normalized=dedupe(timed);
    // V6.0.3：同一個舊 record.id 可能不只一筆，不能 Map(id -> 單筆)。
    // 改成 Map(id -> 候選陣列)，再用員工身份、方向、目標時間挑真正 target。
    const byId=new Map();
    normalized.forEach(r=>{
      const id=s(r.id);
      if(!id) return;
      if(!byId.has(id)) byId.set(id,[]);
      byId.get(id).push(r);
    });

    const used=new Set(),sessions=[];
    const use=(a,b,reason)=>{if(!a||!b||used.has(a)||used.has(b)||!validPair(a,b)) return false;const i=a.__type==='IN'?a:b,o=a.__type==='OUT'?a:b;used.add(i);used.add(o);sessions.push(pairSession(i,o,reason));return true;};

    const pickExplicitTarget=(r,id)=>{
      const wantedType=r.__type==='OUT'?'IN':(r.__type==='IN'?'OUT':'');
      if(!wantedType) return null;
      const wantedTime=explicitTargetTime(r);
      const candidates=(byId.get(id)||[])
        .filter(t=>
          t!==r &&
          !used.has(t) &&
          t.__type===wantedType &&
          t.__identity===r.__identity &&
          validPair(r,t)
        )
        .sort((a,b)=>{
          const ae=wantedTime&&normalizeTime(a.timeStr)===wantedTime?0:1;
          const be=wantedTime&&normalizeTime(b.timeStr)===wantedTime?0:1;
          if(ae!==be) return ae-be;
          return Math.abs(a.__ts-r.__ts)-Math.abs(b.__ts-r.__ts);
        });
      return candidates[0]||null;
    };

    normalized.forEach(r=>{
      if(used.has(r)) return;
      const ids=[explicitTargetId(r),legacyTargetId(r)].filter(Boolean);
      for(const id of ids){
        const t=pickExplicitTarget(r,id);
        if(t&&use(r,t,'explicit-id')) return;
      }
    });
    // V6.0.7：反向人工配對由每筆全表掃描，改為一次建立目標 ID 索引。
    // 同一目標可有多筆候選；仍保留原排序與 used/身份/24 小時驗證。
    const reverseTargetIndex=new Map();
    normalized.forEach(x=>{
      const targetIds=new Set([explicitTargetId(x),legacyTargetId(x)].filter(Boolean));
      targetIds.forEach(targetId=>{
        if(!reverseTargetIndex.has(targetId)) reverseTargetIndex.set(targetId,[]);
        reverseTargetIndex.get(targetId).push(x);
      });
    });
    normalized.forEach(r=>{
      if(used.has(r)||!s(r.id)) return;
      const rt=normalizeTime(r.timeStr);
      const candidates=(reverseTargetIndex.get(s(r.id))||[])
        .filter(x=>
          !used.has(x) &&
          x!==r &&
          x.__identity===r.__identity &&
          validPair(r,x)
        )
        .sort((a,b)=>{
          const at=explicitTargetTime(a), bt=explicitTargetTime(b);
          const ae=at&&at===rt?0:1, be=bt&&bt===rt?0:1;
          if(ae!==be) return ae-be;
          return Math.abs(a.__ts-r.__ts)-Math.abs(b.__ts-r.__ts);
        });
      const t=candidates[0]||null;
      if(t) use(r,t,'reverse-explicit-id');
    });
    normalized.forEach(r=>{
      if(used.has(r)||!isManual(r)) return;
      const want=r.__type==='OUT'?'IN':'OUT';let best=null,bestDiff=Infinity;
      normalized.forEach(c=>{
        if(c===r||used.has(c)||c.__type!==want||c.__identity!==r.__identity) return;
        if(!validPair(r,c)) return;
        const d=Math.abs(c.__ts-r.__ts);if(d<bestDiff){best=c;bestDiff=d;}
      });
      if(best) use(r,best,'manual-rescue');
    });

    const groups=new Map();
    normalized.forEach(r=>{if(used.has(r))return;if(!groups.has(r.__identity))groups.set(r.__identity,[]);groups.get(r.__identity).push(r);});
    groups.forEach(list=>{
      list.sort((a,b)=>a.__ts-b.__ts||a.__index-b.__index);
      const open=[];
      for(const r of list){
        if(r.__type==='IN'){open.push(r);continue;}
        if(r.__type==='OUT'){
          while(open.length&&r.__ts-open[0].__ts>MAX_SHIFT_MS){const old=open.shift();used.add(old);sessions.push(pairSession(old,null,'expired-in'));}
          if(open.length){const i=open.shift();use(i,r,'fifo');}
          else{used.add(r);sessions.push(pairSession(null,r,'orphan-out'));}
        }
      }
      open.forEach(i=>{if(!used.has(i)){used.add(i);sessions.push(pairSession(i,null,'open-in'));}});
    });
    const consolidated=consolidateNearDuplicateSessions(sessions);
    // Keep damaged source rows visible for review; never fabricate midnight or
    // discard the row because its source lost the time component.
    incomplete.forEach(r=>{
      const row=pairSession(r.__type==='IN'?r:null,r.__type==='OUT'?r:null,'incomplete-time');
      row.timePrecisionIssue=true;
      row.attendanceStatus='原始打卡時間不完整';
      row.attendanceCheckLabels=['原始打卡時間不完整'];
      consolidated.push(row);
    });
    const audited=markOverlappingCompletedSessions(selectNearestShiftOverlaps(consolidated));
    audited.sort((a,b)=>(b.sortTime||0)-(a.sortTime||0));
    return audited;
  }
  function install(){
    if(typeof window==='undefined') return false;
    window.p79V6BuildDailyAttendanceRows=buildShifts;
    window.buildDailyAttendanceRows=function(sourceRecords){return buildShifts(sourceRecords);};
    window.p79AttendanceEngineVersion='V6.0.18-CORRECTION-LINEAGE';
    console.info('[PORT79] Attendance V6.0.18 shared corrected-event lineage installed');
    return true;
  }
  return {MAX_SHIFT_MS,NEAR_DUPLICATE_SIDE_MS,suppressDateOnlyVersions,normalizeTime,recordType,identity,isManual,dedupe,accountingDateForSession,shiftWorkdayNote,markOverlappingCompletedSessions,selectNearestShiftOverlaps,buildShifts,install};
});
if(typeof window!=='undefined'&&window.P79AttendanceV6){window.P79AttendanceV6.install();}

