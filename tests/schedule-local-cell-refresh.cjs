'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('schedule/index.html','utf8');
const start=html.indexOf('      if(edit){\n        const emp=roleEmps.find');
const end=html.indexOf('      let html =',start);
assert(start>=0&&end>start);
const replaced=[],emp={id:'EMP01'};
const cell=(value,i)=>({value,isEqualNode:other=>other.value===value,replaceWith:other=>replaced.push([i,other.value])});
const prior={cells:['name','早','中','4/5','早'].map(cell)};
let fallback=0,permissions=0,rendered=0;
const context={edit:{empId:emp.id},roleEmps:[emp,{id:'EMP02'}],CSS:{escape:id=>id},
 document:{querySelector:()=>prior,createElement:()=>({content:{querySelector:()=>({cells:['name','晚','中','5/5','早'].map(cell)})}})},
 renderRoleScheduleView:()=>fallback++,applyScheduleAccessUi:()=>permissions++,
 renderEmployeeRow:person=>{assert.equal(person,emp);rendered++;return '<tr></tr>';}};
vm.runInNewContext('(function(){'+html.slice(start,end)+'})()',context);
assert.deepEqual(replaced,[[1,'晚'],[3,'5/5']]);
assert.equal(rendered,1);
assert.equal(permissions,1);
context.edit={empId:'missing'};
vm.runInNewContext('(function(){'+html.slice(start,end)+'})()',context);
assert.equal(fallback,1);
assert.match(html,/onlyWorkShift=\['早','中','晚'\]\.includes\(previousShift\)&&/);
console.log('PASS one employee rendered; only changed date/summary cells replaced; missing row falls back');
