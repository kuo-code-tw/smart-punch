'use strict';
// Official source: https://data.gov.tw/dataset/123662 (NTPC, annual dataset).
// Only publish independently verified ORIGINAL statutory dates; not substitute
// office holidays, weekends, typhoons, election dates or inferred employee leave.
const fs=require('node:fs'),path=require('node:path');
const API='https://data.ntpc.gov.tw/api/datasets/308dcd75-6434-45bc-a95f-584da4fed251/json';
const FIXED={'01-01':'開國紀念日','02-28':'和平紀念日','04-04':'兒童節','05-01':'勞動節','09-28':'教師節','10-10':'國慶日','10-25':'臺灣光復暨金門古寧頭大捷紀念日','12-25':'行憲紀念日'};
const DAY=86400000,iso=n=>new Date(n).toISOString().slice(0,10),monthDay=d=>d.slice(5);
function validateYear(year,rows){
 if(!Array.isArray(rows)||rows.length<100||rows.length>366)throw Error(year+' 年官方資料不完整或尚未公布');
 const byDate=new Map(),yearString=String(year);
 for(const row of rows){
  const raw=String(row?.date||'').replace(/[-/]/g,'');
  if(!/^\d{8}$/.test(raw)||raw.slice(0,4)!==yearString||String(row.year)!==yearString)throw Error('年度或日期欄位不符');
  const d=raw.slice(0,4)+'-'+raw.slice(4,6)+'-'+raw.slice(6);
  if(!Number.isFinite(Date.parse(d))||iso(Date.parse(d))!==d||byDate.has(d))throw Error('日曆重複或無效日期 '+d);
  byDate.set(d,row);
 }
 const isHoliday=row=>String(row?.isholiday||'').trim()==='是'||String(row?.isholiday||'').trim()==='2';
 const sourceText=row=>String(row?.name||'').trim();
 const isSubstitute=row=>/補假|調整放假|補班/.test(String(row?.holidaycategory||'')+' '+sourceText(row));
 const result={},expected=new Set();
 function add(date,name){
  const row=byDate.get(date);
  if(!isHoliday(row)||isSubstitute(row))throw Error('官方原始假日未核對 '+date+' '+name);
  expected.add(date);
  const k=monthDay(date),prior=result[k];
  result[k]=prior?[...(Array.isArray(prior)?prior:[prior]),name]:name;
 }
 for(const [md,name] of Object.entries(FIXED))add(yearString+'-'+md,name);
 // Do not use browser lunar conversion: some ICU versions disagree with
 // Taiwan's published calendar. Anchor on explicitly named ORIGINAL dates.
 const originals=[...byDate].filter(([,row])=>isHoliday(row)&&!isSubstitute(row));
 const named=pattern=>originals.filter(([,row])=>pattern.test(sourceText(row))).map(([date])=>date);
 const eve=named(/^(?:農曆)?除夕(?:日)?$/);
 const before=named(/小年夜|春節前一日|除夕前一日/);
 const first=named(/(?:春節|農曆|正月)初一/);
 const anchors=new Set([...eve.map(d=>iso(Date.parse(d)+DAY)),
    ...before.map(d=>iso(Date.parse(d)+2*DAY)),...first]);
 // Exactly one independently identified New Year anchor required.
 if(anchors.size!==1)throw Error('官方春節原日無法唯一核對');
 const spring=Date.parse([...anchors][0]);
 const springNames=['春節前一日','除夕','春節初一','春節初二','春節初三'];
 springNames.forEach((name,i)=>add(iso(spring+(i-2)*DAY),name));
 for(const [pattern,name] of [[/端午/,'端午節'],[/中秋/,'中秋節']]){
  const matches=named(pattern);
  if(matches.length!==1)throw Error('官方節日名稱未能唯一核對 '+name);
  add(matches[0],name);
 }
 const qingming=[...byDate.keys()].filter(date=>/^\d{4}-04-0[456]$/.test(date)&&
  /清明|民族掃墓/.test(sourceText(byDate.get(date)))&&!isSubstitute(byDate.get(date)));
 if(qingming.length!==1)throw Error('清明節原日無法唯一核對');
 add(qingming[0],'清明節');
 for(const [date,row] of byDate){
  if(isHoliday(row)&&!isSubstitute(row)&&/放假之紀念日及節日/.test(String(row.holidaycategory||''))&&!expected.has(date))
   throw Error('官方新增或未識別假日，須核對法定規則：'+date+' '+sourceText(row));
 }
 if(Object.values(result).flat().length!==16)throw Error('法定16日基準不符，停止自動發布');
 return Object.fromEntries(Object.entries(result).sort(([a],[b])=>a.localeCompare(b)));
}
async function fetchYear(year){
 const url=new URL(API);url.searchParams.set('$filter','year eq '+year);url.searchParams.set('page','0');url.searchParams.set('size','400');
 const result=await fetch(url,{signal:AbortSignal.timeout(30000),headers:{Accept:'application/json'}});
 if(!result.ok)throw Error('官方日曆 HTTP '+result.status);
 return validateYear(year,await result.json());
}
const MARKER=/const P79_REST_HOLIDAY_YEARS = ([\s\S]*?);\n\/\/ END VERIFIED HOLIDAY YEARS/;
function extendArchive(source,year,data){
 const match=source.match(MARKER);if(!match)throw Error('找不到年度資料區塊');
 const archive=JSON.parse(match[1]);
 if(Object.hasOwn(archive,String(year)))return source; // never rewrite published history
 archive[year]=data;
 return source.replace(MARKER,'const P79_REST_HOLIDAY_YEARS = '+JSON.stringify(archive,null,2)+';\n// END VERIFIED HOLIDAY YEARS');
}
async function main(){
 const root=path.resolve(__dirname,'..'),file=path.join(root,'assets/port79-rest-allocation.js');
 let source=fs.readFileSync(file,'utf8'),next=source;
 const archive=JSON.parse(source.match(MARKER)[1]);
 const year=Number(new Intl.DateTimeFormat('en',{timeZone:'Asia/Taipei',year:'numeric'}).format(new Date()));
 for(const y of [year,year+1]){
  if(Object.hasOwn(archive,String(y))){
   if(process.argv.includes('--verify-existing')&&y===year+1){
    const fresh=await fetchYear(y);
    if(JSON.stringify(fresh)!==JSON.stringify(archive[y]))throw Error(y+' 年政府資料與既有版本不符，保持原版本，請核對來源差異');
    console.log(y+' 年官方API交叉核對成功');
   }else console.log(y+' 年已有正式年度版本，保留不重算');
   continue;
  }
  try{const data=await fetchYear(y);next=extendArchive(next,y,data);console.log(y+' 年官方日期核對成功');}
  catch(error){console.warn('未更新 '+y+'：'+error.message);if(y===year)throw error;}
 }
 if(source===next)return;
 // Bump the existing script URL for all three consumers in the same atomic Git commit.
 const stamp=new Date().toISOString().slice(0,10).replaceAll('-','');
 const pages=['schedule/index.html','attendance/index.html','work-hours/index.html'];
 const updated=pages.map(p=>{
  const target=path.join(root,p),html=fs.readFileSync(target,'utf8');
  const changed=html.replace(/(port79-rest-allocation\.js\?[^"\s]*?&annual=)\d{8}/g,(_,prefix)=>prefix+stamp);
  if(!changed.includes('annual='+stamp))throw Error('年度模組網址未核對：'+p);
  return [target,changed];
 });
 fs.writeFileSync(file,next);
 for(const [target,bytes] of updated)fs.writeFileSync(target,bytes);
}
module.exports={validateYear,extendArchive,fetchYear};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
