'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('work-hours/index.html','utf8');
const context={MIN_OVERTIME_MINUTES:30,p79DirectAttendanceTimestamp:r=>Date.parse(r.timeStr.replaceAll('/','-').replace(' ','T')+'+08:00'),Date};vm.createContext(context);
for(const name of ["p79ExcludedAttendanceReviewRow","p79OvertimeAttendanceAuditText"]){const a=html.indexOf('        function '+name+'('),b=html.indexOf('\n        }',a);assert(a>=0&&b>a);vm.runInContext(html.slice(a,b+10),context);}
const person={empId:'TEST-A',name:'測試甲',jobTitle:'F/L'},row={empId:'TEST-A',accountingDateKey:'2026-12-11',clockIn:{timeStr:'2026/12/11 07:35:00'},clockOut:{timeStr:'2026/12/11 19:47:00'}},metadata={overtimeExcluded:true};
const review=context.p79ExcludedAttendanceReviewRow(row,person,'2026-12-11',732,metadata);
assert.equal(review.totalMinutes,732);assert.equal(review.overtimeMinutes,0);assert.equal(review.reportVerified,false);assert.equal(review.timeCheckRequired,true);assert.equal(metadata.overtimeExcluded,true);assert.equal(context.p79ExcludedAttendanceReviewRow(row,person,'2026-12-11',490,metadata),null);assert.equal(context.p79ExcludedAttendanceReviewRow(row,person,'2026-12-11',732,{}),null);
assert(context.p79OvertimeAttendanceAuditText([row],[review],'TEST-A','2026-12','2026-12-12').includes('班表排除待核 11日'));
assert(context.p79OvertimeAttendanceAuditText([row],[],'TEST-A','2026-12','2026-12-12').includes('超時出勤未列 11日'));
assert(context.p79OvertimeAttendanceAuditText([],[],'TEST-A','2026-12','2026-12-12').includes('未取得完整打卡'));
console.log('PASS excluded attendance visible as review only; no restored report or pay; person/month diagnostic');
