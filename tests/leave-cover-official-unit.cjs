'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const window={},ctx={window,Date,Map,Set};vm.createContext(ctx);
for(const p of ['assets/port79-leave-cover-org.js','assets/port79-smart-cover-picker.js'])vm.runInContext(fs.readFileSync(p,'utf8'),ctx);
const backend={};vm.createContext(backend);
vm.runInContext(fs.readFileSync('backend/leave-cover-fast-save.gs','utf8'),backend);
const make=(empId,extra={})=>({empId,name:empId,section:'79W作業課',unit:'79W作業課',division:'第二事業部',office:'第二事業處',jobTitle:'F/L',employmentStatus:'active',dept:'第二事業處',...extra});
const target=make('T',{headquarters:'公司甲'}),newHire=make('NEW',{headquarters:'公司乙',dept:''}),other=make('OTHER',{section:'其他作業課'}),blank=make('BLANK',{section:''}),parent=make('PARENT',{office:'另一事業處'}),inactive=make('I',{employmentStatus:'resigned'}),legacy={empId:'LEGACY',dept:'第二事業處',employmentStatus:'active'};
for(const [p,expected] of [[newHire,true],[other,false],[blank,false],[parent,false],[legacy,false],[make('U',{section:undefined}),false],[{empId:'F',unit:'79W作業課'},true]]){
 assert.equal(window.P79LeaveCoverOrg.sameUnit(p,target),expected,p.empId);
 assert.equal(backend.p79LeaveCoverSameUnit_(p,target),expected,p.empId);
}
const people=[target,newHire,other,blank,parent,inactive,legacy],date='2026-12-11';
const opts=window.P79SmartCoverPicker.candidates({people,target,date,rosters:new Map()});
assert.equal(opts.length,1);assert.equal(opts[0].id,'NEW');
const conflict=window.P79SmartCoverPicker.candidates({people,target,date,rosters:new Map(),leaves:[{empId:'NEW',status:'已核准',startDate:date,endDate:date}]});
assert.equal(conflict[0].disabled,true);
console.log('PASS formal HR unit: blank legacy dept, cross-employer shared unit, explicit unassigned, cross unit, inactive and leave conflict; backend parity');
