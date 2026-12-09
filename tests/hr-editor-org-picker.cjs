'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
async function run(html,assert){
 const keys={headquarters:['personHQ','總公司'],divisions:['personDivision','事業部'],offices:['personOffice','事業處'],sections:['unit','單位'],jobTitles:['jobTitle','職稱']};
 const begin=html.indexOf('const P79_HR_EDITOR_ORG_FIELDS='),end=html.indexOf('function openPermissionOverview(',begin);
 const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',children:[],open:false,replaceChildren(){this.children=[]},appendChild(x){this.children.push(x)},addEventListener(k,fn){this[k]=fn}});return nodes.get(id)};
 const dialog=node('masterPickerDialog');dialog.showModal=()=>dialog.open=true;dialog.close=()=>dialog.open=false;node('editor').open=true;
 let allow=true,settings={headquarters:['甲總公司','乙總公司'],divisions:['營運事業部'],offices:['第一事業處'],sections:['作業課'],jobTitles:['AQC','隱藏職稱']};
 let resolveRead,reads=0;
 const ctx={$:node,document:{createElement:()=>({addEventListener(k,fn){this[k]=fn}})},masterPickerDialog:dialog,editing:null,canHr:()=>allow,pickerKind:'',pickerTarget:'',token:'FIXTURE',session:{empId:'QA'},p79CanonicalOrgOptions:settings,
  mergedOrgValues:k=>(settings[k]||[]).filter(v=>v!=='隱藏職稱'),esc:v=>String(v).replace(/&/g,'&amp;').replace(/"/g,'&quot;'),
  apiGet:()=>{reads++;return new Promise(r=>resolveRead=r)},p79ParseCanonicalOrgOptions:x=>x,p79RememberOrgOptions:x=>{settings=x;ctx.p79CanonicalOrgOptions=x}};
 const api=new Function('ctx','with(ctx){'+html.slice(begin,end)+';return {openMasterPicker,renderMasterPicker,chooseMasterValue,p79RefreshEditorOrgChoices}}')(ctx);
 for(const [kind,[id,label]] of Object.entries(keys)){
  assert(html.includes("openMasterPicker('"+kind+"','"+id+"')"),kind);node(id).value='原資料';api.openMasterPicker(kind,id);
  assert.equal(node('pickerTitle').textContent,'選擇'+label);assert.equal(node(id).value,'原資料');
  const first=node('pickerResults').children.find(x=>x.className==='picker-option');assert(first,'option '+kind);first.click();assert.equal(node(id).value,settings[kind][0]);assert.equal(dialog.open,false);
 }
 api.openMasterPicker('headquarters','personHQ');node('pickerSearch').value='乙';api.renderMasterPicker();assert.equal(node('pickerResults').children.length,1);assert.equal(node('pickerResults').children[0].textContent,'乙總公司');dialog.close();
 api.openMasterPicker('jobTitles','jobTitle');assert(!node('pickerResults').children.some(x=>x.textContent==='隱藏職稱'),'hidden');api.chooseMasterValue('隱藏職稱');assert.equal(node('jobTitle').value,'AQC');dialog.close();
 allow=false;api.openMasterPicker('headquarters','personHQ');assert.equal(dialog.open,false);allow=true;api.openMasterPicker('headquarters','unit');assert.equal(dialog.open,false);
 ctx.editing={empId:'QA2'};node('personHQ').value='已指派但已移除的公司';ctx.p79CanonicalOrgOptions=null;settings={...settings,headquarters:[]};
 api.openMasterPicker('headquarters','personHQ');assert.equal(reads,1);assert(node('pickerResults').children[0].textContent.includes('正在核對'),'loading');
 resolveRead({config:{...settings,headquarters:['新總公司','含"引號&符號']}});for(let i=0;i<6;i++)await Promise.resolve();
 assert.equal(node('personHQ').value,'已指派但已移除的公司');assert(node('personHQOptions').innerHTML.includes('新總公司'),'refresh datalist');assert(node('personHQOptions').innerHTML.includes('&quot;'),'escape');assert(node('pickerResults').children.some(x=>x.textContent==='新總公司'),'refresh popup');
 node('pickerResults').children.find(x=>x.textContent==='含"引號&符號').click();assert.equal(node('personHQ').value,'含"引號&符號');
 settings={...settings,headquarters:[]};api.openMasterPicker('headquarters','personHQ');assert(node('pickerResults').children[0].textContent.includes('尚無可選'),'empty list');assert.equal(node('personHQ').value,'含"引號&符號');dialog.close();
 return 10;
}
if(require.main===module)run(fs.readFileSync('hr/index.html','utf8'),assert).then(n=>console.log('PASS '+n+' editor organization picker scenarios')).catch(e=>{console.error(e);process.exitCode=1});
module.exports=run;
