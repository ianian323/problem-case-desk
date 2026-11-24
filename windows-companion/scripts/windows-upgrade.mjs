import { chromium } from "playwright";
import fs from "node:fs";
let browser;
let lastError;
for (let i = 0; i < 20; i++) {
  try {
    browser = await chromium.connectOverCDP(
      i % 2 ? "http://localhost:9222" : "http://127.0.0.1:9222",
    );
    break;
  } catch (e) {
    lastError = e;
    await new Promise((r) => setTimeout(r, 500));
  }
}
if (!browser) throw lastError;
try {
  const page = browser.contexts()[0].pages()[0];
  await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  const call = (op, payload = null) =>
    page.evaluate(
      ({ op, payload }) =>
        window.__TAURI_INTERNALS__.invoke("act", { op, payload }),
      { op, payload },
    );
  let state = await call("snapshot");
  if (state.mode !== "mock") throw Error("Upgrade test only permits mock data");
  if (process.env.UPGRADE_PHASE === "seed") {
    await call("create", {
      templateType: "problem",
      ticketNumber: "UPGRADE-TEST",
      paymentNumber: "UPGRADE-PAY",
      fb: "虛構升級驗證",
      cart: "",
      channel: null,
      caseType: "other",
      priority: "low",
      amount: null,
      desiredReplyText: "",
      situation: "虛構資料：驗證覆蓋安裝保留案件與設定。",
      status: "pending",
      deadlineAt: null,
      reminderAt: null,
      reminderEnabled: false,
      rawLineMessage: "",
      notes: "",
      nextStep: "",
    });
    state = await call("snapshot");
    const c = state.cases.find((c) => c.ticketNumber === "UPGRADE-TEST");
    await call("change", {
      id: c.id,
      version: c.version,
      changes: { status: "completed" },
    });
    state = await call("snapshot");
    await call("settings", {
      ...state.settings,
      theme: "light",
      topmost: false,
    });
    state = await call("snapshot");
    fs.writeFileSync(
      "upgrade-expected.json",
      JSON.stringify(
        {
          case: state.cases.find((c) => c.ticketNumber === "UPGRADE-TEST"),
          theme: state.settings.theme,
          topmost: state.settings.topmost,
        },
        null,
        2,
      ),
    );
    console.log(
      "v0.1.1 mock case and preferences saved by the previous installed application.",
    );
  } else {
    const expected = JSON.parse(
      fs.readFileSync("upgrade-expected.json", "utf8"),
    );
    const actual = state.cases.find((c) => c.id === expected.case.id);
    if (JSON.stringify(actual) !== JSON.stringify(expected.case))
      throw Error("Upgrade changed or lost original case data");
    if (
      state.settings.theme !== expected.theme ||
      state.settings.topmost !== expected.topmost
    )
      throw Error("Upgrade lost existing preferences");
    if (
      !state.settings.countdownCases ||
      Object.keys(state.settings.countdownCases).length !== 0
    )
      throw Error(
        "Old settings did not migrate to manual countdown preferences",
      );
    fs.writeFileSync(
      "upgrade-results.json",
      JSON.stringify(
        {
          passed: 3,
          checks: [
            "previous installed case and history preserved",
            "previous preferences preserved",
            "new countdown preference migrated without losing old data",
          ],
        },
        null,
        2,
      ),
    );
    console.log(
      "v0.1.1 -> v0.1.2 in-place upgrade preserved case/history/preferences and migrated countdown settings.",
    );
  }
} finally {
  await browser.close();
}
