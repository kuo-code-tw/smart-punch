# CDN／資料快取擴大驗證（2026-12-14）

範圍：PR #622 的公開檔案版本與 API 快取隔離。38 個相關測試檔；28 通過，8 失敗，2 在每項 20 秒限制內未結束。10 個未通過項目均在未修改基準 `94958133b6095169fb5010d2e357c7180e09d53c` 重現相同錯誤或逾時，未發現本次改動新增的測試失敗。這是相關測試子集，不是全專案 662 個測試全部通過。

## 新發現與修正

固定時間的回歸測試重現：快取讀取與開始寫入發生於同一毫秒時，舊的 `savedAt` 可等於失效時間而繼續被使用。失效時間改為嚴格晚於目前毫秒，保留單調遞增。修正後，寫入開始與寫入完成均排除舊資料。沒有送出正式考勤或修改正式資料庫。

新增涵蓋：缺少登入、不同權杖、權限範圍／端點不符、缺少舊權限中繼資料、未來時間戳、異動失效、網路失敗時權限改變、POST Request、同登入請求合併及跨登入／權限不合併。

發布模擬：189 個發布檔案的 manifest hash 全部符合內容；檢查 159 個 HTML 行內 script 區塊，發布版本改寫沒有新增解析問題。公開檔案版本測試涵蓋既有參數、片段、重複執行與跨版本更新，外部 CDN、API 與普通連結不改寫。

## 測試清單

| 測試檔 | 結果 |
|---|---|
| `admin-auth-cache-fastlane.cjs` | 通過 |
| `all-system-cache-first.cjs` | 通過 |
| `attendance-core-boot.cjs` | 通過 |
| `attendance-dual-outbox-sync.cjs` | 通過 |
| `attendance-edit-sync.cjs` | 通過 |
| `attendance-export-cache.cjs` | 通過 |
| `attendance-formal-confirmation-flow.cjs` | 通過 |
| `attendance-queue-isolation.cjs` | 基準亦失敗 |
| `attendance-single-real-refresh.cjs` | 通過 |
| `attendance-time-integrity.cjs` | 基準亦失敗 |
| `background-cache-local-first-revision.cjs` | 通過 |
| `browser-cache-quick-preload-web-windows.cjs` | 通過 |
| `cache-attendance-download.cjs` | 基準亦失敗 |
| `cache-attendance-native-fast-safe.cjs` | 通過 |
| `cache-center-history-on-demand.cjs` | 通過 |
| `cache-download-transport.cjs` | 通過 |
| `cdn-cache-boundaries.cjs` | 通過 |
| `computer-cache-signal.cjs` | 通過 |
| `device-folder-cache.cjs` | 基準亦逾時（20 秒） |
| `history-permission-dashboard.cjs` | 通過 |
| `home-login-cloud-probe-recovery.cjs` | 通過 |
| `home-login-version-fast-audit.cjs` | 基準亦失敗 |
| `home-restore-cache-download-gate.cjs` | 通過 |
| `hr-live-source-cache.cjs` | 通過 |
| `management-cache-budget.cjs` | 通過 |
| `native-computer-cache-display.cjs` | 通過 |
| `overtime-edit-lock-version-guard.cjs` | 通過 |
| `permissions-chinese-messages.cjs` | 通過 |
| `punch-login-deadline.cjs` | 通過 |
| `schedule-audit-cache-invalidation.cjs` | 通過 |
| `schedule-cache-first.cjs` | 基準亦逾時（20 秒） |
| `scope-conversion-roundtrip.cjs` | 基準亦失敗 |
| `seven-cache-queue.cjs` | 基準亦失敗 |
| `windows-cache-incremental-resume.cjs` | 基準亦失敗 |
| `windows-release-version-contract.cjs` | 通過 |
| `workhours-leader-authorized-scope.cjs` | 通過 |
| `workhours-missing-conversion-navigation.cjs` | 通過 |
| `workhours-verified-cache.cjs` | 基準亦失敗 |

## 限制與狀態

使用 Node、VM、模擬 fetch／儲存與暫存發布目錄驗證，沒有進行正式帳號瀏覽器端到端操作或壓力測試。此結果不證明正式 GAS 班表同步全部正常，也不代表已調整遠端 CDN 回應標頭或新增 CDN 供應商。分支修改尚未部署正式網站。
