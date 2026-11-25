import { useEffect, useState, useRef, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import {
  Bell,
  ChevronRight,
  Pin,
  Settings as Cog,
  X,
  ExternalLink,
  Plus,
  ClipboardPaste,
  Clock,
  RefreshCw,
  Check,
  ArrowLeft,
  Pause,
  Play,
  Inbox,
  AlertCircle,
  Sun,
  Moon,
  Trash2,
} from "lucide-react";
import { act, native } from "./bridge";
import {
  statuses,
  types,
  fmt,
  day,
  today,
  overdue,
  countdown,
  countdownTarget,
  countdownSelection,
  scopeKey,
  viewCases,
  dueSoon,
  canDeleteCase,
  blank,
  parseLine,
  fromInput,
  localInput,
  type Case,
  type Snapshot,
  type Settings,
} from "./model";
function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={onClose}>
      <header>
        <h2>{title}</h2>
        <button aria-label="關閉對話框" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export default function App() {
  const [s, setS] = useState<Snapshot | null>(null),
    [now, setNow] = useState(Date.now()),
    [page, setPage] = useState("home"),
    [selected, setSelected] = useState<number | null>(null),
    [deleteConfirm, setDeleteConfirm] = useState(false),
    [selectedScope, setSelectedScope] = useState<string | null>(null),
    [countdownPicker, setCountdownPicker] = useState<{
      scope: string;
      ids: number[];
    } | null>(null),
    [draft, setDraft] = useState<Partial<Case> | null>(null),
    [raw, setRaw] = useState(""),
    [step, setStep] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [monitors, setMonitors] = useState<
      { index: number; name: string | null }[]
    >([]),
    [custom, setCustom] = useState("");
  const run = async (op: string, payload: unknown = null) => {
    setBusy(true);
    setError("");
    try {
      const scopedPayload =
        native && ["create", "change", "snooze", "delete"].includes(op)
          ? {
              ...(payload as object),
              _scope: `${s?.mode}:${s?.user ?? "demo"}`,
            }
          : payload;
      const v = await act(op, scopedPayload);
      setS(v);
      if (["create", "change", "snooze", "delete"].includes(op)) {
        setMessage(
          v.mode === "live"
            ? (op === "delete" ? "已從後台刪除案件" : "已儲存到後台") +
                (v.syncError ? "；列表刷新失敗，請立即同步確認。" : "")
            : "已儲存本機示範資料；不會寫入後台",
        );
      }
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let disposed = false;
    const unsubs: (() => void)[] = [];
    act("snapshot")
      .then((v) => {
        if (!disposed) setS(v);
      })
      .catch((e) => setError(String(e)));
    if (native) {
      Promise.all([
        listen<Snapshot>("snapshot", (e) => setS(e.payload)),
        listen("show-settings", () => setPage("settings")),
        listen<string>("action-error", (e) => setError(e.payload)),
        listen<{ id: number; custom: boolean; scope: string }>(
          "select-case",
          (e) => {
            setPage("home");
            setSelected(e.payload.id);
            setSelectedScope(e.payload.scope);
            setCustom("");
          },
        ),
      ]).then((f) => {
        if (disposed) f.forEach((x) => x());
        else unsubs.push(...f);
      });
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      disposed = true;
      clearInterval(timer);
      unsubs.forEach((f) => f());
    };
  }, []);
  useEffect(() => {
    if (page === "settings")
      act("monitors")
        .then(setMonitors)
        .catch((e) => setError(String(e)));
  }, [page]);
  useEffect(() => {
    if (!s) return;
    document.documentElement.dataset.theme = s.settings.theme;
  }, [s?.settings.theme]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(""), 4500);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(() => {
    const handler = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        draft ||
        countdownPicker ||
        selected !== null ||
        ["INPUT", "TEXTAREA"].includes(el.tagName) ||
        el.isContentEditable
      )
        return;
      const text = e.clipboardData?.getData("text/plain");
      if (text) {
        e.preventDefault();
        setRaw(text);
        setDraft(parseLine(text));
        setStep(false);
      }
    };
    window.addEventListener("paste", handler);
    return () => window.removeEventListener("paste", handler);
  }, [draft, selected, countdownPicker]);
  useEffect(() => {
    setSelected(null);
    setSelectedScope(null);
    setCountdownPicker(null);
  }, [s?.mode, s?.user]);
  useEffect(() => {
    setDeleteConfirm(false);
  }, [selected, s?.mode, s?.user]);
  useEffect(() => {
    if (
      s &&
      selected !== null &&
      selectedScope === scopeKey(s) &&
      !s.cases.some((item) => item.id === selected)
    ) {
      setSelected(null);
      setMessage("案件已被刪除，已從桌面移除並停止提醒。");
    }
  }, [s?.cases, selected, selectedScope]);
  const paste = async () => {
    setError("");
    try {
      const text = native
        ? await readText()
        : await navigator.clipboard.readText();
      setRaw(text || "");
      setDraft(parseLine(text || ""));
      setStep(false);
    } catch {
      setRaw("");
      setDraft(blank());
      setStep(false);
      setError("無法讀取剪貼簿，請在文字框按 Ctrl+V 貼上");
    }
  };
  const setting = (change: Partial<Settings>) =>
    s && !busy && run("settings", { ...s.settings, ...change });
  if (!s)
    return (
      <main className="loading">
        <Bell />
        <p>正在啟動問題件助手…</p>
        {error && <p role="alert">{error}</p>}
      </main>
    );
  const chosenCountdowns = new Set(countdownSelection(s));
  const chooseCountdowns = () => {
    setError("");
    setCountdownPicker({ scope: scopeKey(s), ids: [...chosenCountdowns] });
  };
  const visible = viewCases(s);
  const flashing = visible.filter((item) => dueSoon(item, s.settings, now));
  const drag = () => {
    if (native) act("drag").catch((e) => setError(String(e)));
  };
  const open = visible.filter((c) => c.status !== "completed"),
    urgent = open
      .filter((c) => c.priority === "high")
      .sort(
        (a, b) =>
          (a.deadlineAt ? Date.parse(a.deadlineAt) : Infinity) -
          (b.deadlineAt ? Date.parse(b.deadlineAt) : Infinity),
      ),
    todos = open
      .filter(
        (c) =>
          c.priority !== "high" &&
          (s.mode === "live" || today(c, now) || chosenCountdowns.has(c.id)),
      )
      .sort(
        (a, b) =>
          Date.parse(a.reminderAt || a.deadlineAt || "") -
          Date.parse(b.reminderAt || b.deadlineAt || ""),
      ),
    c =
      selectedScope === `${s.mode}:${s.user ?? "demo"}`
        ? s.cases.find((c) => c.id === selected)
        : undefined;
  const caseClock = (item: Case) => {
    if (item.status === "completed" || !chosenCountdowns.has(item.id))
      return null;
    const target = countdownTarget(item),
      expired = !!target && Date.parse(target.at) <= now;
    return (
      <div
        className={
          "countdown-block " +
          (item.priority === "high" ? "urgent-clock" : "todo-clock")
        }
        data-testid={`case-countdown-${item.id}`}
      >
        <p className="muted">{target?.label ?? "未設定時間"}</p>
        <div
          className={
            "countdown " + (expired ? "late " : "") + (!target ? "pending" : "")
          }
        >
          {countdown(item, now)}
        </div>
      </div>
    );
  };
  const card = (c: Case, high = false) => (
    <article
      className={
        "case " +
        (high ? "urgent " : "") +
        (overdue(c, now) ? "overdue" : "") +
        (dueSoon(c, s.settings, now) ? " due-soon" : "")
      }
      key={c.id}
    >
      <div className="case-top">
        <span className={"tag " + (high ? "red" : "neutral")}>
          {high ? "高緊急" : types[c.caseType || "other"]}
        </span>
        {overdue(c, now) && <span className="late">已逾期</span>}
        {dueSoon(c, s.settings, now) && (
          <span className="soon-label">即將到期</span>
        )}
        <span className="status">{statuses[c.status]}</span>
      </div>
      <button
        className="case-title"
        onClick={() => {
          setSelected(c.id);
          setSelectedScope(`${s.mode}:${s.user ?? "demo"}`);
          setCustom(localInput(c.reminderAt));
        }}
      >
        {types[c.caseType || "other"]}
        {c.fb ? " · " + c.fb : ""}
      </button>
      <p className="identifier">
        {c.ticketNumber || c.paymentNumber || c.caseCode}
      </p>
      {s.mode === "live" && (
        <p className="owner">
          負責人：{c.ownerName || "待確認"}
          {c.ownerUserId === s.userId ? "（我）" : ""}
        </p>
      )}
      {caseClock(c)}
      {high && <p className="muted">截止時間 {fmt(c.deadlineAt)}</p>}
      {(!high || !c.deadlineAt) && (
        <p className="reminder">
          <Clock size={13} />
          提醒時間 {fmt(c.reminderAt)}
        </p>
      )}
      {c.nextStep && <p className="next-step">{c.nextStep}</p>}
      <div className="card-actions">
        <button
          disabled={busy}
          onClick={() => {
            setSelected(c.id);
            setSelectedScope(`${s.mode}:${s.user ?? "demo"}`);
            setCustom(localInput(c.reminderAt));
          }}
        >
          開啟案件 <ChevronRight size={13} />
        </button>
        <button
          disabled={busy}
          onClick={() => run("snooze", { id: c.id, minutes: 30 })}
        >
          <Clock size={13} />
          延後 30 分
        </button>
      </div>
    </article>
  );
  return (
    <div
      className={"shell " + (!s.expanded ? "collapsed" : "")}
      aria-busy={busy}
    >
      {!s.expanded ? (
        <>
          <button
            className="float-grip"
            aria-label="拖曳懸浮視窗"
            title="按住可上下左右拖曳"
            onPointerDown={(e) => {
              if (e.button === 0) drag();
            }}
          >
            ⠿
          </button>
          <button
            className={"edge " + (flashing.length ? "due-soon" : "")}
            aria-label={`展開問題件助手，${urgent.length} 件急件`}
            onClick={() => run("expand")}
          >
            <Bell size={23} />
            {flashing.length > 0 ? (
              <b>{flashing.length}</b>
            ) : urgent.length > 0 ? (
              <b>{urgent.length}</b>
            ) : (
              <span>待辦</span>
            )}
          </button>
        </>
      ) : (
        <>
          <header className="titlebar">
            <div className="brand">
              <button
                aria-label="拖曳懸浮視窗"
                title="按住可上下左右拖曳"
                onPointerDown={(e) => {
                  if (e.button === 0) drag();
                }}
                className={"brand-icon " + (flashing.length ? "due-soon" : "")}
              >
                <Bell size={18} />
              </button>
              <div>
                <strong>問題件助手</strong>
                <small>DESK COMPANION</small>
              </div>
            </div>
            <div className="toolbar">
              <button
                title="永遠置頂"
                aria-label="永遠置頂"
                aria-pressed={s.settings.topmost}
                onClick={() => setting({ topmost: !s.settings.topmost })}
              >
                <Pin size={16} />
              </button>
              <button
                title="設定"
                aria-label="設定"
                onClick={() =>
                  setPage(page === "settings" ? "home" : "settings")
                }
              >
                <Cog size={17} />
              </button>
              <button
                title="收合面板"
                aria-label="收合面板"
                onClick={() => run("collapse")}
              >
                <ChevronRight size={19} />
              </button>
              <button
                title="隱藏至系統匣"
                aria-label="隱藏至系統匣"
                onClick={() => run("hide")}
              >
                <X size={17} />
              </button>
            </div>
          </header>
          <div className="mode">
            <span className="dot amber" />
            {s.mode === "mock"
              ? "示範模式 · 資料僅存本機"
              : s.user
                ? "Floot 連線 · 團隊共用案件"
                : "登入已失效 · 請重新登入"}
            {native && (s.mode === "mock" || !s.user) && (
              <button
                className="mode-login"
                onClick={() => setPage("settings")}
              >
                {s.mode === "mock" ? "登入並同步" : "重新登入"}
              </button>
            )}
            {!native && <b>瀏覽器預覽</b>}
          </div>
          {error && (
            <div className="notice error" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
              <button aria-label="關閉錯誤提示" onClick={() => setError("")}>
                <X size={14} />
              </button>
            </div>
          )}
          {message && (
            <div className="notice success" role="status">
              {message}
            </div>
          )}
          {(s.syncError || s.notificationError) && (
            <div className="notice error" role="alert">
              {s.syncError || s.notificationError}。
              {s.syncError ? "目前資料可能不是最新；連線恢復後自動重試。" : ""}
            </div>
          )}
          {s.settings.paused && (
            <div className="notice">
              提醒已暫停 <button onClick={() => run("pause")}>恢復提醒</button>
            </div>
          )}
          {page === "home" && (
            <nav className="view-tabs" aria-label="案件檢視">
              <button
                aria-pressed={(s.settings.caseView ?? "team") === "team"}
                onClick={() => setting({ caseView: "team" })}
              >
                團隊
              </button>
              <button
                aria-pressed={s.settings.caseView === "personal"}
                onClick={() => setting({ caseView: "personal" })}
              >
                個人
              </button>
            </nav>
          )}
          <main>
            {page === "settings" ? (
              <section className="settings">
                <button className="back" onClick={() => setPage("home")}>
                  <ArrowLeft size={14} />
                  返回工作面板
                </button>
                <h1>偏好設定</h1>
                <p className="muted">陪你工作，照你的習慣提醒。</p>
                <h3>桌面視窗</h3>
                <label className="toggle">
                  永遠置頂
                  <input
                    type="checkbox"
                    checked={s.settings.topmost}
                    onChange={(e) => setting({ topmost: e.target.checked })}
                  />
                </label>
                <label className="toggle">
                  登入 Windows 時自動啟動
                  <input
                    type="checkbox"
                    checked={s.settings.autostart}
                    onChange={(e) => setting({ autostart: e.target.checked })}
                  />
                </label>
                <label>
                  顯示螢幕
                  <select
                    value={s.settings.monitor}
                    onChange={(e) =>
                      setting({ monitor: Number(e.target.value) })
                    }
                  >
                    {monitors.map((m) => (
                      <option key={m.index} value={m.index}>
                        {m.name || "螢幕 " + (m.index + 1)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  介面主題
                  <select
                    value={s.settings.theme}
                    onChange={(e) => setting({ theme: e.target.value })}
                  >
                    <option value="system">跟隨系統</option>
                    <option value="light">淺色</option>
                    <option value="dark">深色</option>
                  </select>
                </label>
                <h3>外觀閃爍提醒</h3>
                <label className="toggle">
                  快到期時閃爍
                  <input
                    type="checkbox"
                    checked={s.settings.flashEnabled ?? true}
                    onChange={(e) =>
                      setting({ flashEnabled: e.target.checked })
                    }
                  />
                </label>
                <label>
                  到期前幾分鐘開始閃爍
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    defaultValue={s.settings.flashMinutes ?? 10}
                    onBlur={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isInteger(n) && n >= 1 && n <= 1440)
                        setting({ flashMinutes: n });
                      else
                        e.target.value = String(s.settings.flashMinutes ?? 10);
                    }}
                  />
                </label>
                <p className="hint">
                  依目前頁面的案件期限（沒有期限則依啟用提醒）緩慢閃爍。完成、到期或暫停提醒後停止閃爍；逾期仍保留紅色提示。拖曳左上鈴鐺或收合視窗上方圓點，可自由移動並記住位置。
                </p>
                <h3>提醒通知</h3>
                <button
                  className="outline full"
                  onClick={chooseCountdowns}
                  disabled={busy || !open.length}
                >
                  <Clock size={14} />
                  選擇倒數項目（可複選）
                </button>
                <label className="toggle">
                  Windows 桌面通知
                  <input
                    type="checkbox"
                    checked={s.settings.notifications}
                    onChange={(e) =>
                      setting({ notifications: e.target.checked })
                    }
                  />
                </label>
                <label className="toggle">
                  提醒音效
                  <input
                    type="checkbox"
                    checked={s.settings.sound}
                    onChange={(e) => setting({ sound: e.target.checked })}
                  />
                </label>
                <label className="toggle">
                  暫停所有提醒
                  <input
                    type="checkbox"
                    checked={s.settings.paused}
                    onChange={() => run("pause")}
                  />
                </label>
                <fieldset>
                  <legend>急件截止前提醒</legend>
                  {[60, 30, 10, 0].map((n) => (
                    <label className="inline" key={n}>
                      <input
                        type="checkbox"
                        checked={s.settings.urgentMinutes.includes(n)}
                        onChange={(e) =>
                          setting({
                            urgentMinutes: e.target.checked
                              ? [...s.settings.urgentMinutes, n]
                              : s.settings.urgentMinutes.filter((x) => x !== n),
                          })
                        }
                      />
                      {n ? n + " 分鐘" : "截止當下"}
                    </label>
                  ))}
                </fieldset>
                <label>
                  不同通知的最短間隔
                  <select
                    value={s.settings.minGapSeconds}
                    onChange={(e) =>
                      setting({ minGapSeconds: Number(e.target.value) })
                    }
                  >
                    <option value={10}>10 秒</option>
                    <option value={30}>30 秒</option>
                    <option value={60}>1 分鐘</option>
                  </select>
                </label>
                <button
                  className="outline full"
                  disabled={busy}
                  onClick={() => run("test-notification")}
                >
                  <Bell size={15} />
                  測試桌面通知
                </button>
                <p className="hint">
                  收合與隱藏後繼續提醒。真正結束程式、電腦關機或睡眠期間不會提醒；喚醒後會重新檢查。
                </p>
                <h3>Floot 連線</h3>
                <p className="hint">
                  已依實際後台 API
                  建立連接器。網站目前缺少獨立案件期限欄位，可勾選正式案件依既有提醒時間倒數；未設定時間的項目會提示補上時間。跨裝置通知去重仍待後台補強。
                </p>
                {s.mode === "mock" || !s.user ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const ok = await run("login", { email, password });
                      setPassword("");
                      if (ok) setMessage("已登入並同步後台案件");
                    }}
                  >
                    <label>
                      Email
                      <input
                        type="email"
                        autoComplete="username"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </label>
                    <label>
                      密碼
                      <input
                        type="password"
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </label>
                    <button className="primary full" disabled={busy || !native}>
                      登入 Floot
                    </button>
                    <p className="hint">
                      密碼只用於本次登入。工作階段存於 Windows 認證管理員。
                    </p>
                  </form>
                ) : (
                  <>
                    <p>{s.user || "已保存工作階段"}</p>
                    <button
                      className="outline full"
                      disabled={busy}
                      onClick={() => run("logout")}
                    >
                      登出並返回示範模式
                    </button>
                  </>
                )}
                {s.realtimeError && (
                  <p className="hint">
                    {s.realtimeError}；定期同步持續運作，可按「立即同步」。
                  </p>
                )}
                <div className="sync-detail">
                  <span>背景同步</span>
                  <b>
                    {s.mode === "mock"
                      ? "本機示範"
                      : s.syncError
                        ? "連線異常"
                        : s.realtimeConnected
                          ? "即時推送"
                          : "定期同步（30 秒）"}
                  </b>
                  <span>最後成功同步</span>
                  <b>{fmt(s.lastSync)}</b>
                </div>
                <button
                  className="outline full"
                  onClick={() => run("open-web")}
                >
                  <ExternalLink size={14} />
                  開啟完整後台
                </button>
                <p className="version">Problem Case Desk Companion · v0.1.3</p>
              </section>
            ) : (
              <>
                <section className="overview">
                  <div className="section-heading">
                    <div>
                      <p className="eyebrow">你的工作提醒台</p>
                      <h1>今天，掌握每一件事。</h1>
                    </div>
                    <span className="date">
                      {new Intl.DateTimeFormat("zh-TW", {
                        timeZone: "Asia/Taipei",
                        month: "numeric",
                        day: "numeric",
                        weekday: "short",
                      }).format(now)}
                    </span>
                  </div>
                  <div className="stats">
                    {[
                      [open.length, "未完成"],
                      [urgent.length, "高緊急"],
                      [
                        open.filter(
                          (c) =>
                            c.reminderEnabled &&
                            c.reminderAt &&
                            day(c.reminderAt) === day(now),
                        ).length,
                        "今日提醒",
                      ],
                      [open.filter((c) => overdue(c, now)).length, "已逾期"],
                    ].map(([n, l], i) => (
                      <div
                        key={l}
                        className={i === 1 || i === 3 ? "signal" : ""}
                      >
                        <strong>{n}</strong>
                        <span>{l}</span>
                      </div>
                    ))}
                  </div>
                </section>
                <section className="case-section">
                  <div className="section-heading">
                    <h2>
                      <span className="dot red-dot" />
                      高緊急案件 <span className="number">{urgent.length}</span>
                    </h2>
                    <span className="muted">依勾選顯示倒數</span>
                  </div>
                  {urgent.length ? (
                    urgent.map((c) => card(c, true))
                  ) : (
                    <div className="empty compact">
                      <Check size={22} />
                      <p>目前沒有未完成急件</p>
                    </div>
                  )}
                </section>
                <section className="case-section">
                  <div className="section-heading">
                    <h2>
                      <Clock size={16} />
                      {s.mode === "live"
                        ? "團隊待辦與自選倒數"
                        : "待辦與自選倒數"}{" "}
                      <span className="number">{todos.length}</span>
                    </h2>
                    <button
                      className="choose-countdowns"
                      onClick={chooseCountdowns}
                      disabled={busy || !open.length}
                    >
                      <Clock size={12} />
                      選擇倒數
                    </button>
                  </div>
                  {todos.length ? (
                    todos.map((c) => card(c))
                  ) : (
                    <div className="empty">
                      <Inbox size={28} />
                      <strong>今天沒有其他待辦或自選倒數</strong>
                      <p>新增提醒，下一件事就不會漏掉。</p>
                    </div>
                  )}
                </section>
                {s.mode === "live" && (
                  <p className="hint live-hint">
                    網站尚未提供 deadlineAt；希望回覆時間原文不會自動當成期限。
                  </p>
                )}
                {s.mode === "mock" && open.length === 0 && (
                  <div className="demo-help">
                    <p>
                      目前沒有案件。可貼上公版開始測試，或建立一筆明確標記的虛構急件。
                    </p>
                    <button disabled={busy} onClick={() => run("sample")}>
                      建立示範急件（1 分鐘後提醒）
                    </button>
                  </div>
                )}
              </>
            )}
          </main>
          {page === "home" && (
            <footer>
              <button className="primary full" disabled={busy} onClick={paste}>
                <ClipboardPaste size={17} />
                貼上 LINE 案件
              </button>
              <div className="footer-links">
                <button
                  onClick={() => {
                    setDraft(blank());
                    setRaw("");
                    setStep(true);
                  }}
                >
                  <Plus size={14} />
                  新增待辦
                </button>
                <button onClick={() => run("open-web")}>
                  <ExternalLink size={13} />
                  開啟完整後台
                </button>
              </div>
            </footer>
          )}
          <div className="syncbar">
            <span className={"dot " + (s.syncError ? "red-dot" : "green")} />
            <span>
              {s.mode === "mock"
                ? "示範資料 · 不會寫入正式後台"
                : s.syncError
                  ? "同步異常"
                  : s.realtimeConnected
                    ? "即時同步已連線"
                    : "定期同步中（30 秒）"}
              {s.lastSync ? " · " + fmt(s.lastSync) : ""}
            </span>
            <button
              disabled={busy}
              title="立即同步"
              aria-label="立即同步"
              onClick={() => run("sync")}
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </>
      )}
      {countdownPicker && countdownPicker.scope === scopeKey(s) && (
        <Modal title="選擇倒數項目" onClose={() => setCountdownPicker(null)}>
          <p className="hint">
            可複選。優先依案件期限倒數；沒有期限時，依已啟用的提醒時間倒數。這只調整畫面，不會變更案件時間、緊急程度或通知。
          </p>
          <div className="countdown-picker-actions">
            <span>
              已選{" "}
              {
                open.filter((item) => countdownPicker.ids.includes(item.id))
                  .length
              }{" "}
              項
            </span>
            <button
              onClick={() =>
                setCountdownPicker({
                  ...countdownPicker,
                  ids: open.map((item) => item.id),
                })
              }
            >
              全選
            </button>
            <button
              onClick={() =>
                setCountdownPicker({ ...countdownPicker, ids: [] })
              }
            >
              全部取消
            </button>
          </div>
          <div className="countdown-picker-list">
            {open.map((item) => {
              const target = countdownTarget(item);
              return (
                <label className="countdown-choice" key={item.id}>
                  <input
                    type="checkbox"
                    aria-label={`倒數：${item.ticketNumber || item.paymentNumber || item.caseCode}`}
                    checked={countdownPicker.ids.includes(item.id)}
                    onChange={(event) =>
                      setCountdownPicker({
                        ...countdownPicker,
                        ids: event.target.checked
                          ? [...new Set([...countdownPicker.ids, item.id])]
                          : countdownPicker.ids.filter((id) => id !== item.id),
                      })
                    }
                  />
                  <span>
                    <strong>
                      {types[item.caseType || "other"]}
                      {item.fb ? " · " + item.fb : ""}
                    </strong>
                    <span className="identifier">
                      {item.ticketNumber || item.paymentNumber || item.caseCode}
                    </span>
                    <small>
                      {target
                        ? `${target.label}：${fmt(target.at)}`
                        : "待設定期限或啟用提醒"}
                    </small>
                  </span>
                </label>
              );
            })}
          </div>
          {!open.length && <p className="hint">目前沒有未完成項目。</p>}
          {error && (
            <p className="late" role="alert">
              {error}
            </p>
          )}
          <button
            className="primary full"
            disabled={busy}
            onClick={async () => {
              const ids = [
                ...new Set([
                  ...countdownSelection(s).filter(
                    (id) => !open.some((item) => item.id === id),
                  ),
                  ...countdownPicker.ids.filter((id) =>
                    open.some((item) => item.id === id),
                  ),
                ]),
              ];
              if (
                await run("settings", {
                  ...s.settings,
                  countdownCases: {
                    ...(s.settings.countdownCases ?? {}),
                    [countdownPicker.scope]: ids,
                  },
                  _scope: countdownPicker.scope,
                })
              ) {
                setCountdownPicker(null);
                setMessage(`已更新 ${ids.length} 項倒數`);
              }
            }}
          >
            儲存倒數選擇
          </button>
        </Modal>
      )}
      {draft && (
        <Modal
          title={step ? "確認案件與提醒" : "貼上 LINE 公版"}
          onClose={() => setDraft(null)}
        >
          {!step ? (
            <>
              <p className="hint">
                只處理你主動貼上的文字，不讀取 LINE 聊天紀錄。
              </p>
              <label>
                LINE 訊息
                <textarea
                  autoFocus
                  rows={12}
                  value={raw}
                  onChange={(e) => {
                    setRaw(e.target.value);
                    setDraft(parseLine(e.target.value));
                  }}
                  placeholder={
                    "【問題件協助】\n工單號碼：\nFB：\n付款編號：\n狀況："
                  }
                />
              </label>
              <p className="hint">
                已辨識：
                {draft.templateType === "shopping_credit"
                  ? "購物金急件（預設高緊急）"
                  : "問題公版"}
                。日期文字請在下一步確認。
              </p>
              <button className="primary full" onClick={() => setStep(true)}>
                辨識並確認資料 <ChevronRight size={15} />
              </button>
            </>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (await run("create", draft)) {
                  setDraft(null);
                  setMessage(
                    s.mode === "mock"
                      ? "已建立示範案件，僅存本機"
                      : "後台已儲存",
                  );
                }
              }}
            >
              <p className="hint">
                {s.mode === "mock"
                  ? "示範模式：這筆案件不會寫入正式後台。"
                  : "正式連線：確認後將新增至你的 Floot 帳號。"}
              </p>
              <label>
                案件類型
                <select
                  value={draft.caseType || "other"}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      caseType: e.target.value as Case["caseType"],
                    })
                  }
                >
                  {Object.entries(types).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              {(["ticketNumber", "paymentNumber", "fb", "cart"] as const).map(
                (k, i) => (
                  <label key={k}>
                    {
                      [
                        "工單號碼（可留空）",
                        "付款編號／付款單號",
                        "FB 名稱",
                        "購物車／場次",
                      ][i]
                    }
                    <input
                      value={draft[k] || ""}
                      onChange={(e) =>
                        setDraft({ ...draft, [k]: e.target.value })
                      }
                    />
                  </label>
                ),
              )}
              <label>
                聯絡平台
                <select
                  value={draft.channel || ""}
                  onChange={(e) =>
                    setDraft({ ...draft, channel: e.target.value || null })
                  }
                >
                  <option value="">未填寫</option>
                  <option>LINE</option>
                  <option>FB</option>
                </select>
              </label>
              {draft.templateType === "shopping_credit" && (
                <label>
                  應入購物金（僅記錄，不會入帳）
                  <input
                    type="number"
                    min="0"
                    max="1000000"
                    value={draft.amount ?? ""}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        amount: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                  />
                </label>
              )}
              <label>
                緊急程度
                <select
                  value={draft.priority || "medium"}
                  onChange={(e) =>
                    setDraft({ ...draft, priority: e.target.value })
                  }
                >
                  <option value="high">高緊急</option>
                  <option value="medium">中</option>
                  <option value="low">低</option>
                </select>
              </label>
              <label>
                狀況
                <textarea
                  rows={3}
                  value={draft.situation || ""}
                  onChange={(e) =>
                    setDraft({ ...draft, situation: e.target.value })
                  }
                />
              </label>
              {draft.desiredReplyText && (
                <p className="hint">
                  希望回覆時間原文：{draft.desiredReplyText}
                  （請自行確認下方期限）
                </p>
              )}
              <label>
                案件截止時間 · 台灣時間
                <input
                  type="datetime-local"
                  disabled={s.mode === "live"}
                  value={localInput(draft.deadlineAt || null)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      deadlineAt: fromInput(e.target.value),
                    })
                  }
                />
              </label>
              {s.mode === "live" && (
                <p className="hint">
                  後台尚不支援獨立截止時間；本版不會偽造同步。
                </p>
              )}
              <label>
                下一次提醒 · 台灣時間
                <input
                  type="datetime-local"
                  value={localInput(draft.reminderAt || null)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      reminderAt: fromInput(e.target.value),
                      reminderEnabled: !!e.target.value,
                    })
                  }
                />
              </label>
              <label>
                下一步
                <input
                  value={draft.nextStep || ""}
                  onChange={(e) =>
                    setDraft({ ...draft, nextStep: e.target.value })
                  }
                />
              </label>
              {error && (
                <p className="late" role="alert">
                  {error}
                </p>
              )}
              <button className="primary full" disabled={busy}>
                {busy ? "正在儲存…" : "建立案件"}
              </button>
            </form>
          )}
        </Modal>
      )}
      {c && selected !== null && (
        <Modal title="案件提醒" onClose={() => setSelected(null)}>
          <span className="tag neutral">{c.caseCode}</span>
          <h2>
            {types[c.caseType || "other"]} · {c.fb || "未填姓名"}
          </h2>
          <p className="identifier">{c.ticketNumber || c.paymentNumber}</p>
          {s.mode === "live" && (
            <p className="owner">
              負責人：{c.ownerName || "待確認"}
              {c.ownerUserId === s.userId ? "（我）" : ""}
            </p>
          )}
          <p className="situation">{c.situation}</p>
          {caseClock(c)}
          <p className="muted">案件截止時間：{fmt(c.deadlineAt)}</p>
          {s.mode === "mock" && (
            <label>
              調整案件期限 · 台灣時間
              <input
                type="datetime-local"
                value={localInput(c.deadlineAt)}
                disabled={busy || c.status === "completed"}
                onChange={(e) =>
                  run("change", {
                    id: c.id,
                    version: c.version,
                    changes: { deadlineAt: fromInput(e.target.value) },
                  })
                }
              />
            </label>
          )}
          <label>
            目前狀態
            <select
              value={c.status}
              disabled={busy}
              onChange={(e) =>
                run("change", {
                  id: c.id,
                  version: c.version,
                  changes: { status: e.target.value },
                })
              }
            >
              {Object.entries(statuses).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            緊急程度
            <select
              value={c.priority || "medium"}
              disabled={busy}
              onChange={(e) =>
                run("change", {
                  id: c.id,
                  version: c.version,
                  changes: { priority: e.target.value },
                })
              }
            >
              <option value="high">高緊急</option>
              <option value="medium">中</option>
              <option value="low">低</option>
            </select>
          </label>
          <h3>下一次提醒</h3>
          <p>{fmt(c.reminderAt)}</p>
          <div className="snooze">
            {[10, 30, 60].map((n) => (
              <button
                className="outline"
                key={n}
                disabled={busy || c.status === "completed"}
                onClick={() => run("snooze", { id: c.id, minutes: n })}
              >
                延後 {n === 60 ? "1 小時" : n + " 分"}
              </button>
            ))}
          </div>
          <label>
            自訂提醒 · 台灣時間
            <input
              type="datetime-local"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
          </label>
          <button
            className="outline full"
            disabled={busy || !custom || c.status === "completed"}
            onClick={() =>
              run("change", {
                id: c.id,
                version: c.version,
                changes: {
                  reminderAt: fromInput(custom),
                  reminderEnabled: true,
                },
              })
            }
          >
            儲存提醒時間
          </button>
          <p className="hint">
            延後提醒只修改 reminderAt，案件截止時間維持不變。
          </p>
          {error && (
            <p className="late" role="alert">
              {error}
            </p>
          )}
          <button
            className="primary full"
            onClick={() => run("open-web", { id: c.id })}
          >
            <ExternalLink size={14} />
            {s.mode === "mock" ? "開啟後台首頁" : "在完整後台開啟"}
          </button>
          {canDeleteCase(s, c) ? (
            deleteConfirm ? (
              <div className="delete-confirm" role="alert">
                <p>
                  永久刪除「{c.ticketNumber || c.paymentNumber || c.caseCode}
                  」及處理紀錄？
                  {s.mode === "live"
                    ? "後台與所有同事畫面也會移除，無法復原。"
                    : "此操作只刪除本機示範資料。"}
                </p>
                <button
                  className="danger full"
                  disabled={busy}
                  onClick={async () => {
                    if (await run("delete", { id: c.id, version: c.version })) {
                      setSelected(null);
                      setDeleteConfirm(false);
                    }
                  }}
                >
                  確認永久刪除
                </button>
                <button
                  className="outline full"
                  disabled={busy}
                  onClick={() => setDeleteConfirm(false)}
                >
                  取消刪除
                </button>
              </div>
            ) : (
              <button
                className="outline full danger-text"
                disabled={busy}
                onClick={() => setDeleteConfirm(true)}
              >
                <Trash2 size={14} />
                刪除案件
              </button>
            )
          ) : (
            <p className="hint">
              只有負責人或管理員可以刪除；其他同事仍可更新案件狀態。
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
