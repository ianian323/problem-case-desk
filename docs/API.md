# 問題件助理｜資料模型與 API 契約（v2026-11-24）

> 給 Windows 桌面提醒 APP 串接用。網站與桌面 APP 必須讀寫**同一份資料**、遵守**同一套規則**。
> 參考實作：`js/core/api.js`（路由）、`js/core/case-service.js`（規則）、`server/mock-api-server.js`（本機模擬伺服器）。

## 0. 目前狀態（請先讀）

| 項目 | DEMO（本次交付） | 正式版（尚未實作） |
|---|---|---|
| 網頁資料 | 瀏覽器 localStorage（**DEMO 儲存模式**） | 後端資料庫 |
| API | `node server/mock-api-server.js` 本機模擬，資料存 `server/data/mock-db.json`，**與網頁 DEMO 不是同一份資料** | 部署在後端，網站與桌面 APP 共用 |
| 驗證 | 固定 DEMO Token，只監聽 127.0.0.1 | 真正登入 + 個人存取限制（見 PRODUCTION.md） |

模擬 API 只用於開發測試，**不可部署到公開網路、不可放真實顧客資料**。

---

## 1. 共通規則

- Base path：`/api/problem-cases`
- 格式：`application/json; charset=utf-8`
- 時間：一律 ISO 8601 含台灣時區，例如 `2026-11-24T14:00:00+08:00`（Asia/Taipei，無日光節約）
- 驗證：`Authorization: Bearer <token>`；DEMO token 為 `demo-token-not-for-production`
- 用戶端識別：`X-Client: desktop`（寫入歷程的 `source`，讓網站看得出是桌面 APP 做的操作）
- 存取限制：只能讀寫 `ownerId` = 登入者的案件；查不到或不是自己的一律回 404
- 樂觀鎖：所有修改都可帶 `expectedVersion`，與目前 `version` 不同時回 `409 VERSION_CONFLICT`，桌面 APP 應重新讀取後再讓使用者決定
- 成功回應：`{ "data": ..., "meta": { "apiVersion", "serverTime", ... } }`
- 錯誤回應：`{ "error": { "code", "message", "field?", "current?", "candidates?" }, "meta": {...} }`

| HTTP | code | 說明 |
|---|---|---|
| 401 | `UNAUTHORIZED` | 未帶 / 錯誤 token |
| 404 | `NOT_FOUND` | 案件不存在或不屬於自己 |
| 409 | `VERSION_CONFLICT` | `expectedVersion` 過期，`error.current` 附最新資料 |
| 409 | `DUPLICATE_SUSPECTED` | 建立時疑似重複，`error.candidates` 列出候選 |
| 409 | `INVALID_STATE` | 例如對已完成案件延後提醒、重新開啟未完成案件 |
| 422 | `VALIDATION` | 欄位錯誤，`error.field` 指出欄位 |

---

## 2. 案件資料模型 `ProblemCase`（schemaVersion 1）

| 欄位 | 型別 | 說明 |
|---|---|---|
| `caseId` | string | 問題件助理自己的 ID，格式 `PCD-YYMMDD-NNN`。**不是 R! 工單號碼** |
| `templateType` | `"problem"` \| `"shopping_credit"` \| null | 問題公版／購物金急件 |
| `ticketNumber` | string | R! 工單號碼（購物金急件通常為空字串） |
| `paymentNumber` | string | 付款編號（問題公版）／付款單號（購物金急件） |
| `fb` | string | FB 名稱 |
| `cart` | string | 購物車／直播場次 |
| `channel` | `"LINE"` \| `"FB"` \| `""` | 聯絡平台 |
| `caseType` | `shipping_status` 貨況 / `resend` 補寄 / `exchange` 換貨 / `return` 退貨 / `refund` 退款 / `other` 其他 / `shopping_credit` 購物金 / `""` | |
| `priority` | `high` / `medium` / `low` / `""`（未填） | 緊急程度 |
| `amount` | number \| null | 應入購物金（只是紀錄，**不代表已入帳**） |
| `desiredReplyText` | string | LINE 上「希望回覆／完成時間」原文，不自動轉換 |
| `situation` | string | 狀況（可多行） |
| `status` | `pending` 待處理 / `in_progress` 處理中 / `waiting_warehouse` 等待倉庫 / `waiting_manager` 等待主管 / `waiting_other` 等待其他單位 / `completed` 已完成 | |
| `reminderAt` | ISO string \| null | 提醒時間 |
| `reminderEnabled` | boolean | 已完成案件永遠為 false |
| `createdAt` / `updatedAt` / `completedAt` | ISO string \| null | |
| `rawLineMessage` | string | 原始貼上的 LINE 文字，**永不修改** |
| `notes` | string | 我的處理備註 |
| `nextStep` | string | 下一步待辦 |
| `history` | `HistoryEntry[]` | 處理歷程（只增不刪） |
| `ownerId` | string | 使用者身分（正式版由登入身分帶入） |
| `version` | integer | 資料版本號，每次修改 +1（送出通知不算修改） |
| `lastNotifiedAt` | ISO string \| null | 已提醒時間 |
| `lastNotifiedKey` | string \| null | 最後一次送出的通知去重識別 |
| `nextReminderAt` | ISO string \| null | = 啟用中的 `reminderAt`，方便查詢 |
| `schemaVersion` | integer | 資料模型版本 |

API 回應另外附加（唯讀、計算值）：`notificationKey`、`reminderState`（`none`/`upcoming`/`today`/`overdue`/`completed`）、`displayId`（有工單顯示工單，否則顯示 caseId）。

### `HistoryEntry`

```json
{
  "id": "h_mf3k2x9a1b2c",
  "at": "2026-11-24T10:30:00+08:00",
  "action": "status_changed",
  "actionLabel": "修改狀態",
  "fromStatus": "in_progress",
  "toStatus": "waiting_warehouse",
  "note": "詢問倉庫 L 號庫存",
  "changes": null,
  "reminderAt": null,
  "by": "me",
  "source": "web"
}
```

`action`：`created`、`status_changed`、`note_added`、`field_updated`（`changes: [{field, from, to}]`）、`notes_updated`、`reminder_set`、`reminder_snoozed`、`reminder_cleared`、`reminder_fired`、`completed`、`reopened`、`message_appended`（同一案件再次貼入的 LINE 原文）。
`source`：`web` / `desktop` / `api`。

### 通知去重 `notificationKey`

`notificationKey = caseId + "@" + reminderAt`。同一個 key **只通知一次**；延後或重設提醒會產生新的 key。
網站與桌面 APP 送出通知後都必須呼叫 `POST /reminders/ack`，另一端看到 `lastNotifiedKey === notificationKey` 就不再重複通知。

---

## 3. 端點

### 3.1 `GET /api/problem-cases` — 讀取個人案件

Query：`status`（`open` 預設＝未完成；`all`；或以逗號分隔的狀態碼）、`q`（關鍵字）、`updatedSince`（ISO，增量同步用）、`limit`（預設 200，上限 500）

```http
GET /api/problem-cases?status=open&updatedSince=2026-11-24T08:00:00%2B08:00
Authorization: Bearer demo-token-not-for-production
```

```json
{
  "data": [
    {
      "schemaVersion": 1,
      "caseId": "PCD-261123-902",
      "templateType": "problem",
      "ticketNumber": "R-261123-0094",
      "paymentNumber": "P2611210338",
      "fb": "陳志明",
      "cart": "11/21 午場 #C03",
      "channel": "FB",
      "caseType": "exchange",
      "priority": "medium",
      "amount": null,
      "desiredReplyText": "11/24 中午前",
      "situation": "洋裝尺寸 M 太小，顧客想換 L，商品吊牌未拆。",
      "status": "waiting_warehouse",
      "reminderAt": "2026-11-24T07:25:00+08:00",
      "reminderEnabled": true,
      "createdAt": "2026-11-23T06:05:00+08:00",
      "updatedAt": "2026-11-24T07:25:00+08:00",
      "completedAt": null,
      "rawLineMessage": "【問題件協助】\n工單號碼：R-261123-0094\n…",
      "notes": "倉庫窗口：阿凱（虛構）",
      "nextStep": "倉庫回覆庫存後，通知前鋒客服寄回方式",
      "history": [ { "action": "created", "at": "2026-11-23T06:05:00+08:00", "...": "..." } ],
      "ownerId": "demo-user",
      "version": 5,
      "lastNotifiedAt": "2026-11-24T07:25:00+08:00",
      "lastNotifiedKey": "PCD-261123-902@2026-11-24T07:25:00+08:00",
      "nextReminderAt": "2026-11-24T07:25:00+08:00",
      "notificationKey": "PCD-261123-902@2026-11-24T07:25:00+08:00",
      "reminderState": "overdue",
      "displayId": "R-261123-0094"
    }
  ],
  "meta": { "apiVersion": "2026-11-24", "serverTime": "2026-11-24T08:05:00+08:00", "count": 1, "total": 1 }
}
```

### 3.2 `GET /api/problem-cases/reminders/due` — 取得到期提醒

Query：`withinMinutes`（預設 0；例如 5 代表也回傳 5 分鐘內將到期的，方便桌面 APP 預排）、`includeNotified`（預設 false：已 ack 過且已到期的不再回傳）

```json
{
  "data": [
    {
      "caseId": "PCD-261124-906",
      "displayId": "PCD-261124-906",
      "notificationKey": "PCD-261124-906@2026-11-24T08:30:00+08:00",
      "reminderAt": "2026-11-24T08:30:00+08:00",
      "overdueMinutes": 0,
      "alreadyNotified": false,
      "title": "【急】購物金｜PCD-261124-906",
      "body": "張家豪 Hao Chang · 1123 午場 #C15 · 待處理\n下一步：向主管申請購物金入帳（DEMO 不會實際入帳）",
      "priority": "high",
      "status": "pending",
      "version": 2
    }
  ],
  "meta": { "apiVersion": "2026-11-24", "serverTime": "2026-11-24T08:30:05+08:00", "count": 1 }
}
```

### 3.3 `POST /api/problem-cases/reminders/ack` — 回報已送出通知（去重）

```json
// request
{ "caseId": "PCD-261124-906", "notificationKey": "PCD-261124-906@2026-11-24T08:30:00+08:00", "deviceId": "desk-01", "deliveredAt": "2026-11-24T08:30:06+08:00" }
// response
{ "data": { "caseId": "PCD-261124-906", "notificationKey": "PCD-…@…", "duplicate": false, "stale": false }, "meta": { … } }
```

`duplicate: true`：已經有其他裝置通知過（不要再跳通知）。`stale: true`：提醒時間已被改掉，丟棄這則通知。

### 3.4 `GET /api/problem-cases/{caseId}` — 單筆案件

回傳 `{ "data": ProblemCase }`。

### 3.5 `PATCH /api/problem-cases/{caseId}` — 更新案件（狀態、提醒、備註、欄位）

```json
// request
{
  "expectedVersion": 5,
  "changes": { "status": "in_progress", "reminderAt": "2026-11-24T15:00:00+08:00", "nextStep": "等倉庫回覆" },
  "note": "倉庫已回覆有貨，安排換貨"
}
```

- `changes` 可含：任何公版欄位、`status`、`reminderAt`（null = 取消）、`reminderEnabled`、`notes`、`nextStep`
- `status: "completed"` 會自動停止提醒；從 completed 改回其他狀態視為重新開啟
- `note` 會成為狀態變更歷程的備註；沒有狀態變更時記為一筆「處理紀錄」
- `rawLineMessage`、`history`、`caseId`、`version` 不可修改（會被忽略）

回傳更新後的 `{ "data": ProblemCase }`；版本衝突回 409。

### 3.6 動作端點

| 端點 | Body | 說明 |
|---|---|---|
| `POST /{id}/snooze` | `{ "minutes": 30, "expectedVersion": 5 }` 或 `{ "until": "2026-11-24T17:30:00+08:00" }` | 延後提醒（已完成案件回 409） |
| `POST /{id}/complete` | `{ "note": "已補寄", "expectedVersion": 5 }` | 標記完成並停止提醒 |
| `POST /{id}/reopen` | `{ "status": "in_progress", "reminderAt": "…", "note": "顧客再次反映" }` | 重新開啟，可同時重設提醒 |
| `POST /{id}/history` | `{ "note": "已致電物流" }` | 新增處理紀錄 |

### 3.7 `POST /api/problem-cases` — 建立案件

兩種方式：

```json
// A. 直接送 LINE 原文由伺服器解析（桌面 APP「快速貼上」用）
{ "rawLineMessage": "購物金急件\n付款單號：…", "parse": true, "reminderAt": "2026-11-24T09:00:00+08:00", "status": "pending", "allowDuplicate": false }

// B. 送已確認的結構化欄位（網站確認畫面用）
{ "templateType": "problem", "ticketNumber": "R-261124-0732", "fb": "林小晴", "caseType": "resend", "priority": "high",
  "situation": "…", "rawLineMessage": "…", "reminderAt": "…", "notes": "", "nextStep": "" }
```

- 回 `201 { "data": ProblemCase }`
- 疑似重複回 `409 DUPLICATE_SUSPECTED`，`candidates: [{ caseId, strength: "exact"|"possible", reasons: ["工單號碼相同"] }]`；使用者確認後以 `allowDuplicate: true` 重送，或改開原案件。**不會覆蓋舊資料。**
- 建議：桌面 APP 快速貼上後，仍讓使用者在畫面上確認辨識結果再建立。

### 3.8 `POST /api/problem-cases/parse` — 只解析、不儲存

`{ "rawLineMessage": "…", "templateType": null }` → 回傳解析結果（見 PARSER_RULES.md），可讓桌面 APP 顯示確認畫面。

---

## 4. 桌面 APP 建議流程

1. 啟動 → 登入取得 token → `GET /api/problem-cases?status=open` 建立本機快取
2. 每 30–60 秒：`GET /reminders/due?withinMinutes=1`（或之後改用推播 / WebSocket）
3. 對每筆 `alreadyNotified=false` 的提醒：先 `POST /reminders/ack` → 回 `duplicate:false` 才顯示 Windows 通知（避免網站與桌面重複通知）
4. 通知按鈕：「延後 30 分」→ `POST /{id}/snooze`；「完成」→ `POST /{id}/complete`；「開啟」→ 開網站 `/#case=<caseId>` 或桌面詳細頁
5. 斷線重連後用 `updatedSince` 增量同步；遇到 409 一律重新讀取，不要強制覆蓋
