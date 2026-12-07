# 調班與加班同步部署契約

正式申報原預排時，僅在操作者確認、完整正式打卡涵蓋新正常班及加班、原報單未審核、同人同日同 ID 與雲端版本一致時，原子寫入新正常班與加班申報。原請假代班、歸屬日及其他員工不變；若不屬原請假代班仍依原有明確確認規則處理。保留調班前後稽核欄位 adjustedRosterShift。未取得正式後端能力或完整正常班證據時，前端清楚告知僅申報加班而不修改班表。

GitHub Pages 不會部署 GAS。下載目前正式 GAS 完整 Code.gs，備份後執行：

```
node scripts/apply-gas-overtime-roster-adjustment-sync.cjs LIVE_Code.gs PATCHED_Code.gs
node tests/overtime-roster-adjustment-sync.cjs
```

若任何錨點不符，停止，不得覆蓋較新的 GAS。須由有權限者檢查實際正式 GAS 的寫入、鎖、權限、metadata 保留及稽核後更新原 Web App 部署，確認 getOvertimeReportContext 的 adjustedRosterSyncV1=true。以隔離測試人員驗證正式讀回同一報單 ID、班別與原代班關聯，並確認排班、考勤、工時管理同步；不得直接以真實員工試寫。舊 GAS 仍可使用原人工核對，但不會同步班別。
