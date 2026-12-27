'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync('assets/port79-overtime-status.js','utf8'),html=fs.readFileSync('work-hours/index.html','utf8');
const g={};new Function('window',source)(g);
async function main(){
 let active=0,max=0,tries=0;const delays=[],order=[];
 const lane=g.P79OvertimeStatus.createReadLane(async ms=>{delays.push(ms)});
 const a=lane(async()=>{active++;max=Math.max(max,active);try{order.push('a');if(++tries<3)throw Error('雲端正處理其他操作，排班讀取等候 8 秒後仍未取得鎖，請稍後重新讀取');return 'A';}finally{active--;}});
 const b=lane(async()=>{active++;max=Math.max(max,active);try{order.push('b');return 'B';}finally{active--;}});
 assert.deepEqual(await Promise.all([a,b]),['A','B']);assert.equal(max,1);assert.deepEqual(order,['a','a','a','b']);assert.deepEqual(delays,[1200,2400]);
 let denied=0;await assert.rejects(lane(async()=>{denied++;throw Error('沒有操作權限')}),/沒有操作權限/);assert.equal(denied,1);
 let locked=0;await assert.rejects(lane(async()=>{locked++;throw Error('未取得鎖')}),/未取得鎖/);assert.equal(locked,3);assert.equal(await lane(async()=>42),42);
 assert(html.includes('freshRead(()=>readOnce(action,readMonth,withPreplanMeta))'),'combined read must remain in the serialized read lane');assert(source.includes("data?.limited===true?'待核'"));assert(source.includes('休假超額尚未核對（非 0 筆）'));
 console.log('PASS serialized cloud reads, bounded lock retry, denied permission not retried, lane recovery and unknown excess indicator');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
