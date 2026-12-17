# V174 舊本人加班稽核相容修正
正式 V173 曾拒絕任何含 adjustedIndependentFrom 的原申報，即使原ID、有效出勤、現行代班關聯及舊稽核來源全部一致。V174 僅允許尚未經 V173 正式獨立轉換、曾人工核對且來源四欄完全一致的舊報單，重核後保留原ID及稽核來源、清除已重建的代班關聯。維持原本的版本、權限、核准、撤銷、重複及實際打卡驗證；凡重核不一致均拒絕。前端從最新權威快照傳出代碼、類型、打卡 epoch 和版本，並辨識舊稽核修復回執。
回退：正式部署版本 V173、GitHub ab85f18bde09c04fe79af0da4cf68786c6721a28。
測試：Node tests/overtime-formal-actual-punch-edit.cjs（含 07:35–19:48、原ID、同班／轉班、錯誤代碼／時間、撤銷、納入稽核及重送）。
GAS：先將完整 V173 主程式複製並用 scripts/apply-gas-v174-legacy-independent.cjs 修補；追加 backend/v174-legacy-independent-isolated-test.gs，再執行 p79V174RunRegression。僅隔離試算表寫入；正式環境需確認完整部署版本及原報單回執。勿以 GitHub 摘錄 core 覆蓋 GAS 全部原始碼。
