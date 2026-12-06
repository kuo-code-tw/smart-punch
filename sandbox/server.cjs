'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const MODES=Object.freeze({dev:{host:'127.0.0.1',port:18721},uat:{host:'127.0.0.2',port:18722}});
const CSP="default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; worker-src 'none'; object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'";
const PAGES=new Set(['index.html','hr/index.html','attendance/index.html','schedule/index.html','leave/index.html','work-hours/index.html','aqc-efficiency/index.html','history-data/index.html']);
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.ico':'image/x-icon','.woff2':'font/woff2'};
const root=path.resolve(__dirname,'..');
function requireOfflineNamespace(){
 if(process.platform!=='linux'||fs.readdirSync('/sys/class/net').some(x=>x!=='lo')||!fs.existsSync('/sys/class/net/lo'))
  throw Error('B-00 requires a Linux container with --network none; do not run in a normal browser/network.');
}
function start(mode){
 requireOfflineNamespace();
 if(!Object.hasOwn(MODES,mode))throw Error('Only dev or uat; production mode forbidden');
 const {host,port}=MODES[mode],origin='http://'+host+':'+port;
 const store=require('./fixture-store.cjs').createStore(mode);
 const headers={'Content-Security-Policy':CSP,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-P79-Environment':mode};
 const send=(res,status,body,type='application/json; charset=utf-8')=>{res.writeHead(status,{...headers,'Content-Type':type});res.end(type.startsWith('application/json')?JSON.stringify(body):body);};
 const error=(res,status,message)=>send(res,status,{ok:false,error:message,environment:mode,synthetic:true});
 const server=http.createServer(async(req,res)=>{
  try{
   if(req.headers.host!==host+':'+port)return error(res,403,'Host rejected');
   if(req.headers.origin&&req.headers.origin!==origin)return error(res,403,'Origin rejected');
   const u=new URL(req.url,origin);
   if(u.origin!==origin)return error(res,403,'External target rejected');
   if(u.pathname==='/__sandbox/api'){
    if(req.method==='GET'&&u.searchParams.get('action')==='fixtureRead')return send(res,200,store.view());
    if(req.method!=='POST'||req.headers.origin!==origin)return error(res,403,'Unsupported or cross-origin fixture action');
    if(!String(req.headers['content-type']||'').startsWith('application/json'))return error(res,415,'Only JSON fixture requests');
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>8192)return error(res,413,'Fixture payload too large');}
    let data;try{data=JSON.parse(raw)}catch(_){return error(res,400,'Invalid fixture JSON');}
    try{return send(res,200,store.mutate(data));}catch(e){return error(res,e.status||500,e.status?e.message:'Fixture calculation failed');}
   }
   if(!['GET','HEAD'].includes(req.method))return error(res,405,'No writes to source preview');
   if(u.pathname==='/__sandbox/workspace')return send(res,200,fs.readFileSync(path.join(__dirname,'workspace.html')),'text/html; charset=utf-8');
   if(u.pathname==='/__sandbox/'||u.pathname==='/__sandbox'){
    return send(res,200,'<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>PORT79 '+mode.toUpperCase()+' 合成資料沙箱</title><h1>PORT79 '+mode.toUpperCase()+'｜合成資料沙箱</h1><p>僅記憶體測試資料；禁止真實帳號、正式 GAS 與正式資料。正式功能預覽尚未完成端點模擬。</p><button id="load">讀取測試考勤</button><button id="add">新增測試打卡</button><pre id="result"></pre><script>const show=async()=>{const r=await fetch("/__sandbox/api?action=fixtureRead");document.querySelector("#result").textContent=JSON.stringify(await r.json(),null,2)};document.querySelector("#load").onclick=show;document.querySelector("#add").onclick=async()=>{await fetch("/__sandbox/api",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"fixtureAddPunch",record:{id:"QA-UI-ADD",empId:"QA-002",timeStr:"2026/10/25 00:00:17",status:"上班簽到"}})});await show()};</script></html>','text/html; charset=utf-8');
   }
   let rel=decodeURIComponent(u.pathname).replace(/^\/smart-punch\//,'/').replace(/^\/+/,'');
   if(!rel||rel.endsWith('/'))rel+='index.html';
   if(rel.split('/').some(p=>p==='.'||p==='..'||p.startsWith('.'))||rel.includes('\\'))return error(res,403,'Invalid path');
   const ext=path.extname(rel).toLowerCase();
   if(!PAGES.has(rel)&&!(rel.startsWith('assets/')&&TYPES[ext]&&ext!=='.html')&&!['port79-attendance-core.js','attendance/v6-engine.js','hr/port79-hr-verified-metrics.js','hr/port79-hr-reference-dashboard.js','hr/port79-hr-live-statistics.js'].includes(rel))return error(res,404,'Not an allowed source asset');
   const target=path.resolve(root,rel);
   if(!fs.existsSync(target)||!fs.statSync(target).isFile()||!fs.realpathSync(target).startsWith(root+path.sep))return error(res,404,'Source asset unavailable');
   return send(res,200,req.method==='HEAD'?'':fs.readFileSync(target),TYPES[ext]||'application/octet-stream');
  }catch(_){if(!res.headersSent)error(res,500,'Sandbox request rejected');else res.end();}
 });
 return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,()=>resolve({mode,origin,close:()=>new Promise((yes,no)=>server.close(e=>e?no(e):yes()))}));});
}
module.exports={start,requireOfflineNamespace,MODES,PAGES};
