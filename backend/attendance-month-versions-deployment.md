# 考勤月份指紋同步 V1（2026-12-08）
前端先取得正式考勤月份清單及整體版本。整體版本不變時沿用完整本機。整體版本變更時，使用既有已授權 getMonthRowDelta POST 路由，read=getAttendanceMonthVersions，傳入月份清單，取得兩個正式考勤來源各自的 SHA-256 指紋。以本機逐月原始來源 checkpoint 比對；一致的月份不下載任何考勤列，只對不同或缺少原始 checkpoint 的月份做增量同步。整批仍須通過前後版本與權限驗證。舊 GAS 不支援時，自動啟動/續傳保留歷史快取，當月由原考勤頁讀取；明確手動核對才允許舊版逐月增量流程。
## GAS 部署（GitHub 上傳不等於正式 GAS 部署）
取得**目前正式部署完整 GAS 原始碼**，執行：
```
node scripts/apply-gas-attendance-month-versions.cjs current.gs patched.gs
node --check < patched.gs
```
補丁須已有 getMonthRowDelta、p79SecureLegacyRead_、p79MonthRowCanonical_；不改其他讀寫路由、權限或資料。以原 Apps Script 專案及 Web App deployment 建立新版本，驗證正常帳號、限制範圍帳號、拒絕權限、歷史增刪改、跨月與同步期間異動。不使用舊完整 GAS 備份覆蓋正式版本。
## 限制
本版本以正式來源內容計算月份指紋，不假設後端已具備可靠的月份變更流水帳。雲端仍需讀取各月份以計算指紋，但不把全部考勤資料傳回瀏覽器；若資料量太大、逾時或介面未部署，保留本機快取並提示待核對，不自動重新全掃。要做到雲端也完全不讀未變更月份，需在完整 GAS 的每個寫入/刪除/匯入/備份還原路徑維護可靠月份版本（含跨月及範圍變更）；本補丁未聲稱已完成此功能。舊快取沒有原始雙來源 checkpoint 的月份需一次補核。正式 GAS 與網站實測需由部署者完成。
