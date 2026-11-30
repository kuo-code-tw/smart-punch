'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync('assets/port79-overtime-status.js','utf8'),check=(v,m)=>assert.ok(v,m);
const g={};g.window=g;
g.P79OvertimeReason={classify:()=>({exempt:false,kind:'ordinary',label:'一般',detail:''}),amended:()=>({verified:false}),reportNote:()=>''};
g.P79RestAttendance={isLeaveDay:()=>false};
const api=new Function('window',source+'\nreturn window.P79OvertimeStatus;')(g);
const month='2026-11',date=month+'-29',emp={empId:'E',name:'QA'};
const report={id:'R',category:'休',code:'休08-16',planned:false,status:'已核對出勤',declaredHours:8,note:'每月未休假加班'};
const meta={reportOriginalShift:'早',overtimeAssignedShift:'早',overtimeReport:report};
const roster={[date]:'早',__meta:{[date]:meta}};
const snapshot={schedules:[{empId:'E',schedule:roster}],attendanceEvidence:{complete:true,month,absenceAuditReady:true},requiresVerifiedAbsence:true};
const balance=()=>({off:{例:5,休:4,國:0},quota:{例:5,休:4,國:0},reserved:{例:0,休:0,國:0},reported:{例:0,休:1,國:0},ledger:[{date,kind:'reported',reportId:'R'}],quotaAudit:{totalExcess:1,excessPlanIds:[],absenceReviewPending:false}});
const row=()=>api.collect(snapshot,[emp],month,balance).rows[0];
check(row().manualRevocation===true,'formal with attendance selectable');
check(row().batchSafe===false,'not automatic candidate');
check(api.status(row())==='review','review status retained');
for(const key of ['approvedAt','settledAt','paidAt','reviewedBy']){report[key]='yes';check(row().manualRevocation===false,key+' protected');delete report[key];}
report.leaveId='L';check(!row().manualRevocation&&api.status(row())==='reported'&&row().excessDays===0,'linked report excluded from monthly review');delete report.leaveId;
meta.overtimeReports=[{id:'X',category:'延'}];check(!row().manualRevocation,'mixed overtime protected');delete meta.overtimeReports;
meta.reportOriginalShift='';check(!row().manualRevocation,'unknown original blocked');meta.reportOriginalShift='早';
snapshot.leaveCoverAssignments=[{startDate:date,endDate:date,workerIds:['E'],mode:'one'}];check(!row().manualRevocation&&api.status(row())==='reported'&&row().excessDays===0,'active cover excluded from monthly review');snapshot.leaveCoverAssignments=[];
snapshot.attendanceEvidence.absenceAuditReady=false;check(!api.collect(snapshot,[emp],month,balance,true).rows[0].manualRevocation,'incomplete evidence blocked');snapshot.attendanceEvidence.absenceAuditReady=true;
meta.overtimeRevocations=[{confirmed:true,reportId:'R',report,empId:'E',date,actor:'QA',at:'2026-11-30'}];check(!row().manualRevocation&&api.status(row())==='revoked','revoked record protected');

console.log('PASS manual quota revocation eligibility and protected records');
