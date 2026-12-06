'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('aqc-efficiency/index.html','utf8');
const begin=html.indexOf('window.P79VesselHomeImport={');
const end=html.indexOf('\n};',begin);
assert(begin>0&&end>begin,'original embedded vessel importer is available');
const snippet=html.slice(begin,end+3);
new vm.Script(snippet);
function fixture({jobs,masters,records,pending=false,recoverPending=false,initialPending=false,readError='',processed,success,failed}={}){
  jobs=jobs||[{workingNo:'SHIP-1',recordCount:2,recordIds:['ROW-1','ROW-2']}];
  masters=masters===undefined?[{workingNo:'SHIP-1'}]:masters;
  records=records===undefined?[{id:'ROW-1',workingNo:'SHIP-1'},{id:'ROW-2',workingNo:'SHIP-1'}]:records;
  let queueReads=0,reads=0,uploads=0,flushes=0,queue=initialPending?[{id:'previous'}]:[];
  const ctx={
    window:{},document:{getElementById:()=>({textContent:'雲端狀態'})},
    p79VesselHomeImportInitialized:true,p79EfficiencyAuthReady:true,
    canManageEfficiency:()=>true,requireSuperAdminAccess:()=>true,currentPort79SsoToken:()=> 'TEST-OWNER',isExcelFile:f=>/\.xlsx?$/i.test(f.name),excelBatchImporting:false,
    ensureGcQueueReady:async()=>{},
    readQueue:()=>{queueReads++;return queue.slice();},
    flushQueue:async()=>{flushes++;if(recoverPending)queue=[];return {ok:!queue.length};},
    setTimeout:callback=>{callback();return 1;},
    cloudStatus(){},
    restoreVesselDataFromCloud:async()=>true,
    importExcelFiles:async()=>{uploads++;if(pending)queue.push({id:'unsynced'});},
    p79ReadFullVesselData:async(action,args)=>{assert.equal(action,'gcGetData');assert.equal(Object.keys(args).length,0);reads++;if(readError)throw Error(readError);return {ok:true,shipMasters:masters,records};},
    excelQueueStats:{
      importedJobs:jobs,processed:processed??jobs.length,success:success??jobs.length,failed:failed??0,cloudWrite:{ok:!pending}
    }
  };
  vm.runInNewContext(snippet,ctx,{timeout:2000});
  return {ctx,reads:()=>reads,uploads:()=>uploads,flushes:()=>flushes,queue:()=>queue.slice()};
}
(async()=>{
  const confirmed=fixture();
  const result=await confirmed.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]);
  assert.equal(result.cloudConfirmed,true,'cloud master and every personnel record ID must be present');
  assert.equal(result.cloudSaved,true,'homepage auto-close signal requires the same verified readback');
  const wrongJob=fixture({records:[{id:'ROW-1',workingNo:'OTHER'},{id:'ROW-2',workingNo:'SHIP-1'}]});
  assert.equal((await wrongJob.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}])).cloudSaved,false,'matching IDs under another vessel do not confirm this import');
  assert.equal(confirmed.reads(),1,'fresh cloud readback must occur before completed result');
  const missingRow=fixture({records:[{id:'ROW-1',workingNo:'SHIP-1'}]});
  const r1=await missingRow.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]);
  assert.equal(r1.cloudConfirmed,false,'missing personnel row must leave homepage dialog open');
  assert.match(r1.cloudIssue,/未全部吻合/);
  const missingMaster=fixture({masters:[]});
  const r2=await missingMaster.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]);
  assert.equal(r2.cloudConfirmed,false,'missing vessel master is not a confirmed cloud import');
  const pending=fixture({pending:true});
  const r3=await pending.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]);
  assert.equal(r3.cloudConfirmed,false,'durable cloud outbox cannot be treated as completed');
  assert.equal(pending.reads(),0,'do not trust cloud readback while pending writes exist');
  const autoRecovered=fixture({pending:true,recoverPending:true});
  const recovered=await autoRecovered.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]);
  assert.equal(recovered.cloudConfirmed,true,'pending vessel cloud queue is automatically drained before final readback');
  assert.equal(autoRecovered.uploads(),1,'auto recovery never re-imports the Excel');
  assert(autoRecovered.flushes()>0,'pending queue is resumed automatically');
  assert.equal(autoRecovered.queue().length,0,'only a confirmed save clears pending items');
  const existingPending=fixture({initialPending:true});
  await assert.rejects(existingPending.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]),/前次船舶資料仍在雲端核對中/);
  assert.equal(existingPending.uploads(),0,'unresolved previous batch prevents a destructive second import');
  assert.equal(existingPending.queue().length,1,'unresolved cloud writes are preserved for a later safe recovery');
  const priorRecovered=fixture({initialPending:true,recoverPending:true});
  const priorResult=await priorRecovered.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]);
  assert.equal(priorResult.cloudConfirmed,true,'a safely recovered older batch no longer blocks the next import');
  assert.equal(priorRecovered.uploads(),1,'next import runs only after earlier confirmed queue is empty');
    const failedRead=fixture({readError:'雲端逾時'});
  const r4=await failedRead.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]);
  assert.equal(r4.cloudConfirmed,false);
  assert.match(r4.cloudIssue,/雲端逾時/);
  const partial=fixture({failed:1,success:0});
  const r5=await partial.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]);
  assert.equal(r5.cloudConfirmed,false,'failed batch must never auto close');
  const noId=fixture({jobs:[{workingNo:'SHIP-1',recordCount:2,recordIds:[]}]});
  const r6=await noId.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]);
  assert.equal(r6.cloudConfirmed,false,'cannot verify imported detail rows without IDs');
  const two=fixture({
    jobs:[
      {workingNo:'SHIP-1',recordCount:2,recordIds:['ROW-1','ROW-2']},
      {workingNo:'SHIP-2',recordCount:1,recordIds:['ROW-3']}
    ],
    masters:[{workingNo:'SHIP-1'},{workingNo:'SHIP-2'}],
    records:[{id:'ROW-1',workingNo:'SHIP-1'},{id:'ROW-2',workingNo:'SHIP-1'},{id:'ROW-3',workingNo:'SHIP-2'}]
  });
  const r7=await two.ctx.window.P79VesselHomeImport.importFiles([{name:'a.xlsx'},{name:'b.xlsx'}]);
  assert.equal(r7.cloudConfirmed,true,'all vessel files must read back before closing');
  assert.equal(two.reads(),1,'batch uses one shared readback, not a new upload per job');
  assert.equal(two.uploads(),1,'original importer invoked only once');
  const noAck=fixture();noAck.ctx.excelQueueStats.cloudWrite=null;
  assert.equal((await noAck.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}])).cloudSaved,false,'missing original write acknowledgment cannot be reported as success');
  assert.equal(noAck.reads(),0);
  const denied=fixture();denied.ctx.requireSuperAdminAccess=()=>false;
  await assert.rejects(denied.ctx.window.P79VesselHomeImport.importFiles([{name:'ship.xlsx'}]),/最高管理員/);
  assert.equal(denied.uploads(),0);
  console.log('PASS original vessel importer cloud ACK/readback, partial records, missing master, queued writes, timeout and batch checks');
})().catch(e=>{console.error(e);process.exitCode=1});
