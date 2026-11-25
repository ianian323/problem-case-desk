import { describe, it, expect } from "vitest";
import {
  parseLine,
  countdown,
  countdownTarget,
  countdownSelection,
  type Snapshot,
  fromInput,
  localInput,
  day,
  today,
  overdue,
  blank,
  type Case,
} from "./model";
const c = (changes: Partial<Case> = {}): Case =>
  ({
    ...blank(),
    id: 1,
    caseCode: "T1",
    version: 1,
    history: [],
    createdAt: "2026-11-24T01:00:00Z",
    updatedAt: "2026-11-24T01:00:00Z",
    ...changes,
  }) as Case;
describe("LINE 公版解析", () => {
  it("全形冒號、換行、空白、多行狀況", () => {
    const p = parseLine(
      "【問題件協助】\r\n工單號碼 ： R001\r\nFB: 王小姐\r\n付款編號： PAY001\r\n購物車／場次: 午場\r\n聯絡平台：LINE\r\n案件類型：補寄\r\n緊急程度：高\r\n希望回覆時間：今天 17:00\r\n狀況：缺少商品\r\n請確認補寄\r\n備註內容",
    );
    expect(p).toMatchObject({
      ticketNumber: "R001",
      paymentNumber: "PAY001",
      fb: "王小姐",
      priority: "high",
      caseType: "resend",
      cart: "午場",
      channel: "LINE",
      desiredReplyText: "今天 17:00",
      situation: "缺少商品\n請確認補寄\n備註內容",
      deadlineAt: null,
    });
  });
  it("購物金無工單仍可辨識，不自動入帳", () => {
    expect(
      parseLine(
        "付款單號：PAY002\n購物車：晚上\nFB：\n應入購物金：$1,250\n希望完成／回覆時間：明天\n狀況：待確認",
      ),
    ).toMatchObject({
      templateType: "shopping_credit",
      ticketNumber: "",
      priority: "high",
      caseType: "shopping_credit",
      amount: 1250,
      fb: "",
      deadlineAt: null,
    });
  });
  it("空白金額為 null、明確低優先保留", () => {
    expect(parseLine("付款單號:\n應入購物金：$\n緊急程度：低")).toMatchObject({
      amount: null,
      priority: "low",
    });
  });
  it("半形斜線欄位與空狀況", () =>
    expect(
      parseLine("購物車/場次: 甲\n希望完成/回覆時間: 週五\n狀況:"),
    ).toMatchObject({ cart: "甲", desiredReplyText: "週五", situation: "" }));
});
describe("期限與台灣時間", () => {
  const n = Date.parse("2026-11-24T08:00:00Z");
  it("指定案件可依實際期限倒數", () => {
    expect(
      countdown(c({ priority: "high", deadlineAt: "2026-11-24T08:24:18Z" }), n),
    ).toBe("00:24:18");
    expect(
      countdown(
        c({ priority: "medium", deadlineAt: "2026-11-24T08:24:18Z" }),
        n,
      ),
    ).toBe("00:24:18");
  });
  it("沒有期限不可假造", () =>
    expect(countdown(c({ priority: "high" }), n)).toBe("待設定期限或提醒"));
  it("完成停止倒數", () =>
    expect(
      countdown(
        c({
          priority: "high",
          status: "completed",
          deadlineAt: "2026-11-24T09:00:00Z",
        }),
        n,
      ),
    ).toBe(""));
  it("逾期分鐘", () =>
    expect(
      countdown(c({ priority: "high", deadlineAt: "2026-11-24T07:49:05Z" }), n),
    ).toBe("已逾期 10 分鐘"));
  it("台灣輸入不依電腦時區", () => {
    expect(fromInput("2026-11-24T16:00")).toBe("2026-11-24T08:00:00.000Z");
    expect(localInput("2026-11-24T08:00:00Z")).toBe("2026-11-24T16:00");
    expect(day("2026-11-24T18:00:00Z")).toBe("2026-11-25");
  });
  it("普通案件逾期仍列入今日", () => {
    const x = c({
      priority: "low",
      reminderEnabled: true,
      reminderAt: "2026-11-23T08:00:00Z",
    });
    expect(today(x, n)).toBe(true);
    expect(overdue(x, n)).toBe(true);
  });
});

describe("自選倒數", () => {
  const now = Date.parse("2026-11-24T08:00:00Z");
  const items = [
    c({ id: 1, priority: "high" }),
    c({
      id: 2,
      priority: "medium",
      reminderAt: "2026-11-24T09:00:00Z",
      reminderEnabled: true,
    }),
    c({ id: 3, priority: "low" }),
  ];
  const snapshot = (
    countdownCases: Record<string, number[]> = {},
    mode = "mock",
    user: string | null = null,
  ) => ({ mode, user, cases: items, settings: { countdownCases } }) as Snapshot;
  it("舊設定保留急件預設，普通待辦須自行選取", () =>
    expect(countdownSelection(snapshot())).toEqual([1]));
  it("可複選中低緊急案件，也可取消所有急件倒數", () => {
    expect(countdownSelection(snapshot({ "mock:demo": [2, 3] }))).toEqual([
      2, 3,
    ]);
    expect(countdownSelection(snapshot({ "mock:demo": [] }))).toEqual([]);
  });
  it("選擇依模式與帳號分開，不會混用相同 ID", () => {
    const preferences = {
      "mock:demo": [2, 3],
      "live:user@example.invalid": [1, 2],
    };
    expect(
      countdownSelection(snapshot(preferences, "live", "user@example.invalid")),
    ).toEqual([1, 2]);
    expect(
      countdownSelection(
        snapshot(preferences, "live", "other@example.invalid"),
      ),
    ).toEqual([1]);
  });
  it("無案件期限時明確倒數至啟用的提醒，沒有 30 分鐘門檻", () => {
    expect(countdownTarget(items[1])).toEqual({
      at: "2026-11-24T09:00:00Z",
      label: "距提醒時間",
    });
    expect(countdown(items[1], now)).toBe("01:00:00");
  });
  it("期限與提醒同時存在時優先期限；延後提醒不移動期限倒數", () => {
    const x = c({
      priority: "low",
      deadlineAt: "2026-11-24T08:25:00Z",
      reminderAt: "2026-11-24T08:10:00Z",
      reminderEnabled: true,
    });
    expect(countdownTarget(x)?.label).toBe("距案件期限");
    expect(countdown(x, now)).toBe("00:25:00");
    expect(countdown({ ...x, reminderAt: "2026-11-24T09:00:00Z" }, now)).toBe(
      "00:25:00",
    );
  });
  it("未啟用的舊提醒或不合法日期不產生假的倒數", () => {
    expect(countdown({ ...items[1], reminderEnabled: false }, now)).toBe(
      "待設定期限或提醒",
    );
    expect(countdown({ ...items[1], reminderAt: "not-a-date" }, now)).toBe(
      "待設定期限或提醒",
    );
  });
  it("已完成項目不再倒數，提醒到期以正確分鐘顯示", () => {
    expect(countdown({ ...items[1], status: "completed" }, now)).toBe("");
    expect(
      countdown({ ...items[1], reminderAt: "2026-11-24T07:49:05Z" }, now),
    ).toBe("已逾期 10 分鐘");
  });
});

describe("team deletion permissions", () => {
  it("allows only the owner/admin in live mode and preserves demo deletion", async () => {
    const { canDeleteCase } = await import("./model");
    const item = c({ ownerUserId: 7 });
    expect(canDeleteCase({ mode: "live", userId: 7, role: "user" }, item)).toBe(
      true,
    );
    expect(canDeleteCase({ mode: "live", userId: 8, role: "user" }, item)).toBe(
      false,
    );
    expect(
      canDeleteCase({ mode: "live", userId: 8, role: "admin" }, item),
    ).toBe(true);
    expect(
      canDeleteCase({ mode: "live", userId: null, role: "admin" }, item),
    ).toBe(false);
    expect(canDeleteCase({ mode: "mock" }, item)).toBe(true);
  });
});

describe("v0.1.3 views and visual reminders", () => {
  it("filters personal work without modifying the team dataset", async () => {
    const { viewCases } = await import("./model");
    const items = [c({ ownerUserId: 7 }), c({ id: 2, ownerUserId: 8 })];
    const s = {
      mode: "live",
      userId: 7,
      cases: items,
      settings: { caseView: "personal" },
    } as Snapshot;
    expect(viewCases(s).map((c) => c.id)).toEqual([1]);
    expect(
      viewCases({ ...s, settings: { ...s.settings, caseView: "team" } }),
    ).toEqual(items);
    expect(items).toHaveLength(2);
  });
  it("flashes only within the selected threshold and stops on completion/pause", async () => {
    const { dueSoon } = await import("./model");
    const settings = {
      flashEnabled: true,
      flashMinutes: 10,
      paused: false,
    } as Snapshot["settings"];
    const item = c({ deadlineAt: new Date(600001).toISOString() });
    expect(dueSoon(item, settings, 0)).toBe(false);
    expect(dueSoon(item, settings, 1)).toBe(true);
    expect(dueSoon(item, settings, 600001)).toBe(false);
    expect(dueSoon({ ...item, status: "completed" }, settings, 1)).toBe(false);
    expect(dueSoon(item, { ...settings, paused: true }, 1)).toBe(false);
    expect(dueSoon(item, { ...settings, flashEnabled: false }, 1)).toBe(false);
  });
});
