'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const page=fs.readFileSync('attendance/index.html','utf8');
const begin=page.indexOf('        async function p79AutoKeepSingleAttendancePair(index) {'),end=page.indexOf('\n        }',begin)+10;
assert(begin>=0&&end>begin);
const fn=page.slice(begin,end);
assert(page.includes('if(!options?.deferSave)saveRecords();'));
async function check(replies,removed,attempted,expectedIds){
 const sent=[],applied=[],progress=[],deferred=[];
 const keep=[{id:'IN',timeStr:'15:32'},{id:'OUT',timeStr:'23:50'}],remove=[{id:'X'},{id:'Y'}];
 let closed=false,saves=0,renders=0;
 const ctx={console,requireAdminAction:()=>true,p79BatchDuplicateBusy:false,p79BatchDuplicateProgressHidden:true,p79BatchDuplicateProgressHideTimer:null,p79DuplicateReviewRows:[{}],
 p79PlanSinglePairDuplicateCleanup:r=>({keep,remove:r.records?r.records.filter(x=>!keep.includes(x)):remove}),confirm:()=>true,p79CloseDuplicateReview:()=>{closed=true},
 p79ShowBatchDuplicateProgress:s=>progress.push({...s}),showToast(){},escapeHtml:s=>s,
 p79PerformDuplicateCloudRequest:async p=>{assert(closed&&progress.length);sent.push(p.id);const reply=replies[sent.length-1];if(reply instanceof Error)throw reply;return reply},
 p79ApplyConfirmedAttendanceDelete:(id,opts)=>{assert(opts.skipRender&&opts.deferSave);applied.push(id);return true},
 setTimeout:f=>{if(progress.at(-1)?.finished)deferred.push(f);else f();return 1},clearTimeout(){},
 saveRecords:()=>saves++,p79RenderOnlyVisibleAttendanceView:()=>renders++};
 vm.createContext(ctx);vm.runInContext(fn,ctx);await ctx.p79AutoKeepSingleAttendancePair(0);
 assert.equal(sent.length,attempted);if(expectedIds)assert.deepEqual(sent,expectedIds);assert.equal(applied.length,removed);assert(progress.at(-1).finished);assert.equal(ctx.p79BatchDuplicateBusy,false);
 assert.equal(saves,0);assert.equal(renders,0);deferred.forEach(f=>f());
 assert.equal(saves,Number(removed>0));assert.equal(renders,Number(removed>0));
}
(async()=>{await check([{ok:true},{ok:true}],2,2);await check([{ok:true},{ok:false}],1,2);await check([{ok:true,queued:true}],0,1);await check([{ok:true,localOnly:true}],0,1);const busy={ok:false,retryable:true,rejectedBeforeWrite:true,retryAfterMs:1500,error:'busy'};await check([busy,{ok:true},{ok:true}],2,3,['X','X','Y']);await check([busy,busy,busy,busy],0,4,['X','X','X','X']);await check([Error('timeout')],0,1,['X']);await check([{ok:false,retryable:true}],0,1,['X']);await check([{ok:true},busy,{ok:true}],2,3,['X','Y','Y']);console.log('PASS single pair duplicate cleanup non-modal progress and explicit pre-write retry only');})().catch(e=>{console.error(e);process.exitCode=1});
