# 調班與加班同步部署契約

正式申報原預排時，僅在操作者確認、完整正式打卡涵蓋新正常班及加班、原報單未審核、同人同日同 ID 與雲端版本一致時，原子寫入新正常班與加班申報。原請假代班、歸屬日及其他員工不變；若不屬原請假代班仍依原有明確確認規則處理。保留調班前後稽核欄位 adjustedRosterShift。未取得正式後端能力或完整正常班證據時，前端清楚告知僅申報加班而不修改班表。

GitHub Pages 不會部署 GAS。下載目前正式 GAS 完整 Code.gs，備份後執行：

```
node scripts/apply-gas-overtime-roster-adjustment-sync.cjs LIVE_Code.gs PATCHED_Code.gs
node tests/overtime-roster-adjustment-sync.cjs
```

若任何錨點不符，停止，不得覆蓋較新的 GAS。須由有權限者檢查實際正式 GAS 的寫入、鎖、權限、metadata 保留及稽核後更新原 Web App 部署，確認 getOvertimeReportContext 的 adjustedRosterSyncV1=true。以隔離測試人員驗證正式讀回同一報單 ID、班別與原代班關聯，並確認排班、考勤、工時管理同步；不得直接以真實員工試寫。舊 GAS 仍可使用原人工核對，但不會同步班別。

## 申報免手動解鎖

前端先發布能送出 `expectedRosterRevision` 的排班版本。接著備份正在服務的正式 GAS，再用 `scripts/apply-gas-direct-overtime-edit-lock.cjs` 產生待檢查的部署版本。補丁要求正式 GAS 已具備調班同步及人工指定時段能力。部署前確認申報與班表儲存路由持有同一把 ScriptLock，且排班版本在釋放寫入鎖前更新。

正式調班須同時符合加班申報權限、排班管理權限、兩者的人員範圍以及原申報和打卡核對。申報寫入班表後，該月份的整月儲存須提供比對過的正式版本。較舊頁面收到版本拒絕時，保留編輯內容並重新核對雲端班表。

以隔離測試帳號驗證三種情境。另一分頁持有班表編輯鎖時，正式加班與調班應可一起完成。ScriptLock 被占用時，既有申報流程應等待重試。調班前開啟的排班頁送出舊月份快照時，GAS 應拒絕寫入。最後以正式讀回核對原始打卡、同一加班編號、正式班別、異動人與前後班別，並檢查考勤與統計畫面。
