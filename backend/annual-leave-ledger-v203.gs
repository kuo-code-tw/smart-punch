// Separate append-only annual leave account; never writes employee/leave records.
// The source snapshot is evidence, not a certification of final unused days.
function p79AnnualLedgerEngineV203_(){
 const DAY=86400000;
 function date(s){s=String(s==null?'':s).trim().replace(/^民國\s*/,'').replace(/年|月/g,'/').replace(/日$/,'');const m=/^(\d{2,4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);if(!m)return null;const y=Number(m[1])+(m[1].length<4?1911:0),mo=Number(m[2]),d=Number(m[3]),v=new Date(Date.UTC(y,mo-1,d));return y>=1900&&v.getUTCFullYear()===y&&v.getUTCMonth()===mo-1&&v.getUTCDate()===d?v:null;}
 const iso=d=>d.toISOString().slice(0,10);
 function add(d,n){const y=d.getUTCFullYear(),m=d.getUTCMonth()+n;return new Date(Date.UTC(y,m,Math.min(d.getUTCDate(),new Date(Date.UTC(y,m+1,0)).getUTCDate())));}
 function tier(y){return y<1?0:y===1?7:y===2?10:y<5?14:y<10?15:Math.min(30,y+6);}
 function round(n){return Math.round(n*1000000)/1000000;}
 function period(hire,asOf,mode){const h=date(hire),at=date(asOf);if(!h||!at||at<h||!['calendar','anniversary'].includes(mode))return null;let y=at.getUTCFullYear()-h.getUTCFullYear();if(add(h,y*12)>at)y--;const six=add(h,6),one=add(h,12);let a,b,n;
 if(mode==='anniversary'){a=y>=1?add(h,y*12):at>=six?six:h;b=y>=1?add(h,(y+1)*12):at>=six?one:six;n=y>=1?tier(y):at>=six?3:0;}
 else{const yr=at.getUTCFullYear();a=new Date(Date.UTC(yr,0,1));b=new Date(Date.UTC(yr+1,0,1));n=0;function segment(x,z,v){n+=v*Math.max(0,Math.min(+z,+b)-Math.max(+x,+a))/(z-x);}segment(six,one,3);for(let i=Math.max(1,yr-h.getUTCFullYear()-1);i<=yr-h.getUTCFullYear()+1;i++)segment(add(h,i*12),add(h,(i+1)*12),tier(i));}
 return {mode,start:iso(a),end:iso(new Date(+b-DAY)),annual:round(n)};}
 function sourceEnd(b){const s=String(b&&b.asOf||'').trim();const m=/^(\d{4})[-/](\d{1,2})$/.exec(s);if(m&&Number(m[2])>=1&&Number(m[2])<=12)return iso(new Date(Date.UTC(Number(m[1]),Number(m[2]),0)));const d=date(s);return d?iso(d):'';}
 function usage(leaves,id,p,cutoff){const seen=new Map(),items=[];let issue='';for(const l of leaves){if(String(l.empId||'').trim().toUpperCase()!==id||! /特休|年假/.test(String(l.leaveType||''))||l.status!=='已核准')continue;const a=date(l.startTime),b=date(l.endTime);if(!a||!b||b<a){issue='核准年假日期不明';continue;}const start=iso(a),end=iso(b);if(end<p.start||start>p.end)continue;const key=String(l.id||'').trim(),days=Number(l.days);if(!key||!Number.isFinite(days)||days<=0){issue='核准年假缺少識別碼或天數';continue;}const signature=JSON.stringify([start,end,days]);if(seen.has(key)){if(seen.get(key)!==signature)issue='同一請假 ID 資料不一致';continue;}seen.set(key,signature);
 const count=(b-a)/DAY+1,lo=Math.max(+a,+date(p.start)),hi=Math.min(+b,+date(p.end));if((start<p.start||end>p.end||cutoff&&start<=cutoff&&end>cutoff)&&days!==count){issue='跨期部分日年假須人工核對';continue;}const total=(lo===+a&&hi===+b)?days:(hi-lo)/DAY+1;let eligible=0;if(cutoff&&iso(new Date(lo))<=cutoff){eligible=iso(new Date(hi))<=cutoff?total:(+date(cutoff)-lo)/DAY+1;}items.push({id:key,days:total,eligible});}
 return {used:round(items.reduce((n,x)=>n+x.days,0)),eligible:round(items.reduce((n,x)=>n+x.eligible,0)),issue,ids:items.map(x=>x.id)};}
 function account(emp,leaves,archive,decision,mode,today){const id=String(emp.empId||'').trim().toUpperCase(),p=period(emp.startDate,today,mode);const raw=archive&&archive.balance,old=sourceEnd(raw);const status=String(emp.employmentStatus||'').trim().toLowerCase();if(!p||!['','active','在職'].includes(status)||emp.terminationDate)return {state:'review',reason:'到職日、制度或在職狀態須核對',archive:archive||null,period:p};
 if(!archive)return {state:'review',reason:'尚未完成原始年假歸檔',period:p};
 if(raw&&(!old||old>=p.start))return {state:'legacy',reason:'原正式餘額仍屬本期或基準不明，不重複發放',period:p,archive};
 if(!raw&&String(emp.startDate||'')&&date(emp.startDate)<date('2027-01-01'))return {state:'review',reason:'舊員工無可驗證原始餘額',period:p,archive};
 const d=decision&&decision.periodStart===p.start&&decision.mode===mode?decision:null;
 const u=usage(leaves,id,p,d&&d.expiry);if(u.issue)return {state:'review',reason:u.issue,period:p,archive};
 const carry=d?d.carry:0,carryUsed=Math.min(carry,u.eligible),annualUsed=round(u.used-carryUsed),carryRemaining=d&&today<=d.expiry?round(carry-carryUsed):0;
 return {state:'current',period:p,archive,decision:d,used:u.used,annualUsed,carryUsed,carryRemaining,remaining:round(Math.max(0,p.annual-annualUsed)+carryRemaining),unsettled:!!raw&&!d,expiredCarry:d&&today>d.expiry?round(carry-carryUsed):0};}
 function decision(input,p,raw,today){const carry=Number(input.carry),paid=Number(input.paid),balance=Number(input.confirmedRemaining),expiry=String(input.expiry||'');if(!raw||!p||!Number.isFinite(carry)||!Number.isFinite(paid)||!Number.isFinite(balance)||carry<0||paid<0||balance<0||Math.abs(carry+paid-balance)>1e-6)throw Error('展延及結清天數必須等於確認的舊剩餘');if(carry>0&&(!date(expiry)||expiry<p.start||expiry>p.end))throw Error('展延期限須位於新一期內');if(!String(input.note||'').trim())throw Error('須填寫舊餘額核對及員工協議／結清依據');return {mode:p.mode,periodStart:p.start,carry,paid,confirmedRemaining:balance,expiry:carry?expiry:'',note:String(input.note).slice(0,500),confirmedAt:today};}
 return {date,period,sourceEnd,usage,account,decision};
}
function p79AnnualLedgerSheetV203_(ss,create){const name='年假年度帳本V1';let sheet=ss.getSheetByName(name);if(!sheet&&create){sheet=ss.insertSheet(name);sheet.getRange(1,1,1,5).setValues([['唯一鍵','工號','類型','資料JSON','保存時間']]);}if(sheet&&JSON.stringify(sheet.getRange(1,1,1,5).getDisplayValues()[0])!==JSON.stringify(['唯一鍵','工號','類型','資料JSON','保存時間']))throw Error('年假帳本格式不符，禁止覆寫');return sheet;}
function p79AnnualLedgerRowsV203_(sheet){const result=new Map();if(!sheet||sheet.getLastRow()<2)return result;for(const r of sheet.getRange(2,1,sheet.getLastRow()-1,5).getDisplayValues()){if(!r[0])continue;if(result.has(r[0]))throw Error('年假帳本有重複識別碼');const data=JSON.parse(r[3]);result.set(r[0],{id:r[1],type:r[2],data});}return result;}
function p79AnnualLedgerApiV203_(data,write){
 const ss=getSpreadsheet_(true),s=userRequireTokenCore_(ss,data.token||data.gcToken||''),role=String(s.adminRole||'').toLowerCase(),manager=!s.punchOnly&&(role==='superadmin'||role==='admin'),access=role==='superadmin'?'manage':normalizeSystemPermissionLevel_((s.systemPermissions||{}).leave,'none');
 if(manager&&access==='none'||write&&(!manager||access!=='manage'))throw Error('沒有年假帳本權限');
 const lock=LockService.getScriptLock();if(!lock.tryLock(5000))return {ok:false,retryable:true,rejectedBeforeWrite:true,error:'年假帳本忙碌，尚未變更'};
 try{
 const engine=p79AnnualLedgerEngineV203_(),today=Utilities.formatDate(new Date(),'Asia/Taipei','yyyy-MM-dd'),cfg=getSystemConfig_(),mode=(cfg.p79SystemSettingsV1||{}).annualLeaveMode;
 const employees=p79GetEmployeeMasterCached_(ss).filter(e=>normalizeEmpId_(e.empId)!=='ADMIN'&&(manager||normalizeEmpId_(e.empId)===normalizeEmpId_(s.empId)));
 const sheet=p79AnnualLedgerSheetV203_(ss,write),rows=p79AnnualLedgerRowsV203_(sheet),leaves=readLeaveRecords_(getSheetFast_(ss,SHEET_LEAVE,LEAVE_HEADERS)),append=[];
 function put(key,id,type,obj){if(rows.has(key))return;const json=JSON.stringify(obj);if(json.length>45000)throw Error('年假帳本單筆資料超過安全容量');append.push([key,id,type,json,today]);rows.set(key,{id,type,data:obj});}
 function history(id,type){return Array.from(rows.values()).filter(r=>r.id===id&&r.type===type).map(r=>r.data);}
 function keyPeriod(id,p){return id+':'+p.mode+':'+p.start;}
 function sourceFor(id,p){const closed=history(id,'closed').filter(r=>r.period.end<p.start).sort((a,b)=>b.period.end.localeCompare(a.period.end))[0];return closed?{balance:{asOf:closed.period.end,remaining:closed.remaining},capturedAt:closed.closedAt,closedPeriod:closed.period}:rows.get('legacy:'+id)?.data;}
 function accountFor(e,at){const id=normalizeEmpId_(e.empId),p=engine.period(e.startDate,at,mode);if(!p)return engine.account(e,leaves,rows.get('legacy:'+id)?.data,null,mode,at);
 const opens=history(id,'opened'),overlap=opens.find(r=>r.start<=p.end&&r.end>=p.start&&(r.mode!==p.mode||r.start!==p.start||r.end!==p.end||r.annual!==p.annual));
 if(overlap)return {state:'review',reason:'既有正式期間與目前制度或年資不同，禁止重複發放',period:p,archive:sourceFor(id,p)};
 const open=opens.find(r=>r.mode===p.mode&&r.start===p.start),previous=opens.filter(r=>r.end<p.start).sort((a,b)=>b.end.localeCompare(a.end))[0];
 if(previous&&new Date(+engine.date(previous.end)+86400000).toISOString().slice(0,10)!==p.start)return {state:'review',reason:'前一期與本期之間有未歸檔期間',period:p,archive:sourceFor(id,p)};
 if(previous&&!rows.has('closed:'+keyPeriod(id,previous)))return {state:'review',reason:'前一期尚未完成歸檔',period:p,archive:sourceFor(id,p)};
 const archive=sourceFor(id,p),d=rows.get('decision:'+keyPeriod(id,p));
 const result=engine.account(e,leaves,archive,d&&d.data,mode,at);
 // A retroactive cancellation/edit must not silently change an already closed period or an agreed carry.
 if(previous){const closed=rows.get('closed:'+keyPeriod(id,previous))?.data;const oldSource=sourceFor(id,previous),oldDecision=rows.get('decision:'+keyPeriod(id,previous));const now=engine.account(e,leaves,oldSource,oldDecision&&oldDecision.data,previous.mode,previous.end);
 if(closed&&(now.state!=='current'||now.used!==closed.used||now.remaining!==closed.remaining))return {state:'review',reason:'歷史請假異動，原結算保留，須核對調整',period:p,archive};}
 if(result.state==='current'&&!open)return Object.assign(result,{state:'unopened',reason:'新一期尚未寫入年度帳本'});
 return result;}
 if(write&&data.operation==='archive'){
 for(const e of employees){const id=normalizeEmpId_(e.empId);if(!id)continue;put('legacy:'+id,id,'legacy',{balance:e.leaveBalance||null,startDate:e.startDate||'',capturedAt:today});
 const p=engine.period(e.startDate,today,mode);if(!p)continue;
 const previous=history(id,'opened').filter(r=>r.end<p.start).sort((a,b)=>b.end.localeCompare(a.end))[0];
 if(previous&&!rows.has('closed:'+keyPeriod(id,previous))){
 const prior=engine.account(e,leaves,sourceFor(id,previous),rows.get('decision:'+keyPeriod(id,previous))?.data,previous.mode,previous.end);
 if(prior.state==='current'&&prior.period.start===previous.start&&prior.period.annual===previous.annual&&!prior.unsettled){put('closed:'+keyPeriod(id,previous),id,'closed',{period:previous,used:prior.used,remaining:prior.remaining,expiredCarry:prior.expiredCarry,closedAt:today});}}
 const result=accountFor(e,today);if(result.state==='unopened')put('opened:'+keyPeriod(id,p),id,'opened',p);
 }}
 else if(write&&data.operation==='decision'){
 const id=normalizeEmpId_(data.empId),e=employees.find(x=>normalizeEmpId_(x.empId)===id);if(!e)throw Error('找不到已歸檔員工');const p=engine.period(e.startDate,today,mode),account=accountFor(e,today);
 if(account.state!=='current'||!account.unsettled)throw Error('該員工尚未符合新期年假結轉條件');
 const key='decision:'+keyPeriod(id,p),d=engine.decision(data,p,account.archive.balance,today);d.actor=normalizeEmpId_(s.empId);
 if(rows.has(key))throw Error('本期已確認展延／結清，禁止重複入帳');put(key,id,'decision',d);
 }else if(write)throw Error('不支援的年假帳本操作');
 if(append.length){const start=sheet.getLastRow()+1;sheet.getRange(start,1,append.length,5).setNumberFormat('@').setValues(append);SpreadsheetApp.flush();const verified=sheet.getRange(start,1,append.length,5).getDisplayValues();if(JSON.stringify(verified)!==JSON.stringify(append))throw Error('年假帳本讀回未確認，請重新讀取，勿重複操作');}
 const accounts=Object.create(null);for(const e of employees){const id=normalizeEmpId_(e.empId);accounts[id]=accountFor(e,today);}
 return {ok:true,version:203,today,mode,accounts,archived:employees.filter(e=>rows.has('legacy:'+normalizeEmpId_(e.empId))).length,employeeCount:employees.length,appended:append.length};
 }finally{lock.releaseLock();}
}
