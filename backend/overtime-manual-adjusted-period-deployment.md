# 人工指定調班加班時段
僅原預排延時加班、管理員明確確認調班、完整正式打卡同時與正常班及加班有實際重疊時，依選定時段申報，不以簽退分鐘或45分進位拒絕。保留原始打卡與實際分鐘、原申報ID、權限、請假代班、日期、版本及審核防護。自動計算規則不變。申報不等於主管核准或薪資結算。

GAS 需先具備調班同步及45分修正；在備份的正式完整 Code.gs 上依序套用尚未部署的補丁，再執行：
```
node scripts/apply-gas-overtime-manual-adjusted-period.cjs LIVE_Code.gs PATCHED_Code.gs
node tests/overtime-roster-adjustment-sync.cjs
node tests/overtime-fresh-adjusted-period.cjs
```
錨點不符即停止，依正式原始碼核對；不得只開旗標。更新原 Web App 後確認 manualAdjustedPeriodV1=true、adjustedRosterSyncV1=true；以隔離資料驗證19:30/19:44/19:45均可依明確選擇申報，保留實際分鐘；無重疊、缺卡、取消確認及已審核皆拒絕。正式 GAS 與 Pages 部署分開確認。
