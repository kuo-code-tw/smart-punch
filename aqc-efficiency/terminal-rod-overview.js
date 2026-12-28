/* 79/80/81 actual-berth AQC overview. Read-only, bound to terminal-ops monthly stats. */
(function(root){
'use strict';
const RODS=Object.freeze({'79':['AQC7901','AQC7902','AQC7903','AQC7905'],'80':['AQC8001','AQC8002','AQC8003','AQC8005','AQC8006'],'81':[]});
const fmt=n=>Number(n).toLocaleString('zh-TW',{maximumFractionDigits:2});
const number=v=>{
 if(v===null||v===undefined||String(v).trim()==='')return null;
 const n=Number(String(v).replace(/,/g,''));
 return Number.isFinite(n)&&n>=0?n:null;
};
function portOf(value){
 const match=String(value??'').trim().toUpperCase().replace(/\s+/g,'').match(/^(79|80|81)(?:[LR]|碼頭)?$/);
 return match?match[1]:'';
}
function craneOf(row){
 const matches=new Set();
 for(const value of [row.number,row.gcNo,row.aqc,row.aqcNo,row.craneNo]){
  const raw=String(value??'').trim().toUpperCase();
  for(const m of raw.matchAll(/(?:^|[^A-Z0-9])(?:(?:AQC|GC)[\s#-]*)?((?:79|80|81)\d{2})(?![A-Z0-9])/g))matches.add('AQC'+m[1]);
 }
 return matches.size===1?[...matches][0]:'';
}
function calculate(stats){
 const masterPort=new Map(),ports={};
 for(const ship of stats.ships||[]){
  const no=String(ship.workingNo||ship.sourceWorkingNo||'').trim(),port=portOf(ship.wharf);
  if(no&&port)masterPort.set(no,port);
 }
 for(const code of Object.keys(RODS))ports[code]={
  code,ships:0,billed:0,disc:0,load:0,moves:0,shift:0,hc:0,bundle:0,bundleShips:[],shiftMissing:false,hcMissing:false,
  rods:[]
 };
 for(const s of stats.byWharf||[]){
  const code=portOf(s.wharf),port=ports[code];
  if(!port)continue;
  port.ships+=s.ships||0;port.billed+=s.billed||0;
  port.disc+=s.disc||0;port.load+=s.load||0;port.moves+=s.moves||0;port.shift+=s.shift||0;port.hc+=s.hc||0;port.bundle+=s.bundle||0;
 }
 for(const entry of stats.bundleByShip||[]){
  const port=ports[portOf(entry.wharf)];
  if(port&&number(entry.bundle)>0)port.bundleShips.push(entry);
 }
 for(const ship of stats.ships||[]){
  const port=ports[portOf(ship.wharf)];
  if(port&&number(ship.shiftMoves)===null&&number(ship.workingSheetSource?.shiftMoves)===null)port.shiftMissing=true;
  if(port&&number(ship.hatches)===null&&number(ship.workingSheetSource?.hatches)===null)port.hcMissing=true;
 }
 let unmatched=0,conflicts=0;
 // Crane identifiers identify equipment, never its actual berth.
 for(const r of stats.records||[]){
  const name=craneOf(r);
  if(!name){unmatched++;continue}
  const wharf=portOf(r.wharf)||(!String(r.wharf||'').trim()?masterPort.get(String(r.workingNo||'').trim()):'');
  const port=ports[wharf];
  if(!port){conflicts++;continue}
  let row=port.rods.find(x=>x.name===name);
  if(!row){row={name,records:0,disc:0,load:0,hc:0,discOK:true,loadOK:true,hcOK:true};port.rods.push(row);}
  row.records++;
  const rawDisc=number(r.disc),rawLoad=number(r.load);
  const mv=rawDisc!==null&&rawLoad!==null&&typeof recordMoveValues==='function'?recordMoveValues(r):null;
  const disc=mv?number(mv.disc):rawDisc,load=mv?number(mv.load):rawLoad,hc=number(r.hatches??r.hc??r.hatchCount);
  if(disc===null)row.discOK=false;else row.disc+=disc;
  if(load===null)row.loadOK=false;else row.load+=load;
  if(hc===null)row.hcOK=false;else row.hc+=hc;
 }
 for(const port of Object.values(ports)){
  port.rods.sort((a,b)=>a.name.localeCompare(b.name));
  for(const rod of port.rods){
   rod.discValue=rod.records&&rod.discOK?rod.disc:null;
   rod.loadValue=rod.records&&rod.loadOK?rod.load:null;
   rod.hcValue=rod.records&&rod.hcOK?rod.hc:null;
   rod.quantity=rod.discValue!==null&&rod.loadValue!==null?rod.discValue+rod.loadValue:null;
   rod.status=!rod.records?'none':rod.quantity===null?'review':'reported';
  }
  port.recorded=port.rods.filter(r=>r.status==='reported').length;
  port.noRecords=port.rods.filter(r=>r.status==='none').length;
  port.needsReview=port.rods.filter(r=>r.status==='review').length;
  port.hasRodData=port.rods.some(r=>r.quantity!==null);
  port.incomplete=port.rods.some(r=>r.status==='review');
  port.rodQuantity=port.rods.reduce((sum,r)=>sum+(r.quantity||0),0);
  port.rodDisc=port.rods.reduce((sum,r)=>sum+(r.discValue||0),0);
  port.rodLoad=port.rods.reduce((sum,r)=>sum+(r.loadValue||0),0);
  port.rodHc=port.rods.reduce((sum,r)=>sum+(r.hcValue||0),0);
  port.hcIncomplete=port.rods.some(r=>r.records&&r.hcValue===null);
 }
 return {ports,unmatched,conflicts};
}
function markup(){
 const card=code=>{
  const names='依實際作業碼頭';
  return '<section class="p79-rod-card" aria-label="'+code+'碼頭逐桿作業統計">'+
   '<header class="p79-rod-banner"><strong class="p79-rod-title">⚓ '+code+'碼頭</strong><span class="p79-rod-roster">'+names+'</span>'+
   '<div class="p79-rod-port-metrics"><span class="p79-rod-total"><small>本月作業櫃數</small><b id="terminalPort'+code+'Total">—</b></span>'+ 
   '<span class="p79-rod-flip"><small>翻艙 SHIFT（另列）</small><b id="terminalPort'+code+'Flip">—</b></span></div></header>'+
   '<p class="p79-rod-bundle-origin" id="terminalPort'+code+'BundleInfo"></p>'+ 
   '<div class="p79-rod-scroll"><table class="p79-rod-table"><thead><tr><th>吊桿編號</th><th>狀態</th><th>吊桿作業櫃數</th><th>進口櫃</th><th>出口櫃</th><th>轉運櫃</th><th>艙蓋 H/C</th></tr></thead>'+
   '<tbody id="terminalRod'+code+'Body"></tbody><tfoot id="terminalRod'+code+'Foot"></tfoot></table></div></section>';
 };
 return '<div class="p79-rod-dashboard"><div class="p79-rod-update" id="terminalOverviewUpdate" aria-live="polite">資料更新：—</div>'+
  '<div class="p79-rod-summary-scroll"><table class="p79-rod-summary"><thead><tr>'+
  '<th>碼頭</th><th>實作吊桿數</th><th>有紀錄(支)</th><th>完工船數</th><th>待核(支)</th><th>本月作業櫃數</th><th>翻艙 SHIFT（不加總）</th><th>進口櫃</th><th>出口櫃</th><th>轉運櫃</th><th>合計</th><th>艙蓋 H/C</th>'+
  '</tr></thead><tbody id="terminalOverviewBody"></tbody></table></div>'+
  '<p class="p79-rod-caption">ⓘ 碼頭總量：79／80／81 實際靠泊｜逐桿：依本月實際作業日期與作業碼頭｜「有紀錄」非即時設備狀態</p>'+
  '<div class="p79-rod-cards">'+card('79')+card('80')+card('81')+'</div>'+
  '<p class="p79-rod-footnote">碼頭「本月作業櫃數」依實際 79／80／81 碼頭船舶主檔正式作業量；同一吊桿跨碼頭作業，各筆只歸入實際作業碼頭。Bundle 依所屬船舶與靠泊碼頭歸屬，SHIFT 另列、不重複加總。逐桿作業櫃數按實際作業日期，使用正式效率 DISC／LOAD（Bundle 正規化），艙蓋 H/C 依各支 AQC 的 WORKING REPORT 加總，互不混算；缺資料顯示「—」。</p>'+
  '<div class="p79-rod-caution" id="terminalOverviewCaution" role="note"></div></div>';
}
function render(stats,state){
 const mount=document.getElementById('terminalRodOverviewMount');
 if(!mount)return;
 if(!mount.querySelector('#terminalOverviewBody'))mount.innerHTML=markup();
 const s=calculate(stats),amt=(v,has)=>has?fmt(v):'—';
 const top=document.getElementById('terminalOverviewBody');
 top.innerHTML=['79','80','81'].map(code=>{
  const p=s.ports[code],has=p.ships>0;
  return '<tr data-port="'+code+'"><td class="p79-rod-primary">'+code+'</td><td>'+p.rods.length+'</td>'+
   '<td class="p79-rod-green">'+p.recorded+'</td><td>'+p.ships+'</td><td>'+p.needsReview+'</td>'+
   '<td class="p79-rod-strong">'+amt(p.billed,has)+'</td><td class="p79-rod-flip-quantity">'+amt(p.shift,has&&!p.shiftMissing)+'</td><td>'+amt(p.disc,has)+'</td><td class="p79-rod-green">'+amt(p.load,has)+'</td><td>—</td><td class="p79-rod-strong">'+amt(p.billed,has)+'</td><td>'+amt(p.hc,has&&!p.hcMissing)+'</td></tr>';
 }).join('');
 for(const code of ['79','80','81']){
  const port=s.ports[code],body=document.getElementById('terminalRod'+code+'Body');
  document.getElementById('terminalPort'+code+'Total').textContent=amt(port.billed,port.ships>0);
  document.getElementById('terminalPort'+code+'Flip').textContent=amt(port.shift,port.ships>0&&!port.shiftMissing);
  const origin=port.bundleShips.map(x=>String(x.workingNo||'無 WORKING NO.')+'（'+fmt(x.bundle)+'）').join('、');
  document.getElementById('terminalPort'+code+'BundleInfo').textContent=port.ships>0?'Bundle 扣除 '+fmt(port.bundle)+' 櫃'+(origin?'｜船舶 WORKING NO. '+origin:'｜本月該碼頭無已填報扣除量'):'尚無船舶來源可核對 Bundle';
  const val=(v,cls='')=>'<td class="'+(v===null?'p79-rod-muted ': '')+cls+'">'+(v===null?'—':fmt(v))+'</td>';
  body.innerHTML=port.rods.map(r=>{
   const label=r.status==='reported'?'有紀錄':r.status==='review'?'待核對':'未有紀錄';
   return '<tr><td class="p79-rod-name">'+r.name+'</td><td><span class="p79-rod-pill '+r.status+'">'+label+'</span>' +'</td>'+
    val(r.quantity,'p79-rod-strong')+val(r.discValue)+val(r.loadValue,'p79-rod-green')+'<td class="p79-rod-muted">—</td>'+val(r.hcValue)+'</tr>';
  }).join('')||'<tr><td colspan="7">尚無該碼頭作業紀錄</td></tr>';
  const has=port.hasRodData&&!port.incomplete;
  document.getElementById('terminalRod'+code+'Foot').innerHTML='<tr><td colspan="2">'+code+'碼頭吊桿小計'+'</td><td>'+amt(port.rodQuantity,has)+'</td><td>'+amt(port.rodDisc,has)+'</td><td class="p79-rod-green">'+amt(port.rodLoad,has)+'</td><td>—</td><td>'+amt(port.rodHc,has&&!port.hcIncomplete)+'</td></tr>';
 }
 const stamp=state.loadedMonth===stats.month&&state.loadedAt?
   '↻ 資料更新：'+new Date(state.loadedAt).toLocaleString('zh-TW',{hour12:false}):
   '↻ 本機快取／未驗證更新時間';
 document.getElementById('terminalOverviewUpdate').textContent=stamp;
 const warnings=[];
 const observed=new Set(Object.values(s.ports).flatMap(p=>p.rods.map(r=>r.name)));
 const idle=Object.values(RODS).flat().filter(name=>!observed.has(name));
 if(idle.length)warnings.push('本月三碼頭均無可辨識作業紀錄的已知吊桿：'+idle.join('、')+'（不預設作業碼頭）');
 if(s.unmatched)warnings.push(s.unmatched+' 筆作業紀錄未能對應到唯一 AQC（不納入逐桿小計）');
 if(s.conflicts)warnings.push(s.conflicts+' 筆作業紀錄的缺少可確認的實際作業碼頭（待核）');
 for(const code of ['79','80','81']){
  if(s.ports[code].shiftMissing)warnings.push(code+'碼頭有船舶缺少 SHIFT 來源，翻艙數量暫不顯示');
  if(s.ports[code].hcMissing)warnings.push(code+'碼頭有船舶缺少艙蓋 H/C 主檔來源，碼頭 H/C 總量暫不顯示');
  if(s.ports[code].hcIncomplete)warnings.push(code+'碼頭有逐桿 H/C 欄位缺漏，相關逐桿艙蓋數顯示「—」');
 }
 document.getElementById('terminalOverviewCaution').textContent=warnings.join('；');
}
root.P79TerminalRodOverview={render,calculate,portOf,craneOf,RODS};
})(window);
