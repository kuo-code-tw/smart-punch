/* 同源公開目錄自動補全航線；不修改 WORKING SHEET、雲端或船舶統計。 */
(function(root){
'use strict';
if(!root)return;
const CACHE='port79_route_names_verified_v2',LEGACY_CACHE='port79_route_names_verified_v1',FRESH=6*60*60*1000,MISSING_FRESH=15*60*1000,RETRY=5*60*1000;
const validCode=code=>/^[A-Z0-9]{2,8}$/.test(String(code||''));
const names=Object.create(null),unresolved=Object.create(null);
const observedCodes=new Set();
let checkedAt=0,lastAttempt=0,loading=null,loaded=false;
function apply(data){
 if(!data||data.schema_version!==1||!data.routes||typeof data.routes!=='object')return false;
 let changed=false;
 for(const [key,record] of Object.entries(data.routes)){
  const code=String(key||'').trim().toUpperCase();
  const zh=String(record?.zh||'').trim();
  if(!validCode(code)||zh.length<2||zh.length>90||!/[\u3400-\u9fff]/.test(zh)||/[<>]/.test(zh))continue;
  if(names[code]!==zh){names[code]=zh;changed=true;}
  if(unresolved[code])delete unresolved[code];
 }
 for(const [key,record] of Object.entries(data.unresolved||{})){
  const code=String(key||'').trim().toUpperCase();
  const en=String(record?.english||'').trim();
  if(validCode(code)&&!names[code]&&en.length>2&&en.length<100&&/^[A-Za-z0-9 .,&\/-]+$/.test(en)&&unresolved[code]!==en){
    unresolved[code]=en;changed=true;
  }
 }
 return changed;
}
try{
 const saved=JSON.parse(root.localStorage?.getItem(CACHE)||'null');
 if(saved&&typeof saved.at==='number'&&saved.data){apply(saved.data);checkedAt=saved.at;}
 else {const legacy=JSON.parse(root.localStorage?.getItem(LEGACY_CACHE)||'null');if(legacy?.data)apply(legacy.data);}
}catch(_){}
function lookup(code){const key=String(code||'').trim().toUpperCase();return validCode(key)?(names[key]||''):'';}
function english(code){const key=String(code||'').trim().toUpperCase();return validCode(key)?(unresolved[key]||''):'';}
function missing(){return [...observedCodes].filter(code=>!names[code]);}
function ensure(force=false,codes=[]){
 // The monthly screen passes only route codes, never vessel / employee data.
 // Missing codes stay local. A public-only scheduled catalogue expands them;
 // no user-session or working-sheet information is sent to an outside service.
 for(const value of Array.isArray(codes)?codes:[]){
  const code=String(value||'').trim().toUpperCase();
  if(validCode(code)&&observedCodes.size<2000)observedCodes.add(code);
 }
 const now=Date.now();
 if(loading)return loading;
 const maxAge=missing().length?MISSING_FRESH:FRESH;
 if(!force&&((checkedAt&&now-checkedAt<maxAge)||(lastAttempt&&now-lastAttempt<RETRY)))return Promise.resolve(false);
 if(typeof root.fetch!=='function')return Promise.resolve(false);
 lastAttempt=now;
 loading=Promise.resolve().then(()=>root.fetch('../data-sources/route-service-names.json?slot='+Math.floor(now/MISSING_FRESH),{cache:'no-cache',credentials:'same-origin'}))
  .then(response=>{if(!response?.ok)throw Error('航線名稱目錄暫不可用');return response.json()})
  .then(data=>{
    if(!data||data.schema_version!==1||!data.routes||typeof data.routes!=='object'||Array.isArray(data.routes))throw Error('航線目錄格式不正確');
    const changed=apply(data);
    checkedAt=Date.now();loaded=true;
    try{root.localStorage?.setItem(CACHE,JSON.stringify({at:checkedAt,data}));}catch(_){}
    if(changed&&typeof root.dispatchEvent==='function'&&typeof root.Event==='function')
      root.dispatchEvent(new root.Event('p79-route-name-updated'));
    return changed;
  }).catch(error=>{console.warn('航線中文目錄本次更新未完成，保留已確認名稱',error);return false})
  .finally(()=>{loading=null;});
 return loading;
}
root.P79RouteNameAuto={lookup,english,ensure,missing,isLoaded:()=>loaded,_apply:apply};
})(typeof window!=='undefined'?window:globalThis);
