'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const {validateYear,extendArchive}=require('../scripts/sync-port79-holiday-years.cjs');
const allocation=fs.readFileSync(path.join(root,'assets/port79-rest-allocation.js'),'utf8');
const ctx={};vm.createContext(ctx);vm.runInContext(allocation,ctx);
const seed=Object.fromEntries(Array.from({length:12},(_,i)=>ctx.p79RestQuota('2027-'+String(i+1).padStart(2,'0')).slots.filter(s=>s.category==='國').map(x=>[x.sourceDate,x.holidayName])).flat());
function fixture(){
 const rows=[];
 for(let d=Date.parse('2027-01-01');new Date(d).getUTCFullYear()===2027;d+=86400000){
  const date=new Date(d).toISOString().slice(0,10),day=new Date(d).getUTCDay();
  const name=seed[date]||({'2027-03-01':'和平紀念日補假','2027-12-31':'開國紀念日補假'}[date]||'');
  const sub=name.includes('補假');
  if(name||day===0||day===6)rows.push({date:date.replaceAll('-',''),year:'2027',name,isholiday:'是',
     holidaycategory:sub?'補假':seed[date]?'放假之紀念日及節日':'週末'});
 }
 return rows;
}
test('2026 immutable, 2027 original holidays 16, no government substitute duplicate',()=>{
 for(const year of [2026,2027]){
  const slots=Array.from({length:12},(_,i)=>ctx.p79RestQuota(year+'-'+String(i+1).padStart(2,'0')).slots).flat();
  assert.equal(slots.filter(x=>x.category==='國').length,16);
 }
 assert.equal(ctx.p79RestQuota('2027-02').counts.國,6);
 assert.equal(ctx.p79RestQuota('2027-03').counts.國,0);
 assert.equal(ctx.p79RestQuota('2027-12').counts.國,1);
 assert.equal(ctx.p79RestQuotaSupported('2028-01'),false);
 assert.throws(()=>ctx.p79RestQuota('2028-01'),/尚未通過/);
});
test('official year parser, no extra entitlement from substitute days',()=>{
 const data=validateYear(2027,fixture());
 assert.deepEqual(data,Object.fromEntries(Object.entries(seed).map(([d,n])=>[d.slice(5),n])));
 assert(!data['03-01']);assert(!data['12-31']);
});
test('failed/partial/foreign/duplicated and unknown holiday data fail closed',()=>{
 const records=fixture();
 assert.throws(()=>validateYear(2027,records.filter(r=>r.date!=='20270609')));
 assert.throws(()=>validateYear(2027,records.slice(0,30)));
 assert.throws(()=>validateYear(2027,[...records,records[0]]));
 assert.throws(()=>validateYear(2027,records.map((r,i)=>i===0?{...r,year:'2028'}:r)));
 assert.throws(()=>validateYear(2027,[...records,{date:'20270302',year:'2027',name:'新增假日',isholiday:'是',holidaycategory:'放假之紀念日及節日'}]));
});
test('archive append never rewrites existing year; same-date holidays remain separate slots',()=>{
 const next=extendArchive(allocation,2027,{'01-01':'bad'});assert.equal(next,allocation);
 const extra=extendArchive(allocation,2028,{'04-04':['兒童節','清明節']});
 const c={};vm.createContext(c);vm.runInContext(extra,c);
 assert.equal(c.p79RestQuota('2028-04').counts.國,2);
 assert.equal(c.p79RestQuota('2027-02').counts.國,6);
});
