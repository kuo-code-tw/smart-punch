# V177 人工考勤狀態

基底 V176（c74a02e92319b95a90e5c19272b5f21c6c9d6daa）；GAS 回退選擇 176 版，原 deployment ID 不變。GitHub 回退以 revert 本提交，不刪除稽核。不改原始打卡、正式加班或班別。

- 姓名點選設定：AUTO、NORMAL、LATE、EARLY、BOTH、ABSENT、PENDING。保留原自動分鐘。以工號與班次歸屬日期為鍵；需要理由。
- GAS routes: GET getAttendanceManualStatusV1; POST saveAttendanceManualStatusV1. 加入現行 doGet/doPost；月別獨立 append-only 考勤狀態異動_YYYY-MM，管理權限、資料範圍及 revision lock。
- Excel 原始資料保留；人工狀態另列，異常姓名與狀態紅色字型。
- 測試：node tests/attendance-manual-status-v177.cjs; V176 既有考勤回歸。正式部署不以真實員工資料試寫。
