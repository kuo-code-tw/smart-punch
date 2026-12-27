# 預排申報效能：2026-12-27 安全排查與第一階段補丁

## 現況與可重現瓶頸
基準 main: `514c1e0c1904f8d83e05183cd7017d0df6a54bdc`。#657 已提供符合版本條件時每筆 2 GET 的快速讀回；#660/#661 是特殊日、一般未休規則及直接送出的正確性修正，不是 GAS 批次寫入。現行 `mrSavePlans` 逐筆做額度檢查、POST、正式班表讀回並取得下一筆額度；未核對原 ID 不計為成功。

`snapshot()` 快速讀回先取得正式班表及快取版本 metadata；如果回執、考勤或請假版本不同，原實作丟棄已吻合的班表/版本，重新讀取兩者，再讀必要的原始/正式考勤與相鄰班表。考勤持續異動可放大此成本。若同一批版本不變，每筆仍為 2 GET；若版本資料缺失則安全降級，不能假裝成功。所有 fresh reads 共用串行佇列；個別 GET 45s、direct POST 30s，且鎖忙碌可能在讀取佇列及外層各自重試，並非總時間上限。

公開健康檢查（無登入、無資料操作）：正式 URL ping HTTP 200、11.887s；deploymentCheck HTTP 200、7.690s。回應 API 標籤 `2026.11.06.V102-LINKED-COVER-NOSHOW`、`overtimeReportCacheMetaVersion:1`。API 字串非 Apps Script Deployment 版本編號，不以此斷言 V192 未部署。GitHub Pages run 52048957670 成功、management-sync 52048957513 失敗（215 個測試）。V192 部署及合成 25 筆驗證見既有部署紀錄，非此次真實寫入效能證據。

## 第一階段：可安全 review 的前端改動
當快速條件不成立但 probe 的正式班表與 metadata 的 schedule/leave/employees 修訂號吻合，作為本次完整核對的起點；不重讀已取得的同版本資料。仍讀必要的資料、檢查結束版本；不穩定時重新完整核對。無 ID/權限/額度/工時/原申報讀回放寬。原始 POST 流程不變。進度顯示目前讀取的來源，控制台記錄 action 與耗時（不含 URL、登入憑證、姓名、員編、申報資料）。單次讀取逾時顯示明確階段。不新增按鈕，不操作正式資料。

合成測試執行：
```sh
git show 514c1e0:work-hours/index.html > /tmp/p79-baseline.html
P79_MEASURE_BASELINE=1 node tests/monthly-rest-preplan-fallback-performance.cjs /tmp/p79-baseline.html
node tests/monthly-rest-preplan-fallback-performance.cjs
node tests/monthly-rest-preplan-verified-fast-read.cjs
```

以下是**每筆 POST 後的快照 GET 數**，不含起始快照、POST、特殊日查詢、後端 Sheet I/O、鎖重試；合成資料不是實際秒數。

| 筆數 | 版本一致 舊→新 | 每筆考勤變更 舊→新 | 每筆請假變更 舊→新 |
| --- | --- | --- | --- |
| 7 | 14→14 | 77→63 | 49→35 |
| 25 | 50→50 | 275→225 | 175→125 |
| 50 | 100→100 | 550→450 | 350→250 |

## 第二階段：真正的批次 GAS 設計（尚未實作/部署）
需要現行正式 Apps Script 完整原始碼及執行紀錄；不得拿 V108/V96 參考檔覆蓋現行版本。先在隔離測試 Sheet 或無員工資料的 synthetic harness 建立 `saveMonthlyRestPreplanBatchV1`，同一次授權與資料範圍核對、取得月份資料/規則/請假/考勤完整證據。持鎖按原 ID 逐筆在同一份工作資料上執行權威既有規則與額度檢查、重複防護、CAS、特殊日、有效班別與保護正式/核准/薪資資料；每次接受後即扣額度，實際持久化時以既有安全寫入器可證明的原子性分段，批次讀回所有接受 ID。回覆每筆 accepted/rejected/unknown、實際保存內容與修訂號；回應逾時只讀回原 ID，不自動重送不明 POST。遇權限或資料來源變更拒絕，不以局部成功冒充全批完成。若分段寫入，必須明確保存進度/回執且支援冪等重試。

必要的後端計時：驗證、鎖等待/持有、考勤與班表/請假 Sheet 讀取、規則驗證、寫入、回讀、revision 更新；只記時長與筆數，不記員工識別或內容。逐筆重用同一 snapshot 或一次寫入僅在完整權威版本匹配、同一權限範圍且既有寫入器安全支援時啟用；不可以用並發 POST 繞過鎖或把 POST 已接收視為已儲存。

正式驗收前做合成 7/25/50 筆，混合公司/單位/組別與同一員工多筆、同 ID 重試、雙管理員競爭、鎖逾時、網路斷線、額度耗盡、回覆缺失、出勤/假別異動、禁止跨授權範圍、保護原正式或核准資料。比較總時間 P50/P95、GET/POST 數、Sheet 讀寫操作、鎖等待與重複筆數。容量目標：批次正常網路下 7 筆 5s/25 筆 15s 作為期望而非已達成 SLA；目前健康檢查單次 7.7–11.9s，不應承諾此秒數。先隔離測試，待使用者批准部署，部署後無員工資料健康/合成回歸及實際權威 readback 驗證。

## 2026-12-27 V194 正式部署追加紀錄
已在現行完整 V193 Apps Script 原始碼上增量修改，儲存後以同一部署 ID 成功更新為 194 版（12:12），執行身分及存取設定均不變。未動正式員工資料、未執行寫入測試。保留原 V193 作為回復版本。新增可選合併讀回，非批次 POST：
- GET getScheduleDataSecure router 的 opt 加入 `preplanReadbackParams:String(params.preplanReadbackMeta||'')==='1'?params:null`。
- scopeSnapshot 先呼叫既有 p79FilterScheduleSnapshot_，再以 `jsonOutput(p79PreplanReadbackMetaV194_(scoped,opt.preplanReadbackParams,p79GetOvertimeReportCacheMeta_))` 回傳，保留原有 V184 attendance confirmation 權限。
- helper 完整程式見 preplan-readback-meta-v194.gs。metadata 獨立既有權限驗證、月份和修訂版一致才附帶；任何錯誤、缺少 metadata 或版本不一致皆使用舊流程，不把未確認當成功。
- 前端驗證同樣的 metadata schema、viewer、month、revision，舊 GAS 相容；不放寬原 ID/額度/重複防護。

合成成功路徑的 POST 後 GET 次數（舊主線 → 第一階段相容模式 → V194）：
| 筆數 | 版本一致 | 每筆考勤變更 | 每筆請假變更 |
| --- | --- | --- | --- |
| 7 | 14 → 14 → 7 | 77 → 63 → 56 | 49 → 35 → 28 |
| 25 | 50 → 50 → 25 | 275 → 225 → 200 | 175 → 125 → 100 |
| 50 | 100 → 100 → 50 | 550 → 450 → 400 | 350 → 250 → 200 |

這是請求計數的模型，不是正式環境實測秒數；POST 與 Sheet 讀寫、鎖等仍可能是瓶頸。真正批次仍未實作，需隔離環境驗收，不應冒險取代寫入器。

## 發布保護補正
#663 合併後 Pages 比對出唯一新失敗 `tests/overtime-status-read-lane.cjs`：原本靜態檢查兩個參數，V194 加入可選第三參數。保留現有單一讀取佇列與鎖重試規則，更新檢查且合成 snapshot 測試執行真實 createReadLane，確認並發讀取峰值為 1。新增錯誤 viewer / revision 的獨立 metadata 回退測試及 GAS helper fixtures。快取版本掛在實際有變更的 monthly-rest-overtime.js（而非未修改的 rest-attendance.js），確保網站發布後載入新前端。
