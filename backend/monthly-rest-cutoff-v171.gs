/* V170 production excerpt; only the same-month validator changed by V171. */
function p79MonthlyRestCutoffDateV137_(value,ctx){
  if(typeof value!=='string')throw Error('截止日格式錯誤');
  if(value==='')return value;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.slice(0,7)!==ctx.month)throw Error('截止日須為所選月份');
  const ms=Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value)throw Error('截止日不存在');
  return value;
}
function p79MonthlyRestCutoffStateV137_(props,ctx){
  const raw=props.getProperty(ctx.key);
  if(raw===null)return {ok:true,cutoffCloudVersion:1,month:ctx.month,cutoff:'',revision:0};
  const saved=JSON.parse(raw);
  if(!saved||!Number.isSafeInteger(saved.revision)||saved.revision<1)throw Error('截止日雲端資料異常，未覆寫');
  return {ok:true,cutoffCloudVersion:1,month:ctx.month,cutoff:p79MonthlyRestCutoffDateV137_(saved.cutoff,ctx),revision:saved.revision};
}
function p79MonthlyRestCutoffWriteV137_(data){
  const ctx=p79MonthlyRestCutoffContextV137_(data,true),wanted=p79MonthlyRestCutoffDateV137_(data.cutoff,ctx),expected=data.expectedRevision;
  if(!Number.isSafeInteger(expected)||expected<0)throw Error('截止日版本無效，請重新讀取');
  return p79WithConfigLock_(function(){
    const props=PropertiesService.getScriptProperties(),current=p79MonthlyRestCutoffStateV137_(props,ctx);
    if(current.revision!==expected)return {ok:false,code:'CUTOFF_CONFLICT',error:'其他電腦已修改截止日，請重新讀取後確認',state:current};
    if(current.revision>0&&current.cutoff===wanted)return current;
    const next={cutoff:wanted,revision:current.revision+1};
    props.setProperty(ctx.key,JSON.stringify(next));
    const confirmed=p79MonthlyRestCutoffStateV137_(props,ctx);
    if(confirmed.cutoff!==wanted||confirmed.revision!==next.revision)throw Error('雲端截止日尚未確認寫入');
    return confirmed;
  });
}
