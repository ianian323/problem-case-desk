# 問題件懸浮提醒助手 v0.1.3

Tauri 2 / React / TypeScript / Rust 的 Windows 桌面應用程式。用途是急件倒數、今日待辦、Windows 背景通知與快速貼上；完整案件管理仍使用 <https://problem-case-desk.floot.app>。

## 下載與安裝

[下載 Windows x64 v0.1.3 安裝檔](https://github.com/ianian323/problem-case-desk/releases/download/desktop-v0.1.3-preview.1/ProblemCaseDeskCompanion-0.1.3-windows-x64-setup.exe)，或開啟 [v0.1.3 發行頁](https://github.com/ianian323/problem-case-desk/releases/tag/desktop-v0.1.3-preview.1) 取得完整來源、校驗碼與測試結果。私人專案需要有權限的 GitHub 帳號。同步修正與真實後端測試見 [docs/SYNC-FIX.md](docs/SYNC-FIX.md)。正式後台修正已於 2026-11-25 02:37（台灣時間）發布，Windows 安裝版已通過 [Actions #45368076161](https://github.com/ianian323/problem-case-desk/actions/runs/45368076161)。

在 GitHub 分支 `codex/windows-companion` 的「Windows companion installer」成功執行紀錄，下載 `problem-case-companion-windows-x64` Artifact，解壓後執行 `*-setup.exe`。這是 NSIS 每位使用者安裝，不強制要求系統管理員權限。安裝位置可自行選擇，開始功能表會建立捷徑；可從 Windows「已安裝的應用程式」或安裝目錄的解除安裝程式移除。

需要 Windows x64 與 Microsoft Edge WebView2 Evergreen Runtime。安裝器在缺少 WebView2 時使用 Microsoft 官方 bootstrapper，這一步可能需要網路或依公司裝置政策要求權限。目標為實際仍支援 WebView2 的 Windows 10/11；CI 使用 Windows Server 2025，不代表已完成所有 Windows 10/11 裝置驗收。ARM64、MSI 及程式碼簽章未包含。

**安裝檔未簽章，可能出現 SmartScreen 提示。請核對來源與 SHA-256；無法確認時交由公司 IT 審核，不需關閉 Windows 安全防護。**

## v0.1.3 新功能與更新包

[下載 ZIP 更新包](https://github.com/ianian323/problem-case-desk/releases/download/desktop-v0.1.3-preview.1/ProblemCaseDeskCompanion-0.1.3-windows-x64-update.zip)。ZIP 包含相同的安裝程式、更新說明與校驗碼；不包含個人案件資料。

- 按住展開視窗左上鈴鐺，或收合視窗上方圓點，可自由上下左右拖曳並保存位置；重新展開或螢幕配置改變時會調整到可見工作區。
- 頂部「團隊／個人」切換；個人頁只列分派給目前帳號的案件。切換只改變顯示範圍，保留全部案件及其他頁面的倒數選擇。
- 設定中的「外觀閃爍提醒」可開關並輸入到期前 1～1440 分鐘（預設 10 分鐘）。依目前頁面的期限、無期限則依啟用提醒判斷；完成、到期或暫停後停止閃爍，逾期仍保留紅色提示。降低動態效果時改用固定外框。
- 本版不修改後台網站、案件欄位或同步 API。升級已比對原案件／歷程與全部原有設定值。

## 覆蓋安裝

v0.1.3 直接整合在同一個應用程式。先從系統匣「結束程式」，再執行新版安裝檔並使用原安裝位置。應用程式識別碼、案件／設定檔位置及安全憑證儲存方式沿用原版，不需另裝附加工具。Windows 自動測試先前已實際從 v0.1.0 覆蓋升級到 v0.1.1；本版已實際從 v0.1.2 覆蓋升級到 v0.1.3，確認案件、處理紀錄及原偏好完整保留。

## 開始使用

1. 從開始功能表開啟「問題件懸浮提醒助手」。第一次啟動為空白的**示範模式**，沒有虛構統計數字。
2. 右側面板按「建立示範急件」，會建立清楚標示的虛構購物金急件，25 分鐘後截止、1 分鐘後提醒。測試時請保持程式在執行中。
3. 正式模式會顯示團隊案件及負責人，只對目前負責人的案件提醒。負責人或管理員可在案件視窗按「刪除案件」並再次確認；刪除由後台最終授權。
4. 在 LINE 複製公版，按「貼上 LINE 案件」，或在非輸入欄位按 Ctrl+V。文字會先辨識，再由你確認、調整期限與提醒，按「建立案件」才儲存。
5. 在「待辦與自選倒數」按「選擇倒數」，勾選任意多個未完成案件，再按「儲存倒數選擇」。可全選、全部取消，也可取消急件的畫面倒數；未勾選項目只顯示日期。新裝／舊設定尚未自訂時，保留急件預設倒數。
6. 勾選項目優先依實際案件截止時間倒數；沒有期限時改用已啟用的提醒時間，明確標示「距案件期限」或「距提醒時間」。沒有兩種時間時提示「待設定期限或提醒」，完成後停止倒數。選擇按模式與帳號分開保存，重新開啟仍保留；未到今天的自選項目也會列入面板。所有時間固定為 Asia/Taipei。
7. 點「開啟案件」可修改狀態，延後 10／30／60 分鐘，或自訂提醒。延後不會改動截止時間。示範模式可在案件視窗調整期限。
8. 右上「>」收合為實際 52×84 邏輯像素視窗；X 隱藏到系統匣。右鍵系統匣可展開、收合、開啟後台、暫停／恢復、設定或**真正結束程式**。
9. 設定中可切換置頂、顯示螢幕、深淺主題、通知、音效、急件提醒時間、通知間隔，以及 Windows 登入時啟動（預設關閉）。

真正結束程式、關機與睡眠期間不會送出本機通知。恢復執行後重新計算時間，每個案件只補送最近一次已到期事件，避免一次補發全部歷史提醒。Windows 勿擾模式、通知設定與公司政策仍可能隱藏或延遲通知。

## Floot 連線狀態

已透過授權 Floot 連接器讀取實際程式碼，並核對與線上發布版本完全相同。不是從網址猜測 API。

- 後台：Floot 管理的 PostgreSQL，Kysely / postgres.js。
- 驗證：既有 `/_api/auth/login_with_password`、簽章 HttpOnly session cookie、sessions / users 資料表；案件已改為全隊共用，ownerUserId 代表負責人。
- 桌面連接器：Rust 限定同一 HTTPS origin，支援登入、session、登出、讀取案件、新增與具有 expectedVersion 的更新。沒有任意網址 HTTP 代理；憑證不進 React/localStorage 或安裝檔。
- Windows 工作階段憑證使用 Windows Credential Manager；登入密碼只傳送至該網站，不持久化。
- **v0.1.2 已使用同一 Rust 連接器，在不含正式資料的 Floot 暫存分支通過 9 個登入／雙向狀態／雙向刪除／即時推送／衝突情境。沒有使用你的正式帳號或實際 Windows 電腦驗收。**
- 網站目前沒有 `deadlineAt`，只有 `reminderAt` 與 `desiredReplyText`。正式模式不提供截止時間寫入，勾選案件可依既有 reminderAt 倒數並標明提醒；沒有期限或啟用提醒時顯示「待設定期限或提醒」，不會猜日期或把期限寫入提醒欄位。
- 網站現有通知 ack 不足以原子協調多裝置的急件里程碑；目前保證本機去重，不能保證網站／多台電腦只提醒一次。
- 正式案件更新使用網站原本的歷程寫入，不另建一份歷程。網站目前會將來源記為 web，桌面來源標記需後端補強。

若要連線，從設定使用你原有的 Floot 帳號登入。桌面新增／修改會寫入該帳號的後台，示範資料不會轉存或混入。登出回到本機示範模式。通知動作會驗證建立時的模式與帳號，舊示範通知不能修改登入後的正式案件；示範案件的後台按鈕只開啟網站首頁。正式資料只保留在程式記憶體，沒有明文案件磁碟快取；重新啟動且離線時，正式案件須重新連線載入。

背景接收 Floot Realtime 變更通知，約兩秒內合併刷新；重連後同步，啟動與展開也會同步。即時連線失敗時每 30 秒拉取，連線正常時每 15 分鐘安全重整。失敗退避至最長 10 分鐘，保留本次執行最後成功資料並顯示異常。一般斷線仍會依快取提醒（可能落後網站最新狀態）；登入失效時暫停正式提醒，重新登入後恢復。

後端檢查、欄位對照、相容改動方案見 [docs/FLOOT-INTEGRATION.md](docs/FLOOT-INTEGRATION.md)。本次四個後台修正已核准並發布，詳見 SYNC-FIX。

## 本機資料與通知限制

`%APPDATA%\com.problem-case.companion\companion-v1.json` 保存偏好、示範案件及通知去重鍵（保留至使用者清除本機資料）。正式案件不寫入此檔，工作階段存在 Windows 認證管理員。JSON 使用暫存檔與原子替換保存。

去重採「先持久化領取，再提交 Windows Toast」，避免重開機、重試無限通知。代價是若在領取後、提交前崩潰，該次通知可能漏送；失敗會在面板顯示，可重新設定提醒產生新事件。這不是 exactly-once 送達保證。

通知包含查看、延後 10／30／60 分鐘、自訂提醒動作；這些動作需要程式仍在執行。真正結束後，歷史通知不提供重新喚醒／離線執行。聲音由 Windows 通知音效與系統政策共同控制。

解除安裝會移除程式。若要清除個人資料，先在程式登出，再確認移除上述 AppData 資料夾；保留設定檔有助下次重新安裝延續去重與偏好。未執行任何 Ragic、KDocs、ERP、LINE Messaging API 或金流寫入。

## 重新建置

Windows 需要 Node.js 22 LTS、Rust stable MSVC、Visual Studio C++ Build Tools、Windows SDK 與 WebView2 Runtime。

```powershell
cd windows-companion
npm ci
npm test
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --bundles nsis
```

輸出：`src-tauri/target/release/bundle/nsis/*-setup.exe`。固定依賴在 `package-lock.json` 與 `src-tauri/Cargo.lock`。應用名稱、版本、圖示、每使用者 NSIS 安裝與 CSP 設於 `src-tauri/tauri.conf.json`。

GitHub 的實際 workflow 位於儲存庫根目錄 `.github/workflows/windows-companion.yml`。推送到 `codex/windows-companion` 會執行前端測試、Rust 測試、NSIS 封裝、安裝／啟動／原生操作／解除安裝，並上傳產物。Workflow 尚未合併到預設分支前，請使用分支 push 觸發；合併後可從 Actions 手動執行。要修改分支名稱，請同步調整 workflow 的 branches。

瀏覽器 UI 預覽：`npm run dev`，開啟 `http://localhost:1420`。預覽明確標記為瀏覽器預覽，僅使用隔離的 localStorage Mock；不能測 Windows 視窗、系統匣、登入或原生通知，不能當作桌面版驗收。

## 原始碼結構

- `src/model.ts`：台灣時間、倒數、今日／逾期篩選、公版解析。
- `src/bridge.ts`：Tauri 指令橋接；瀏覽器預覽使用隔離 Mock。
- `src/App.tsx`、`src/style.css`：面板、貼上預覽、提醒與設定。
- `src-tauri/src/engine.rs`：資料模式、固定 origin API、背景提醒規則、去重與保存。
- `src-tauri/src/desktop.rs`：原生視窗／工作區、系統匣、Credential Manager、WinRT Toast、原生診斷。
- `src-tauri/src/realtime.rs`：原生唯讀 Realtime 訂閱、WSS 握手、Proxy、斷線重連與帳號隔離。
- `scripts/windows-upgrade.mjs`：舊版安裝寫入虛構案件與設定、新版覆蓋安裝後比對資料的遷移測試。
- `scripts/windows-e2e.mjs`：安裝版 WebView2 CDP 測試；除 CI 以 PCD_TEST_WEBVIEW_PORT=9222 開啟的測試程序外，正常啟動不啟用遠端除錯埠。
- `docs/TEST-RESULTS.md`：實際結果與仍待真人 Windows 裝置驗收項目。

## 功能優先順序與交付範圍

| 優先順序 | 已實作 | 驗證與限制 |
|---|---|---|
| 第一優先 | 右側原生滑出／收合、系統匣、急件倒數、今日與逾期待辦、WinRT 通知 | 原生測試與安裝結果見 TEST-RESULTS；真實 Windows 10/11、多螢幕與通知按鈕仍需裝置驗收 |
| 第二優先 | 實際 Floot API 連接器、登入、LINE 貼上辨識／預覽／新增、狀態、提醒、自訂時間 | Mock 可完整操作；正式登入與雙向寫入未驗收，deadlineAt 與跨端通知領取待後端補強 |
| 第三優先 | 淺／深／系統主題、通知音效與頻率、暫停、選螢幕、置頂、選擇性開機啟動、設定保存 | 偏好持久化有自動測試；多螢幕硬體組合與真正重開機啟動需真人 Windows 確認 |

下一版本請同步修改 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 與 `src-tauri/tauri.conf.json` 的應用版本，再執行上述測試與建置。安裝新版前先從系統匣「結束程式」；本版沒有自動更新功能。

要重跑瀏覽器 UI 檢查，先啟動 `npm run dev`，另開終端執行 `npx playwright install chromium`、`npm run test:preview`。若使用系統 Chromium，可設定 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`。這些仍屬預覽測試，不能替代 Windows 原生測試。
