# PORT79 完整回歸修復清單

上一份交接的完整回歸：`f7b7085` 在乾淨 Git worktree 實跑 654 支，472 支通過、182 支失敗。相比 `1e7e93f`，少 10 支失敗、無新增失敗。8 支排班腳本已補齊正式共用函式；背景進度及 Windows 下載連結腳本也在最新完整回歸通過。下列保留原 192 支作追蹤基準，已複驗項目有標記。

基準：`1e7e93f`；同一測試分支重跑 654 支 Node.js 測試，462 支通過、192 支失敗。每一列是一支失敗腳本，不等於一個獨立缺陷。

只在修正分支工作。禁止合併到 main、部署 Pages／Windows／GAS、讀寫正式考勤或清除既有快取。背景同步先處理最新有異動月份；不重抓一致的月份，不下載已驗證的未來空月份。

## Nana 交接與驗證紀錄

1. Nana 先讀此分支最新提交，從未通過的項目按共同原因修復；每批在本節留「提交 SHA、修正內容、實跑測試及結果、下一項」。先測試修復，再處理 GAS：備份既有版本，在測試副本修正，以合成資料驗證。
2. Dot 依 Nana 記下的 SHA 在獨立環境複驗，把「通過、仍失敗或無法重現」補在本節，不同時改 Nana 正在修的程式，避免互相覆寫。
3. 不排程，不合併 main，不部署，不修改正式 GAS 或正式資料。不得用舊版本的通過結果冒充最新版本。

- 原始交接基準：`f7b7085` 完整回歸 654 支，472 通過、182 失敗。
- Nana 第一批（2026-12-09），修復提交 `cb0c9a076201abae7cb8be50d0d0fc69c7c68f98`。在修正分支的三支排班測試載入現行到離職日期、請假日期及例休國共用函式，保留原斷言與正式排班邏輯。
  - 專項實跑 3/3 通過：`node tests/monthly-rest-national-no-punch-reconcile.cjs`、`node tests/schedule-rest-national-from-rest.cjs`、`node tests/schedule-rest-unverified-overtime.cjs`。
  - 在同一 Node.js v24.22.3 環境獨立重跑基準 `d48a113c` 與修復內容，各執行 654 支（每支 30 秒上限）。基準 473 通過、181 失敗。修復後 476 通過、178 失敗。逐支比對新增通過上述 3 支，無新增失敗。原交接紀錄的 472/182 保留作歷史參考。
  - 下一項：`schedule-rest-priority-after-typhoon.cjs` 補依賴後觸及 2026-10 整月覆寫保護。先查保護月份與可編輯月份各自的預期，再補測試。接著查 `p79ScheduleSpecialSummaryColumns` 群組。測試副本 GAS 的合成資料驗證仍待後續處理。

- Nana 第二批（2026-12-09），前端測試提交 `e348eebc97d4624012977c0714de1e138a9bd998`。以 83 位合成人員執行現行排班入口、例休國分配及儲存分類函式。2026-10 按鈕提示保護，排班和分類資料不變，零重繪、零本機異動、零雲端排隊。可編輯的合成 2026-12 首次只排入一次儲存，再按不重送，原始班別保留。
  - 專項 3/3 通過：`node tests/schedule-rest-priority-after-typhoon.cjs`、`node tests/schedule-auto-rest-persist-safe.cjs`、`node tests/october-system-roster-overtime.cjs`。完整回歸 654 支，477 通過、177 失敗（Node.js v24.22.3，每支上限 30 秒）。
  - 前端回歸完成後，以第 160 版備份的離線 GAS 副本執行 `node --check < ../nana-gas-offline/程式碼.gs` 及 `node tests/helpers/schedule-gas-october-probe.cjs ../nana-gas-offline/程式碼.gs`，兩項通過。模擬寫入層拒絕空批次及筆數不符，格式有效的 10 月合成歷史批次可到達模擬寫入點。這只驗證舊備份的內部寫入函式，未涵蓋正式版本、外層權限及實際 Apps Script 服務。未修改 GAS 邏輯。
  - 下一項：若要把自動整月覆寫限制加到 GAS，先在隔離測試副本確認能辨識自動配對來源，並保留已授權的歷史修正。回歸清單接著查 `p79ScheduleSpecialSummaryColumns` 群組。


- Nana 摘要欄批次（2026-12-09），提交 `5ea0bfdca0f56e4e06fc76b64c73d33ba4a01482`。載入正式摘要欄、請假日期及選舉配額函式。保留例休國的數量、剩餘額度、正式申報、撤銷與颱日去重驗證。新版畫面以數字呈現颱日，提示以日期呈現正式國假加班，測試依現行版面核對同一資料。
  - 專項 6/6 通過：`for file in tests/schedule-rest-remainder-formal-report.cjs tests/schedule-rest-summary.cjs tests/schedule-typhoon-all-staff-event.cjs tests/schedule-typhoon-national-dedup.cjs tests/schedule-typhoon-overtime-count.cjs tests/schedule-typhoon-separate-count.cjs; do node "$file" || exit; done`。

- Nana 雙來源考勤批次（2026-12-09），提交 `07e3b77552aee22fbc9ff7604eaceb0615f3e4ca`。載入正式特殊出勤顯示依賴，直接執行 Excel 格子轉換以確認與畫面一致。保留雙來源、單筆打卡、資料不完整及全員的保護斷言。
  - 專項 3/3 通過：`for file in tests/schedule-all-staff-zero-punch.cjs tests/schedule-november-early-month-no-punch.cjs tests/schedule-zero-punch-dual-source.cjs; do node "$file" || exit; done`。

- 兩批合併後完整回歸 654 支，486 通過、168 失敗（Node.js v24.22.3，每支上限 30 秒）。
- 前端回歸完成後才執行離線 GAS：`node tests/helpers/schedule-gas-october-route-probe.cjs ../nana-gas-offline/程式碼.gs`。GAS 檔案為第 160 版備份；帳權、編輯鎖及資料透過合成測試環境提供，所有寫入都只記錄在記憶體。實際的鎖持有人檢查及排班合併函式會拒絕欠缺 manage 權限或持有其他客戶端鎖的案例；授權歷史單筆修正保留另一員工班表。**後端整月保護未達標**：合法鎖持有人的 10 月自動分類型批次仍抵達模擬寫入點。兩個前端入口最後共用 `syncSchedules`，目前送出的請求沒有可由伺服器信任的自動／單筆區別。後續需先確立可驗證的寫入契約，才能補上伺服器保護並保留歷史修正。此離線結果不代表正式版本已驗證。


- Nana 工時共用函式批次（2026-12-09），提交 `fc969d166a6364a22f4958976778b594bac3056b`。補載實際身份配對、出勤判讀、班次選擇與加班工具。保留速度、讀回、待打卡與午夜異常斷言。6 個查詢月份另含 1 個跨月核算月份，仍限制同時 3 個請求。實跑 4/4 通過：`for file in tests/overtime-load-speed.cjs tests/overtime-pending-attendance.cjs tests/workhours-edit-readback.cjs tests/attendance-midnight-source.cjs; do node "$file" || exit; done`。
- Nana 被動檢視批次，提交 `8d2533641006b95d748f35f224db8f8699f9150b`。補載正式混合班顯示函式，`node tests/overtime-passive-view-readonly.cjs` 通過，確認瀏覽不寫入。同行的 `attendance-overtime-phantom.cjs` 補依賴後仍遇到雙人代班候選為 null，原測試保留，列為下一項。
- 兩批完成後全量回歸 654 支，491 通過、163 失敗（Node.js v24.22.3，每支 30 秒上限）。
- 回歸完成後才套用隔離 GAS 防護。伺服器以讀回的 10 月班表比對請求實際差異，在公開月份儲存路徑拒絕多員工、多日期、刪除班格及自動配額異動，允許原有管理與鎖檢查通過的單一人日歷史修正。可從測試分支 HEAD 複驗：
  1. `node tests/helpers/apply-offline-gas-october-guard.cjs ../nana-gas-offline/程式碼.gs ../nana-gas-offline/october-guard-candidate.gs`（輸出請使用尚未存在的檔名）。
  2. `node --check < ../nana-gas-offline/october-guard-candidate.gs`。
  3. `node tests/helpers/schedule-gas-october-guard-test.cjs ../nana-gas-offline/october-guard-candidate.gs`。
  - 三步通過。覆核管理權限、持鎖客戶端、10 月單筆修正保留其餘人員、自動分類與多筆覆寫被攔在寫入前、其他月份路徑仍可儲存。以第 160 版備份作離線副本，Google 服務皆為合成或記憶體模擬。尚未驗證第 161 版完整 GAS、實際服務或正式資料。

- Nana 打卡佇列與回條（2026-12-09），提交 `9a518fe415229a0e70456ac3ca58d78a1815dadc`。補載實際寫入前忙碌判斷，保留佇列隔離、重試及雲端回條前不可報成功的斷言。
  - 專項 2/2 通過：`for file in tests/attendance-queue-isolation.cjs tests/punch-immediate-feedback.cjs; do node "$file" || exit; done`。
- Nana 排班配額與快照（2026-12-09），提交 `f7ff2db7680ed6fd66ee0d858863dcd942778b7e`。補載請假日期及選舉配額函式，直接執行正式更新回呼，驗證失敗讀取不重繪且不排入對帳。
  - 專項 2/2 通過：`for file in tests/monthly-rest-confirmed-category.cjs tests/monthly-rest-snapshot-consistency.cjs; do node "$file" || exit; done`。
- Nana 預排編輯（2026-12-09），提交 `c1875b7febda2151503f239143cb7610752d772f`。執行正式核算月份函式，驗證只核對異動月與已載入且受影響的相鄰月，並維持預排視窗及讀回警示。
  - 專項 2/2 通過：`for file in tests/overtime-planned-attendance-edit.cjs tests/overtime-planned-inline-refresh-compact.cjs; do node "$file" || exit; done`。
- Nana 雙人代班（2026-12-09），提交 `3b47397f9047df75baf39cb8a39fabb19c33923c`。保留原斷言。有效的雙人安排可產生待申報候選，正式加班欄僅採用已儲存的有效申報。補測第二位人員、重複人選、同日模式及候選不進正式加班欄。
  - 專項 3/3 通過：`for file in tests/attendance-overtime-phantom.cjs tests/attendance-overtime-only-period-label.cjs tests/overtime-passive-view-readonly.cjs; do node "$file" || exit; done`。
- 本輪最後一次完整回歸在已提交 Git 樹 `13c09c40958fca5630306d6ea273ed71fc0b1032` 實跑 654 支，498 通過、156 失敗（Node.js v24.22.3、每支 30 秒）。較交接時 491/654 增加 7 支。逐檔比對雙人代班修正前的 497/654，本次新增通過 `attendance-overtime-phantom.cjs`，無新增失敗。版型測試依賴 Git HEAD，使用相同已提交 Git 樹重跑通過。
- 下批可從 `aqc-dashboard-live-headcount.cjs`、`aqc-schedule-roster-hr-outage.cjs` 接續。已重現兩支缺少測試登入狀態 `gcToken`。本輪的專項、完整回歸及寫回紀錄均已完成，未執行下一批。正式 GAS、正式資料與部署未操作。


- Nana AQC 登入夾具，提交 `a869eb5038744fcb57bf269fe1fdbfaf165378b3`。只在 Node VM 提供合成登入識別、名冊擁有者與合成排班快照，保留兩支的全部原斷言。實跑 `node tests/aqc-dashboard-live-headcount.cjs` 與 `node tests/aqc-schedule-roster-hr-outage.cjs`，兩支都越過 `gcToken` 錯誤，但仍各有第一個提示文字斷言失敗。前者預期「正在讀取當月正式排班編組」，實際「正在自動核對人資及當月正式排班員工名冊」。後者已先通過排班備援人數 2，舊提示預期「正式排班表」，實際「依當月正式排班員工主檔」。待確認是否調整歷史文字契約，後續斷言未宣稱通過。
- Nana 跨日重複打卡整理，提交 `d1478653d4bd1d502b8d7bacb2f9b0b8436e4c2e`。補齊測試的進度狀態與模擬畫面回呼，原有確認刪除、取消、排隊、身分與待同步斷言通過。實跑 `node tests/attendance-single-pair-cleanup.cjs`。
- Nana 工時快取與隔離整合副本，提交 `7aaec0a645caadaa1e7ba809d364716073becdcf`。載入正式的無損合併及核算月份函式，補足模擬版本狀態，將 integration-test 快取副本同步到目前分支的正式資產位元組。實跑 `node tests/workhours-verified-cache.cjs`（33 案例）、`node tests/management-production-wiring.cjs`、`node tests/management-stage-navigation.cjs`，三支通過。
- 本輪完整回歸 654 支，502 通過、152 未通過（Node.js v24.22.3，每支 30 秒上限）。依上一輪清單逐支比對，新增通過上述重複打卡整理及工時快取三支，無新增失敗。
- 可接續 `schedule-screen-export-parity.cjs`。補入 Node 的 `performance` 後，下一個缺失是測試夾具的 `p79ScheduleLeavePolicy`。另一個獨立項目是 `attendance-month-partial-pull.cjs`，缺少正式 `p79MonthWriteBusy` 依賴。這兩支未納入通過數。


- Nana 排班畫面與試算表，提交 `6c506a7079e2d02fd449a9e4de7655dc191c3424`。用正式渲染及匯出函式，`node tests/schedule-screen-export-parity.cjs` 通過：83 人 × 31 日、2,573 個實際選取值與匯出相同，保留颱日備註、投票日、加班、請假及不可修改來源資料的斷言。新版工作簿名稱的舊預期已依現行匯出契約更新，並增加四張工作表名稱與順序驗證。
- Nana 考勤部分讀取與逐月指紋，提交 `a95ee37113d7279212341a5ff9736be3d4cc4301`。實跑 `node tests/attendance-month-partial-pull.cjs` 與 `node tests/attendance-month-fingerprint-resume.cjs` 均通過。雲端讀不到或成功回空資料時保留既有本機紀錄，寫入忙碌時不拉取、未來空表不查明細。22 個未異動月份零明細請求且續傳資料不重寫，異動由新到舊讀取，同步期間版本變更不重抓已對齊月份。
- Nana 排班歷史組別承接，提交 `b8b3ab3407ba4acff451e6c381cc9b86a3fb8758`。`node tests/schedule-cloud-group-inheritance.cjs` 通過，加上合成會話後，驗證已核對月份沿用、不同月份的回應被拒絕、明確不分組優先及歷史來源保持不變。
- 以已提交樹 `6c795ea37edc3f23243456338065a412d7cc1de1` 完整回歸 654 支，504 通過、150 未通過（Node.js v24.22.3，每支 30 秒上限）。比對上輪，新增三支通過，另有 `vessel-speed.cjs` 未通過；單獨以 30 秒重跑也超時（退出碼 124），已執行完 150 個差異案例與內嵌語法檢查，後續效能基準未完成。本批未改船舶程式或測試。
- AQC 兩支仍保留原斷言。下一組可接續考勤空加班欄：`attendance-overtime-rest-hover.cjs`、`attendance-overtime-render-cpu.cjs` 都重現預期空白、現行顯示「—」。應核對相同顯示契約再修。只更新測試分支，未接觸正式 GAS 或資料。


- Nana 船舶效能（2026-12-09），提交 `7288d34cf56c3292e84d1c9bbfb2d83eb51a6b1b`。原測試用 Node VM 實測大組資料：兩次現行摘要約 0.72 秒、測試端逐列掃描人員約 4.69 秒、大組結果比對共 12.97 秒、固定舊版三次基準另花 21.32 秒。超時發生在同步運算，完成量測後程序自行退出。本次只改測試：人員比對改以同一個人員索引去重，基準結果直接用於大組比對，保留 18,000 筆、600 艘、300 人、兩版各三次量測及原查找次數斷言。
  - `timeout 30 node tests/vessel-speed.cjs` 通過，單跑 25.814 秒。舊版中位 7,671.26 ms、查找 18,000 次，現行中位 262.45 ms、查找 0 次。未更動船舶功能或延長上限。
- Nana AQC（2026-12-09），提交 `5f772944b92ad5d6e5fcbb4953bfdc8ae44472b2`。用現行提示驗證資料來源與狀態語意：等待正式名冊時不採用歷史工作報告，人資不可用時依當月排班員工主檔，狀態不明只報已確認下限且明示待核對。新增異帳號不可沿用人資及排班快照的斷言，模擬 DOM 保留年度趨勢權限閘。實跑 `node tests/aqc-dashboard-live-headcount.cjs`、`node tests/aqc-schedule-roster-hr-outage.cjs` 及 `node tests/personnel-current-hr-verification.cjs` 共 3 支通過。只用合成登入識別，正式權限程式未改。
- 完整回歸 654 支，507 通過、147 未通過（Node.js v24.22.3，每支上限 30 秒；船舶基準單獨執行避免與其他腳本競爭 CPU，其餘 653 支以 6 個工作平行執行）。逐檔比對上輪，3 支轉為通過，無新增未通過項目。


- Nana 補登通知、排班與統計（2026-12-09），提交 `8bdb8abc2e36af3960497b676afedf232afae4d5`。實跑 `node tests/schedule-attendance-first-auto.cjs`、`node tests/schedule-attendance-display-priority.cjs`，2/2 通過。用跨公司／單位／組別三位合成人員，實際執行既有考勤寫入通知函式和排班監聽回呼，確認仍新鮮的月份會重新讀取；短班完整配對顯示「已出勤」、休假日配對顯示實際早／中班且標註「休假日有出勤」、單筆顯示「打卡待核」。統計 3 個已出勤日、2 個休假日有出勤、1 個缺卡待核，三種情形都沒有虛增休假額度。既有請假、代班及原始排班保持，無新增手動按鈕。更新舊有原始碼字串斷言為實際行為驗證；本批未改正式程式。
- Nana 夜班工作日及短時出勤（2026-12-09），提交 `6a24696a49a78c3f31aea6fcbbfe4a908904cd21`。實跑 `node tests/schedule-night-work-date.cjs`、`node tests/schedule-short-paired-rest-attendance.cjs`，2/2 通過；`node tests/schedule-screen-export-parity.cjs` 複驗 2,573 格通過。單筆卡檢查「打卡待核」、原先休班及例假註記保留、待核日不列已休。午夜、08:00、跨月／年原斷言保留。
- 完整回歸 654 支，510 通過、144 未通過（每支上限 30 秒，船舶單獨執行，其餘 653 支以 6 個工作平行執行）。逐支比對：新增 4 支通過；`vessel-speed.cjs` 本輪單跑退出碼 124，150 個差異案例及內嵌腳本語法檢查已跑完，效能基準未完成。本輪未改船舶程式或測試。
- 待續：`schedule-punch-restore.cjs` 明確預覽案例實際 3 筆、原預期 4 筆；`schedule-rest-visible-full-audit.cjs` 補載顯示依賴後進入稽核，但缺額計數為 0 而原預期 1，需先補載到離職與請假依賴後再次核對。兩支不列為已修復。

- Nana 排班還原預覽與休假額度稽核（2026-12-09），提交 `0de777d63b5b19ab85d9f6f38820e3e4d49d6e34`。`node tests/schedule-punch-restore.cjs`、`node tests/schedule-rest-visible-full-audit.cjs` 實跑 2/2 通過。保留原斷言，以 07:55 完整配對驗證夜班歸前日，另測 08:05 已跨工作日界線。預覽提出原預期的 4 筆修正，網路、儲存與本機儲存寫入共 0 次，合成考勤、原排班、後設資料與人員清單皆相同。稽核以 83 名合成人員及核准假單驗證，補齊現行到離職、請假及例休國共用函式，83 人已檢查、1 人缺額、82 人完整，保留時段重複及畫面分類一致斷言。
- Nana 月休儀表板（2026-12-09），提交 `64cfec57397324af46cf85df671510df9d70541a`。`node tests/monthly-rest-dashboard-observer-init.cjs` 實跑 1/1 通過。驗證原 9 個表格／按鈕觀察器，加上視窗鎖與單位／職務篩選的 3 個觀察器，保留原載入、狀態及申報防護斷言。至本批完整回歸為 514 通過、140 未通過，654 支共 46.243 秒。
- Nana 裝置資料夾快取測試（2026-12-09），提交 `32645cd427f9d797614e57751ce378a756c5bacc`。第一輪全量測試已印出 37 個案例通過及摘要，程序仍到 30.038 秒才由執行器結束。補上各模擬頁面案例結束時清理計時器；`timeout 30 node tests/device-folder-cache.cjs` 實跑 37 個案例全部通過，1.910 秒正常退出。只使用記憶體模擬的儲存、資料夾與登入，不改應用程式或真實快取。
- 船舶效能（同版測試與船舶原始碼，18,000 筆、600 艘、300 人）：
  - 單跑 `timeout 30 node tests/vessel-speed.cjs` 通過，28.545 秒。舊版／現行中位數 8,342.71／312.13 ms，主檔查找 18,000／0 次。
  - 第一輪全量以 6 個工作並行、每支上限 30 秒，船舶 26.563 秒通過。舊版／現行中位數 7,722.50／233.08 ms，查找 18,000／0 次。這次並行全量沒有拖慢。
  - 第二輪全量使用同樣設定，船舶在 30.044 秒逾時（退出碼 124）。150 個差異案例及內嵌腳本語法已通過，效能基準未印出結果。兩次並行全量結果不同，且上輪曾有單跑逾時，並行負載是可能因素，現有數據無法認定為唯一原因。保留原上限、樣本與效能斷言。
- 最終完整回歸：Node.js v24.22.3，`tests/*.cjs` 每支由 Node 執行、6 個工作並行、每支 30 秒；654 支共 49.533 秒，514 通過、140 未通過。裝置快取測試 1.824 秒通過。與 `6d3ee5a` 逐支比對，4 支由未通過轉為通過，無新增未通過。
- 待續：月休既有送出資料 `monthly-rest-existing-submissions-display.cjs` 缺少 `leaveOverlapQuotaState`，應補載實際共用函式後再核對原斷言；`schedule-rest-full-staff-audit.cjs` 的稽核斷言仍需核對。船舶逾時待收集舊版／現行基準各階段的耗時與當時的 CPU 負載。完整未通過清單見文末。

- Nana 月休已送出資料（2026-12-09），提交 `4094c7937331ffa931c2bf570bde352ee4f5975e`。`node tests/monthly-rest-existing-submissions-display.cjs` 通過。直接載入正式模組的唯讀匯出，連同原有的 `leaveOverlapQuotaState` 和申報核對函式。保留已核對出勤、取消、歷史版本、颱風、重複編號及代班排除斷言。模擬畫面改動回傳資料後重新整理，已送出狀態仍在，原始班表及申報序列化內容相同；模擬網路與儲存寫入若被呼叫即失敗。
- Nana 全員休假額度稽核（2026-12-09），提交 `3c79d2f9fd3fd88a0259b2b2a848d1436ecc76cb`。`node tests/schedule-rest-visible-full-audit.cjs` 通過。以 83 位合成人員、2 公司 × 2 單位 × 2 組別驗證稽核入口，8 種組合各預置一筆同日休假覆蓋缺額。逐人比對得到 83 人已查、75 人完整、8 人缺額、0 人受阻，名冊、原班表、後設資料皆未變動。保留單筆缺額、時段例休國與顯示一致斷言；範圍是測試帶入的全員名冊。
- Nana 月休預排頁尾（2026-12-09），提交 `54b812c2d95e6fee715e314bd398c298e37ee6e7`。`node tests/monthly-rest-footer-plan-action.cjs` 通過。執行完整的現行按鈕回呼，驗證轉交預排儲存、忙碌時略過、保留勾選限制；進入正式申報分支會使測試失敗。
- 船舶效能單獨追蹤：`timeout 30 node tests/vessel-speed.cjs` 單跑 24.787 秒通過，舊版／現行中位數 7,098.78／259.23 ms。6 工作並行的全量中 25.412 秒通過，舊版／現行中位數 7,733.22／211.68 ms。兩次皆使用 18,000 筆、600 艘、300 人，主檔查找 18,000／0 次。本輪未重現先前的偶發逾時，保留 30 秒及原效能斷言。
- 完整回歸：Node.js v24.22.3，6 工作並行、每支 30 秒，654 支共 43.643 秒，517 通過、137 未通過。與 `33a2d64` 逐支比對，月休已送出、預排頁尾及船舶效能本輪通過，無新增失敗。跨範圍稽核是在原已通過腳本中擴大覆蓋。
- 待續：`schedule-rest-full-staff-audit.cjs` 舊版腳本仍未通過（原預期 1 筆待更新，實際 0）；測試缺少目前配對依賴，且後段要求在受保護的 2026-10 自動儲存並假定一人缺班阻止整批。應分開驗證 10 月唯讀保護、可編輯月份略過不完整人員與正式申報保留。其餘 137 支列於文末。所有修正限測試與紀錄。

## 第一批已開始修復

- 背景同步若拿不到雲端版本，只能顯示「版本待核對」並保留快取，不得顯示完成；單一系統下載也同樣適用。已重現並通過專項。有異動才抓明細的考勤續傳專項也通過。
- 後續先查排班／工時共用函式缺失。載入正式函式重測，不用空函式掩蓋失敗，也不放寬原斷言。

## 排班共同依賴複驗

- 11 支腳本原先都因缺少同一個排班正式函式而提前中止。補載實際正式函式後，8 支通過專項驗收（不修改正式排班邏輯）。
- 其中 3 支改為執行正式 Excel 匯出轉換，驗證同樣的顯示與隱藏加班選項。另 2 支補載正式請假與選舉例休國統計函式，驗證格子、統計及匯出。其餘 3 支暫不改斷言：1 支卡在考勤與原排衝突提示、1 支卡在例休國稽核筆數、1 支卡在單筆打卡待核與原休假標記。逐項比對業務規則後再修。

## 優先排查的共同錯誤

下列為同一個錯誤名稱的初步分組，需逐群驗證是否為測試缺少依賴或實際程式問題。

- `p79SpecialAttendanceDecision`：11 支
- `p79ScheduleSpecialSummaryColumns`：6 支
- `p79EmploymentEndDate`：4 支
- `p79WorkOvertimeScopedPunches`：4 支
- `window`：4 支
- `p79SpecialNightDisplayCode`：3 支
- `gcToken`：2 支
- `p79AttendanceMixedDisplay`：2 支
- `p79ExplicitPrewriteBusy`：2 支
- `p79ScheduleRestLeaveDates`：2 支
- `p79WorkOvertimeMonths`：2 支
- `selectedRow`：2 支

## 全部失敗腳本

### 排班／例休國（62）

- [`monthly-report-batch.cjs`](../tests/monthly-report-batch.cjs)：斷言失敗；待排查
- [`monthly-report-checkbox-state.cjs`](../tests/monthly-report-checkbox-state.cjs)：缺少測試執行環境名稱：`personQuotaProgress`；待排查
- [`monthly-rest-approved-dashboard.cjs`](../tests/monthly-rest-approved-dashboard.cjs)：斷言失敗；待排查
- [`monthly-rest-auto-plan-selection.cjs`](../tests/monthly-rest-auto-plan-selection.cjs)：斷言失敗；待排查
- [`monthly-rest-confirmed-category.cjs`](../tests/monthly-rest-confirmed-category.cjs)：已通過本輪專項與完整回歸
- [`monthly-rest-cover-all-staff.cjs`](../tests/monthly-rest-cover-all-staff.cjs)：斷言失敗；待排查
- [`monthly-rest-cutoff-references.cjs`](../tests/monthly-rest-cutoff-references.cjs)：其他錯誤或逾時；待排查
- [`monthly-rest-daily-rows.cjs`](../tests/monthly-rest-daily-rows.cjs)：其他錯誤或逾時；待排查
- [`monthly-rest-dashboard-observer-init.cjs`](../tests/monthly-rest-dashboard-observer-init.cjs)：缺少測試執行環境名稱：`originalDept`；待排查
- [`monthly-rest-eight-hour-guard.cjs`](../tests/monthly-rest-eight-hour-guard.cjs)：斷言失敗；待排查
- [`monthly-rest-existing-submissions-display.cjs`](../tests/monthly-rest-existing-submissions-display.cjs)：缺少測試執行環境名稱：`leaveOverlapQuotaState`；待排查
- [`monthly-rest-footer-plan-action.cjs`](../tests/monthly-rest-footer-plan-action.cjs)：其他錯誤或逾時；待排查
- [`monthly-rest-forward-weekly.cjs`](../tests/monthly-rest-forward-weekly.cjs)：斷言失敗；待排查
- [`monthly-rest-fresh-unresolved-issues.cjs`](../tests/monthly-rest-fresh-unresolved-issues.cjs)：斷言失敗；待排查
- [`monthly-rest-local-first-preplan.cjs`](../tests/monthly-rest-local-first-preplan.cjs)：斷言失敗；待排查
- [`monthly-rest-manual-checkbox.cjs`](../tests/monthly-rest-manual-checkbox.cjs)：斷言失敗；待排查
- [`monthly-rest-national-no-punch-reconcile.cjs`](../tests/monthly-rest-national-no-punch-reconcile.cjs)：已補齊正式共用函式，專項與完整回歸通過
- [`monthly-rest-nov28-election-guard.cjs`](../tests/monthly-rest-nov28-election-guard.cjs)：斷言失敗；待排查
- [`monthly-rest-pending-review-checkbox.cjs`](../tests/monthly-rest-pending-review-checkbox.cjs)：斷言失敗；待排查
- [`monthly-rest-quota-progress-display.cjs`](../tests/monthly-rest-quota-progress-display.cjs)：其他錯誤或逾時；待排查
- [`monthly-rest-report-source-reconcile.cjs`](../tests/monthly-rest-report-source-reconcile.cjs)：斷言失敗；待排查
- [`monthly-rest-snapshot-consistency.cjs`](../tests/monthly-rest-snapshot-consistency.cjs)：已通過本輪專項與完整回歸
- [`monthly-rest-special-day-restore-batch.cjs`](../tests/monthly-rest-special-day-restore-batch.cjs)：斷言失敗；待排查
- [`monthly-rest-submit-feedback.cjs`](../tests/monthly-rest-submit-feedback.cjs)：斷言失敗；待排查
- [`monthly-rest-vessel-edits.cjs`](../tests/monthly-rest-vessel-edits.cjs)：斷言失敗；待排查
- [`rest-attendance.cjs`](../tests/rest-attendance.cjs)：斷言失敗；待排查
- [`rest-review-refresh.cjs`](../tests/rest-review-refresh.cjs)：斷言失敗；待排查
- [`schedule-all-staff-zero-punch.cjs`](../tests/schedule-all-staff-zero-punch.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`schedule-attendance-display-priority.cjs`](../tests/schedule-attendance-display-priority.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；待排查
- [`schedule-attendance-first-auto.cjs`](../tests/schedule-attendance-first-auto.cjs)：斷言失敗；待排查
- [`schedule-cache-first.cjs`](../tests/schedule-cache-first.cjs)：缺少測試執行環境名稱：`scheduleManualEditIntent`；待排查
- [`schedule-cloud-group-inheritance.cjs`](../tests/schedule-cloud-group-inheritance.cjs)：缺少測試執行環境名稱：`currentPort79SsoToken`；待排查
- [`schedule-emergency-no-mass-rest.cjs`](../tests/schedule-emergency-no-mass-rest.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；已補齊正式共用函式並通過專項
- [`schedule-export-special-days.cjs`](../tests/schedule-export-special-days.cjs)：斷言失敗；待排查
- [`schedule-manual-start-guard.cjs`](../tests/schedule-manual-start-guard.cjs)：其他錯誤或逾時；待排查
- [`schedule-navigation-punch-loading.cjs`](../tests/schedule-navigation-punch-loading.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；已用正式匯出轉換驗證並通過專項
- [`schedule-night-work-date.cjs`](../tests/schedule-night-work-date.cjs)：缺少測試執行環境名稱：`p79ScheduleAttendanceHasSynced`；待排查
- [`schedule-no-punch-rest-display.cjs`](../tests/schedule-no-punch-rest-display.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；已用正式匯出轉換驗證並通過專項
- [`schedule-no-punch-rest.cjs`](../tests/schedule-no-punch-rest.cjs)：其他錯誤或逾時；待排查
- [`schedule-november-early-month-no-punch.cjs`](../tests/schedule-november-early-month-no-punch.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`schedule-null-meta-manual-refresh.cjs`](../tests/schedule-null-meta-manual-refresh.cjs)：斷言失敗；待排查
- [`schedule-pre08-extension-regular-shift.cjs`](../tests/schedule-pre08-extension-regular-shift.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；已用正式匯出轉換驗證並通過專項
- [`schedule-punch-restore.cjs`](../tests/schedule-punch-restore.cjs)：斷言失敗；待排查
- [`schedule-rest-full-staff-audit.cjs`](../tests/schedule-rest-full-staff-audit.cjs)：斷言失敗；待排查
- [`schedule-rest-national-from-rest.cjs`](../tests/schedule-rest-national-from-rest.cjs)：已補齊正式共用函式，專項與完整回歸通過
- [`schedule-rest-priority-after-typhoon.cjs`](../tests/schedule-rest-priority-after-typhoon.cjs)：已驗證 2026-10 保護與可編輯月份的儲存行為
- [`schedule-rest-remainder-formal-report.cjs`](../tests/schedule-rest-remainder-formal-report.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`schedule-rest-summary.cjs`](../tests/schedule-rest-summary.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`schedule-rest-unverified-overtime.cjs`](../tests/schedule-rest-unverified-overtime.cjs)：已補齊正式共用函式，專項與完整回歸通過
- [`schedule-rest-visible-full-audit.cjs`](../tests/schedule-rest-visible-full-audit.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；待排查
- [`schedule-save-receipt-recovery.cjs`](../tests/schedule-save-receipt-recovery.cjs)：斷言失敗；待排查
- [`schedule-screen-export-parity.cjs`](../tests/schedule-screen-export-parity.cjs)：缺少測試執行環境名稱：`performance`；待排查
- [`schedule-short-paired-rest-attendance.cjs`](../tests/schedule-short-paired-rest-attendance.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；待排查
- [`schedule-short-punch-date-display.cjs`](../tests/schedule-short-punch-date-display.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；已補齊正式共用函式並通過專項
- [`schedule-timed-rest-quota-visible.cjs`](../tests/schedule-timed-rest-quota-visible.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；已補齊正式請假及例休國統計依賴並通過專項
- [`schedule-typhoon-all-staff-event.cjs`](../tests/schedule-typhoon-all-staff-event.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`schedule-typhoon-national-dedup.cjs`](../tests/schedule-typhoon-national-dedup.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`schedule-typhoon-overtime-count.cjs`](../tests/schedule-typhoon-overtime-count.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`schedule-typhoon-separate-count.cjs`](../tests/schedule-typhoon-separate-count.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`schedule-verified-no-work-overtime-rest.cjs`](../tests/schedule-verified-no-work-overtime-rest.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；已補齊正式共用函式並通過專項
- [`schedule-zero-national-allocated-visible.cjs`](../tests/schedule-zero-national-allocated-visible.cjs)：缺少測試執行環境名稱：`p79SpecialAttendanceDecision`；已補齊正式請假及例休國統計依賴並通過專項
- [`schedule-zero-punch-dual-source.cjs`](../tests/schedule-zero-punch-dual-source.cjs)：已補齊正式依賴，專項與完整回歸通過

### 工時／加班（48）

- [`overtime-all-shift-periods.cjs`](../tests/overtime-all-shift-periods.cjs)：斷言失敗；待排查
- [`overtime-approved-leave-date.cjs`](../tests/overtime-approved-leave-date.cjs)：斷言失敗；待排查
- [`overtime-batch-save-context.cjs`](../tests/overtime-batch-save-context.cjs)：缺少測試執行環境名稱：`p79AssertDirectReportActive`；待排查
- [`overtime-confirmed-report-auto-close.cjs`](../tests/overtime-confirmed-report-auto-close.cjs)：斷言失敗；待排查
- [`overtime-date-status-naming.cjs`](../tests/overtime-date-status-naming.cjs)：斷言失敗；待排查
- [`overtime-delete-after-amendment.cjs`](../tests/overtime-delete-after-amendment.cjs)：缺少測試執行環境名稱：`p79CanExcludeOvertimeEstimate`；待排查
- [`overtime-direct-row-fast-progress.cjs`](../tests/overtime-direct-row-fast-progress.cjs)：其他錯誤或逾時；待排查
- [`overtime-edit-action.cjs`](../tests/overtime-edit-action.cjs)：缺少測試執行環境名稱：`p79OvertimeCoverDateWarning`；待排查
- [`overtime-existing-record-controls.cjs`](../tests/overtime-existing-record-controls.cjs)：斷言失敗；待排查
- [`overtime-export-remark-default.cjs`](../tests/overtime-export-remark-default.cjs)：斷言失敗；待排查
- [`overtime-independent-worker-shift-from-leave-cover.cjs`](../tests/overtime-independent-worker-shift-from-leave-cover.cjs)：斷言失敗；待排查
- [`overtime-leave-handoff-save-guard.cjs`](../tests/overtime-leave-handoff-save-guard.cjs)：斷言失敗；待排查
- [`overtime-linked-type-form.cjs`](../tests/overtime-linked-type-form.cjs)：缺少測試執行環境名稱：`selectedRow`；待排查
- [`overtime-load-speed.cjs`](../tests/overtime-load-speed.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`overtime-lock-retry-confirmation.cjs`](../tests/overtime-lock-retry-confirmation.cjs)：斷言失敗；待排查
- [`overtime-main-ledger-includes-saved-plans.cjs`](../tests/overtime-main-ledger-includes-saved-plans.cjs)：斷言失敗；待排查
- [`overtime-manual-plan-only.cjs`](../tests/overtime-manual-plan-only.cjs)：斷言失敗；待排查
- [`overtime-mixed-batch-write.cjs`](../tests/overtime-mixed-batch-write.cjs)：缺少測試執行環境名稱：`getActiveGasUrl`；待排查
- [`overtime-passive-view-readonly.cjs`](../tests/overtime-passive-view-readonly.cjs)：已通過本輪專項與完整回歸
- [`overtime-pending-attendance.cjs`](../tests/overtime-pending-attendance.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`overtime-pending-edit.cjs`](../tests/overtime-pending-edit.cjs)：其他錯誤或逾時；待排查
- [`overtime-planned-attendance-edit.cjs`](../tests/overtime-planned-attendance-edit.cjs)：已通過本輪專項與完整回歸
- [`overtime-planned-compact-single-row-no-note.cjs`](../tests/overtime-planned-compact-single-row-no-note.cjs)：缺少測試執行環境名稱：`p79PlannedBulkCandidate`；待排查
- [`overtime-planned-direct-batch-production.cjs`](../tests/overtime-planned-direct-batch-production.cjs)：其他錯誤或逾時；待排查
- [`overtime-planned-edit-within-dialog.cjs`](../tests/overtime-planned-edit-within-dialog.cjs)：斷言失敗；待排查
- [`overtime-planned-inline-refresh-compact.cjs`](../tests/overtime-planned-inline-refresh-compact.cjs)：已通過本輪專項與完整回歸
- [`overtime-planned-matched-period-save.cjs`](../tests/overtime-planned-matched-period-save.cjs)：斷言失敗；待排查
- [`overtime-planned-report-stays-signed-in.cjs`](../tests/overtime-planned-report-stays-signed-in.cjs)：斷言失敗；待排查
- [`overtime-planned-review-action.cjs`](../tests/overtime-planned-review-action.cjs)：缺少測試執行環境名稱：`p79PlannedBulkBusy`；待排查
- [`overtime-planned-review-original-date.cjs`](../tests/overtime-planned-review-original-date.cjs)：缺少測試執行環境名稱：`selectedRow`；待排查
- [`overtime-planned-separate-section.cjs`](../tests/overtime-planned-separate-section.cjs)：斷言失敗；待排查
- [`overtime-planned-toolbar-toggle.cjs`](../tests/overtime-planned-toolbar-toggle.cjs)：斷言失敗；待排查
- [`overtime-role-type-defaults.cjs`](../tests/overtime-role-type-defaults.cjs)：斷言失敗；待排查
- [`overtime-save-preflight-concurrency.cjs`](../tests/overtime-save-preflight-concurrency.cjs)：斷言失敗；待排查
- [`overtime-shared-preflight-hosts.cjs`](../tests/overtime-shared-preflight-hosts.cjs)：缺少測試執行環境名稱：`p79ScheduleOvertimeConfig`；待排查
- [`overtime-special-accounting.cjs`](../tests/overtime-special-accounting.cjs)：斷言失敗；待排查
- [`overtime-status-live.cjs`](../tests/overtime-status-live.cjs)：斷言失敗；待排查
- [`overtime-visible-ledger-total.cjs`](../tests/overtime-visible-ledger-total.cjs)：缺少測試執行環境名稱：`window`；待排查
- [`overtime-write-priority.cjs`](../tests/overtime-write-priority.cjs)：型別／讀取錯誤；待排查
- [`work-hours-official-report-guard.cjs`](../tests/work-hours-official-report-guard.cjs)：斷言失敗；待排查
- [`workhours-change-driven-update.cjs`](../tests/workhours-change-driven-update.cjs)：斷言失敗；待排查
- [`workhours-edit-readback.cjs`](../tests/workhours-edit-readback.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`workhours-local-first-speed.cjs`](../tests/workhours-local-first-speed.cjs)：斷言失敗；待排查
- [`workhours-main-bulk-retry-pending.cjs`](../tests/workhours-main-bulk-retry-pending.cjs)：斷言失敗；待排查
- [`workhours-no-spurious-refresh.cjs`](../tests/workhours-no-spurious-refresh.cjs)：缺少測試執行環境名稱：`localDisplay`；待排查
- [`workhours-overtime-department-summary.cjs`](../tests/workhours-overtime-department-summary.cjs)：斷言失敗；待排查
- [`workhours-rest-all-roles.cjs`](../tests/workhours-rest-all-roles.cjs)：缺少測試執行環境名稱：`p79OvertimeWritePriority`；待排查
- [`workhours-verified-cache.cjs`](../tests/workhours-verified-cache.cjs)：缺少測試執行環境名稱：`p79VerifiedPunchMonthVersions`；待排查

### 考勤／打卡（23）

- [`attendance-boundary-history.cjs`](../tests/attendance-boundary-history.cjs)：型別／讀取錯誤；待排查
- [`attendance-company-import-export-dedup.cjs`](../tests/attendance-company-import-export-dedup.cjs)：斷言失敗；待排查
- [`attendance-delete-cloud-confirmed-overtime-hover.cjs`](../tests/attendance-delete-cloud-confirmed-overtime-hover.cjs)：斷言失敗；待排查
- [`attendance-edit-month-source.cjs`](../tests/attendance-edit-month-source.cjs)：斷言失敗；待排查
- [`attendance-export-month.cjs`](../tests/attendance-export-month.cjs)：缺少測試執行環境名稱：`getAttendanceEmployeeMasterToken`；待排查
- [`attendance-gps-config-locations.cjs`](../tests/attendance-gps-config-locations.cjs)：斷言失敗；待排查
- [`attendance-import-overtime.cjs`](../tests/attendance-import-overtime.cjs)：其他錯誤或逾時；待排查
- [`attendance-midnight-source.cjs`](../tests/attendance-midnight-source.cjs)：已補齊正式依賴，專項與完整回歸通過
- [`attendance-month-partial-pull.cjs`](../tests/attendance-month-partial-pull.cjs)：缺少測試執行環境名稱：`p79MonthWriteBusy`；待排查
- [`attendance-overtime-1012-effective-status.cjs`](../tests/attendance-overtime-1012-effective-status.cjs)：斷言失敗；待排查
- [`attendance-overtime-phantom.cjs`](../tests/attendance-overtime-phantom.cjs)：已通過本輪專項與完整回歸
- [`attendance-overtime-render-cpu.cjs`](../tests/attendance-overtime-render-cpu.cjs)：斷言失敗；待排查
- [`attendance-overtime-rest-hover.cjs`](../tests/attendance-overtime-rest-hover.cjs)：斷言失敗；待排查
- [`attendance-primary-site-display-both-pages.cjs`](../tests/attendance-primary-site-display-both-pages.cjs)：斷言失敗；待排查
- [`attendance-queue-isolation.cjs`](../tests/attendance-queue-isolation.cjs)：已通過本輪專項與完整回歸
- [`attendance-quick-unit-hierarchy.cjs`](../tests/attendance-quick-unit-hierarchy.cjs)：斷言失敗；待排查
- [`attendance-review-fresh-gas.cjs`](../tests/attendance-review-fresh-gas.cjs)：斷言失敗；待排查
- [`attendance-roster-group.cjs`](../tests/attendance-roster-group.cjs)：斷言失敗；待排查
- [`attendance-shift-assessment.cjs`](../tests/attendance-shift-assessment.cjs)：斷言失敗；待排查
- [`attendance-single-pair-cleanup.cjs`](../tests/attendance-single-pair-cleanup.cjs)：缺少測試執行環境名稱：`p79BatchDuplicateProgressHideTimer`；待排查
- [`attendance-time-integrity.cjs`](../tests/attendance-time-integrity.cjs)：斷言失敗；待排查
- [`attendance-transient-recovery.cjs`](../tests/attendance-transient-recovery.cjs)：斷言失敗；待排查
- [`punch-immediate-feedback.cjs`](../tests/punch-immediate-feedback.cjs)：已通過本輪專項與完整回歸

### 首頁／背景同步／本機快取（20）

- [`browser-background-download-progress.cjs`](../tests/browser-background-download-progress.cjs)：斷言失敗；已修正並通過專項，待整套覆核
- [`cache-attendance-download.cjs`](../tests/cache-attendance-download.cjs)：斷言失敗；待排查
- [`device-folder-cache.cjs`](../tests/device-folder-cache.cjs)：其他錯誤或逾時；待排查
- [`home-attendance-pages-runtime.cjs`](../tests/home-attendance-pages-runtime.cjs)：斷言失敗；待排查
- [`home-audit-punch-inline-pencil.cjs`](../tests/home-audit-punch-inline-pencil.cjs)：型別／讀取錯誤；待排查
- [`home-database-download-folder.cjs`](../tests/home-database-download-folder.cjs)：斷言失敗；待排查
- [`home-drop-import.cjs`](../tests/home-drop-import.cjs)：斷言失敗；待排查
- [`home-efficiency-sync-freshness.cjs`](../tests/home-efficiency-sync-freshness.cjs)：斷言失敗；待排查
- [`home-gate-import-preview.cjs`](../tests/home-gate-import-preview.cjs)：斷言失敗；待排查
- [`home-login-version-fast-audit.cjs`](../tests/home-login-version-fast-audit.cjs)：斷言失敗；待排查
- [`home-manual-refresh.cjs`](../tests/home-manual-refresh.cjs)：斷言失敗；待排查
- [`home-overtime-current-source.cjs`](../tests/home-overtime-current-source.cjs)：斷言失敗；待排查
- [`home-pending-overnight-shift.cjs`](../tests/home-pending-overnight-shift.cjs)：斷言失敗；待排查
- [`home-pending-review.cjs`](../tests/home-pending-review.cjs)：斷言失敗；待排查
- [`home-vessel-import-refresh.cjs`](../tests/home-vessel-import-refresh.cjs)：其他錯誤或逾時；待排查
- [`home-vessel-warning-color.cjs`](../tests/home-vessel-warning-color.cjs)：斷言失敗；待排查
- [`native-cloud-background-navigation.cjs`](../tests/native-cloud-background-navigation.cjs)：缺少測試執行環境名稱：`window`；待排查
- [`native-cloud-batch-stall.cjs`](../tests/native-cloud-batch-stall.cjs)：缺少測試執行環境名稱：`window`；待排查
- [`windows-cache-incremental-resume.cjs`](../tests/windows-cache-incremental-resume.cjs)：缺少測試執行環境名稱：`window`；待排查
- [`windows-download-link.cjs`](../tests/windows-download-link.cjs)：斷言失敗；最新全量回歸通過，未單獨確認根因

### 共用及其他（14）

- [`import-export-chinese-labels.cjs`](../tests/import-export-chinese-labels.cjs)：斷言失敗；待排查
- [`reference-monthly-dashboard.cjs`](../tests/reference-monthly-dashboard.cjs)：斷言失敗；待排查
- [`route-management-reference-layout.cjs`](../tests/route-management-reference-layout.cjs)：斷言失敗；待排查
- [`route-original-main-tabs.cjs`](../tests/route-original-main-tabs.cjs)：斷言失敗；待排查
- [`scope-conversion-roundtrip.cjs`](../tests/scope-conversion-roundtrip.cjs)：斷言失敗；待排查
- [`seven-cache-queue.cjs`](../tests/seven-cache-queue.cjs)：其他錯誤或逾時；待排查
- [`special-day-overtime.cjs`](../tests/special-day-overtime.cjs)：斷言失敗；待排查
- [`terminal-bundle-reason-mobile.cjs`](../tests/terminal-bundle-reason-mobile.cjs)：斷言失敗；待排查
- [`terminal-data-reconciliation.cjs`](../tests/terminal-data-reconciliation.cjs)：斷言失敗；待排查
- [`terminal-ops-stats.cjs`](../tests/terminal-ops-stats.cjs)：斷言失敗；待排查
- [`terminal-rod-overview.cjs`](../tests/terminal-rod-overview.cjs)：斷言失敗；待排查
- [`yard-dashboard-module.cjs`](../tests/yard-dashboard-module.cjs)：斷言失敗；待排查
- [`yard-drag-drop.cjs`](../tests/yard-drag-drop.cjs)：斷言失敗；待排查
- [`yard-home-manual-capacity.cjs`](../tests/yard-home-manual-capacity.cjs)：斷言失敗；待排查

### 效率／船舶／人員（11）

- [`aqc-compact-overview.cjs`](../tests/aqc-compact-overview.cjs)：斷言失敗；待排查
- [`aqc-dashboard-live-headcount.cjs`](../tests/aqc-dashboard-live-headcount.cjs)：缺少測試執行環境名稱：`gcToken`；待排查
- [`aqc-schedule-group-inheritance-integration.cjs`](../tests/aqc-schedule-group-inheritance-integration.cjs)：其他錯誤或逾時；待排查
- [`aqc-schedule-read.cjs`](../tests/aqc-schedule-read.cjs)：斷言失敗；待排查
- [`aqc-schedule-roster-hr-outage.cjs`](../tests/aqc-schedule-roster-hr-outage.cjs)：缺少測試執行環境名稱：`gcToken`；待排查
- [`dispatch-load-controls.cjs`](../tests/dispatch-load-controls.cjs)：斷言失敗；待排查
- [`driver-workstation-explainer.cjs`](../tests/driver-workstation-explainer.cjs)：斷言失敗；待排查
- [`efficiency-sync-light.cjs`](../tests/efficiency-sync-light.cjs)：斷言失敗；待排查
- [`vessel-read-busy-chinese.cjs`](../tests/vessel-read-busy-chinese.cjs)：斷言失敗；待排查
- [`vessel-read-write-lane.cjs`](../tests/vessel-read-write-lane.cjs)：缺少測試執行環境名稱：`getSpreadsheet_`；待排查
- [`vessel-speed.cjs`](../tests/vessel-speed.cjs)：其他錯誤或逾時；待排查

### 請假／代班（10）

- [`approved-leave-chart.cjs`](../tests/approved-leave-chart.cjs)：斷言失敗；待排查
- [`deleted-leave-orphan-plan.cjs`](../tests/deleted-leave-orphan-plan.cjs)：缺少測試執行環境名稱：`appendSpecial`；待排查
- [`leave-cover-auto-open-overtime.cjs`](../tests/leave-cover-auto-open-overtime.cjs)：斷言失敗；待排查
- [`leave-cover-short-form.cjs`](../tests/leave-cover-short-form.cjs)：斷言失敗；待排查
- [`leave-cover-two-independent-slots.cjs`](../tests/leave-cover-two-independent-slots.cjs)：斷言失敗；待排查
- [`leave-daily-partial-save-queue.cjs`](../tests/leave-daily-partial-save-queue.cjs)：其他錯誤或逾時；待排查
- [`leave-lock-retry.cjs`](../tests/leave-lock-retry.cjs)：缺少測試執行環境名稱：`p79ReadOfficialLeaveWithRetry`；待排查
- [`leave-readonly-no-cover-save.cjs`](../tests/leave-readonly-no-cover-save.cjs)：斷言失敗；待排查
- [`leave-saved-cover-overtime-period.cjs`](../tests/leave-saved-cover-overtime-period.cjs)：斷言失敗；待排查
- [`leave-unified-smart-picker.cjs`](../tests/leave-unified-smart-picker.cjs)：斷言失敗；待排查

### 人資／管理／權限（4）

- [`management-production-wiring.cjs`](../tests/management-production-wiring.cjs)：斷言失敗；待排查
- [`management-stage-navigation.cjs`](../tests/management-stage-navigation.cjs)：斷言失敗；待排查
- [`personnel-statistics.cjs`](../tests/personnel-statistics.cjs)：斷言失敗；待排查
- [`personnel-trend-and-excel.cjs`](../tests/personnel-trend-and-excel.cjs)：型別／讀取錯誤；待排查


## 本輪完整回歸尚未通過清單（137 支）

- [`approved-leave-chart.cjs`](../tests/approved-leave-chart.cjs)
- [`aqc-compact-overview.cjs`](../tests/aqc-compact-overview.cjs)
- [`aqc-schedule-group-inheritance-integration.cjs`](../tests/aqc-schedule-group-inheritance-integration.cjs)
- [`aqc-schedule-read.cjs`](../tests/aqc-schedule-read.cjs)
- [`attendance-boundary-history.cjs`](../tests/attendance-boundary-history.cjs)
- [`attendance-company-import-export-dedup.cjs`](../tests/attendance-company-import-export-dedup.cjs)
- [`attendance-delete-cloud-confirmed-overtime-hover.cjs`](../tests/attendance-delete-cloud-confirmed-overtime-hover.cjs)
- [`attendance-edit-month-source.cjs`](../tests/attendance-edit-month-source.cjs)
- [`attendance-export-month.cjs`](../tests/attendance-export-month.cjs)
- [`attendance-gps-config-locations.cjs`](../tests/attendance-gps-config-locations.cjs)
- [`attendance-import-overtime.cjs`](../tests/attendance-import-overtime.cjs)
- [`attendance-overtime-1012-effective-status.cjs`](../tests/attendance-overtime-1012-effective-status.cjs)
- [`attendance-overtime-render-cpu.cjs`](../tests/attendance-overtime-render-cpu.cjs)
- [`attendance-overtime-rest-hover.cjs`](../tests/attendance-overtime-rest-hover.cjs)
- [`attendance-primary-site-display-both-pages.cjs`](../tests/attendance-primary-site-display-both-pages.cjs)
- [`attendance-quick-unit-hierarchy.cjs`](../tests/attendance-quick-unit-hierarchy.cjs)
- [`attendance-review-fresh-gas.cjs`](../tests/attendance-review-fresh-gas.cjs)
- [`attendance-roster-group.cjs`](../tests/attendance-roster-group.cjs)
- [`attendance-shift-assessment.cjs`](../tests/attendance-shift-assessment.cjs)
- [`attendance-time-integrity.cjs`](../tests/attendance-time-integrity.cjs)
- [`attendance-transient-recovery.cjs`](../tests/attendance-transient-recovery.cjs)
- [`cache-attendance-download.cjs`](../tests/cache-attendance-download.cjs)
- [`deleted-leave-orphan-plan.cjs`](../tests/deleted-leave-orphan-plan.cjs)
- [`dispatch-load-controls.cjs`](../tests/dispatch-load-controls.cjs)
- [`driver-workstation-explainer.cjs`](../tests/driver-workstation-explainer.cjs)
- [`efficiency-sync-light.cjs`](../tests/efficiency-sync-light.cjs)
- [`home-attendance-pages-runtime.cjs`](../tests/home-attendance-pages-runtime.cjs)
- [`home-audit-punch-inline-pencil.cjs`](../tests/home-audit-punch-inline-pencil.cjs)
- [`home-database-download-folder.cjs`](../tests/home-database-download-folder.cjs)
- [`home-drop-import.cjs`](../tests/home-drop-import.cjs)
- [`home-efficiency-sync-freshness.cjs`](../tests/home-efficiency-sync-freshness.cjs)
- [`home-gate-import-preview.cjs`](../tests/home-gate-import-preview.cjs)
- [`home-login-version-fast-audit.cjs`](../tests/home-login-version-fast-audit.cjs)
- [`home-manual-refresh.cjs`](../tests/home-manual-refresh.cjs)
- [`home-overtime-current-source.cjs`](../tests/home-overtime-current-source.cjs)
- [`home-pending-overnight-shift.cjs`](../tests/home-pending-overnight-shift.cjs)
- [`home-pending-review.cjs`](../tests/home-pending-review.cjs)
- [`home-vessel-import-refresh.cjs`](../tests/home-vessel-import-refresh.cjs)
- [`home-vessel-warning-color.cjs`](../tests/home-vessel-warning-color.cjs)
- [`import-export-chinese-labels.cjs`](../tests/import-export-chinese-labels.cjs)
- [`leave-cover-auto-open-overtime.cjs`](../tests/leave-cover-auto-open-overtime.cjs)
- [`leave-cover-short-form.cjs`](../tests/leave-cover-short-form.cjs)
- [`leave-cover-two-independent-slots.cjs`](../tests/leave-cover-two-independent-slots.cjs)
- [`leave-daily-partial-save-queue.cjs`](../tests/leave-daily-partial-save-queue.cjs)
- [`leave-lock-retry.cjs`](../tests/leave-lock-retry.cjs)
- [`leave-readonly-no-cover-save.cjs`](../tests/leave-readonly-no-cover-save.cjs)
- [`leave-saved-cover-overtime-period.cjs`](../tests/leave-saved-cover-overtime-period.cjs)
- [`leave-unified-smart-picker.cjs`](../tests/leave-unified-smart-picker.cjs)
- [`monthly-report-batch.cjs`](../tests/monthly-report-batch.cjs)
- [`monthly-report-checkbox-state.cjs`](../tests/monthly-report-checkbox-state.cjs)
- [`monthly-rest-approved-dashboard.cjs`](../tests/monthly-rest-approved-dashboard.cjs)
- [`monthly-rest-auto-plan-selection.cjs`](../tests/monthly-rest-auto-plan-selection.cjs)
- [`monthly-rest-cover-all-staff.cjs`](../tests/monthly-rest-cover-all-staff.cjs)
- [`monthly-rest-cutoff-references.cjs`](../tests/monthly-rest-cutoff-references.cjs)
- [`monthly-rest-daily-rows.cjs`](../tests/monthly-rest-daily-rows.cjs)
- [`monthly-rest-eight-hour-guard.cjs`](../tests/monthly-rest-eight-hour-guard.cjs)
- [`monthly-rest-forward-weekly.cjs`](../tests/monthly-rest-forward-weekly.cjs)
- [`monthly-rest-fresh-unresolved-issues.cjs`](../tests/monthly-rest-fresh-unresolved-issues.cjs)
- [`monthly-rest-local-first-preplan.cjs`](../tests/monthly-rest-local-first-preplan.cjs)
- [`monthly-rest-manual-checkbox.cjs`](../tests/monthly-rest-manual-checkbox.cjs)
- [`monthly-rest-nov28-election-guard.cjs`](../tests/monthly-rest-nov28-election-guard.cjs)
- [`monthly-rest-pending-review-checkbox.cjs`](../tests/monthly-rest-pending-review-checkbox.cjs)
- [`monthly-rest-quota-progress-display.cjs`](../tests/monthly-rest-quota-progress-display.cjs)
- [`monthly-rest-report-source-reconcile.cjs`](../tests/monthly-rest-report-source-reconcile.cjs)
- [`monthly-rest-special-day-restore-batch.cjs`](../tests/monthly-rest-special-day-restore-batch.cjs)
- [`monthly-rest-submit-feedback.cjs`](../tests/monthly-rest-submit-feedback.cjs)
- [`monthly-rest-vessel-edits.cjs`](../tests/monthly-rest-vessel-edits.cjs)
- [`native-cloud-background-navigation.cjs`](../tests/native-cloud-background-navigation.cjs)
- [`native-cloud-batch-stall.cjs`](../tests/native-cloud-batch-stall.cjs)
- [`overtime-all-shift-periods.cjs`](../tests/overtime-all-shift-periods.cjs)
- [`overtime-approved-leave-date.cjs`](../tests/overtime-approved-leave-date.cjs)
- [`overtime-batch-save-context.cjs`](../tests/overtime-batch-save-context.cjs)
- [`overtime-confirmed-report-auto-close.cjs`](../tests/overtime-confirmed-report-auto-close.cjs)
- [`overtime-date-status-naming.cjs`](../tests/overtime-date-status-naming.cjs)
- [`overtime-delete-after-amendment.cjs`](../tests/overtime-delete-after-amendment.cjs)
- [`overtime-direct-row-fast-progress.cjs`](../tests/overtime-direct-row-fast-progress.cjs)
- [`overtime-edit-action.cjs`](../tests/overtime-edit-action.cjs)
- [`overtime-existing-record-controls.cjs`](../tests/overtime-existing-record-controls.cjs)
- [`overtime-export-remark-default.cjs`](../tests/overtime-export-remark-default.cjs)
- [`overtime-independent-worker-shift-from-leave-cover.cjs`](../tests/overtime-independent-worker-shift-from-leave-cover.cjs)
- [`overtime-leave-handoff-save-guard.cjs`](../tests/overtime-leave-handoff-save-guard.cjs)
- [`overtime-linked-type-form.cjs`](../tests/overtime-linked-type-form.cjs)
- [`overtime-lock-retry-confirmation.cjs`](../tests/overtime-lock-retry-confirmation.cjs)
- [`overtime-main-ledger-includes-saved-plans.cjs`](../tests/overtime-main-ledger-includes-saved-plans.cjs)
- [`overtime-manual-plan-only.cjs`](../tests/overtime-manual-plan-only.cjs)
- [`overtime-mixed-batch-write.cjs`](../tests/overtime-mixed-batch-write.cjs)
- [`overtime-pending-edit.cjs`](../tests/overtime-pending-edit.cjs)
- [`overtime-planned-compact-single-row-no-note.cjs`](../tests/overtime-planned-compact-single-row-no-note.cjs)
- [`overtime-planned-direct-batch-production.cjs`](../tests/overtime-planned-direct-batch-production.cjs)
- [`overtime-planned-edit-within-dialog.cjs`](../tests/overtime-planned-edit-within-dialog.cjs)
- [`overtime-planned-matched-period-save.cjs`](../tests/overtime-planned-matched-period-save.cjs)
- [`overtime-planned-report-stays-signed-in.cjs`](../tests/overtime-planned-report-stays-signed-in.cjs)
- [`overtime-planned-review-action.cjs`](../tests/overtime-planned-review-action.cjs)
- [`overtime-planned-review-original-date.cjs`](../tests/overtime-planned-review-original-date.cjs)
- [`overtime-planned-separate-section.cjs`](../tests/overtime-planned-separate-section.cjs)
- [`overtime-planned-toolbar-toggle.cjs`](../tests/overtime-planned-toolbar-toggle.cjs)
- [`overtime-role-type-defaults.cjs`](../tests/overtime-role-type-defaults.cjs)
- [`overtime-save-preflight-concurrency.cjs`](../tests/overtime-save-preflight-concurrency.cjs)
- [`overtime-shared-preflight-hosts.cjs`](../tests/overtime-shared-preflight-hosts.cjs)
- [`overtime-special-accounting.cjs`](../tests/overtime-special-accounting.cjs)
- [`overtime-status-live.cjs`](../tests/overtime-status-live.cjs)
- [`overtime-visible-ledger-total.cjs`](../tests/overtime-visible-ledger-total.cjs)
- [`overtime-write-priority.cjs`](../tests/overtime-write-priority.cjs)
- [`personnel-statistics.cjs`](../tests/personnel-statistics.cjs)
- [`personnel-trend-and-excel.cjs`](../tests/personnel-trend-and-excel.cjs)
- [`reference-monthly-dashboard.cjs`](../tests/reference-monthly-dashboard.cjs)
- [`rest-attendance.cjs`](../tests/rest-attendance.cjs)
- [`rest-review-refresh.cjs`](../tests/rest-review-refresh.cjs)
- [`route-management-reference-layout.cjs`](../tests/route-management-reference-layout.cjs)
- [`route-original-main-tabs.cjs`](../tests/route-original-main-tabs.cjs)
- [`schedule-cache-first.cjs`](../tests/schedule-cache-first.cjs)
- [`schedule-export-special-days.cjs`](../tests/schedule-export-special-days.cjs)
- [`schedule-manual-start-guard.cjs`](../tests/schedule-manual-start-guard.cjs)
- [`schedule-no-punch-rest.cjs`](../tests/schedule-no-punch-rest.cjs)
- [`schedule-null-meta-manual-refresh.cjs`](../tests/schedule-null-meta-manual-refresh.cjs)
- [`schedule-rest-full-staff-audit.cjs`](../tests/schedule-rest-full-staff-audit.cjs)
- [`schedule-save-receipt-recovery.cjs`](../tests/schedule-save-receipt-recovery.cjs)
- [`scope-conversion-roundtrip.cjs`](../tests/scope-conversion-roundtrip.cjs)
- [`seven-cache-queue.cjs`](../tests/seven-cache-queue.cjs)
- [`special-day-overtime.cjs`](../tests/special-day-overtime.cjs)
- [`terminal-bundle-reason-mobile.cjs`](../tests/terminal-bundle-reason-mobile.cjs)
- [`terminal-data-reconciliation.cjs`](../tests/terminal-data-reconciliation.cjs)
- [`terminal-ops-stats.cjs`](../tests/terminal-ops-stats.cjs)
- [`terminal-rod-overview.cjs`](../tests/terminal-rod-overview.cjs)
- [`vessel-read-busy-chinese.cjs`](../tests/vessel-read-busy-chinese.cjs)
- [`vessel-read-write-lane.cjs`](../tests/vessel-read-write-lane.cjs)
- [`windows-cache-incremental-resume.cjs`](../tests/windows-cache-incremental-resume.cjs)
- [`work-hours-official-report-guard.cjs`](../tests/work-hours-official-report-guard.cjs)
- [`workhours-change-driven-update.cjs`](../tests/workhours-change-driven-update.cjs)
- [`workhours-local-first-speed.cjs`](../tests/workhours-local-first-speed.cjs)
- [`workhours-main-bulk-retry-pending.cjs`](../tests/workhours-main-bulk-retry-pending.cjs)
- [`workhours-no-spurious-refresh.cjs`](../tests/workhours-no-spurious-refresh.cjs)
- [`workhours-overtime-department-summary.cjs`](../tests/workhours-overtime-department-summary.cjs)
- [`workhours-rest-all-roles.cjs`](../tests/workhours-rest-all-roles.cjs)
- [`yard-dashboard-module.cjs`](../tests/yard-dashboard-module.cjs)
- [`yard-drag-drop.cjs`](../tests/yard-drag-drop.cjs)
- [`yard-home-manual-capacity.cjs`](../tests/yard-home-manual-capacity.cjs)
