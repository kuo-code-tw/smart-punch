'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('work-hours/index.html','utf8');
const names=['p79MainBulkResolveReview','p79MainBulkCloudRelationIssue','p79MainBulkLinkedCover',
 'p79MainBulkRowsForReview','p79MainBulkReviewRows'];
const code=names.map(name=>{
 const start=html.search(new RegExp('^        (async )?function '+name+'\\(','m'));
 const end=html.indexOf('\n        }',start);
 assert(start>=0&&end>start,name);
 return html.slice(start,end+10);
}).join('\n');
const date='2026-12-12',rows=Array.from({length:8},(_,i)=>({empId:'E'+i,dateKey:date}));
const statuses=new Map(rows.map((row,i)=>[row,i<4?'ready':'check']));
const p79MainBulkReportCandidate=(row,today,rules)=>({row,empId:row.empId,date,rule:rules[0],kind:'new'});
const p79WorkhoursEligibleEmployees=()=>rows;
let employee='ALL';
const document={getElementById:id=>({value:id==='overtimeSourceFilter'?'ready':employee})};
const covers=rows.slice(4).map(({empId})=>({
 leaveId:'L-'+empId,leaveEmpId:'LEAVE-'+empId,workerIds:[empId,'COVER-'+empId],mode:'two',startDate:date,endDate:date
}));
const inputs={p79MainBulkReportCandidate,p79WorkhoursEligibleEmployees,document,normalizeScheduleDateKey:d=>d,
 window:{P79LeaveCoverSuggest:{coverWorkday:(day,shift)=>shift==='早'?{workDate:day,overtimeDate:day}:null}}};
const {p79MainBulkRowsForReview:filingRows,p79MainBulkReviewRows:reviewRows,p79MainBulkResolveReview:resolve}=
 new Function(...Object.keys(inputs),code+';return {'+names.join(',')+'};')(...Object.values(inputs));
const rule=['延','延16-20',4,6,'08','16','16','20','after','平日延時加班'];
const rules={rows:[rule],config:{}},reads=[];
let removeAssignment=false;
const api={
 prepareSaveValidation:async request=>{
  reads.push({...request});
  const cover=covers.find(c=>c.workerIds.includes(request.empId));
  const schedules=[{empId:request.empId,schedule:{[date]:'早'}}];
  if(cover&&request.leaveHandoffId===cover.leaveId)schedules.push({empId:cover.leaveEmpId,schedule:{[date]:'早'}});
  return {rules,cloud:{schedules,leaveCoverAssignments:cover&&!(removeAssignment&&request.leaveHandoffId)?[cover]:[]}};
 },
 activeReportRows:r=>r,chosenMatchesLeaveSplit:r=>r===rule,independentShiftOvertimeIssue:()=>false,
 inferRule:()=>rule,ruleAttendanceIssue:()=>false,report:r=>r
};
(async()=>{
 const visible=rows.slice(0,4);
 const reviews=reviewRows(filingRows(visible,rows),statuses,rows);
 assert.equal(reviews.length,8);
 const resolved=await Promise.all(reviews.map(review=>resolve(review,date,api,()=>true,()=>{},rules)));
 assert.equal(resolved.length,8);
 assert.equal(reads.length,12);
 for(const [i,item] of resolved.entries()){
  if(i<4){assert.equal(item.linkedCover,undefined);continue;}
  const cover=covers[i-4];
  assert.deepEqual(item.linkedCover,{leaveHandoffId:cover.leaveId,forEmpId:cover.leaveEmpId,coverDate:date,overtimeDate:date});
  assert.deepEqual(reads.filter(r=>r.empId===item.empId).map(r=>r.leaveHandoffId),['',cover.leaveId]);
 }
 employee='E5';
 assert.deepEqual(filingRows([],rows),[rows[5]]);
 removeAssignment=true;
 await assert.rejects(resolve(reviews[5],date,api,()=>true,()=>{},rules),/原代班關聯已變更/);
 console.log('PASS one review covers all eight candidates, scoped leave-owner roster, existing assignment preserved, concurrent removal refused');
})().catch(e=>{console.error(e);process.exitCode=1;});
