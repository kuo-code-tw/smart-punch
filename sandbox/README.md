# PORT79 B-00 DEV / UAT 隔離驗收

- PROD：main 與正式 GitHub Pages，本次不改、不部署、不使用正式 GAS 或 Google 試算表。
- DEV：dev/b00-isolated-20261206，保留 B-03 候選版本；先驗證隔離與共用功能。
- UAT：uat/b00-isolated-20261206，獨立分支；目前為隔離驗收候選，不代表完整使用者驗收通過。
- 舊 /integration-test/ 與正式網站共用來源、正式 GAS URL 及部分儲存空間，不可當作可寫入的隔離測試環境。

## 第一階段：安全沙箱
Docker 執行期間強制 --network none，只允許 loopback；測試檔案唯讀掛載，不傳入憑證、正式帳號或正式資料。DEV 與 UAT 以不同 loopback IP、port、獨立非持久化瀏覽器 context、記憶體資料集合執行。只接受 QA 合成資料，未知端點拒絕。CSP 及瀏覽器攔截是額外保護，不能取代網路隔離。
安全驗收涵蓋來源檔案一致性、localStorage、sessionStorage、IndexedDB、Cookie、跨環境寫入、外部請求及正式來源寫入阻擋。

## 執行（Docker Desktop / Linux）
在本分支工作目錄：
```sh
docker build -t p79-b00-sandbox sandbox
docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,exec,nosuid,size=512m --shm-size=1g --user pwuser --mount type=bind,source="$PWD",target=/repo,readonly p79-b00-sandbox node sandbox/verify.cjs
```
禁止移除 --network none 或使用正式瀏覽器 profile。GitHub Actions 自動在兩個隔離分支執行，無 Pages 部署步驟。

## 未完成事項
此版只提供合成資料沙箱、候選頁面來源預覽及隔離驗證。尚未完成正式人資、考勤、排班、請假、加班等端點的完整模擬、外部 UI 相依套件離線化或真人操作 UAT 網站。不得以隔離測試通過代替完整系統功能驗收。逐項對照實際端點合約後才增加模擬，未支援操作保持拒絕，不得連正式 GAS。全套回歸及資料安全驗收通過後才可部署；GAS 仍不修改。

## 第二階段：合成資料工作台
`/__sandbox/workspace` 提供七個合成資料功能視圖；可新增測試人員、打卡、排班、請假及預排加班，並以同一份記憶體資料查看工時、效率及歷史紀錄。實際 V6 配對、工日歸屬、班別推定由候選正式引擎運算。其他操作為模擬規則，不能替代正式頁面的端點契約或登入、權限、薪資驗收。僅在離線容器內操作，不對外發布。完整正式頁面及瀏覽器依賴離線化仍待完成。

## 正式頁面首項驗收（人資）
`verify-hr.cjs` 在相同離線容器內載入候選版原始人資頁面，僅於瀏覽器 fetch 邊界提供 getSessionMeta、hrGetEmployees、hrGetOrgOptions 的合成回應。所有非 GET 及未知端點明確拒絕；使用一次性合成帳號，測試管理、查看、無權限三種頁面行為及隱藏職稱保留原員工。其餘正式頁面端點逐項建立，不得把這項驗收當成全部七大系統正式功能驗收。

## 跨頁正式函式驗收
`tests/cross-system-accounting-month.cjs` 從實際考勤、工時、排班 HTML 擷取正式函式，使用真實 V6 引擎及同一組合成跨月資料，驗證工日月份、重疊、員工識別、範圍、畫面班別及匯出一致性。修正工時月份判斷優先採正式 accountingMonthKey 及重疊／配對異常狀態。此為正式函式整合測試，尚非三頁完整真人 UI 驗收。

## B-00-05 正式考勤核對引擎回歸
`tests/b00-schedule-sync.cjs` 使用真實 V6、排班核對及自動班別規劃引擎，透過合成資料讀取邊界測試兩公司人員、重疊待核、正常出勤、修正打卡後刷新、統計及原始班表與秒數保護。此項為正式引擎回歸，尚非正式候選排班頁面完整瀏覽器驗收。

## B-00-05 候選排班頁面瀏覽器驗收（新增測試，須以 CI 結果確認）
`verify-schedule.cjs` 載入原始候選排班 HTML，使用唯讀合成登入與班表／考勤端點，實際操作職稱篩選、日期格顯示及跨分頁 storage 通知，驗證更新班別、待核統計及原始班表保護。通知由合成分頁發出，不等於已驗收考勤補卡儲存 UI；其餘未知端點及寫入仍拒絕，外部套件仍離線阻擋。完整考勤及排班 UI 驗收仍待補齊。

## B-00-05 實際考勤補卡 UI → 排班更新（待 CI）
保留既有唯讀排班測試，另以獨立瀏覽器 context 開啟原始考勤頁面及排班頁面。僅允許指定合成員工的一筆 addRecord 在測試 fetch 邊界回傳成功，並確認原始考勤核心自行發出成功通知、排班自動讀回實際班別與統計，不寫班表、不連正式 GAS。不得將此單筆合成契約測試視為正式 GAS 或全員所有操作驗收。

## B-00-05 補卡成功及失敗重試（待 CI）
保留原成功、唯讀及隔離測試，追加獨立 context 的合成暫時寫入失敗、待傳保留、原日期格及統計不變、實際重試控制、同一 ID、單筆儲存、接收分頁通知及待傳清除斷言。新增寫入邊界及待傳診斷，不輸出憑證或正式資料。此為合成端點契約，不代表正式 GAS 防重複完整驗收。

## B-00-05 離線容器連線狀態及獨立核對客戶端（待 CI）
補卡合成端點可用時，僅在測試考勤分頁模擬 navigator.onLine；保留原生值供診斷。Docker network none、瀏覽器外部攔截、寫入白名單均不變。新增兩個獨立正式核對引擎客戶端，在無跨分頁通知的情況下驗證超過60秒後重新讀取，非跨裝置完整瀏覽器驗收。
