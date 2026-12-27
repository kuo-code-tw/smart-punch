# 免綁手機首次電話驗證持久化（2026-12-27）
正式打卡頁 `attendance/index.html` 的免綁分支原先僅使用 localStorage 的 per-employee v2 proof；雲端仍有正確裝置 ID 時也不進入一般綁定的 cookie/IndexedDB 裝置恢復路徑。合成測試重現：相同雲端裝置 ID，電話確認後刪除 localStorage proof，下一次又跳電話驗證。這不是電話欄位錯誤。不以特定員工為例外，不修改人資或打卡內容。

新增 `assets/port79-punch-phone-proof.js`：首次成功電話核對（既有目前員工的最新 GAS 主檔驗證）後，以本機來源的 salted SHA-256 驗證摘要保存 localStorage 與獨立 IndexedDB 雙份備援。新資料不保存電話明碼、token 或打卡資料。摘要包含員工、服務來源、正規化電話、雲端裝置 ID、免綁設定；每次打卡先執行原先授權主檔讀取，再恢復匹配的 proof。復原後修補遺失的副本，兩者不一致時使用可驗證的最新 generation，僅相同 generation 的衝突拒絕。觀測到電話、綁定或免綁設定變更時使 proof 失效，首次確認仍必須輸入本人電話。已存在有效 V2 proof 的可相容遷移，無 proof 不自行認定為驗證成功。不繞過現有 GPS、打卡序列、雲端回執、員工身分及原本的裝置防護。

測試：`node tests/punch-exempt-phone-proof-v3.cjs`，使用合成員工，直接執行正式頁的 phone submit 與 punch verification 函式，模擬上班驗證後清除 localStorage、重開頁面下班簽退，未再次開電話視窗。另測試來源／人員隔離、HR 變更、解除、免綁撤銷、舊副本、單一儲存失敗、兩者皆無法保存、首次驗證。兩種儲存皆被刪除、不同瀏覽器資料容器、或人資有實質變更需要重新驗證；無法保證完全禁止網站儲存的瀏覽器跨頁保留，提供現有提示。無 GAS 修改，無正式員工資料讀寫測試。
