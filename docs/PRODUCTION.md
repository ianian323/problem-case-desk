# 正式版建議與尚未實作清單

## 1. 使用者登入與資料儲存建議

### 登入
- 沿用公司既有「客服助理機器人」後台的帳號體系，新增獨立角色 `problem_case_agent`；不要讓桌面 APP 共用管理員帳號
- 網站：Session Cookie（HttpOnly、Secure、SameSite=Lax）
- 桌面 APP：OAuth 2.0 Device Code 或「網站登入後發給裝置的 Refresh Token」；Access Token 短效（15–60 分鐘），Refresh Token 存 Windows Credential Manager（DPAPI），**不可寫在設定檔或程式碼裡**
- 每台裝置一個 `deviceId`，後台可撤銷單一裝置
- API 一律 HTTPS；未帶有效 token 回 401；**正式桌面程式不可呼叫未受保護的 API 讀取顧客資料**

### 個人案件存取限制
- 每筆案件有 `ownerId`；所有查詢都在伺服器端加上 `WHERE owner_id = 登入者`（不可只靠前端過濾）
- 查不到或不屬於自己的案件一律回 404（不透露是否存在）
- 第一版是「個人使用模式」，不做派工；未來若要交接案件，另外設計 `assignee` 與稽核紀錄

### 資料儲存
- 建議 PostgreSQL（或現有專案使用的資料庫，例如 Vercel 上的 Postgres / Supabase）
- 資料表：`problem_cases`（主表，含 `version`、`owner_id`、`deleted_at`）、`problem_case_history`（只新增不修改）、`reminder_deliveries`（`notification_key` UNIQUE、`device_id`、`delivered_at`，作為跨裝置去重依據）
- 修改一律 `UPDATE … WHERE case_id = ? AND version = ?`，影響 0 筆即回 409
- `rawLineMessage` 含顧客個資：靜態加密、設定保存期限（例如完成後 180 天自動遮罩），記錄存取日誌
- 與現有系統隔離：使用獨立路由（例如 `/problem-cases`、`/api/problem-cases`），**不修改**現有管理後台、LINE Webhook、主管專區
- Ragic、KDocs 永遠唯讀；本模組**不寫回 Ragic**、不呼叫任何金流或購物金入帳 API

### 通知去重
- 伺服器以 `notification_key` UNIQUE 寫入 `reminder_deliveries`，第一個寫入成功的裝置才顯示通知
- 延後／重設提醒產生新的 key；完成案件時清掉提醒，舊 key 自動失效（`stale`）

## 2. 本次 DEMO 已完成

網頁 UI／UX、兩種 LINE 公版辨識、案件新增與編輯、收件匣篩選排序搜尋、提醒時間設定（快捷＋自訂）、延後／重設／完成停止提醒、處理歷程與提醒歷程、重複案件檢查、複製案件摘要、深淺色主題、示範資料與重設、資料模型、API 契約與本機模擬 API、通知去重邏輯。

## 3. 尚未實作（交由 Windows 桌面 APP 工程師）

| # | 功能 | 說明 |
|---|---|---|
| 1 | Windows 桌面應用程式本體 | 建議 .NET 8 WPF/WinUI 3，或 Tauri / Electron |
| 2 | 背景提醒 | 網頁關閉、瀏覽器關閉後仍能提醒；DEMO 網頁**做不到** |
| 3 | Windows 通知中心 | Toast 通知，含「延後 30 分」「完成」「開啟」按鈕 |
| 4 | 系統匣常駐 | 圖示顯示逾期數量、右鍵選單 |
| 5 | 開機自動啟動 | 使用者可關閉 |
| 6 | 快速貼上 LINE 訊息 | 全域快捷鍵 → 讀剪貼簿 → 呼叫 `POST /parse` → 確認視窗 → `POST /problem-cases` |
| 7 | 連接網站 API | 依 `docs/API.md` |
| 8 | 網站與桌面同步 | `updatedSince` 增量同步，未來可加 WebSocket / SSE 推播 |
| 9 | 提醒去重 | 送通知前先 `POST /reminders/ack`，`duplicate:false` 才顯示 |
| 10 | 斷線重連 | 離線時保留本機快取與待送操作，重連後重送；遇 409 重新讀取 |
| 11 | 休眠喚醒補提醒 | 電腦喚醒後立即補查 `reminders/due` |
| 12 | 正式登入與 token 安全保存 | 見上方第 1 節 |

網站端正式化另需：真正的後端 API 與資料庫、登入、把 `LocalStorageRepository` 換成呼叫 API 的 Repository（`js/core/repository.js` 已預留介面）。
