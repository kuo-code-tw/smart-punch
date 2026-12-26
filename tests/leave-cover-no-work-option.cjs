'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('leave/index.html','utf8');
const start=html.indexOf('function p79RefreshLeaveCoverMode()'),end=html.indexOf('function p79CloseLeaveCover()',start);
const fields=Object.fromEntries(['p79LeaveCoverMode','p79LeaveCoverFirstWrap','p79LeaveCoverSecondWrap','p79LeaveCoverNoWorkHint','p79LeaveCoverSave'].map(id=>[id,{}]));
const date='2026-12-20',next='2026-12-21',leave={id:'L',status:'已核准'},coverage={complete:true,days:2,signature:'same',restDates:[],units:[{date,empId:'A'},{date:next,empId:'B'}]};
let result={noCoverReceiptV1:true,rows:[{leaveId:'L',signature:'same',noCoverRosterGuardV2:true,noCoverDates:[date,next]}]},reads=0,applied=0;
const ctx={console,$:id=>fields[id],leaveAccess:'manage',leaveRequestToken:()=> 'token',p79LeaveReceiptInFlight:null,p79LeaveListAudit:null,
 p79ReadCurrentLeaveCoverState:async()=>({leaveRecords:[leave],leaveCoverAssignments:[]}),p79LeaveCoverage:()=>coverage,
 p79FetchCloudLeaveReceipts:async(ids,token,revision,day)=>{reads++;assert.equal(day,date);assert.equal(token,'token');return result;},
 p79ApplyCloudLeaveReceipt:()=>applied++};
vm.createContext(ctx);vm.runInContext(html.slice(start,end),ctx);
(async()=>{
 assert.match(html,/<option value="no-cover">無須代班人員<\/option>/);
 for(const mode of ['one','two','rest','no-cover']){
  fields.p79LeaveCoverMode.value=mode;ctx.p79RefreshLeaveCoverMode();
  assert.equal(fields.p79LeaveCoverFirstWrap.hidden,mode==='no-cover');assert.equal(fields.p79LeaveCoverSecondWrap.hidden,mode!=='two');
  assert.equal(fields.p79LeaveCoverNoWorkHint.hidden,mode!=='no-cover');
 }
 await ctx.p79ConfirmNoCoverFromAssignment('L','token');assert.equal(reads,1);assert.equal(applied,1);
 delete result.rows[0].noCoverRosterGuardV2;await assert.rejects(ctx.p79ConfirmNoCoverFromAssignment('L','token'),/尚未確認全日無出勤/);
 result.rows[0].noCoverRosterGuardV2=true;
 result.rows[0].noCoverDates=[date];await assert.rejects(ctx.p79ConfirmNoCoverFromAssignment('L','token'),/尚未確認全日無出勤/);
 result.rows[0].noCoverDates=[date,next];result.rows[0].signature='stale';await assert.rejects(ctx.p79ConfirmNoCoverFromAssignment('L','token'),/尚未確認全日無出勤/);
 ctx.leaveAccess='view';await assert.rejects(ctx.p79ConfirmNoCoverFromAssignment('L','token'),/沒有變更代班權限/);
 assert(html.indexOf("if($('p79LeaveCoverMode').value==='no-cover')")<html.indexOf("if(!first)return alert('請選擇代班人員')"));
 const directSave=html.slice(html.indexOf("if($('p79LeaveCoverMode').value==='no-cover')"),html.indexOf('let daily;try{daily=window.P79ApprovedCoverAuto?.collect()'));
 assert(!/\bconfirm\s*\(/.test(directSave),'no redundant browser confirmation');assert.match(directSave,/await p79ConfirmNoCoverFromAssignment/);
 console.log('PASS: no-cover dropdown, hide worker fields, authoritative all-day receipt, stale/partial/permission guards');
})().catch(e=>{console.error(e);process.exitCode=1});
