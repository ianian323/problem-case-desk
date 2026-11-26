export const statuses = {
  pending: "待處理",
  in_progress: "處理中",
  waiting_warehouse: "等待倉庫",
  waiting_manager: "等待主管",
  waiting_other: "等待其他單位",
  completed: "已完成",
};
export const types = {
  shipping_status: "貨況查詢",
  resend: "商品補寄",
  exchange: "換貨",
  return: "退貨",
  refund: "退款",
  shopping_credit: "購物金確認",
  other: "其他",
};
export type Case = {
  id: number;
  ownerUserId?: number;
  ownerName?: string;
  caseCode: string;
  ticketNumber: string;
  paymentNumber: string;
  fb: string;
  cart: string;
  channel: string | null;
  caseType: keyof typeof types | null;
  priority: string | null;
  templateType: string | null;
  amount: number | null;
  desiredReplyText: string;
  situation: string;
  status: keyof typeof statuses;
  deadlineAt: string | null;
  reminderAt: string | null;
  reminderEnabled: boolean;
  rawLineMessage: string;
  notes: string;
  nextStep: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  history: unknown[];
};
export type Settings = {
  topmost: boolean;
  autostart: boolean;
  notifications: boolean;
  sound: boolean;
  paused: boolean;
  theme: string;
  urgentMinutes: number[];
  minGapSeconds: number;
  monitor: number;
  expanded: boolean;
  windowPosition?: [number, number] | null;
  caseView?: "team" | "personal";
  flashEnabled?: boolean;
  flashMinutes?: number;
  countdownCases: Record<string, number[]>;
};
export type Snapshot = {
  cases: Case[];
  settings: Settings;
  mode: string;
  user: string | null;
  userId?: number | null;
  realtimeConnected?: boolean;
  realtimeError?: string | null;
  role?: string | null;
  syncError: string | null;
  lastSync: string | null;
  notificationError: string | null;
  expanded: boolean;
};
export const day = (v: number | string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(v));
export function fmt(v: string | null) {
  return v
    ? new Intl.DateTimeFormat("zh-TW", {
        timeZone: "Asia/Taipei",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(v))
    : "未設定";
}
/** Local display preference; it never writes a case deadline or reminder. */
export const scopeKey = (s: Pick<Snapshot, "mode" | "user">) =>
  `${s.mode}:${s.user ?? "demo"}`;
export function countdownSelection(s: Snapshot): number[] {
  return (
    s.settings.countdownCases?.[scopeKey(s)] ??
    s.cases
      .filter((c) => c.priority === "high" && c.status !== "completed")
      .map((c) => c.id)
  );
}
export function countdownTarget(c: Case): { at: string; label: string } | null {
  if (c.status === "completed") return null;
  if (c.deadlineAt && Number.isFinite(Date.parse(c.deadlineAt)))
    return { at: c.deadlineAt, label: "距案件期限" };
  if (
    c.reminderEnabled &&
    c.reminderAt &&
    Number.isFinite(Date.parse(c.reminderAt))
  )
    return { at: c.reminderAt, label: "距提醒時間" };
  return null;
}
export function countdown(c: Case, now: number) {
  if (c.status === "completed") return "";
  const target = countdownTarget(c);
  if (!target) return "待設定期限或提醒";
  const n = Date.parse(target.at) - now;
  if (n <= 0) return `已逾期 ${Math.floor(-n / 60000)} 分鐘`;
  const seconds = Math.ceil(n / 1000);
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
export const overdue = (c: Case, now: number) =>
  c.status !== "completed" &&
  !!(
    (c.deadlineAt && Date.parse(c.deadlineAt) <= now) ||
    (c.reminderEnabled && c.reminderAt && Date.parse(c.reminderAt) <= now)
  );
export const today = (c: Case, now: number) =>
  c.status !== "completed" &&
  ((c.reminderEnabled &&
    c.reminderAt &&
    (day(c.reminderAt) === day(now) || Date.parse(c.reminderAt) < now)) ||
    (c.deadlineAt &&
      (day(c.deadlineAt) === day(now) || Date.parse(c.deadlineAt) < now)));
export function localInput(v: string | null) {
  return v ? new Date(Date.parse(v) + 28800000).toISOString().slice(0, 16) : "";
}
export function fromInput(v: string) {
  if (!v) return null;
  const d = new Date(v + ":00+08:00");
  if (!Number.isFinite(d.getTime())) throw Error("時間格式錯誤");
  return d.toISOString();
}
export const blank = (): Partial<Case> => ({
  templateType: "problem",
  ticketNumber: "",
  paymentNumber: "",
  fb: "",
  cart: "",
  channel: null,
  caseType: "other",
  priority: "medium",
  amount: null,
  desiredReplyText: "",
  situation: "",
  status: "pending",
  deadlineAt: null,
  reminderAt: null,
  reminderEnabled: false,
  rawLineMessage: "",
  notes: "",
  nextStep: "",
});
export function parseLine(raw: string): Partial<Case> {
  const c = blank();
  c.rawLineMessage = raw;
  const fields: Record<string, string> = {};
  let last = "";
  for (const line of raw.replace(/\r\n?/g, "\n").split("\n")) {
    const m = line.match(
      /^\s*(工單號碼|FB|付款編號|付款單號|購物車[／/]場次|購物車|聯絡平台|案件類型|緊急程度|希望完成[／/]回覆時間|希望回覆時間|應入購物金|狀況)\s*[:：]\s*(.*)$/i,
    );
    if (m) {
      last = m[1].toUpperCase();
      fields[last] = m[2].trim();
    } else if (last === "狀況") {
      fields[last] += "\n" + line.trim();
    }
  }
  const credit = "應入購物金" in fields || "付款單號" in fields;
  c.templateType = credit ? "shopping_credit" : "problem";
  c.ticketNumber = fields["工單號碼"] || "";
  c.paymentNumber = fields["付款編號"] || fields["付款單號"] || "";
  c.fb = fields.FB || "";
  c.cart =
    fields["購物車／場次"] || fields["購物車/場次"] || fields["購物車"] || "";
  c.channel = ["LINE", "FB"].includes(fields["聯絡平台"])
    ? fields["聯絡平台"]
    : null;
  c.priority =
    ({ 高: "high", 中: "medium", 低: "low" } as Record<string, string>)[
      fields["緊急程度"]
    ] || (credit ? "high" : "medium");
  c.caseType = credit
    ? "shopping_credit"
    : (Object.entries(types).find(
        ([k, v]) =>
          v === fields["案件類型"] ||
          (
            { 貨況: "shipping_status", 補寄: "resend" } as Record<
              string,
              string
            >
          )[fields["案件類型"]] === k,
      )?.[0] as Case["caseType"]) || "other";
  const a = (fields["應入購物金"] || "").replace(/[$＄,，\s]/g, "");
  c.amount = a && Number.isFinite(Number(a)) ? Number(a) : null;
  c.desiredReplyText =
    fields["希望完成／回覆時間"] ||
    fields["希望完成/回覆時間"] ||
    fields["希望回覆時間"] ||
    "";
  c.situation = (fields["狀況"] || "").trim();
  return c;
}

/** The server remains authoritative; this only controls the delete affordance. */
export function canDeleteCase(
  s: Pick<Snapshot, "mode" | "userId" | "role">,
  c: Case,
) {
  return (
    s.mode === "mock" ||
    (s.userId != null && (s.role === "admin" || c.ownerUserId === s.userId))
  );
}

export function viewCases(s: Snapshot) {
  return s.settings.caseView === "personal" && s.mode === "live"
    ? s.cases.filter((c) => s.userId != null && c.ownerUserId === s.userId)
    : s.cases;
}
export function dueSoon(c: Case, settings: Settings, now: number) {
  if (settings.paused || settings.flashEnabled === false) return false;
  const target = countdownTarget(c);
  if (!target) return false;
  const remaining = Date.parse(target.at) - now;
  return remaining > 0 && remaining <= (settings.flashMinutes ?? 10) * 60000;
}
