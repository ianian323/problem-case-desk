# 問題件助理｜Problem Case Desk（DEMO）

直播電商「問題件行政客服」個人用的案件追蹤與提醒工具。
流程：**從 LINE 複製訊息 → 貼進問題件助理 → 自動整理 → 建立待辦 → 設定提醒 → 更新狀態 → 完成案件**。

> 全部為虛構示範資料。沒有連接 Ragic、KDocs、千易 ERP、正式 LINE 或任何金流；不會入帳、不會退款、不會寫回任何公司系統。

- 線上版（Floot，需登入）：<https://problem-case-desk.floot.app>
  - 案件全隊共用：所有同事都看得到、也都能修改任何案件，避免同一件被重複處理
  - 每件案件有負責人，可「我來接手」或改派；提醒只發給負責人
  - 歷程會記錄每次是誰操作；兩人同時修改時，後存的人會被要求重新載入，不會互相覆蓋
  - 貼上 LINE 訊息時會跨同事檢查重複，並顯示「○○ 正在處理」
  - 只有負責人或管理員可以永久刪除案件；同事一修改，所有開著的畫面會即時更新
  - 這個共用模式是線上版限定；本機 DEMO（下方）仍是單人、存在瀏覽器裡
- GitHub 儲存庫（私人）：<https://github.com/ianian323/problem-case-desk>
- 取得程式碼：`git clone https://github.com/ianian323/problem-case-desk.git`
- 桌面 APP 串接規格：[docs/API.md](docs/API.md)

## 執行方式

需要 Node.js 18 以上（沒有任何 npm 套件依賴）：

```powershell
node server/mock-api-server.js
```

開啟 <http://localhost:5178>。Windows 也可以直接雙擊 `start-demo.cmd`。

- 也可以直接雙擊 `index.html` 以檔案方式開啟，所有功能可用，但瀏覽器通知多半會被擋（頁面內提醒仍可用）
- 執行測試：`node tests/core.test.js`

## 怎麼試

1. 右上角「＋ 貼上 LINE 案件」（或在頁面任何地方直接 `Ctrl+V`）
2. 按「載入問題公版示範」或「載入購物金急件示範」→ 自動辨識 → 修改右側結果 → 選提醒時間 →「建立案件並設定提醒」
3. 再貼一次同樣的示範 → 會出現「這筆工單已有追蹤紀錄，是否開啟原案件？」
4. 在案件詳細頁改狀態、填處理紀錄 →「儲存變更」→ 下方歷程會多一筆
5. 「提醒設定」→「建立 1 分鐘後的真實提醒」，保持頁面開著等提醒跳出
6. 重新整理頁面，資料仍在；「提醒設定 → 重設示範資料」可還原

## 目錄

```
problem-case-desk/
├─ index.html                 網頁進入點
├─ start-demo.cmd             Windows 一鍵啟動
├─ css/app.css                桌面工作台樣式（淺色／深色、響應式）
├─ js/
│  ├─ core/                   ← 不依賴畫面，網頁、模擬 API、未來後端共用
│  │  ├─ time.js              台灣時間工具、快捷提醒時間
│  │  ├─ model.js             資料模型、狀態／類型／緊急程度、歷程、通知去重 key
│  │  ├─ parser.js            兩種 LINE 公版解析
│  │  ├─ repository.js        儲存層介面（localStorage／記憶體，可換成 API）
│  │  ├─ case-service.js      案件規則：建立、修改、狀態、提醒、延後、完成、重開、重複檢查
│  │  ├─ api.js               API 契約的路由實作
│  │  └─ seed.js              10 筆虛構示範案件
│  ├─ reminder-engine.js      網頁提醒（頁面內＋瀏覽器通知）
│  └─ app.js                  介面
├─ server/mock-api-server.js  本機伺服器：網頁＋模擬 API（只聽 127.0.0.1）
├─ tests/core.test.js         解析器／案件規則／API 測試
└─ docs/
   ├─ API.md                  資料模型與 API 契約（含 JSON 範例）
   ├─ PARSER_RULES.md         兩種公版解析規則
   └─ PRODUCTION.md           正式版登入／儲存建議、尚未實作的桌面通知功能
```

## 提醒的限制（重要）

網頁 DEMO 只在**頁面開著**時提醒（頁面內提醒＋瀏覽器通知）。關閉網頁、關閉瀏覽器或電腦休眠時**不會提醒**。
Windows 背景通知、系統匣、通知中心由另一個桌面 APP 負責，見 `docs/PRODUCTION.md`。

## 資料儲存

DEMO 儲存模式：案件存在瀏覽器 localStorage（`pcd.cases.v1`），只在這台電腦、這個瀏覽器。
`server/mock-api-server.js` 的模擬 API 另外存一份在 `server/data/mock-db.json`，兩者**不互通**。
