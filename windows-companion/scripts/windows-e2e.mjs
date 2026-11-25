import { chromium } from "playwright";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
const checks = [];
let browser;
let lastConnectionError;
let page;
try {
  for (let i = 0; i < 20; i++) {
    try {
      browser = await chromium.connectOverCDP(
        i % 2 === 0 ? "http://127.0.0.1:9222" : "http://localhost:9222",
      );
      break;
    } catch (error) {
      lastConnectionError = String(error);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (!browser)
    throw Error("WebView2 debug endpoint unavailable: " + lastConnectionError);
  const context = browser.contexts()[0];
  page = context.pages()[0];
  for (let i = 0; !page && i < 10; i++) {
    await new Promise((r) => setTimeout(r, 500));
    page = context.pages()[0];
  }
  if (!page) throw Error("No application WebView");
  await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  const call = (op, payload = null) =>
    page.evaluate(
      ({ op, payload }) =>
        window.__TAURI_INTERNALS__.invoke("act", { op, payload }),
      { op, payload },
    );
  const assert = (condition, name) => {
    if (!condition) throw Error(name);
    checks.push(name);
  };
  await page.getByText("今天，掌握每一件事。").waitFor();
  const beforeDrag = await call("diagnostics");
  const grip = await page
    .getByRole("button", { name: "拖曳懸浮視窗" })
    .boundingBox();
  const scale = beforeDrag.width / (await page.evaluate(() => innerWidth));
  execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      "scripts/windows-drag.ps1",
      "-X",
      String(
        Math.round(beforeDrag.position[0] + (grip.x + grip.width / 2) * scale),
      ),
      "-Y",
      String(
        Math.round(beforeDrag.position[1] + (grip.y + grip.height / 2) * scale),
      ),
    ],
    { windowsHide: true },
  );
  const moved = await call("diagnostics");
  assert(
    moved.position[0] < beforeDrag.position[0] - 30 &&
      moved.position[1] > beforeDrag.position[1] + 20,
    "native mouse drag moves floating window horizontally and vertically",
  );
  assert(
    JSON.stringify((await call("snapshot")).settings.windowPosition) ===
      JSON.stringify(moved.position),
    "drag position is persisted",
  );
  const originalCases = JSON.stringify((await call("snapshot")).cases);
  await page.getByRole("button", { name: "個人", exact: true }).click();
  assert(
    (await call("snapshot")).settings.caseView === "personal",
    "personal tab is persisted",
  );
  await page.getByRole("button", { name: "團隊", exact: true }).click();
  assert(
    JSON.stringify((await call("snapshot")).cases) === originalCases,
    "view changes preserve all case content",
  );
  const start = await call("diagnostics");
  assert(start.width >= 380 && start.width <= 820, "native panel width");
  assert(start.visible, "native window visible");
  let state = await call("snapshot");
  await call("settings", { ...state.settings, topmost: false });
  assert(!(await call("diagnostics")).topmost, "native topmost toggle off");
  state = await call("snapshot");
  await call("settings", { ...state.settings, topmost: true });
  assert((await call("diagnostics")).topmost, "native topmost toggle on");
  state = await call("snapshot");
  await call("settings", { ...state.settings, autostart: true });
  assert(
    (await call("diagnostics")).autostart,
    "native Windows autostart enabled",
  );
  state = await call("snapshot");
  await call("settings", { ...state.settings, autostart: false });
  assert(
    !(await call("diagnostics")).autostart,
    "native Windows autostart disabled",
  );
  await page.getByRole("button", { name: "收合面板" }).click();
  let small = await call("diagnostics");
  assert(
    small.width <= 110 && small.height <= 180,
    "native collapse shrinks actual HWND",
  );
  await call("expand");
  assert(
    (await call("diagnostics")).width > small.width,
    "native expand restores HWND",
  );
  await page.getByRole("button", { name: "隱藏至系統匣" }).click();
  assert(
    !(await call("diagnostics")).visible,
    "X hides window without exiting",
  );
  await call("expand");
  await page
    .getByRole("button", { name: "貼上 LINE 案件", exact: true })
    .click();
  await page.getByRole("dialog").waitFor();
  assert(
    (await page.getByLabel("LINE 訊息").inputValue()).includes(
      "NATIVE-LINE-TEST",
    ),
    "native Windows clipboard read",
  );
  await page
    .getByRole("button", { name: "辨識並確認資料", exact: false })
    .click();
  const inputTime = new Date(Date.now() + 8 * 3600000 + 3600000)
    .toISOString()
    .slice(0, 16);
  await page.getByLabel("下一次提醒 · 台灣時間").fill(inputTime);
  await page.getByRole("button", { name: "建立案件", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert(
    (await call("snapshot")).cases.some(
      (c) => c.ticketNumber === "NATIVE-LINE-TEST",
    ),
    "native paste preview creates persisted mock case",
  );
  await call("sample");
  state = await call("snapshot");
  let c = state.cases.at(-1);
  // Keep the sample reminder away while testing the selection UI, then exercise delivery below.
  await call("change", {
    id: c.id,
    version: c.version,
    changes: {
      reminderAt: new Date(Date.now() + 3600000).toISOString(),
      reminderEnabled: true,
    },
  });
  state = await call("snapshot");
  c = state.cases.find((item) => item.id === c.id);
  await call("settings", {
    ...state.settings,
    flashMinutes: 30,
    flashEnabled: true,
  });
  await page.locator("article.due-soon").waitFor();
  assert(
    (await page.locator("article.due-soon").count()) > 0,
    "native case flashes inside custom threshold",
  );
  state = await call("snapshot");
  await call("settings", { ...state.settings, flashMinutes: 5 });
  await page.locator("article.due-soon").waitFor({ state: "hidden" });
  assert(
    (await page.locator("article.due-soon").count()) === 0,
    "shorter threshold stops early flashing",
  );
  state = await call("snapshot");
  await call("settings", { ...state.settings, flashMinutes: 30, paused: true });
  assert(
    (await page.locator("article.due-soon").count()) === 0,
    "pause stops visual reminders",
  );
  state = await call("snapshot");
  await call("settings", {
    ...state.settings,
    flashMinutes: 10,
    paused: false,
  });
  const deadline = c.deadlineAt;
  const normal = state.cases.find(
    (item) => item.ticketNumber === "NATIVE-LINE-TEST",
  );
  const beforeChoice = state.cases.map((item) => ({
    id: item.id,
    version: item.version,
    deadlineAt: item.deadlineAt,
    reminderAt: item.reminderAt,
  }));
  await page.getByText(c.paymentNumber, { exact: true }).waitFor();
  await page.getByRole("button", { name: "選擇倒數", exact: true }).click();
  let picker = page.getByRole("dialog");
  assert(
    await picker.getByLabel(`倒數：${c.paymentNumber}`).isChecked(),
    "legacy urgent countdown is selected by default",
  );
  await picker.getByRole("button", { name: "全部取消", exact: true }).click();
  await picker.getByRole("button", { name: "儲存倒數選擇" }).click();
  await picker.waitFor({ state: "hidden" });
  assert(
    (await page.locator('[data-testid^="case-countdown-"]').count()) === 0,
    "user can unselect all countdowns including urgent cases",
  );
  await page.getByRole("button", { name: "選擇倒數", exact: true }).click();
  picker = page.getByRole("dialog");
  await picker.getByLabel(`倒數：${c.paymentNumber}`).check();
  await picker.getByLabel(`倒數：${normal.ticketNumber}`).check();
  await page.screenshot({ path: "native-countdown-picker.png" });
  await picker.getByRole("button", { name: "儲存倒數選擇" }).click();
  await picker.waitFor({ state: "hidden" });
  state = await call("snapshot");
  const chosen =
    state.settings.countdownCases[`${state.mode}:${state.user ?? "demo"}`];
  assert(
    chosen.includes(c.id) && chosen.includes(normal.id) && chosen.length === 2,
    "multiple countdown choices saved to native settings",
  );
  assert(
    JSON.stringify(beforeChoice) ===
      JSON.stringify(
        state.cases.map((item) => ({
          id: item.id,
          version: item.version,
          deadlineAt: item.deadlineAt,
          reminderAt: item.reminderAt,
        })),
      ),
    "countdown choices do not change case times or versions",
  );
  const normalClock = page.getByTestId(`case-countdown-${normal.id}`);
  await normalClock.getByText("距提醒時間", { exact: true }).waitFor();
  assert(
    /\d{2}:\d{2}:\d{2}/.test(await normalClock.textContent()),
    "selected medium-priority task displays a real reminder countdown",
  );
  await normalClock.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "native-countdown-todos.png" });
  await page.reload();
  await page.getByTestId(`case-countdown-${normal.id}`).waitFor();
  assert(
    (await page.locator('[data-testid^="case-countdown-"]').count()) === 2,
    "countdown choices survive frontend reload",
  );

  let wrongScopeRejected = false;
  const previousReminder = c.reminderAt;
  try {
    await call("snooze", {
      id: c.id,
      minutes: 10,
      _scope: "live:other@example.invalid",
    });
  } catch {
    wrongScopeRejected = true;
  }
  assert(
    wrongScopeRejected &&
      (await call("snapshot")).cases.find((x) => x.id === c.id).reminderAt ===
        previousReminder,
    "stale notification cannot mutate another mode or account",
  );

  await call("snooze", { id: c.id, minutes: 30 });
  state = await call("snapshot");
  c = state.cases.find((x) => x.id === c.id);
  assert(c.deadlineAt === deadline, "native snooze preserves deadline");
  const count = (await call("diagnostics")).sentCount;
  await call("change", {
    id: c.id,
    version: c.version,
    changes: {
      reminderAt: new Date(Date.now() + 3000).toISOString(),
      reminderEnabled: true,
    },
  });
  await call("hide");
  await new Promise((r) => setTimeout(r, 7500));
  const reminder = await call("diagnostics");
  assert(
    reminder.sentCount === count + 1,
    "background reminder claimed while hidden",
  );
  assert(
    !reminder.notificationError,
    "Windows Toast API accepted notification: " +
      (reminder.notificationError || "OK"),
  );
  await new Promise((r) => setTimeout(r, 4500));
  assert(
    (await call("diagnostics")).sentCount === count + 1,
    "background reminder not repeated",
  );
  await call("expand");
  await page.screenshot({ path: "native-panel.png" });
  state = await call("snapshot");
  c = state.cases.find((x) => x.id === c.id);
  await call("change", {
    id: c.id,
    version: c.version,
    changes: { status: "completed" },
  });
  state = await call("snapshot");
  assert(
    state.cases.find((x) => x.id === c.id).reminderEnabled === false,
    "complete stops reminders",
  );
  await call("sample");
  state = await call("snapshot");
  const deletion = state.cases.at(-1);
  const deletionCard = page
    .locator("article.case")
    .filter({ hasText: deletion.paymentNumber });
  await deletionCard.getByRole("button", { name: "開啟案件" }).click();
  let deletionDialog = page.getByRole("dialog");
  await deletionDialog
    .getByRole("button", { name: "刪除案件", exact: true })
    .click();
  await deletionDialog
    .getByRole("button", { name: "取消刪除", exact: true })
    .click();
  assert(
    (await call("snapshot")).cases.some((item) => item.id === deletion.id),
    "cancel deletion preserves the case",
  );
  await deletionDialog
    .getByRole("button", { name: "刪除案件", exact: true })
    .click();
  await page.screenshot({ path: "native-delete-confirm.png" });
  await deletionDialog
    .getByRole("button", { name: "確認永久刪除", exact: true })
    .click();
  await deletionDialog.waitFor({ state: "hidden" });
  assert(
    !(await call("snapshot")).cases.some((item) => item.id === deletion.id),
    "confirmed native deletion removes persisted demo case",
  );
  state = await call("snapshot");
  await call("settings", { ...state.settings, autostart: true });
  assert(
    (await call("diagnostics")).autostart,
    "autostart registered before uninstall cleanup check",
  );
  fs.writeFileSync(
    "native-e2e-results.json",
    JSON.stringify(
      {
        checks,
        passed: checks.length,
        note: "Toast API acceptance is verified; human visibility and toast-button clicks require Windows user acceptance testing.",
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks, passed: checks.length }, null, 2));
} catch (error) {
  fs.writeFileSync(
    "native-e2e-results.json",
    JSON.stringify(
      { checks, passed: checks.length, error: String(error) },
      null,
      2,
    ),
  );
  if (page) await page.screenshot({ path: "native-panel.png" }).catch(() => {});
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
}
