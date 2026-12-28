/* V196: schedule authorization for the minimum read-only transfer policy. */
function p79ScheduleTransferPolicyV196_(params) {
  var session=gcRequireSystemPermission_(getSpreadsheet_(true),params.token||params.userToken||params.gcToken||'','schedule','view');
  if(!session||session.punchOnly===true)throw Error('此帳號沒有排班查看權限');
  var source=getSystemConfig_(),config={};
  if(!source||typeof source!=='object'||Array.isArray(source))throw Error('正式人資職稱設定尚未核對');
  function list(value){if(!Array.isArray(value)||value.some(function(x){return typeof x!=='string';}))throw Error('正式人資職稱設定格式錯誤');return value.slice();}
  function fields(value,required,optional){if(!value||typeof value!=='object'||Array.isArray(value))throw Error('正式人資職稱設定格式錯誤');var out={};required.forEach(function(k){out[k]=list(value[k]);});optional.forEach(function(k){if(Object.prototype.hasOwnProperty.call(value,k))out[k]=list(value[k]);});return out;}
  if(Object.prototype.hasOwnProperty.call(source,'hrOrgOptionsV1'))config.hrOrgOptionsV1=fields(source.hrOrgOptionsV1,['departments','jobTitles','units'],[]);
  if(Object.prototype.hasOwnProperty.call(source,'hrOrgOptionsV2'))config.hrOrgOptionsV2=fields(source.hrOrgOptionsV2,['divisions','offices','sections'],['headquarters','hiddenJobTitles']);
  if(!config.hrOrgOptionsV1&&!config.hrOrgOptionsV2){
    ['departments','jobTitles','units'].forEach(function(k){if(Object.prototype.hasOwnProperty.call(source,k))config[k]=list(source[k]);});
    if(!Object.keys(config).length)throw Error('未取得正式人資職稱設定');
  }
  // These scheduling settings are already consumed by special-day export; no
  // employee records, per-person settings, tokens, or unrelated system config.
  var settings=source.p79SystemSettingsV1;
  if(settings&&typeof settings==='object'&&!Array.isArray(settings)){
    var safe={specialWorkTimes:{},specialOvertimePriority:{},punchReview:{}};
    ['election','typhoon'].forEach(function(k){
      var times=settings.specialWorkTimes&&settings.specialWorkTimes[k],out={};
      if(times&&typeof times==='object'&&!Array.isArray(times))Object.keys(times).forEach(function(date){var time=times[date];if(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date)&&typeof time==='string'&&/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(time))out[date]=time;});
      safe.specialWorkTimes[k]=out;
      var mode=settings.specialOvertimePriority&&settings.specialOvertimePriority[k];if(['higher','extension','holiday'].indexOf(mode)>=0)safe.specialOvertimePriority[k]=mode;
    });
    ['inMinute','outMinute'].forEach(function(k){var value=settings.punchReview&&settings.punchReview[k];if(value!=null&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=60)safe.punchReview[k]=Number(value);});
    config.p79SystemSettingsV1=safe;
  }
  return {ok:true,scheduleTransferPolicyVersion:1,config:config};
}
