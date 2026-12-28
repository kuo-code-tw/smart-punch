'use strict';
// Scheduled, public-source-only refresh. Never touches private vessel/HR/WORKING REPORT data.
const fs=require('node:fs');
const path=require('node:path');
const OUTPUT=path.join(__dirname,'../data-sources/route-service-names.json');
const SOURCE='https://www.tpct.com.tw/global-coverage/';
const ATLAS='https://atlas.flexport.com/service/code%3AWHLC%3A';
const PORT_PAGES=[
 'https://atlas.flexport.com/oceanport/locode%3ATWKHH/cbp%3A58309/name%3Akaohsiung-taiwan',
 'https://atlas.flexport.com/oceanport/locode%3ATWKEL/cbp%3A58301/name%3Akeelung',
 'https://atlas.flexport.com/oceanport/locode%3ATWTXG/cbp%3A58303/name%3Ataichung',
 'https://atlas.flexport.com/oceanport/id%3Addf034a2-c85f-4606-9500-140ac5089df3/locode%3ATWTPE/cbp%3A58304/name%3Ataipei'
];
const CHECK_LIMIT=36; // bounded daily work; rotate rather than starving later codes

const lexicon=Object.freeze({
 'ASIA':'亞洲','EAST ASIA':'東亞','NORTHEAST ASIA':'東北亞','SOUTH EAST ASIA':'東南亞',
 'SOUTHEAST ASIA':'東南亞','S.E.A':'東南亞','SEA':'東南亞',
 'JPN':'日本','JP':'日本','JAPAN':'日本','JAPAN KANTO':'日本關東','JAPAN KANSAI':'日本關西',
 'KANTO':'關東','KANSAI':'關西','KOREA':'韓國','SOUTH KOREA':'韓國',
 'TAIWAN':'台灣','TW':'台灣','TWN':'台灣','CHINA':'中國大陸','CN':'中國大陸','CHN':'中國大陸','HKG':'香港','HK':'香港','TH':'泰國','THA':'泰國','PH':'菲律賓','PHL':'菲律賓','KR':'韓國','KOR':'韓國','ID':'印尼','IDN':'印尼','MY':'馬來西亞','MYS':'馬來西亞','SG':'新加坡','SGP':'新加坡',
 'NORTH CHINA':'華北','SOUTH CHINA':'華南','PRC':'中國大陸',
 'PHILIPPINES':'菲律賓','L U Z O N':'呂宋','LUZON':'呂宋',
 'VN':'越南','VNM':'越南','VIET NAM':'越南','VIETNAM':'越南','HAIPHONG':'海防','HAI PHONG':'海防',
 'THAILAND':'泰國','INDONESIA':'印尼','MALAYSIA':'馬來西亞',
 'SINGAPORE':'新加坡','HONG KONG':'香港','HONGKONG':'香港',
 'XIAMEN':'廈門','FUZHOU':'福州','PORT KLANG':'巴生港',
 'MANILA':'馬尼拉','MYANMAR':'緬甸','CAMBODIA':'柬埔寨',
 'INDIA':'印度','PAKISTAN':'巴基斯坦','COLOMBO':'可倫坡',
 'OKINAWA':'沖繩','BUSAN':'釜山','MINDANAO':'民答那峨',
 'STRAITS':'海峽','AMERICA':'美洲','SOUTH AMERICA':'南美洲',
 'WEST COAST':'西岸','EAST COAST':'東岸','PACIFIC':'太平洋',
 'NORTH PACIFIC':'北太平洋','CENTRAL AMERICA':'中美洲','UNITED STATES':'美國','USA':'美國','MEXICO':'墨西哥','CANADA':'加拿大','AUSTRALIA':'澳洲','NEW ZEALAND':'紐西蘭','SRI LANKA':'斯里蘭卡','BANGLADESH':'孟加拉','UNITED ARAB EMIRATES':'阿拉伯聯合大公國','SAUDI ARABIA':'沙烏地阿拉伯','BRAZIL':'巴西','PERU':'秘魯','CHILE':'智利','PANAMA':'巴拿馬'
});
function normalizeCode(value){
 const c=String(value||'').trim().toUpperCase();
 return /^[A-Z0-9]{2,8}$/.test(c)?c:'';
}
function decodeHtml(value){return String(value||'').replace(/&amp;/gi,'&').replace(/&nbsp;/gi,' ').replace(/&quot;/gi,'"').replace(/&#39;/g,"'").replace(/&#x([0-9a-f]+);/gi,(_,v)=>String.fromCodePoint(parseInt(v,16))).replace(/&#([0-9]+);/gi,(_,v)=>String.fromCodePoint(Number(v)));}
function discoverCodes(text){
 const html=decodeHtml(text).replace(/<[^>]+>/g,' ');
 const results=new Set();
 const pattern=/航線代碼\s*[:：]\s*([A-Z0-9]{2,6})(?![A-Z0-9])(?:\s*\([NS]\))?/gi;
 for(const m of html.matchAll(pattern)){
  const code=normalizeCode(m[1]);if(code)results.add(code);
 }
 return [...results];
}
// Public port pages expose service links; shared-service rows may use another
// operator's URL. Such codes are only candidates, verified against WHLC later.
function discoverAtlasCodes(html){
 const text=decodeHtml(html).replace(/\\u003c/gi,'<').replace(/\\u003e/gi,'>');
 const found=new Set();
 const link=/\/service\/code(?:%3A|:)([A-Z0-9]{2,8})(?:%3A|:)([A-Z0-9]{2,8})(?![A-Z0-9])/gi;
 for(const m of text.matchAll(link))if(m[1].toUpperCase()==='WHLC')found.add(normalizeCode(m[2]));
 for(const row of text.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)){
  if(!/\bWHLC\b|Wan\s+Hai/i.test(row[0]))continue;
  for(const m of row[0].matchAll(link))found.add(normalizeCode(m[2]));
 }
 return [...found].filter(Boolean);
}
function exactService(text,code){
 const title=new RegExp('<title[^>]*>\\s*WHLC\\s+'+code+'\\s+Service(?:\\s|<|$)','i');
 const description=new RegExp('WHLC(?:%3A|:)'+code+'(?![A-Z0-9])(?:\\s+\\([^)]*\\))?\\s+is\\s+Wan Hai','i');
 return title.test(text)||description.test(text);
}
function englishService(html,code){
 const c=normalizeCode(code);if(!c)return '';
 const text=decodeHtml(html).replace(/\\u003c/gi,'<').replace(/\\u003e/gi,'>');
 // Accept only an exact WHLC service code, never another carrier's homonymous code.
 if(!exactService(text,c))return '';
 const patterns=[
  new RegExp('WHLC\\s+'+c+'\\s+Service\\s+-\\s+([^<\\r\\n]{3,100})(?:<|$)','i'),
  new RegExp('WHLC(?:%3A|:)'+c+'\\s*\\(([^)]{3,100})\\)\\s+is\\s+Wan Hai','i')
 ];
 for(const re of patterns){
  const match=text.match(re);
  if(!match)continue;
  const name=match[1].replace(/\s+/g,' ').trim().replace(/\s*\|\s*Flexport.*$/i,'');
  if(name.length>=3&&name.length<=90&&/^[A-Za-z0-9 .,/()'&–—-]+$/.test(name))return name;
 }
 return '';
}
function translateEnglish(name,code=''){
 const text=String(name||'').toUpperCase().replace(/[‐‑–—]/g,'-')
  .replace(/\bSERVICE(?:S)?\b.*$/,'').replace(/\bEXPRESS\b/g,'').trim()
  .replace(/[\s-]+$/,'');
 if(!text)return '';
 if(code==='JTH'&&text==='KANSAI-S')return '日本關西－台灣－香港航線';
 if(text==='KANSAI-S')return '日本關西 S 航線';
 const parts=text.split(/\s*[-/]\s*/).map(x=>x.trim().replace(/\s+/g,' ')).filter(Boolean);
 if(!parts.length||parts.length>6)return '';
 const translated=[];
 for(const part of parts){
  const zh=lexicon[part];if(!zh)return '';
  translated.push(part==='HAIPHONG'||part==='HAI PHONG'?'越南海防':zh);
 }
 return translated.join('－')+'航線';
}
// Descriptive fallback is based ONLY on explicit port-country labels in
// the exact carrier service page. It is not an official marketing name.
function portRotationName(html,code){
 const text=decodeHtml(html);
 if(!normalizeCode(code)||!exactService(text,normalizeCode(code)))return '';
 const countries=new Set();
 for(const m of text.matchAll(/<a\b[^>]*href=["'][^"']*\/oceanport\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)){
  const label=m[1].replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
  const country=label.split(',').pop().trim().toUpperCase();
  const zh=lexicon[country];if(zh)countries.add(zh);
 }
 return countries.size>=2&&countries.size<=8?[...countries].join('－')+'航線（依掛靠港）':'';
}
function isTransient(error){
 const status=Number(error?.status||String(error?.message||'').match(/HTTP (\d{3})/)?.[1]);
 return status===408||status===429||status>=500&&status<600||error?.name==='AbortError'||error instanceof TypeError;
}
async function readWithRetry(read,url,delay=700){
 try{return await read(url)}catch(error){
  if(!isTransient(error))throw error;
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  return read(url);
 }
}
function chooseCodes(codes,now=new Date(),limit=CHECK_LIMIT){
 const sorted=[...new Set(codes.map(normalizeCode).filter(Boolean))].sort();
 if(sorted.length<=limit)return sorted;
 const start=(Math.floor(now.getTime()/86400000)*limit)%sorted.length;
 return Array.from({length:limit},(_,i)=>sorted[(start+i)%sorted.length]);
}
async function request(url,timeoutMs=7000){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),timeoutMs);
 try{
  const response=await fetch(url,{signal:ctrl.signal,headers:{'User-Agent':'Port79-route-directory-sync/1.0 (public metadata lookup)','Accept':'text/html'}});
  if(!response.ok)throw Object.assign(Error('HTTP '+response.status),{status:response.status});
  return await response.text();
 }finally{clearTimeout(timer)}
}
async function refresh({read=request,file=OUTPUT,now=new Date(),retryDelay=700,ports=PORT_PAGES}={}){
 const original=JSON.parse(fs.readFileSync(file,'utf8'));
 const routes=original.routes||{},unresolved=original.unresolved||{};
 const discovered=new Set();let sourceSuccess=0;
 for(const [url,parser] of [[SOURCE,discoverCodes],...ports.map(url=>[url,discoverAtlasCodes])]){
  try{const html=await readWithRetry(read,url,retryDelay);if(typeof html!=='string')throw Error('empty public response');const found=parser(html);if(!found.length)throw Error('no verifiable service links');for(const code of found)discovered.add(code);sourceSuccess++;}
  catch(e){console.warn('Public directory unavailable:',url,e.message)}
 }
 // Revisit verified English-only findings and rotate candidates when the
 // catalogue is larger than a single scheduled request budget.
 const codes=chooseCodes([...discovered,...Object.keys(unresolved)].filter(code=>!routes[code]),now);
 let updated=0,observed=0,failed=0;
 for(const code of codes){
  let html='';
  try{html=await readWithRetry(read,ATLAS+code,retryDelay)}catch(e){failed++;console.warn('Metadata lookup '+code+': '+e.message);continue}
  if(typeof html!=='string')continue;
  const english=englishService(html,code);
  const translated=english?translateEnglish(english,code):'';
  const zh=translated||portRotationName(html,code);
  if(english||zh)observed++;
  if(zh){
   routes[code]={zh,...(english?{english}:{}),source:ATLAS+code,...(!translated?{name_kind:'port_rotation'}:{})};
   delete unresolved[code];updated++;
  }else if(english&&(!unresolved[code]||unresolved[code].english!==english)){
   unresolved[code]={english,source:ATLAS+code};updated++;
  }
 }
 if(updated){
  const next={schema_version:1,updated_at:now.toISOString().slice(0,10),
    routes:Object.fromEntries(Object.entries(routes).sort(([a],[b])=>a.localeCompare(b))),
    unresolved:Object.fromEntries(Object.entries(unresolved).sort(([a],[b])=>a.localeCompare(b)))};
  fs.writeFileSync(file,JSON.stringify(next,null,2)+'\n');
 }
 const result={discovered:discovered.size,checked:codes.length,observed,updated,sourceSuccess,failed};
 console.log(JSON.stringify(result));
 // Report a complete discovery outage rather than pretending the refresh ran.
 if(!sourceSuccess&&!observed)throw Error('All public route directories unavailable');
 return result;
}
if(require.main===module)refresh().catch(e=>{console.error(e);process.exitCode=1});
module.exports={discoverCodes,discoverAtlasCodes,englishService,translateEnglish,portRotationName,chooseCodes,readWithRetry,refresh,PORT_PAGES};
