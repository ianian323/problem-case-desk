# v0.1.2 目前狀態

後台在 2026-11-24 已改為全隊共用：所有登入同事可讀取與更新案件，ownerUserId 代表負責人，只有負責人或管理員可刪除，歷程帶操作人，並透過 Realtime 重新整理。桌面 v0.1.2 已依此更新。真實後端暫存分支 9 項跨端測試、目前四個已核准發布的正式後台修正，見 [SYNC-FIX.md](SYNC-FIX.md)。沒有寫入正式案件；正式後台修正已於 2026-11-25 02:37（台灣時間）發布。

下方保留 v0.1.0 當時的只讀調查與提案作為歷史紀錄。其 ownerUserId 私有案件假設與「完全未更動網站程式」描述已不代表目前狀態；不可直接依此套用授權變更或舊 SQL 草案。獨立 deadlineAt 與跨裝置通知原子領取仍未實作。

---

# Floot 後台檢查與相容補強方案

檢查日期：2026-11-24（Asia/Taipei）。全程只讀；未變更正式資料庫、帳號、網站程式或發布版本。

## 已確認的證據

- 網址 `https://problem-case-desk.floot.app` 回傳 HTTP 200。
- Floot 專案「問題件助理」ID：`7c78dbcf-f4ba-41c4-9ad7-9cc3165663aa`。
- 線上 release：`17954852490435a542342-eba4-46a3-86be-16112dde15cd`。
- Floot compare_published_source 確認現有 244 個程式檔與線上來源一致，digest `8c8c1fd52b5c0de5849473a998bc36ec4f2f3e70dedafab4ea155812c5b35625`。
- 未登入呼叫 `GET /_api/cases/list` 實際回傳 401，SuperJSON body `{"json":{"error":"請先登入"}}`，沒有案件資料洩漏。
- GitHub 原有 `ianian323/problem-case-desk` 為早期 localStorage／Mock 網頁原型，不是 Floot 目前部署的完整後端，不能以該原型 `/api/problem-cases` 契約冒充已部署路由。

讀過的主要檔案：`helpers/db.tsx`、`schema.tsx`、`caseModel.tsx`、`caseStore.tsx`、`caseInputSchema.tsx`、`getServerUserSession.tsx`、`getSetServerSession.tsx`、登入／session schema 與 handler、cases 的 list/create/update/action handler 與 schema、網站 useProblemCases 與 cases 頁面。

## 實際契約與桌面映射

| 桌面資料／動作 | Floot 已部署欄位／路由 | 處理方式 |
|---|---|---|
| 身分驗證 | POST `/_api/auth/login_with_password` | SuperJSON `{json:{email,password}}`，Rust 取得 HttpOnly cookie，不交給 UI |
| 讀取身分 | GET `/_api/auth/session` | 取回 user.email，資料授權仍由後端負責 |
| 登出 | POST `/_api/auth/logout` | 呼叫正式登出，再刪 Credential Manager 憑證 |
| 案件列表 | GET `/_api/cases/list` | `{json:{cases,serverTime}}`，SQL 限定 ownerUserId |
| 案件 ID／識別 | id:number / caseCode:string | 修改用 id，顯示優先工單或付款編號 |
| 期限 | **不存在 deadlineAt** | 正式模式保持 null；不使用 reminderAt 代替 |
| 希望回覆時間 | desiredReplyText:string | 保留原文，不自動猜絕對時間 |
| 提醒 | reminderAt / reminderEnabled | 只更新提醒欄位，ISO 帶時區 |
| 緊急程度 | priority: high / medium / low / null | 畫面倒數依使用者複選；優先期限、其次已啟用提醒，無時間不造假 |
| 狀態 | pending/in_progress/waiting_warehouse/waiting_manager/waiting_other/completed | 一對一映射繁體中文 |
| 公版資料 | templateType、ticketNumber、paymentNumber、fb、cart、channel、caseType、amount、situation、rawLineMessage、notes、nextStep | 使用實際 create schema，購物金沒有工單仍可建立 |
| 新增 | POST `/_api/cases/create` | 欄位完整、allowDuplicate=false，成功取得 case 後更新；失敗不顯示成功 |
| 更新／延後／完成 | POST `/_api/cases/update` | id + expectedVersion + changes + note；使用原本歷程規則 |
| 同時修改衝突 | 409 VERSION_CONFLICT | 顯示錯誤，不覆蓋；重新同步後由使用者重做修改 |
| 網站案件連結 | `/cases?id=<數字ID>` | 依網站實際 useSearchParams 結構開啟 |

所有請求只允許既定 HTTPS origin。Rust reqwest TLS 憑證驗證保持啟用、不跟隨重新導向。前端 CSP 不提供網路直連權限。沒有嵌入管理者密碼、固定 token 或萬用 HTTP URL 指令。

## 尚未完成正式驗收的邊界

沒有使用正式帳號執行登入、讀取／新增實際案件、網站修改後同步、權限交叉測試。必須由帳號持有人在實際 Windows 上，用測試案件驗收；不能把 Mock 測試結果算作正式 API 成功。通知去重目前限同一本機／使用者，網站與桌面之間不具原子領取機制。

## 建議的最小後端變更（待審核，未套用）

1. 新增 nullable `problem_cases.deadline_at`（timestamptz），舊案件預設 NULL。不要從提醒時間或不明確文字反填。
2. 讓 Floot 重新產生 schema；DTO、rowToCase、caseToColumns、create input、update changes、caseRules.applyUpdate、網站期限欄位同步加入 deadlineAt。create schema 採 optional/default null，保持現有網站用戶端相容。
3. 新增／修改 API 保持 ownerUserId 限制與 version CAS；延後只允許 reminderAt/reminderEnabled。完成必須禁用提醒；網站編輯期限也要增加 version。
4. 以伺服器已驗證身分處理 X-Client=desktop 的來源標記，原本的歷程仍由同一套 caseRules 產生；不可僅信任該標頭就授權。
5. 新增通知事件領取表，以 `(owner_user_id,case_id,event_key)` 唯一鍵保護同一提醒。事件 key 包含絕對 reminderAt 或 deadlineAt + milestone。POST claim 要先查本人案件、未完成、事件時間與當前欄位一致，再 INSERT ON CONFLICT DO NOTHING，回傳 claimed/stale。網站與桌面都必須使用相同端點，否則無法跨端去重。
6. 目前桌面使用 cookie 登入可沿用；下一階段可改為系統瀏覽器 + OAuth/PKCE 或一次性裝置授權，避免桌面收取密碼，並提供裝置清單與個別撤銷。不要用 query string 傳 session。
7. 若案件量增加，擴充列表支援 status=open、分頁／updatedSince 與 serverTime，避免每 45 秒傳完整歷程；不要移除完成／刪除 tombstone 訊息導致桌面繼續提醒。

SQL 草案在 `proposed-migration.sql`。這不是可直接套用全部功能的完整後端補丁；需先在 Floot 分支實作上述 DTO／規則／UI 與測試，再決定是否合併並發布。

## 後端驗收案例

- 舊網站不送 deadlineAt 仍可新增／修改，既有案件資料與歷程不變。
- 桌面建立 deadline=17:00、reminder=15:30，網站讀到同一 ID 與兩個獨立時間。
- 延後30分只改 reminder；網站完成後桌面同步即停止通知。
- A 使用者不能透過修改 id 或 ownerId 讀寫 B 案件。
- 網站與桌面同時修改同一 version，只有一方成功，另一方409。
- claim 的兩個並行請求只有一方 claimed=true；過時期限／已完成案件 stale=true。
- 新建在30分、10分里程碑之後的急件，不連發過去事件；睡眠恢復後只領取最新事件。
- 401不顯示舊帳號快取；離線不顯示寫入成功；伺服器寫入成功但後續刷新失敗時，提示資料可能落後，避免誘導重複新增。
