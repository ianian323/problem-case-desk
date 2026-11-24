import { chromium } from "playwright";
import fs from "node:fs";
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  headless: true,
  args: ["--no-sandbox"],
});
const page = await browser.newPage({
  viewport: { width: 408, height: 780 },
  timezoneId: "America/Los_Angeles",
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(process.env.BASE_URL || "http://localhost:1420");
await page.getByText("今天，掌握每一件事。").waitFor();
await page.screenshot({ path: "empty.png" });
await page.getByText("建立示範急件（1 分鐘後提醒）").click();
await page.getByText("購物金確認 · 示範顧客").waitFor();
await page.screenshot({ path: "panel.png" });
await page.getByText("購物金確認 · 示範顧客").click();
await page.getByRole("dialog").waitFor();
const before = await page
  .getByRole("dialog")
  .getByText("案件截止時間：", { exact: false })
  .textContent();
await page
  .getByRole("dialog")
  .getByRole("button", { name: "延後 30 分", exact: true })
  .click();
const after = await page
  .getByRole("dialog")
  .getByText("案件截止時間：", { exact: false })
  .textContent();
if (before !== after) throw Error("Snooze changed deadline");
await page.getByRole("button", { name: "關閉對話框" }).click();
await page.getByRole("button", { name: "收合面板" }).click();
await page.getByRole("button", { name: /展開問題件助手/ }).waitFor();
await page.getByRole("button", { name: /展開問題件助手/ }).click();
await page.getByRole("button", { name: "新增待辦" }).click();
await page.getByLabel("付款編號／付款單號").fill("PREVIEW-TEST");
await page.getByLabel("狀況", { exact: true }).fill("測試新增今日待辦");
await page
  .getByLabel("下一次提醒 · 台灣時間")
  .fill(
    new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) + "T00:01",
  );
await page.getByRole("button", { name: "建立案件", exact: true }).click();
await page.getByText("PREVIEW-TEST").waitFor();
await page.reload();
await page.getByText("PREVIEW-TEST").waitFor();
await page.getByRole("button", { name: "設定", exact: true }).click();
await page.getByLabel("介面主題").selectOption("dark");
await page.screenshot({ path: "settings-dark.png" });
await page.getByRole("button", { name: "返回工作面板" }).click();
await page.screenshot({ path: "panel-dark.png" });
await page.setViewportSize({ width: 408, height: 520 });
const footer = await page
  .getByRole("button", { name: "貼上 LINE 案件", exact: true })
  .boundingBox();
if (!footer || footer.y + footer.height > 520) throw Error("Footer clipped");
await page.screenshot({ path: "panel-small.png" });
if (errors.length) throw Error(errors.join("\n"));
fs.writeFileSync(
  "ui-results.json",
  JSON.stringify(
    {
      passed: [
        "empty state",
        "sample urgent countdown",
        "snooze preserves deadline",
        "collapse and expand UI",
        "create todo",
        "reload persistence",
        "dark theme",
        "520px footer visible",
      ],
      errors,
    },
    null,
    2,
  ),
);
console.log(
  "8 browser preview checks passed; native Windows checks are separate.",
);
await browser.close();
