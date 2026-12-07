# 人工調班加班45分進位修正

與既有 declarationEnd 規則一致：19:44:59 不得申報至20:00，19:45:00 起可以。保留原始簽退19:45、actualMinutes 225、申報時數4小時；不補造打卡、不放寬開始時間、完整正常班及原代班關聯的核對。

正式 GAS 需在已部署調班同步版本的完整原始碼上執行：

```
node scripts/apply-gas-overtime-rounded-coverage.cjs LIVE_Code.gs PATCHED_Code.gs
node tests/overtime-clockout-policy.cjs
node tests/overtime-fresh-adjusted-period.cjs
node tests/overtime-roster-adjustment-sync.cjs
```

如錨點不符，停止覆蓋並依正式原始碼核對。備份後更新原 Web App 部署，核對 adjustedRosterSyncV1 與 roundedManualCoverageV1 均為 true，使用隔離測試資料驗證19:44／19:45邊界、原ID、正式班別、原代班及完整讀回。不直接對真實員工試寫。GitHub Pages 上傳不等於 GAS 部署。
