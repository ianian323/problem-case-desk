import { invoke, isTauri } from "@tauri-apps/api/core";
import { blank, type Snapshot, type Case } from "./model";
export const native = isTauri();
const initial: Snapshot = {
  cases: [],
  mode: "mock",
  user: null,
  syncError: null,
  lastSync: null,
  notificationError: null,
  expanded: true,
  settings: {
    topmost: true,
    autostart: false,
    notifications: true,
    sound: true,
    paused: false,
    theme: "system",
    urgentMinutes: [30, 10, 0],
    minGapSeconds: 10,
    monitor: 0,
    expanded: true,
    windowPosition: null,
    caseView: "team",
    flashEnabled: true,
    flashMinutes: 10,
    countdownCases: {},
  },
};
let mock: Snapshot = initial;
try {
  mock =
    JSON.parse(localStorage.getItem("pcd.preview.v1") || "null") || initial;
} catch {
  /* Preview data can be reset. */
}
export async function act(op: string, payload: any = null): Promise<any> {
  if (native) return invoke("act", { op, payload });
  if (op === "login") throw Error("登入僅限桌面安裝版；目前為瀏覽器預覽");
  if (op === "monitors") return [{ index: 0, name: "預覽螢幕" }];
  if (op === "test-notification")
    throw Error("Windows 通知須在 Windows 安裝版測試");
  if (op === "open-web") {
    window.open(
      "https://problem-case-desk.floot.app" +
        (mock.mode === "live" && payload?.id ? "/cases?id=" + payload.id : ""),
      "_blank",
      "noopener",
    );
    return mock;
  }
  if (op === "sample") {
    return act("create", {
      ...blank(),
      templateType: "shopping_credit",
      caseType: "shopping_credit",
      priority: "high",
      paymentNumber: "DEMO-" + Date.now(),
      fb: "示範顧客",
      situation: "這是虛構測試案件。",
      nextStep: "確認購物金處理進度",
      deadlineAt: new Date(Date.now() + 25 * 60000).toISOString(),
      reminderAt: new Date(Date.now() + 60000).toISOString(),
      reminderEnabled: true,
    });
  }
  if (op === "create") {
    if (
      ![
        payload.ticketNumber,
        payload.paymentNumber,
        payload.fb,
        payload.situation,
        payload.rawLineMessage,
      ].some(Boolean)
    )
      throw Error("請填寫案件內容");
    const id = Math.max(0, ...mock.cases.map((c) => c.id)) + 1;
    mock = {
      ...mock,
      cases: [
        ...mock.cases,
        {
          ...payload,
          id,
          caseCode: "DEMO-" + id,
          version: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          history: [],
        } as Case,
      ],
    };
  }
  if (op === "change") {
    mock = {
      ...mock,
      cases: mock.cases.map((c) => {
        if (c.id !== payload.id) return c;
        if (c.version !== payload.version) throw Error("案件已更新");
        return {
          ...c,
          ...payload.changes,
          reminderEnabled:
            payload.changes.status === "completed"
              ? false
              : (payload.changes.reminderEnabled ?? c.reminderEnabled),
          version: c.version + 1,
        };
      }),
    };
  }
  if (op === "snooze") {
    const c = mock.cases.find((c) => c.id === payload.id)!;
    return act("change", {
      id: c.id,
      version: c.version,
      changes: {
        reminderAt: new Date(
          Date.now() + payload.minutes * 60000,
        ).toISOString(),
        reminderEnabled: true,
      },
    });
  }
  if (op === "delete") {
    const c = mock.cases.find((item) => item.id === payload.id);
    if (!c) throw Error("案件不存在");
    if (c.version !== payload.version)
      throw Error("案件已更新，請重新整理後確認再刪除");
    mock = {
      ...mock,
      cases: mock.cases.filter((item) => item.id !== payload.id),
    };
  }
  if (op === "settings") mock = { ...mock, settings: payload };
  if (op === "pause")
    mock = {
      ...mock,
      settings: { ...mock.settings, paused: !mock.settings.paused },
    };
  if (op === "collapse" || op === "expand")
    mock = { ...mock, expanded: op === "expand" };
  if (op === "sync") mock = { ...mock, lastSync: new Date().toISOString() };
  if (op === "logout") mock = { ...mock, user: null, mode: "mock" };
  localStorage.setItem("pcd.preview.v1", JSON.stringify(mock));
  return structuredClone(mock);
}
