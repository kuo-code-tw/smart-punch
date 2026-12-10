const fs=require('fs'),vm=require('vm'),a=require('assert/strict'),code=fs.readFileSync('assets/port79-punch-device-state.js','utf8'),html=fs.readFileSync('attendance/index.html','utf8');
function setup(replies){const session=JSON.stringify({empId:'E1',adminRole:'employee',punchOnly:true}),state=new Map([['port79_user_session',session],['port79_user_token','EMP']]),calls=[],c={window:{},Date,URL,JSON,Promise,currentEmp:{empId:'E1'},getActiveGasUrl:()=> 'https://fixture.invalid/exec',getAttendanceEmployeeMasterToken:()=> 'STALE-ADMIN',sessionStorage:{getItem:k=>state.get(k)||null,setItem:(k,v)=>state.set(k,v)},fetchGasJsonWithRetry:async(url,label,n,ms)=>{calls.push({url,label,n,ms});let x=replies.shift();if(typeof x==='function')x=await x(c);if(x instanceof Error)throw x;return x;}};vm.createContext(c);vm.runInContext(code,c);return{c,state,calls,read:()=>c.window.P79PunchDeviceState.read(c.currentEmp)};}
const full={ok:true,employees:[{empId:'E1',deviceId:'DEV_FIXTURE_1',phone:'fixture',employmentStatus:'active'}]},renew={ok:true,empId:'E1',adminRole:'employee',punchOnly:true,userToken:'NEW'};
(async()=>{let t=setup([full]);a.equal((await t.read()).deviceId,'DEV_FIXTURE_1');a.equal(new URL(t.calls[0].url).searchParams.get('token'),'EMP','employee token wins over stale admin token');a.equal(t.calls.length,1);a(t.calls.every(x=>new URL(x.url).searchParams.get('action')!=='setEmployeeDevice'));
 t=setup([{ok:false,error:'登入驗證已逾時，請重新登入'},renew,full]);a.equal((await t.read()).empId,'E1');a.equal(t.calls.length,3);a.equal(t.state.get('port79_user_token'),'NEW');a.equal(new URL(t.calls[2].url).searchParams.get('token'),'NEW');
 for(const reply of [{ok:true,employees:[{empId:'OTHER',deviceId:'D'}]},{ok:true,employees:[{empId:'E1'}]},{ok:true,employees:[full.employees[0],full.employees[0]]},{ok:true,employees:[{...full.employees[0],employmentStatus:'resigned'}]}]){t=setup([reply]);await a.rejects(t.read());}
 t=setup([{ok:true,employees:[{...full.employees[0],deviceId:''}]}]);a.equal((await t.read()).deviceId,'','explicit unbinding retained');
 t=setup([Error('offline')]);await a.rejects(t.read(),/offline/);a.equal(t.calls.length,1);
 t=setup([c=>{c.currentEmp={empId:'OTHER'};return full;}]);await a.rejects(t.read(),/登入身分/);
 t=setup([{ok:false,error:'登入驗證已逾時'}, {...renew,adminRole:'superadmin'}]);await a.rejects(t.read());a.equal(t.state.get('port79_user_token'),'EMP');
 let finish;t=setup([()=>new Promise(r=>finish=r)]);const p=t.read(),q=t.read();finish(full);await Promise.all([p,q]);a.equal(t.calls.length,1,'concurrent binding checks share one read');
 const unbound={ok:true,employees:[{...full.employees[0],deviceId:''}]};
 let releaseOld;
 t=setup([()=>new Promise(resolve=>{releaseOld=resolve;}),full]);
 const readBeforeWrite=t.read();
 const confirmed=await t.c.window.P79PunchDeviceState.read(t.c.currentEmp,{afterBinding:true});
 releaseOld(unbound);
 a.equal(confirmed.deviceId,'DEV_FIXTURE_1','binding readback starts a distinct authoritative request');
 a.equal((await readBeforeWrite).deviceId,'');
 a.equal(t.calls.length,2);
 function fn(n){let start=html.indexOf('function '+n+'(');if(html.slice(start-6,start)==='async ')start-=6;return html.slice(start,html.indexOf('\n        }',start)+10);}
 const toasts=[],bindings=[],modal=[],ctx={currentEmp:{empId:'E1',sessionFallback:true,deviceId:'DEV_FIXTURE_1'},sysConfig:{adminIds:[],gasUrl:'fixture'},getDeviceId:()=> 'DEV_FIXTURE_1',isFirstPunchVerified:()=>true,savePersistentEmployeeSession(){},isSamePhysicalDeviceId:(a,b)=>a===b,markFirstPunchVerifiedLocally(){},employees:[],saveEmployees(){},performCloudRequest:p=>{bindings.push(p);throw Error('must not bind')},openFirstPunchVerifyModal:(...x)=>modal.push(x),showToast:x=>toasts.push(x),pendingFirstPunchStatus:'上班簽到'};vm.createContext(ctx);vm.runInContext(fn('verifyAndBindCurrentDevice'),ctx);a.equal(await ctx.verifyAndBindCurrentDevice(),true);a.equal(bindings.length,0,'verified same phone does not wait for cloud binding');
 ctx.currentEmp={empId:'E1',sessionFallback:false,deviceId:''};a.equal(await ctx.verifyAndBindCurrentDevice(),false);a.equal(modal.length,1);a.equal(bindings.length,0,'real unbound phone requires phone verification instead of blind binding');
 ctx.currentEmp={empId:'E1',sessionFallback:true,deviceId:''};ctx.isFirstPunchVerified=()=>false;ctx.p79RefreshPunchDeviceFromMaster=async()=>{throw Error('offline')};a.equal(await ctx.verifyAndBindCurrentDevice(),false);a.equal(bindings.length,0,'unknown state never creates a binding write');a(toasts.at(-1).includes('綁定狀態尚未核對完成'));
 a(!html.includes('第一次手機綁定需要連上雲端，目前連線失敗'));a(html.includes('port79-punch-device-state.js?v=20261210-binding-readback'));
 console.log('PASS self binding: employee token priority, bounded shared read, safe expiry renewal, wrong/duplicate/incomplete/inactive/account guards, explicit unbind, verified-phone fast path, no blind binding and real first-phone verification retained');
})().catch(e=>{console.error(e);process.exit(1)});
