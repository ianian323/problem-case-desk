# v0.1.2 同步排錯

日期：2026-11-24（Asia/Taipei）。正式帳號模式的同步問題；未使用使用者密碼或改動正式案件。

## 已確認的舊版缺口

- v0.1.1 沒有桌面案件刪除指令或刪除 API 連接；後台已有 `POST /_api/cases/delete`。
- 後台現已是全隊共用、具有負責人與 Realtime 的版本；桌面仍顯示「個人案件」，沒有即時訂閱，平時每 45 秒拉取。
- 401 後沒有直接重新登入表單，舊資料仍可能留在畫面；404／409 拒絕更新後沒有立即刷新。
- 更新成功後再拉取失敗、或成功回應沒有案件內容時，舊版沒有清楚區分已確認寫入與未確認結果。

這些是程式碼及測試確認的缺口；使用者已確認原電腦為 v0.1.1，但尚未取得該電腦的錯誤訊息與紀錄，不能斷言每一次回報都由同一原因造成。

## 修正內容

- 桌面更新與刪除等待後台確認；404／409 立即刷新，拒絕寫入不重送或強制覆蓋。
- 正式列表採完整權威替換；後台回傳空清單時也移除所有本機案件，停止其通知。
- Rust 訂閱後台既有 `q:problem-cases`；變更合併至背景兩秒檢查，重連後完整同步。即時連線失敗時顯示狀態並以 30 秒間隔同步，網路失敗則退避至最長 10 分鐘。即時連線正常時每 15 分鐘安全重整，展開與手動刷新也重新載入。
- WSS 透過 reqwest 升級 HTTP 連線，沿用 Proxy 與系統憑證信任；嚴格驗證 WebSocket 握手。工作階段 Cookie 留在 Rust／Windows Credential Manager，WSS 只傳伺服器授予的短期唯讀 token。
- 401 清除正式案件與身分並停止提醒，顯示重新登入入口；重新登入不會把正式案件複製到示範資料。
- 桌面顯示團隊案件與負責人，僅提醒分派給目前使用者的案件；刪除需二次確認，按鈕只對負責人或管理員顯示，伺服器仍負責最終授權。

## 真正後端與原生連接器測試

使用 Floot schema-only scratch 分支 `052d25f6-4f34-4dab-8d29-86f4f26a970f`，沒有複製正式資料。使用一次性虛構帳號／案件；不是在假 HTTP fixture 上宣稱正式同步成功。

同一份 Rust Engine 與原生 Realtime 程式碼在 Linux 測試程序實際連線到該分支的 PostgreSQL API 及 `realtime.floot.com`，通過 9 個情境：登入、桌面狀態寫入後台、原生 WSS、網頁狀態推送桌面、過期版本刪除回傳 409、網頁刪除移除桌面、桌面刪除回寫後台、登入失效清除、重新登入。成功測試結束後刪除本次案件並登出。全部為虛構資料；暫存分支會自動到期。

額外通過 26 項 Rust 測試（另有一個明確 opt-in 的 scratch 測試）、18 項 Vitest、TypeScript／Vite build、8 項既有瀏覽器預覽檢查，另有 7 項刪除／團隊介面檢查（取消、確認後持久化、沒有提醒的同事案件可見、非負責人不可刪、負責人可刪、失效登入表單、沒有 pageerror）。Rust HTTP fixture 另驗證 403 保留案件、異常回應不假報成功、刷新失敗保留已確認寫入、帳號範圍、負責人通知隔離、磁碟失敗回復。

重新執行 scratch 整合測試需在空資料庫的暫存 Floot 分支，以 QA-only `flootPreviewPublic` 開放受案件登入驗證保護的端點；設定 `PCD_QA_ORIGIN` 與一次性 `PCD_QA_PASSWORD` 後執行 `cargo test scratch_backend_sync_smoke -- --ignored --nocapture`。測試程式拒絕正式網域；原生正式編譯不包含任意後台位址覆寫功能。QA-only 公開預覽標記沒有加到主專案。

## 已核准並發布的正式後台變更

主 Floot 專案的以下四個檔案修正已通過型別檢查及暫存後台跨端測試，經使用者核准，於 **2026-11-25 02:37（台灣時間）正式發布**：

1. `helpers/caseStore.tsx`：回應 `Cache-Control: private, no-store`；刪除以版本條件執行，保留負責人／管理員授權。
2. `endpoints/cases/delete_POST.schema.ts`：可選的 `expectedVersion`，相容舊網頁呼叫。
3. `endpoints/cases/delete_POST.ts`：將版本交給存取層檢查。
4. `helpers/useProblemCases.tsx`：網頁重新取得焦點時重整清單；保留既有 Realtime，沒有新增持續輪詢。

發布版本：`17955454501181223ea7f-5d3f-4ea3-8b08-4b40442a60c1`。來源 digest：`3b98f05d55d2a59f2ffba4a83171b23b4b78f5b4e2763cb9d02a2c77eee66649`。發布前確認只有上述四個檔案，發布後 compare_published_source 確認線上來源完全一致。正式首頁回傳 200；未登入案件 API 回傳預期的 401、`Cache-Control: private, no-store`，並帶有新的版本標頭。沒有資料庫 schema migration 或既有案件刪除。

Windows Server 2025 安裝版的 26 項操作、v0.1.1 → v0.1.2 的 3 項資料保留、安裝／捷徑啟動／解除安裝／autostart 清理通過。原生自動操作使用本機示範資料，結果見 [TEST-RESULTS.md](TEST-RESULTS.md)。Windows 10/11 使用者裝置與公司網路仍需現場確認。
