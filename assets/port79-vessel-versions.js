/* Read-only collapse of truly duplicate imported vessel edit copies.
   A -1/-2 suffix by itself is not evidence of a duplicate: independently
   worked jobs under the same parent number must remain separate. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.P79VesselVersionView=api;
})(typeof window!=='undefined'?window:globalThis,function(){
 'use strict';
 const txt=v=>String(v??'').trim().replace(/\s+/g,' ').toUpperCase();
 const no=v=>String(v??'').trim().toUpperCase();
 const sourceNo=r=>no(r?.sourceWorkingNo||r?.workingSheetSource?.sourceWorkingNo||r?.workingNo);
 const rootNo=v=>no(v).replace(/-(?:CALL)?\d+$/,'');
 const dateOf=r=>String(r?.compareDate||r?.lastDate||r?._cloudLastDate||r?.firstDate||r?.date||'').slice(0,10);
 const number=v=>v==null||v===''?null:Number.isFinite(Number(v))?Number(v):null;
 const quantity=r=>({
  containers:number(r?.totalContainers??r?.sheetTotalContainers),
  moves:number(r?.totalMoves??r?.sheetTotalMoves),
  hatches:number(r?.hatches??r?.sheetHatches),
  shifts:number(r?.shiftMoves??r?.sheetShiftMoves)
 });
 const importedAt=r=>Date.parse(String(r?.workingSheetImportedAt||r?.workingSheetSource?.importedAt||r?.importedAt||''))||0;
 function callNumber(r){
  const file=String(r?.sourceFileName||r?.workingSheetSource?.sourceFileName||'');
  const match=file.match(/第\s*([一二三四五六七八九十0-9]+)\s*靠/);
  if(match){const n=Number(match[1])||({'一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10})[match[1]];if(n)return n;}
  return Number(no(r?.workingNo).match(/-CALL(\d+)$/)?.[1])||1;
 }
 function identity(r){
  const workingNo=no(r?.workingNo);
  if(!/^\d+(?:-(?:CALL)?\d+)?$/.test(workingNo))return '';
  const date=dateOf(r),vessel=txt(r?.vessel||r?.vesselName||r?.shipName);
  const voyage=txt([r?.voyageI,r?.voyageE||r?.voyage].filter(Boolean).join('/'));
  const q=quantity(r);
  // Missing dates, unnamed vessels, and incomplete totals cannot prove copies.
  if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||!vessel||
    q.containers===null||q.moves===null||q.hatches===null||q.shifts===null)return '';
  // A timestamped import with a complete voyage identifies a revised job
  // independently of corrected quantities. Untimed legacy rows retain the
  // conservative quantity key so unknown history is never discarded.
  const revision=importedAt(r)&&voyage;
  return JSON.stringify([sourceNo(r),callNumber(r),date,vessel,voyage,txt(r?.wharf),
    ...(revision?['import-revision']:[q.containers,q.moves,q.hatches,q.shifts])]);
 }
 function correctionLink(a,b){
  const an=no(a?.workingNo),bn=no(b?.workingNo);
  if(!/^\d{7,}(?:-(?:CALL)?\d+)?$/.test(an)||!/^\d{7,}(?:-(?:CALL)?\d+)?$/.test(bn)||an===bn)return false;
  const as=no(a?.sourceWorkingNo||a?.workingSheetSource?.sourceWorkingNo||an);
  const bs=no(b?.sourceWorkingNo||b?.workingSheetSource?.sourceWorkingNo||bn);
  const link=as!==an||bs!==bn;
  if(as!==bs||!link||callNumber(a)!==callNumber(b))return false;
  if(!txt(a?.vessel)||txt(a?.vessel)!==txt(b?.vessel)||!txt(a?.wharf)||txt(a?.wharf)!==txt(b?.wharf))return false;
  const av=txt(a?.voyageI||a?.voyageE||a?.voyage),bv=txt(b?.voyageI||b?.voyageE||b?.voyage);
  if(!av||av!==bv||!/^20\d{2}-\d{2}-\d{2}$/.test(dateOf(a))||dateOf(a)!==dateOf(b))return false;
  const aq=quantity(a),bq=quantity(b);
  return Object.keys(aq).every(k=>aq[k]!==null&&aq[k]===bq[k])||!!(importedAt(a)&&importedAt(b));
 }
 // Wharf is editable metadata, but only when the source identity and
 // complete operation quantities agree. Explicit separate calls stay separate.
 function berthRevision(a,b,incoming=false){
  const aw=txt(a?.wharf),bw=txt(b?.wharf);
  if(!aw||!bw||aw===bw||!sourceNo(a)||sourceNo(a)!==sourceNo(b)||callNumber(a)!==callNumber(b))return false;
  if(!txt(a?.vessel)||txt(a?.vessel)!==txt(b?.vessel))return false;
  const ai=txt(a?.voyageI),ae=txt(a?.voyageE),bi=txt(b?.voyageI),be=txt(b?.voyageE);
  if((!ai&&!ae)||ai!==bi||ae!==be)return false;
  const af=String(a?.firstDate||dateOf(a)).slice(0,10),bf=String(b?.firstDate||dateOf(b)).slice(0,10);
  const al=String(a?.lastDate||dateOf(a)).slice(0,10),bl=String(b?.lastDate||dateOf(b)).slice(0,10);
  if(!/^20\d{2}-\d{2}-\d{2}$/.test(af)||!/^20\d{2}-\d{2}-\d{2}$/.test(al)||af!==bf||al!==bl)return false;
  const aq=quantity(a),bq=quantity(b);
  if(!(aq.containers>0)||!Object.keys(aq).every(k=>aq[k]!==null&&aq[k]===bq[k]))return false;
  if(incoming)return true;
  const at=importedAt(a),bt=importedAt(b);
  if(!at||!bt||at===bt)return false;
  // Historical copies additionally require matching original file provenance,
  // or the explicit verified correction scope written on a new import.
  const stem=r=>txt(r?.sourceFileName||r?.workingSheetSource?.sourceFileName||'')
    .replace(/\.(XLSX?|XLSM)$/i,'').replace(/\s*\(\d+\)\s*$/,'')
    .replace(new RegExp('(^|[^A-Z0-9])'+txt(r?.wharf).replace(/[^A-Z0-9]/g,'')+'(?=$|[^A-Z0-9])','g'),'$1')
    .replace(/[\s_()（）-]+/g,'');
  const as=stem(a),bs=stem(b),newer=at>bt?a:b,older=newer===a?b:a;
  const scope=newer?.berthCorrection||newer?.workingSheetSource?.berthCorrection;
  return !!(as&&as===bs)||!!(scope&&no(scope.workingNo)===no(older.workingNo)&&txt(scope.wharf)===txt(older.wharf));
 }
 function choose(a,b){
  const at=importedAt(a),bt=importedAt(b);
  if(at!==bt&&at&&bt)return at>bt?a:b;
  if(correctionLink(a,b)){
    const as=no(a.sourceWorkingNo||a.workingSheetSource?.sourceWorkingNo||a.workingNo);
    const bs=no(b.sourceWorkingNo||b.workingSheetSource?.sourceWorkingNo||b.workingNo);
    const ac=as!==no(a.workingNo),bc=bs!==no(b.workingNo);
    if(ac!==bc)return ac?a:b;
  }
  const ac=a?.workingSheetSource?.reportRecordIds?.length||0;
  const bc=b?.workingSheetSource?.reportRecordIds?.length||0;
  if(ac!==bc)return ac>bc?a:b;
  // For equally complete imports, retain the unsuffixed canonical job when
  // present. For two suffixed copies use the last revision.
  const as=/-\d+$/.test(no(a?.workingNo)),bs=/-\d+$/.test(no(b?.workingNo));
  if(as!==bs)return as?b:a;
  const ai=Number(no(a?.workingNo).match(/-(\d+)$/)?.[1]||0);
  const bi=Number(no(b?.workingNo).match(/-(\d+)$/)?.[1]||0);
  return bi>ai?b:a;
 }
 function collapse(rows){
  const kept=[],byIdentity=new Map(),excluded=[];
  for(const r of rows||[]){
   const key=identity(r);
   const correctedIdx=kept.findIndex(prior=>correctionLink(prior,r)||berthRevision(prior,r));
   if(correctedIdx>=0){
     const prior=kept[correctedIdx],winner=choose(prior,r);
     kept[correctedIdx]=winner;
     // A same-number berth correction cannot blacklist the surviving number.
     // Scoped record suppression is handled with verified manifests on the source page.
     if(no(prior.workingNo)!==no(r.workingNo)&&!berthRevision(prior,r))
       excluded.push(no(winner===prior?r.workingNo:prior.workingNo));
     if(key)byIdentity.set(key,correctedIdx);
     continue;
   }
   if(!key||!byIdentity.has(key)){
    kept.push(r);
    if(key)byIdentity.set(key,kept.length-1);
    continue;
   }
   const idx=byIdentity.get(key),prior=kept[idx];
   if(no(prior.workingNo)===no(r.workingNo)){
    // Same number is already merged upstream. This function only handles
    // distinct copied version numbers, not repeated source objects.
    kept.push(r);
    continue;
   }
   const winner=choose(prior,r),loser=winner===prior?r:prior;
   kept[idx]=winner;
   excluded.push(no(loser.workingNo));
  }
  return {rows:kept,excludedWorkingNos:[...new Set(excluded)]};
 }
 // Shared master-only check; detailed audits remain on the efficiency page.
 function masterShiftAudit(moves,containers,shift,bundle){
  const vals=[moves,containers,shift,bundle].map(v=>v==null||String(v).trim()===''?null:number(v));
  if(vals.some(v=>v===null))return {verified:false,ok:null,derived:null,bundleEmbedded:false};
  const [m,c,s,b]=vals,derived=Math.max(0,m-c),bundleEmbedded=b>0&&Math.abs(m-c)<=0.01;
  return {verified:true,ok:bundleEmbedded||Math.abs(s-derived)<=0.01,derived,bundleEmbedded};
 }
 return {collapse,identity,rootNo,callNumber,correctionLink,berthRevision,masterShiftAudit};
});
