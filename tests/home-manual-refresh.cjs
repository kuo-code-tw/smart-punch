'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const home=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const monthly=fs.readFileSync(path.join(__dirname,'../assets/port79-monthly-dashboard.js'),'utf8');
for(const match of home.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
 if(match[1].trim())new vm.Script(match[1]);
}
new vm.Script(monthly);
assert(home.includes('id="p79DashRefresh" title="手動重新讀取所選月份的首頁資料">↻ 手動更新'));
const version=fs.readFileSync(path.join(__dirname,'../assets/port79-login-version-check.js'),'utf8');
assert(home.includes('window.p79ApplyBuildVersion=function(version)')&&version.includes('port79-version.json')&&version.includes('root.p79ApplyBuildVersion(pageVersion)'), 'shared lightweight build metadata replaces six page reads');
assert(!home.includes('setTimeout(refreshSystemVersions,3000)')&&!home.includes('p79StartDeploymentStatusWatch();'),'obsolete startup queries are not issued');
assert(!home.includes('setInterval(p79CheckDeploymentStatus'),'deployment must not poll every 12s');
assert(!home.includes('setInterval(refreshSystemVersions'),'version details must not auto-poll every 10min');
assert(!home.includes("document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'"),'tab restore must not refresh versions');
assert(!monthly.includes('refreshPendingOnReturn'),'tab focus must not auto reload attendance');
const visibility=monthly.slice(monthly.indexOf("root.document.addEventListener('visibilitychange'"),monthly.indexOf("root.addEventListener?.('pagehide',()=>"));
assert(visibility.includes('checkHomeFormalVersion()')&&!visibility.includes('load(true)')&&!visibility.includes('requestHomeAttendance('),'tab visibility checks lightweight version, not unconditional attendance read');
assert(monthly.includes('now-homeVersionProbe.at<30000')&&monthly.includes('previous.version!==data.version)queueHomeFormalRefresh()'),'metadata probe is throttled and refreshes only on version change');
assert(!monthly.includes("root.addEventListener('focus'"),'tab focus must not reload attendance');
assert(monthly.includes("$('p79DashRefresh')?.addEventListener('click',()=>"),'manual dashboard refresh remains available');
assert(monthly.includes("if(!loadedKey){void checkHomeFormalVersion();root.setTimeout(()=>load(false)"),'first login should still load the dashboard once');
assert(monthly.includes('refreshPendingReviewFromCloud();'),'user-selected card must still load its actual details');
assert(home.includes('port79-monthly-dashboard.js?v=20261121-punch-visible-v6'),'bundle should not retain stale cache key');
console.log('PASS: homepage loads once, lightweight version checks, no unconditional focus reload, manual updates and review details work');
