/* Read-only statutory full-time annual-leave entitlement estimate. No cloud writes. */
(function(root){
'use strict';
const DAY=86400000;
function date(value){
 const raw=String(value??'').trim().replace(/^民國\s*/,'').replace(/年|月/g,'/').replace(/日$/,'');
 const m=/^(\d{2,4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(raw);
 if(!m)return null;
 const [inputYear,mo,d]=m.slice(1).map(Number),y=m[1].length<4?inputYear+1911:inputYear,v=new Date(Date.UTC(y,mo-1,d));
 return y>=1900&&y<=9998&&v.getUTCFullYear()===y&&v.getUTCMonth()===mo-1&&v.getUTCDate()===d?v:null;
}
function iso(d){return d.toISOString().slice(0,10);}
function addMonths(d,n){const y=d.getUTCFullYear(),m=d.getUTCMonth()+n,first=new Date(Date.UTC(y,m,1));return new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth(),Math.min(d.getUTCDate(),new Date(Date.UTC(y,m+1,0)).getUTCDate())));}
function tier(y){return y<1?0:y===1?7:y===2?10:y<5?14:y<10?15:Math.min(30,y+6);}
function today(now=Date.now()){return iso(new Date(now+8*3600000));}
function employeeEstimate(emp,asOf,mode){
 if(!emp)return {ok:false,reason:'員工主檔缺漏'};
 if(!['','active','在職'].includes(String(emp.employmentStatus||'').trim().toLowerCase()))return {ok:false,reason:'非一般在職，年資須核對'};
 if(String(emp.terminationDate||'').trim())return {ok:false,reason:'已有離職日期，須核對結清年資'};
 return estimate(emp.startDate,asOf,mode);
}
function configured(config){const m=config?.p79SystemSettingsV1?.annualLeaveMode;return ['calendar','anniversary'].includes(m)?m:'';}
function estimate(startDate,asOf,mode){
 const hire=date(startDate),at=date(asOf);
 if(!hire||!at)return {ok:false,reason:'到職日期或試算日期缺漏／無效'};
 if(!['calendar','anniversary'].includes(mode))return {ok:false,reason:'尚未設定年假制度'};
 if(at<hire)return {ok:false,reason:'試算日尚未到職'};
 const six=addMonths(hire,6),one=addMonths(hire,12);
 let years=at.getUTCFullYear()-hire.getUTCFullYear();if(addMonths(hire,12*years)>at)years--;
 let months=(at.getUTCFullYear()-hire.getUTCFullYear())*12+at.getUTCMonth()-hire.getUTCMonth();if(addMonths(hire,months)>at)months--;
 const tenure={years,months:months%12,days:Math.floor((at-addMonths(hire,months))/DAY)};
 if(mode==='anniversary'){
  const start=years>=1?addMonths(hire,12*years):at>=six?six:hire,end=years>=1?addMonths(hire,12*(years+1)):at>=six?one:six;
  return {ok:true,mode,annual:years>=1?tier(years):at>=six?3:0,start:iso(start),end:iso(new Date(+end-DAY)),tenure};
 }
 // Project the entire calendar year using actual overlap days of each
 // entitlement period. Preserve fractional values; company rounding is not assumed.
 const year=at.getUTCFullYear(),start=new Date(Date.UTC(year,0,1)),end=new Date(Date.UTC(year+1,0,1));let annual=0;
 function segment(a,b,days){const overlap=Math.max(0,Math.min(+b,+end)-Math.max(+a,+start));if(overlap)annual+=days*overlap/(b-a);}
 segment(six,one,3);
 for(let y=Math.max(1,year-hire.getUTCFullYear()-1);y<=year-hire.getUTCFullYear()+1;y++)segment(addMonths(hire,12*y),addMonths(hire,12*(y+1)),tier(y));
 return {ok:true,mode,annual,start:iso(start),end:iso(new Date(+end-DAY)),tenure};
}
const api={today,configured,estimate,employeeEstimate,tier};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.P79AnnualLeave=api;
})(typeof window!=='undefined'?window:globalThis);
