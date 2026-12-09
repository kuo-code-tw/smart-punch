'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
function run(html,assert){
 const begin=html.indexOf('function p79HrJobTitleDisplayGroups('),end=html.indexOf('async function saveOrgSettings(',begin);
 const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',value:''});return nodes.get(id)};
 const configured=['組長','副理','主任','倉庫堆高機','指揮手','工人'];
 const orgDraft={jobTitles:configured.slice(),hiddenJobTitles:['副理','主任'],headquarters:['乙','甲']};
 const ctx={$:node,orgDraft,uniqSorted:xs=>[...new Set(xs||[])].sort(),p79HrExistingOrgNames:k=>k==='jobTitles'?['人員現用','主任']:[],p79IsJobTitleHidden:(v,list)=>list.includes(v),p79JobTitleKey:v=>v,canHr:()=>true,hrAccess:'manage',esc:v=>v,p79OrgSaveStatus(){}};
 const api=new Function('ctx','with(ctx){'+html.slice(begin,end)+';return {p79HrJobTitleDisplayGroups,renderOrgSettings,setOrgJobTitleHidden,addOrgItem}}')(ctx);
 const order=(markup,values)=>{let pos=-1;for(const v of values){const next=markup.indexOf('>'+v,pos+1);assert(next>pos,'wrong order: '+v);pos=next}};
 const original=JSON.stringify(orgDraft);
 api.renderOrgSettings();let m=node('jobTitleList').innerHTML;
 assert(m.indexOf('data-p79-title-group="visible"')<m.indexOf('data-p79-title-group="hidden"'));
 order(m,['人員現用','工人','指揮手','倉庫堆高機','組長','主任（已隱藏）','副理（已隱藏）']);
 assert.equal(JSON.stringify(orgDraft),original,'display must not change persisted values');
 api.setOrgJobTitleHidden('工人',true);m=node('jobTitleList').innerHTML;order(m,['人員現用','指揮手','倉庫堆高機','組長','工人（已隱藏）','主任（已隱藏）','副理（已隱藏）']);
 api.setOrgJobTitleHidden('主任',false);m=node('jobTitleList').innerHTML;order(m,['人員現用','主任','指揮手','倉庫堆高機','組長','工人（已隱藏）','副理（已隱藏）']);
 node('newJobTitle').value='大副';api.addOrgItem('jobTitles','newJobTitle');m=node('jobTitleList').innerHTML;order(m,['人員現用','大副','主任','指揮手']);
 assert(m.includes('人員現用'));assert.equal(orgDraft.jobTitles.length,7);
 orgDraft.hiddenJobTitles=[];api.renderOrgSettings();assert(!node('jobTitleList').innerHTML.includes('data-p79-title-group="hidden"'));
 assert(!node('headquartersList').innerHTML.includes('data-p79-title-group'));
 return 7;
}
if(require.main===module)console.log('PASS '+run(fs.readFileSync('hr/index.html','utf8'),assert)+' job title sorting scenarios');
module.exports=run;
