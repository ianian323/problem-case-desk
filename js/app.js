/**
 * 問題件助理｜網頁 DEMO 介面
 * 畫面只負責呈現與收集操作，所有規則都在 js/core（CaseService / parser / model）。
 */
(function () {
  'use strict';
  var PCD = window.PCD, T = PCD.time, M = PCD.model, P = PCD.parser;

  // ------------------------------------------------------------------ 基礎設定
  var SETTINGS_KEY = 'pcd.settings.v1';
  var UI_KEY = 'pcd.ui.v1';
  var DEFAULTS = Object.assign({}, T.DEFAULT_SETTINGS, { theme: 'system', sound: true, browserNotify: true });

  var storageOk = true;
  try { localStorage.setItem('pcd.probe', '1'); localStorage.removeItem('pcd.probe'); } catch (e) { storageOk = false; }
  var memStore = {};
  var storage = storageOk ? window.localStorage : {
    getItem: function (k) { return k in memStore ? memStore[k] : null; },
    setItem: function (k, v) { memStore[k] = String(v); }, removeItem: function (k) { delete memStore[k]; }
  };

  function loadJSON(k, d) { try { var v = JSON.parse(storage.getItem(k)); return v || d; } catch (e) { return d; } }
  var settings = Object.assign({}, DEFAULTS, loadJSON(SETTINGS_KEY, {}));
  function saveSettings() { storage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }

  var repo = new PCD.repository.LocalStorageRepository(storage);
  var svc = new PCD.CaseService(repo, { source: 'web', ownerId: 'demo-user' });
  if (repo.isEmpty()) repo.replaceAll(PCD.seed.build());
  var apiHandle = PCD.api.createHandler(function () { return svc; });

  var ui = Object.assign({ view: 'dashboard', sort: 'reminder', overdueFirst: true }, loadJSON(UI_KEY, {}));
  var state = {
    view: ui.view || 'dashboard',
    selectedId: ui.selectedId || null,
    q: '', priority: '', caseType: '', status: '',
    sort: ui.sort || 'reminder', overdueFirst: ui.overdueFirst !== false,
    historyFilter: 'all',
    dirty: false, detailVersion: null,
    activityQ: '', activityType: '',
    sidebarOpen: false
  };
  function saveUI() { storage.setItem(UI_KEY, JSON.stringify({ view: state.view, selectedId: state.selectedId, sort: state.sort, overdueFirst: state.overdueFirst })); }

  var VIEWS = {
    dashboard: { label: '工作總覽', icon: 'dashboard', sub: '今天要處理的事一眼看完' },
    all: { label: '全部案件', icon: 'inbox', sub: '所有追蹤中的問題件' },
    today: { label: '今日提醒', icon: 'bell', sub: '今天要回覆或追蹤的案件（含已逾期）' },
    overdue: { label: '已逾期', icon: 'alert', sub: '提醒時間已過、尚未處理完成' },
    waiting: { label: '等待回覆', icon: 'clock', sub: '等待倉庫、主管或其他單位回覆' },
    completed: { label: '已完成', icon: 'check', sub: '已完成的案件不會再提醒' },
    activity: { label: '處理紀錄', icon: 'history', sub: '所有案件的操作歷程' },
    settings: { label: '提醒設定', icon: 'settings', sub: '工作時間、通知與 DEMO 資料' }
  };
  var LIST_VIEWS = ['all', 'today', 'overdue', 'waiting', 'completed'];

  // ------------------------------------------------------------------ 小工具
  var ICONS = {
    dashboard: 'M3 3h7v9H3z M14 3h7v5h-7z M14 12h7v9h-7z M3 16h7v5H3z',
    inbox: 'M22 12h-6l-2 3h-4l-2-3H2 M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
    bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.94 1.94 0 0 0 3.4 0',
    alert: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z M12 8v4 M12 16h.01',
    clock: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z M12 6v6l4 2',
    check: 'M20 6 9 17l-5-5',
    checkCircle: 'M22 11.08V12a10 10 0 1 1-5.93-9.14 M22 4 12 14.01l-3-3',
    history: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8 M3 3v5h5 M12 7v5l4 2',
    settings: 'M4 21v-7 M4 10V3 M12 21v-9 M12 8V3 M20 21v-5 M20 12V3 M1 14h6 M9 8h6 M17 16h6',
    plus: 'M12 5v14 M5 12h14',
    clipboard: 'M9 2h6a1 1 0 0 1 1 1v2H8V3a1 1 0 0 1 1-1z M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2',
    sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M12 2v2 M12 20v2 M4.93 4.93l1.41 1.41 M17.66 17.66l1.41 1.41 M2 12h2 M20 12h2 M6.34 17.66l-1.41 1.41 M19.07 4.93l-1.41 1.41',
    moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z',
    x: 'M18 6 6 18 M6 6l12 12',
    search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z M21 21l-4.3-4.3',
    copy: 'M9 9h11v11H9z M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
    menu: 'M4 6h16 M4 12h16 M4 18h16',
    wand: 'M15 4V2 M15 16v-2 M8 9h2 M20 9h2 M17.8 11.8 19 13 M17.8 6.2 19 5 M3 21l9-9 M12.2 6.2 11 5',
    refresh: 'M3 12a9 9 0 0 1 15-6.7L21 8 M21 3v5h-5 M21 12a9 9 0 0 1-15 6.7L3 16 M3 21v-5h5',
    message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    flag: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z M4 22v-7',
    download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3',
    code: 'M16 18l6-6-6-6 M8 6l-6 6 6 6',
    snooze: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z M12 6v6l4 2 M16 2l3 3',
    info: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z M12 16v-4 M12 8h.01',
    save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z M17 21v-8H7v8 M7 3v5h8',
    reopen: 'M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5',
    monitor: 'M2 3h20v14H2z M8 21h8 M12 17v4'
  };
  function icon(name, cls) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true"><path d="' + (ICONS[name] || '') + '"/></svg>';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function dash() { return '<span class="muted">—</span>'; }
  function money(n) { return n == null || n === '' ? '' : '$' + Number(n).toLocaleString('zh-TW'); }

  function priorityBadge(p) {
    if (!p) return '<span class="badge b-none">未填</span>';
    return '<span class="badge b-' + p + '">' + (p === 'high' ? '<span class="bdot"></span>' : '') + M.priorityLabel(p) + '</span>';
  }
  function statusBadge(s) { return '<span class="badge s-' + s + '">' + esc(M.statusLabel(s)) + '</span>'; }
  function typeBadge(t) {
    if (!t) return '<span class="badge b-none">未填</span>';
    return '<span class="badge ' + (t === 'shopping_credit' ? 't-credit' : 't-type') + '">' + esc(M.caseTypeLabel(t)) + '</span>';
  }
  function templateTag(t) {
    if (t === 'shopping_credit') return '<span class="tag tag-credit">購物金急件</span>';
    if (t === 'problem') return '<span class="tag tag-problem">問題公版</span>';
    return '<span class="tag tag-ghost">手動</span>';
  }
  function idHtml(c) {
    if (c.ticketNumber) return '<span class="mono">' + esc(c.ticketNumber) + '</span>';
    return '<span class="mono">' + esc(c.caseId) + '</span><span class="tag tag-ghost" title="問題件助理自動產生的案件 ID，不是 R! 正式工單號碼">助手 ID</span>';
  }
  function reminderCell(c, now) {
    var st = M.reminderState(c, now);
    if (st === 'completed') return '<div class="rem none">已完成<small>' + (c.completedAt ? T.fmt(c.completedAt, 'smart') : '') + '</small></div>';
    if (st === 'none') return '<div class="rem none">未設定</div>';
    return '<div class="rem ' + st + '">' + (st === 'overdue' ? '已逾期 · ' : '') + T.fmt(c.reminderAt, 'smart') +
      '<small data-rel="' + esc(c.reminderAt) + '">' + T.relative(c.reminderAt, now) + '</small></div>';
  }

  // ------------------------------------------------------------------ Toast / Dialog
  function toast(msg, type, opts) {
    opts = opts || {};
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.innerHTML = (type === 'err' ? icon('alert') : icon('checkCircle')) + '<div>' + esc(msg) + '</div><button class="t-x" aria-label="關閉">' + icon('x', 'sm') + '</button>';
    $('#toasts').appendChild(el);
    el.querySelector('.t-x').onclick = function () { el.remove(); };
    setTimeout(function () { el.remove(); }, opts.ms || (type === 'err' ? 6000 : 3200));
  }

  function reminderToast(c, info) {
    var el = document.createElement('div');
    el.className = 'toast reminder';
    el.innerHTML =
      '<div class="t-title">' + icon('bell') + '<span>' + esc(info.title) + '</span><button class="t-x" aria-label="關閉">' + icon('x', 'sm') + '</button></div>' +
      '<div class="t-body">' + esc(info.body).replace(/\n/g, '<br>') + '</div>' +
      (info.isTest ? '<div class="t-body muted">這是測試通知，不會寫入任何案件。</div>' :
        '<div class="t-acts"><button class="btn sm primary" data-t="open">開啟案件</button><button class="btn sm" data-t="30">延後 30 分</button><button class="btn sm" data-t="60">延後 1 小時</button></div>');
    $('#toasts').appendChild(el);
    el.querySelector('.t-x').onclick = function () { el.remove(); };
    $$('[data-t]', el).forEach(function (b) {
      b.onclick = function () {
        var a = b.getAttribute('data-t');
        if (a === 'open') openCase(c.caseId);
        else doSnooze(c.caseId, +a);
        el.remove();
      };
    });
    if (info.isTest) setTimeout(function () { el.remove(); }, 8000);
  }

  function dialog(o) {
    // o: { title, body(html), okLabel, cancelLabel, danger, size, onOk(root) → false 可阻止關閉, onMount }
    return new Promise(function (resolve) {
      var root = $('#modal-root');
      var wrap = document.createElement('div');
      wrap.className = 'overlay';
      wrap.innerHTML = '<div class="modal ' + (o.size || 'small') + '" role="dialog" aria-modal="true">' +
        '<div class="modal-h"><h3>' + esc(o.title) + '</h3><span class="spacer"></span><button class="icon-btn" data-x aria-label="關閉">' + icon('x') + '</button></div>' +
        '<div class="modal-b">' + o.body + '</div>' +
        '<div class="modal-f"><span class="spacer"></span>' +
        (o.cancelLabel === false ? '' : '<button class="btn" data-x>' + esc(o.cancelLabel || '取消') + '</button>') +
        '<button class="btn ' + (o.danger ? 'danger-outline' : 'primary') + '" data-ok>' + esc(o.okLabel || '確定') + '</button></div></div>';
      root.appendChild(wrap);
      function close(v) { wrap.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); }
      function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(false); } }
      document.addEventListener('keydown', onKey, true);
      $$('[data-x]', wrap).forEach(function (b) { b.onclick = function () { close(false); }; });
      wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) close(false); });
      wrap.querySelector('[data-ok]').onclick = function () {
        var r = o.onOk ? o.onOk(wrap) : true;
        if (r !== false) close(r === undefined ? true : r);
      };
      if (o.onMount) o.onMount(wrap);
      var f = wrap.querySelector('[data-autofocus]') || wrap.querySelector('[data-ok]');
      if (f) f.focus();
    });
  }
  function confirmBox(title, msg, okLabel, danger) {
    return dialog({ title: title, body: '<p style="margin:0;line-height:1.7">' + msg + '</p>', okLabel: okLabel, danger: danger });
  }

  function copyText(text) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) { }
      ta.remove(); return ok;
    }
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }

  // ------------------------------------------------------------------ 資料查詢
  function allCases() { return svc.list(); }
  function counts(now) {
    var c = { open: 0, today: 0, todayAll: 0, overdue: 0, waiting: 0, completed: 0, completedToday: 0, high: 0, pending: 0 };
    allCases().forEach(function (x) {
      var st = M.reminderState(x, now);
      if (x.status === 'completed') {
        c.completed++;
        if (x.completedAt && T.isSameDay(T.parse(x.completedAt), now)) c.completedToday++;
        return;
      }
      c.open++;
      if (x.status === 'pending') c.pending++;
      if (x.priority === 'high') c.high++;
      if (st === 'overdue') c.overdue++;
      if (st === 'today') c.today++;
      if (st === 'today' || st === 'overdue') c.todayAll++;
      if (M.isWaiting(x.status)) c.waiting++;
    });
    return c;
  }

  function viewFilter(view, c, now) {
    var st = M.reminderState(c, now);
    switch (view) {
      case 'today': return st === 'today' || st === 'overdue';
      case 'overdue': return st === 'overdue';
      case 'waiting': return M.isWaiting(c.status);
      case 'completed': return c.status === 'completed';
      default: return true;
    }
  }

  function filteredCases(now) {
    var q = state.q.trim().toLowerCase();
    var list = allCases().filter(function (c) {
      if (!viewFilter(state.view, c, now)) return false;
      if (state.priority && (c.priority || 'none') !== state.priority) return false;
      if (state.caseType && c.caseType !== state.caseType) return false;
      if (state.status === 'open' && c.status === 'completed') return false;
      if (state.status && state.status !== 'open' && c.status !== state.status) return false;
      if (q) {
        var hay = [c.caseId, c.ticketNumber, c.paymentNumber, c.fb, c.cart, c.situation, c.notes, c.nextStep, c.desiredReplyText].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    return sortCases(list, now);
  }

  function sortCases(list, now) {
    function remMs(c) { return c.status !== 'completed' && c.reminderEnabled && c.reminderAt ? T.parse(c.reminderAt) : Infinity; }
    return list.slice().sort(function (a, b) {
      var ad = a.status === 'completed' ? 1 : 0, bd = b.status === 'completed' ? 1 : 0;
      if (ad !== bd && state.view !== 'completed') return ad - bd;
      if (state.overdueFirst) {
        var ao = M.reminderState(a, now) === 'overdue' ? 0 : 1, bo = M.reminderState(b, now) === 'overdue' ? 0 : 1;
        if (ao !== bo) return ao - bo;
      }
      switch (state.sort) {
        case 'updated': return T.parse(b.updatedAt) - T.parse(a.updatedAt);
        case 'created': return T.parse(b.createdAt) - T.parse(a.createdAt);
        case 'priority': return (M.priorityRank(b.priority) - M.priorityRank(a.priority)) || (remMs(a) - remMs(b));
        default: {
          var d = remMs(a) - remMs(b);
          if (d !== 0 && !isNaN(d)) return d;
          return (M.priorityRank(b.priority) - M.priorityRank(a.priority)) || (T.parse(b.updatedAt) - T.parse(a.updatedAt));
        }
      }
    });
  }

  function nextReminder(now) {
    var up = allCases().filter(function (c) { return c.status !== 'completed' && c.reminderEnabled && c.reminderAt && T.parse(c.reminderAt) > now; });
    up.sort(function (a, b) { return T.parse(a.reminderAt) - T.parse(b.reminderAt); });
    return up;
  }

  // ------------------------------------------------------------------ Sidebar / Topbar
  function renderSidebar() {
    var now = T.now(), k = counts(now);
    var badge = {
      all: k.open ? '<span class="nav-count">' + k.open + '</span>' : '',
      today: k.todayAll ? '<span class="nav-count warn">' + k.todayAll + '</span>' : '',
      overdue: k.overdue ? '<span class="nav-count danger">' + k.overdue + '</span>' : '',
      waiting: k.waiting ? '<span class="nav-count">' + k.waiting + '</span>' : ''
    };
    function item(v) {
      var d = VIEWS[v];
      return '<button class="nav-item ' + (state.view === v ? 'active' : '') + '" data-action="nav" data-view="' + v + '" title="' + d.label + '">' +
        icon(d.icon) + '<span class="lbl">' + d.label + '</span>' + (badge[v] || '') + '</button>';
    }
    $('#sidebar').innerHTML =
      '<div class="brand"><div class="brand-mark">問</div><div><div class="brand-name">問題件助理</div><div class="brand-sub">Problem Case Desk</div></div></div>' +
      '<nav class="nav">' + item('dashboard') +
      '<div class="nav-group">案件</div>' + ['all', 'today', 'overdue', 'waiting', 'completed'].map(item).join('') +
      '<div class="nav-group">紀錄與設定</div>' + item('activity') + item('settings') + '</nav>' +
      '<div class="side-foot"><span class="storage-pill" title="資料只存在這台電腦的瀏覽器中">DEMO 儲存</span>' +
      '<div class="txt" style="margin-top:6px">資料存在本機瀏覽器，全部為虛構示範資料。</div></div>';
    if (state.sidebarOpen) $('#sidebar').classList.add('open'); else $('#sidebar').classList.remove('open');
  }

  function renderTopbar() {
    var now = T.now(), k = counts(now), v = VIEWS[state.view];
    var nx = nextReminder(now)[0];
    var theme = document.documentElement.getAttribute('data-theme');
    $('#topbar').innerHTML =
      '<button class="icon-btn menu-btn" data-action="toggle-sidebar" aria-label="開啟選單">' + icon('menu') + '</button>' +
      '<div style="min-width:0"><div class="page-title">' + v.label + '</div><div class="page-sub">' + v.sub + '</div></div>' +
      '<span class="spacer"></span>' +
      '<button class="next-pill" data-action="' + (nx ? 'open-case' : 'nav') + '" data-id="' + (nx ? nx.caseId : '') + '" data-view="today" title="下一個提醒">' + icon('clock', 'sm') +
      '<span class="np-text">' + (nx ? '下一個提醒 <b>' + T.fmt(nx.reminderAt, 'smart') + '</b> · <span data-rel="' + nx.reminderAt + '">' + T.relative(nx.reminderAt, now) + '</span>' : '沒有排定中的提醒') + '</span></button>' +
      '<button class="icon-btn" data-action="bell" aria-label="到期提醒" title="到期提醒">' + icon('bell') + (k.overdue ? '<span class="dot">' + k.overdue + '</span>' : '') + '</button>' +
      '<button class="icon-btn" data-action="theme" aria-label="切換深淺色" title="切換深淺色">' + icon(theme === 'dark' ? 'sun' : 'moon') + '</button>' +
      '<button class="btn primary lg btn-paste" data-action="paste" title="貼上 LINE 案件（也可以直接在頁面按 Ctrl+V）">' + icon('plus') + '<span class="bp-text">貼上 LINE 案件</span></button>';
  }

  // ------------------------------------------------------------------ Dashboard
  function miniItem(c, now, right) {
    return '<li data-action="open-case" data-id="' + esc(c.caseId) + '">' +
      '<div class="mini-main"><div class="mini-title">' + (c.priority === 'high' && c.status !== 'completed' ? '<span class="urgent-flag" title="高優先">' + icon('flag', 'sm') + '</span>' : '') + idHtml(c) + ' ' + typeBadge(c.caseType) + '</div>' +
      '<div class="mini-sub">' + esc([c.fb, c.cart].filter(Boolean).join(' · ') || '—') + (c.nextStep ? ' ｜ 下一步：' + esc(c.nextStep) : '') + '</div></div>' +
      '<div class="mini-right">' + (right || reminderCell(c, now)) + '</div></li>';
  }

  function renderDashboard() {
    var now = T.now(), k = counts(now), list = allCases();
    var open = list.filter(function (c) { return c.status !== 'completed'; });
    var priority = open.filter(function (c) {
      var st = M.reminderState(c, now);
      return st === 'overdue' || st === 'today' || c.priority === 'high';
    });
    priority.sort(function (a, b) {
      var sa = M.reminderState(a, now), sb = M.reminderState(b, now);
      var ra = { overdue: 0, today: 1 }[sa], rb = { overdue: 0, today: 1 }[sb];
      ra = ra == null ? 2 : ra; rb = rb == null ? 2 : rb;
      if (ra !== rb) return ra - rb;
      var pa = M.priorityRank(b.priority) - M.priorityRank(a.priority);
      if (pa) return pa;
      return (a.reminderAt ? T.parse(a.reminderAt) : Infinity) - (b.reminderAt ? T.parse(b.reminderAt) : Infinity);
    });
    var recent = list.slice().sort(function (a, b) { return T.parse(b.createdAt) - T.parse(a.createdAt); }).slice(0, 5);
    var waiting = open.filter(function (c) { return M.isWaiting(c.status); });
    var upcoming = nextReminder(now);
    var nx = upcoming[0];
    var greet = T.parts(now).h < 12 ? '早安' : (T.parts(now).h < 18 ? '午安' : '辛苦了');

    function stat(cls, ic, label, num, foot, action, extra) {
      return '<button class="stat ' + cls + '" data-action="' + action + '" ' + (extra || '') + '>' +
        '<div class="s-top"><span class="s-ic">' + icon(ic) + '</span>' + label + '</div>' +
        '<div class="s-num">' + num + '</div><div class="s-foot">' + foot + '</div></button>';
    }
    function waitingSince(c) {
      for (var i = c.history.length - 1; i >= 0; i--) if (c.history[i].toStatus === c.status) return T.parse(c.history[i].at);
      return T.parse(c.updatedAt);
    }

    $('#view').innerHTML = '<div class="view-scroll">' +
      '<div class="dash-head"><div><h2>' + greet + '，今天也一起把問題件清乾淨</h2><p>' + T.fmt(now, 'fullwd') + '（台灣時間）· 點擊卡片可直接篩選案件</p></div></div>' +
      '<div class="stats">' +
      stat('k-open', 'inbox', '待處理案件', k.open, '其中 ' + k.pending + ' 筆尚未開始 · ' + k.high + ' 筆高優先', 'stat', 'data-view="all" data-status="open"') +
      stat('k-today', 'bell', '今日到期', k.today, '今天稍後要回覆或追蹤', 'stat', 'data-view="today"') +
      stat('k-overdue ' + (k.overdue ? 'has' : ''), 'alert', '已逾期', k.overdue, k.overdue ? '提醒已過，請優先處理' : '目前沒有逾期案件', 'stat', 'data-view="overdue"') +
      stat('k-done', 'checkCircle', '已完成', k.completed, '今天完成 ' + k.completedToday + ' 筆', 'stat', 'data-view="completed"') +
      '</div>' +
      '<div class="dash-grid">' +
      '<div style="display:flex;flex-direction:column;gap:14px;min-width:0">' +
      '<section class="panel"><div class="panel-h">' + icon('flag') + '今日優先處理<span class="right"><button class="btn sm ghost" data-action="nav" data-view="today">查看今日提醒</button></span></div>' +
      (priority.length ? '<ul class="mini-list">' + priority.slice(0, 7).map(function (c) { return miniItem(c, now); }).join('') + '</ul>' :
        '<div class="empty">' + icon('checkCircle') + '<h4>今天沒有急件或到期案件</h4>可以從右上角貼上新的 LINE 案件</div>') + '</section>' +
      '<section class="panel"><div class="panel-h">' + icon('message') + '最近收到的案件<span class="right"><button class="btn sm ghost" data-action="nav" data-view="all">全部案件</button></span></div>' +
      '<ul class="mini-list">' + recent.map(function (c) { return miniItem(c, now, '<div class="rem none">' + statusBadge(c.status) + '<small>收到 ' + T.fmt(c.createdAt, 'smart') + '</small></div>'); }).join('') + '</ul></section>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:14px;min-width:0">' +
      '<section class="panel"><div class="panel-h">' + icon('clock') + '下一個提醒時間</div><div class="next-big">' +
      (nx ? '<div class="next-time">' + T.fmt(nx.reminderAt, 'smart') + '</div><div class="next-rel" data-rel="' + nx.reminderAt + '">' + T.relative(nx.reminderAt, now) + '</div>' +
        '<div class="next-case" data-action="open-case" data-id="' + esc(nx.caseId) + '"><div class="mini-title">' + idHtml(nx) + ' ' + typeBadge(nx.caseType) + ' ' + priorityBadge(nx.priority) + '</div><div class="mini-sub">' + esc(nx.fb || '') + (nx.nextStep ? ' ｜ ' + esc(nx.nextStep) : '') + '</div></div>' +
        (upcoming.length > 1 ? '<div class="mini-sub" style="margin-top:10px">之後還有 ' + (upcoming.length - 1) + ' 個提醒：' + upcoming.slice(1, 4).map(function (c) { return T.fmt(c.reminderAt, 'smart'); }).join('、') + '</div>' : '')
        : '<div class="muted">目前沒有排定中的提醒。</div>') +
      '<div class="notice warn" style="margin-top:12px">' + icon('info', 'sm') + '<div>網頁 DEMO 只在<b>頁面開著</b>時提醒；關閉網頁後不保證提醒。正式 Windows 背景通知由桌面 APP 負責。</div></div>' +
      '</div></section>' +
      '<section class="panel"><div class="panel-h">' + icon('clock') + '等待其他單位回覆<span class="right"><button class="btn sm ghost" data-action="nav" data-view="waiting">查看全部</button></span></div>' +
      (waiting.length ? '<ul class="mini-list">' + waiting.map(function (c) {
        return miniItem(c, now, '<div class="rem none">' + statusBadge(c.status) + '<small>已等待 ' + T.relative(waitingSince(c), now).replace('已逾期 ', '') + '</small></div>');
      }).join('') + '</ul>' : '<div class="empty" style="padding:30px">' + '<h4>沒有等待中的案件</h4></div>') + '</section>' +
      '</div></div></div>';
  }

  // ------------------------------------------------------------------ 案件列表
  function selectOptions(list, cur, allLabel, extra) {
    return '<option value="">' + allLabel + '</option>' + (extra || '') + list.map(function (x) {
      return '<option value="' + x.code + '"' + (cur === x.code ? ' selected' : '') + '>' + x.label + '</option>';
    }).join('');
  }

  function renderListView() {
    var view = $('#view');
    if (!view.querySelector('.split') || view.getAttribute('data-for') !== 'list') {
      view.setAttribute('data-for', 'list');
      view.innerHTML = '<div class="split"><section class="list-pane">' +
        '<div class="toolbar" id="toolbar"></div><div class="filter-chip-row" id="chiprow"></div>' +
        '<div class="table" id="table" role="table"></div></section>' +
        '<aside class="detail-pane" id="detail" aria-label="案件詳細資訊"></aside></div>';
      renderToolbar();
      state.detailVersion = null;
    }
    renderChipRow();
    renderTable();
    renderDetail(false);
  }

  function renderToolbar() {
    $('#toolbar').innerHTML =
      '<div class="top-search" style="margin:0;max-width:340px">' + icon('search', 'sm') +
      '<input id="q" type="search" placeholder="搜尋工單、付款編號、FB、購物車、狀況…" value="' + esc(state.q) + '" aria-label="搜尋案件"></div>' +
      '<select class="select" id="f-priority" aria-label="緊急程度">' + selectOptions(M.PRIORITIES, state.priority, '全部緊急程度', '<option value="none"' + (state.priority === 'none' ? ' selected' : '') + '>未填</option>') + '</select>' +
      '<select class="select" id="f-type" aria-label="案件類型">' + selectOptions(M.CASE_TYPES, state.caseType, '全部類型') + '</select>' +
      '<select class="select" id="f-status" aria-label="處理狀態">' + selectOptions(M.STATUSES, state.status, '全部狀態', '<option value="open"' + (state.status === 'open' ? ' selected' : '') + '>未完成</option>') + '</select>' +
      '<select class="select" id="f-sort" aria-label="排序">' +
      [['reminder', '依提醒時間'], ['updated', '依最新更新'], ['created', '依收到時間'], ['priority', '依緊急程度']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>' +
      '<label class="switch" title="逾期案件固定排在最前面"><input type="checkbox" id="f-overdue"' + (state.overdueFirst ? ' checked' : '') + '>逾期置頂</label>' +
      '<span class="count" id="count"></span>';
    var q = $('#q');
    q.addEventListener('input', function () { state.q = q.value; renderTable(); renderChipRow(); });
    $('#f-priority').onchange = function (e) { state.priority = e.target.value; renderTable(); renderChipRow(); };
    $('#f-type').onchange = function (e) { state.caseType = e.target.value; renderTable(); renderChipRow(); };
    $('#f-status').onchange = function (e) { state.status = e.target.value; renderTable(); renderChipRow(); };
    $('#f-sort').onchange = function (e) { state.sort = e.target.value; saveUI(); renderTable(); };
    $('#f-overdue').onchange = function (e) { state.overdueFirst = e.target.checked; saveUI(); renderTable(); };
  }

  function renderChipRow() {
    var row = $('#chiprow'); if (!row) return;
    var active = [];
    if (state.q) active.push('搜尋「' + esc(state.q) + '」');
    if (state.priority) active.push('緊急程度：' + (state.priority === 'none' ? '未填' : M.priorityLabel(state.priority)));
    if (state.caseType) active.push('類型：' + M.caseTypeLabel(state.caseType));
    if (state.status) active.push('狀態：' + (state.status === 'open' ? '未完成' : M.statusLabel(state.status)));
    if (!active.length) { row.style.display = 'none'; return; }
    row.style.display = '';
    row.innerHTML = '篩選中：' + active.map(function (a) { return '<span class="badge t-type">' + a + '</span>'; }).join('') +
      '<button class="btn sm ghost" data-action="clear-filters">清除篩選</button>';
  }

  function renderTable() {
    var now = T.now();
    var list = filteredCases(now);
    var el = $('#table'); if (!el) return;
    $('#count').textContent = '共 ' + list.length + ' 筆';
    if (!list.length) {
      var msg = { overdue: ['沒有逾期案件', '做得好！所有提醒都在時間內處理。'], today: ['今天沒有要提醒的案件', '可以處理其他待辦，或貼上新的 LINE 案件。'], waiting: ['沒有等待回覆的案件', ''], completed: ['還沒有完成的案件', ''] }[state.view] || ['找不到符合條件的案件', '試試調整搜尋或篩選條件。'];
      el.innerHTML = '<div class="empty">' + icon('inbox') + '<h4>' + msg[0] + '</h4>' + msg[1] + '</div>';
      return;
    }
    el.innerHTML = '<div class="thead" role="row"><div>工單號碼／案件 ID</div><div>FB</div><div>購物車／場次</div><div>類型</div><div>緊急</div><div>狀態</div><div>下次提醒</div><div>最後更新</div></div>' +
      list.map(function (c) {
        var st = M.reminderState(c, now);
        var cls = ['row'];
        if (c.caseId === state.selectedId) cls.push('selected');
        if (st === 'overdue') cls.push('is-overdue');
        if (c.status === 'completed') cls.push('is-done');
        return '<div class="' + cls.join(' ') + '" role="row" tabindex="0" data-action="select" data-id="' + esc(c.caseId) + '">' +
          '<div class="cell"><div class="id-main">' + (c.priority === 'high' && c.status !== 'completed' ? '<span class="urgent-flag" title="高優先">' + icon('flag', 'sm') + '</span>' : '') + idHtml(c) + '</div>' +
          '<div class="id-sub">' + templateTag(c.templateType) + (c.paymentNumber ? '<span class="mono">' + esc(c.paymentNumber) + '</span>' : '') + '</div></div>' +
          '<div class="cell">' + (esc(c.fb) || dash()) + (c.cart ? '<div class="id-sub cart-sub">' + esc(c.cart) + '</div>' : '') + '</div>' +
          '<div class="cell">' + (esc(c.cart) || dash()) + '</div>' +
          '<div class="cell">' + typeBadge(c.caseType) + '</div>' +
          '<div class="cell">' + priorityBadge(c.priority) + '</div>' +
          '<div class="cell">' + statusBadge(c.status) + '</div>' +
          '<div class="cell">' + reminderCell(c, now) + '</div>' +
          '<div class="cell muted" style="font-size:12.5px">' + T.fmt(c.updatedAt, 'smart') + '</div></div>';
      }).join('');
  }

  // ------------------------------------------------------------------ 案件詳細
  function quickChips(prefix) {
    return '<div class="chips">' + T.QUICK_OPTIONS.map(function (o) {
      return '<button type="button" class="chip" data-action="' + prefix + '" data-quick="' + o.key + '">' + o.label + '</button>';
    }).join('') + '</div>';
  }

  function optionList(list, cur, emptyLabel) {
    return (emptyLabel ? '<option value="">' + emptyLabel + '</option>' : '') + list.map(function (x) {
      return '<option value="' + x.code + '"' + (x.code === cur ? ' selected' : '') + '>' + x.label + '</option>';
    }).join('');
  }

  function historyHtml(c) {
    var items = c.history.slice().reverse();
    if (state.historyFilter === 'reminder') items = items.filter(function (h) { return M.REMINDER_ACTIONS.indexOf(h.action) >= 0; });
    if (!items.length) return '<div class="muted" style="font-size:13px">沒有符合的歷程。</div>';
    return '<ul class="timeline">' + items.map(function (h) {
      var act = h.actionLabel || M.HISTORY_ACTIONS[h.action] || h.action;
      if (h.action === 'status_changed' || h.action === 'reopened') act += '：' + M.statusLabel(h.fromStatus) + ' → ' + M.statusLabel(h.toStatus);
      if (h.action === 'created') act += '（' + M.statusLabel(h.toStatus) + '）';
      return '<li><span class="tdot ' + h.action + '"></span><div class="tl-head"><span class="tl-time">' + T.fmt(h.at, 'short') + '</span><span class="tl-act">' + esc(act) + '</span>' +
        (h.source && h.source !== 'web' ? '<span class="tl-src">' + esc(h.source) + '</span>' : '') + '</div>' +
        (h.note ? '<div class="tl-note' + (h.action === 'message_appended' ? ' raw-note' : '') + '">' + esc(h.note) + '</div>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  function renderDetail(force) {
    var pane = $('#detail'); if (!pane) return;
    var c = state.selectedId ? repo.get(state.selectedId) : null;
    if (!c) {
      state.selectedId = null; state.dirty = false; state.detailVersion = null;
      pane.classList.remove('open');
      pane.innerHTML = '<div class="detail-empty"><div>' + icon('inbox') + '<h4 style="margin:8px 0 4px;color:var(--text-2)">選擇一筆案件查看詳細資訊</h4>' +
        '<div style="font-size:13px">或按右上角「貼上 LINE 案件」建立新案件<br>也可以在頁面上直接按 <span class="kbd">Ctrl</span>+<span class="kbd">V</span></div></div></div>';
      return;
    }
    var stamp = c.caseId + ':' + c.version + ':' + c.lastNotifiedKey;
    if (!force && state.detailVersion === stamp) { updateRelTimes(pane); return; }
    if (!force && state.dirty && state.detailVersion && state.detailVersion.split(':')[0] === c.caseId) {
      // 編輯中的案件被其他分頁 / 桌面 APP 修改：不覆蓋使用者輸入，只提示
      var n = $('#ext-change', pane); if (n) n.style.display = 'flex';
      return;
    }
    state.detailVersion = stamp;
    state.dirty = false;
    var now = T.now();
    var rs = M.reminderState(c, now);
    var done = c.status === 'completed';
    var remMs = c.reminderAt ? T.parse(c.reminderAt) : NaN;
    var remText = {
      overdue: icon('alert', 'sm') + '提醒已到期：' + T.fmt(c.reminderAt, 'fullwd') + '（<span data-rel="' + c.reminderAt + '">' + T.relative(c.reminderAt, now) + '</span>）',
      today: icon('bell', 'sm') + '今天 ' + T.fmt(c.reminderAt, 'time') + ' 提醒（<span data-rel="' + c.reminderAt + '">' + T.relative(c.reminderAt, now) + '</span>）',
      upcoming: icon('clock', 'sm') + T.fmt(c.reminderAt, 'fullwd') + ' 提醒（<span data-rel="' + c.reminderAt + '">' + T.relative(c.reminderAt, now) + '</span>）',
      none: icon('clock', 'sm') + '尚未設定提醒',
      completed: icon('checkCircle', 'sm') + '案件已完成，不會再提醒。重新開啟後可重新設定。'
    }[rs];
    var isCredit = c.templateType === 'shopping_credit' || c.caseType === 'shopping_credit' || c.amount != null;

    pane.innerHTML =
      '<div class="detail-head" id="dhead">' +
      '<div class="dh-row"><div style="flex:1;min-width:0"><div class="dh-id">' + idHtml(c) +
      '<button class="icon-btn" style="width:28px;height:28px" data-action="copy-id" title="複製識別碼">' + icon('copy', 'sm') + '</button></div>' +
      '<div class="dh-meta">' + (c.ticketNumber ? '助手案件 ID <span class="mono">' + esc(c.caseId) + '</span> · ' : '無 R! 工單號碼 · ') + '建立 ' + T.fmt(c.createdAt, 'short') + ' · 更新 ' + T.fmt(c.updatedAt, 'short') + ' · v' + c.version + '</div></div>' +
      '<button class="icon-btn detail-close" data-action="close-detail" aria-label="關閉詳細資訊">' + icon('x') + '</button></div>' +
      '<div class="dh-badges">' + templateTag(c.templateType) + typeBadge(c.caseType) + priorityBadge(c.priority) + statusBadge(c.status) + '</div>' +
      '<div class="dh-actions">' +
      '<button class="btn primary" data-action="save" id="btn-save" disabled title="Ctrl+S">' + icon('save', 'sm') + '儲存變更</button>' +
      (done ? '<button class="btn" data-action="reopen">' + icon('reopen', 'sm') + '重新開啟</button>' :
        '<button class="btn" data-action="snooze" data-min="30">' + icon('snooze', 'sm') + '30 分鐘後提醒</button>' +
        '<button class="btn" data-action="snooze" data-min="60">1 小時後提醒</button>' +
        '<button class="btn success" data-action="complete">' + icon('check', 'sm') + '標記完成</button>') +
      '<button class="btn ghost" data-action="copy-summary" title="複製給前鋒客服的處理進度">' + icon('clipboard', 'sm') + '複製案件摘要</button>' +
      '</div>' +
      '<div class="dirty-note">' + icon('info', 'sm') + '有尚未儲存的變更</div>' +
      '<div class="notice warn" id="ext-change" style="display:none;margin-top:8px">' + icon('info', 'sm') + '<div>此案件已在其他分頁更新。<button class="btn sm" data-action="reload-detail">放棄我的修改並重新載入</button></div></div>' +
      '</div>' +
      '<div class="detail-body" id="dbody">' +
      // ---- 上：案件資料
      '<section class="card"><div class="card-h">' + icon('inbox', 'sm') + '案件資料<span class="right muted" style="font-size:11.5px">可修正辨識結果，修改會留下歷程</span></div>' +
      '<div class="grid2">' +
      field('工單號碼', '<input class="input mono" data-f="ticketNumber" value="' + esc(c.ticketNumber) + '" placeholder="（未提供）">') +
      field(c.templateType === 'shopping_credit' ? '付款單號' : '付款編號', '<input class="input mono" data-f="paymentNumber" value="' + esc(c.paymentNumber) + '" placeholder="（未提供）">') +
      field('FB', '<input class="input" data-f="fb" value="' + esc(c.fb) + '" placeholder="（未提供）">') +
      field('購物車／場次', '<input class="input" data-f="cart" value="' + esc(c.cart) + '" placeholder="（未提供）">') +
      field('案件類型', '<select class="select" data-f="caseType">' + optionList(M.CASE_TYPES, c.caseType, '（未填）') + '</select>') +
      field('緊急程度', '<select class="select" data-f="priority">' + optionList(M.PRIORITIES, c.priority, '（未填）') + '</select>') +
      field('聯絡平台', '<select class="select" data-f="channel">' + optionList(M.CHANNELS, c.channel, '（未填）') + '</select>') +
      (isCredit ? field('應入購物金 <span class="hint">僅記錄，不代表已入帳</span>', '<div class="input-prefix"><span>$</span><input class="input" data-f="amount" inputmode="decimal" value="' + (c.amount == null ? '' : esc(c.amount)) + '" placeholder="0"></div>') : field('希望回覆時間', '<input class="input" data-f="desiredReplyText" value="' + esc(c.desiredReplyText) + '" placeholder="（未提供）">')) +
      (isCredit ? '<div class="span2">' + field('希望完成／回覆時間', '<input class="input" data-f="desiredReplyText" value="' + esc(c.desiredReplyText) + '" placeholder="（未提供）">') + '</div>' : '') +
      '<div class="span2">' + field('狀況', '<textarea class="textarea" rows="3" data-f="situation">' + esc(c.situation) + '</textarea>') + '</div>' +
      '</div></section>' +
      '<section class="card"><div class="card-h">' + icon('message', 'sm') + '原始 LINE 訊息<span class="right"><button class="btn sm ghost" data-action="copy-raw">' + icon('copy', 'sm') + '複製原文</button></span></div>' +
      (c.rawLineMessage ? '<pre class="raw">' + esc(c.rawLineMessage) + '</pre>' : '<div class="muted" style="font-size:13px">此案件沒有原始 LINE 訊息。</div>') +
      '<div class="muted" style="font-size:11.5px;margin-top:6px">原始訊息保留供核對，系統不會修改。</div></section>' +
      // ---- 中：處理
      '<section class="card"><div class="card-h">' + icon('clock', 'sm') + '處理與提醒</div>' +
      '<div class="grid2" style="margin-bottom:10px">' +
      field('目前處理狀態', '<select class="select" data-f="status">' + optionList(M.STATUSES, c.status) + '</select>') +
      field('下一步待辦', '<input class="input" data-f="nextStep" value="' + esc(c.nextStep) + '" placeholder="例如：等倉庫回覆補寄單號">') +
      '</div>' +
      '<div class="field" style="margin-bottom:10px"><span class="field-label">下一次提醒 <span class="hint">台灣時間 Asia/Taipei</span></span><div class="rem-box">' +
      '<div class="rem-status ' + rs + '" id="rem-status">' + remText + '</div>' +
      (done ? '' :
        '<div class="rowline"><label class="switch"><input type="checkbox" data-f="reminderEnabled"' + (c.reminderEnabled ? ' checked' : '') + '>啟用提醒</label>' +
        '<input class="input" type="date" data-f="remDate" value="' + (T.isValid(remMs) ? T.fmt(remMs, 'date') : '') + '" aria-label="提醒日期">' +
        '<input class="input" type="time" data-f="remTime" value="' + (T.isValid(remMs) ? T.fmt(remMs, 'time') : '') + '" aria-label="提醒時間"></div>' +
        quickChips('detail-quick') +
        '<div class="muted" style="font-size:11.5px">點選快捷選項會帶入日期時間，可再自行調整，按「儲存變更」後生效。</div>') +
      '</div></div>' +
      field('我的處理備註 <span class="hint">只有自己看得到的工作筆記</span>', '<textarea class="textarea" rows="2" data-f="notes" placeholder="例如：倉庫窗口、顧客偏好聯絡時段…">' + esc(c.notes) + '</textarea>') +
      '<div class="field" style="margin-top:10px"><span class="field-label">新增處理紀錄 <span class="hint">修改狀態時填寫，會一起記在歷程</span></span>' +
      '<textarea class="textarea" rows="2" id="log-note" placeholder="例如：已收到倉庫回覆，可補寄"></textarea>' +
      '<div style="display:flex;justify-content:flex-end;margin-top:6px"><button class="btn sm" data-action="add-note">' + icon('plus', 'sm') + '新增紀錄</button></div></div>' +
      '</section>' +
      // ---- 下：歷程
      '<section class="card"><div class="card-h">' + icon('history', 'sm') + '完整處理歷程<span class="right"><span class="tabs"><button class="' + (state.historyFilter === 'all' ? 'on' : '') + '" data-action="hist-filter" data-v="all">全部</button><button class="' + (state.historyFilter === 'reminder' ? 'on' : '') + '" data-action="hist-filter" data-v="reminder">提醒歷程</button></span></span></div>' +
      '<div id="hist">' + historyHtml(c) + '</div></section>' +
      '</div>';
    pane.classList.add('open');
    pane.classList.remove('dirty');
    $$('[data-f]', pane).forEach(function (inp) {
      inp.addEventListener('input', markDirty);
      inp.addEventListener('change', markDirty);
    });
    $('#log-note', pane).addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addNote(); }
    });
  }

  function field(label, control) { return '<div class="field"><label>' + label + '</label>' + control + '</div>'; }

  function markDirty() {
    state.dirty = true;
    var p = $('#detail'); if (!p) return;
    p.classList.add('dirty');
    var b = $('#btn-save'); if (b) b.disabled = false;
  }

  function updateRelTimes(root) {
    var now = T.now();
    $$('[data-rel]', root || document).forEach(function (el) { el.textContent = T.relative(el.getAttribute('data-rel'), now); });
  }

  /** 讀取詳細頁表單，回傳 changes 物件（或 { error }） */
  function collectDetail(c) {
    var pane = $('#detail');
    function v(k) { var el = $('[data-f="' + k + '"]', pane); return el ? (el.type === 'checkbox' ? el.checked : el.value) : undefined; }
    var changes = {};
    ['ticketNumber', 'paymentNumber', 'fb', 'cart', 'caseType', 'priority', 'channel', 'desiredReplyText', 'situation', 'notes', 'nextStep', 'status'].forEach(function (k) {
      var val = v(k); if (val === undefined) return;
      if (typeof val === 'string' && k !== 'situation' && k !== 'notes') val = val.trim();
      if ((c[k] || '') !== val) changes[k] = val;
    });
    var amt = v('amount');
    if (amt !== undefined) {
      var s = String(amt).replace(/[$,\s]/g, '');
      if (s === '') { if (c.amount != null) changes.amount = null; }
      else {
        var err = P.validateAmount(s);
        if (err || isNaN(Number(s))) return { error: '應入購物金：' + (err || '請輸入數字'), field: 'amount' };
        if (Number(s) !== c.amount) changes.amount = Number(s);
      }
    }
    if (v('reminderEnabled') !== undefined && (changes.status || c.status) !== 'completed') {
      var en = v('reminderEnabled');
      var d = v('remDate'), t = v('remTime');
      if (en) {
        var ms = T.fromInputs(d, t);
        if (!T.isValid(ms)) return { error: '請填寫完整的提醒日期與時間', field: 'remDate' };
        var iso = T.toISO(ms);
        if (iso !== c.reminderAt || !c.reminderEnabled) { changes.reminderAt = iso; changes.reminderEnabled = true; }
      } else if (c.reminderEnabled) {
        changes.reminderEnabled = false;
      }
    }
    return { changes: changes };
  }

  function saveDetail(opts) {
    opts = opts || {};
    var c = repo.get(state.selectedId); if (!c) return null;
    var r = collectDetail(c);
    if (r.error) {
      toast(r.error, 'err');
      var bad = $('[data-f="' + r.field + '"]', $('#detail')); if (bad) { bad.classList.add('invalid'); bad.focus(); }
      return null;
    }
    var note = ($('#log-note') || {}).value || '';
    note = note.trim();
    if (opts.skipStatus) delete r.changes.status;
    var hasChange = Object.keys(r.changes).length > 0;
    if (!hasChange && !note) { if (!opts.silent) toast('沒有需要儲存的變更'); state.dirty = false; return c; }
    if (r.changes.reminderAt && T.parse(r.changes.reminderAt) <= T.now()) toast('提醒時間早於現在，案件會立即顯示為逾期。', 'err');
    try {
      var updated = svc.update(c.caseId, r.changes, { note: opts.skipNote ? '' : note, expectedVersion: c.version });
      state.dirty = false;
      if (!opts.silent) toast(r.changes.status ? '已儲存，狀態改為「' + M.statusLabel(updated.status) + '」' : '已儲存變更');
      afterChange(true);
      return updated;
    } catch (e) { toast(e.message || '儲存失敗', 'err'); return null; }
  }

  function addNote() {
    var ta = $('#log-note'); if (!ta) return;
    var note = ta.value.trim();
    if (!note) { toast('請先輸入處理紀錄內容', 'err'); ta.focus(); return; }
    if (state.dirty) { saveDetail(); return; } // 儲存時一併寫入紀錄
    try {
      svc.addNote(state.selectedId, note);
      toast('已新增處理紀錄');
      afterChange(true);
    } catch (e) { toast(e.message, 'err'); }
  }

  function doSnooze(id, minutes) {
    try {
      var c = svc.snooze(id, { minutes: minutes });
      toast('已設定 ' + T.fmt(c.reminderAt, 'smart') + ' 再提醒（' + (minutes >= 60 ? minutes / 60 + ' 小時' : minutes + ' 分鐘') + '後）');
      afterChange(id === state.selectedId && !state.dirty);
    } catch (e) { toast(e.message, 'err'); }
  }

  function doComplete() {
    var id = state.selectedId;
    if (state.dirty) { if (!saveDetail({ skipStatus: true, skipNote: true, silent: true })) return; }
    var note = (($('#log-note') || {}).value || '').trim();
    try {
      svc.complete(id, note);
      toast('案件已完成，提醒已停止');
      afterChange(true);
    } catch (e) { toast(e.message, 'err'); }
  }

  function reminderPickerHtml(prefix, ms) {
    return '<div class="rem-box"><div class="rowline">' +
      '<label class="switch"><input type="checkbox" id="' + prefix + '-en"' + (T.isValid(ms) ? ' checked' : '') + '>設定提醒</label>' +
      '<input class="input" type="date" id="' + prefix + '-date" value="' + (T.isValid(ms) ? T.fmt(ms, 'date') : '') + '" aria-label="提醒日期">' +
      '<input class="input" type="time" id="' + prefix + '-time" value="' + (T.isValid(ms) ? T.fmt(ms, 'time') : '') + '" aria-label="提醒時間"></div>' +
      '<div class="chips">' + T.QUICK_OPTIONS.map(function (o) { return '<button type="button" class="chip" data-pick="' + o.key + '">' + o.label + '</button>'; }).join('') + '</div>' +
      '<div class="muted" id="' + prefix + '-rel" style="font-size:12px"></div></div>';
  }
  function bindReminderPicker(root, prefix) {
    function upd() {
      var ms = T.fromInputs($('#' + prefix + '-date', root).value, $('#' + prefix + '-time', root).value);
      var on = $('#' + prefix + '-en', root).checked;
      $('#' + prefix + '-rel', root).textContent = on ? (T.isValid(ms) ? '將於 ' + T.fmt(ms, 'fullwd') + ' 提醒（' + T.relative(ms) + '）' : '請選擇日期與時間') : '不設定提醒';
    }
    $$('[data-pick]', root).forEach(function (b) {
      b.onclick = function () {
        var q = T.quick(b.getAttribute('data-pick'), T.now(), settings);
        if (!T.isValid(q.ms)) { toast(q.warning, 'err'); return; }
        $('#' + prefix + '-date', root).value = T.fmt(q.ms, 'date');
        $('#' + prefix + '-time', root).value = T.fmt(q.ms, 'time');
        $('#' + prefix + '-en', root).checked = true;
        $$('[data-pick]', root).forEach(function (x) { x.classList.toggle('on', x === b); });
        upd();
        root.dispatchEvent(new Event('input', { bubbles: true }));
      };
    });
    ['-date', '-time', '-en'].forEach(function (s) {
      var el = $('#' + prefix + s, root);
      el.addEventListener('input', function () { if (s !== '-en') $('#' + prefix + '-en', root).checked = true; $$('[data-pick]', root).forEach(function (x) { x.classList.remove('on'); }); upd(); });
      el.addEventListener('change', upd);
    });
    upd();
    return function read() {
      if (!$('#' + prefix + '-en', root).checked) return { ms: null };
      var ms = T.fromInputs($('#' + prefix + '-date', root).value, $('#' + prefix + '-time', root).value);
      if (!T.isValid(ms)) return { error: '請填寫完整的提醒日期與時間' };
      return { ms: ms };
    };
  }

  function doReopen() {
    var id = state.selectedId;
    var def = T.quick('1h', T.now(), settings).ms;
    var read;
    dialog({
      title: '重新開啟案件', size: 'medium', okLabel: '重新開啟',
      body: '<div class="grid2" style="margin-bottom:12px">' +
        field('重新開啟後的狀態', '<select class="select" id="ro-status">' + optionList(M.STATUSES.filter(function (s) { return s.code !== 'completed'; }), 'in_progress') + '</select>') +
        field('原因／備註', '<input class="input" id="ro-note" placeholder="例如：顧客再次反映" data-autofocus>') + '</div>' +
        '<div class="field"><span class="field-label">重新設定提醒</span>' + reminderPickerHtml('ro', def) + '</div>',
      onMount: function (root) { read = bindReminderPicker(root, 'ro'); },
      onOk: function (root) {
        var r = read();
        if (r.error) { toast(r.error, 'err'); return false; }
        try {
          svc.reopen(id, { status: $('#ro-status', root).value, note: $('#ro-note', root).value.trim(), reminderAt: r.ms ? T.toISO(r.ms) : null });
          toast('案件已重新開啟' + (r.ms ? '，' + T.fmt(r.ms, 'smart') + ' 提醒' : ''));
          afterChange(true);
        } catch (e) { toast(e.message, 'err'); return false; }
      }
    });
  }

  // ------------------------------------------------------------------ 貼上 LINE 案件
  var pasteState = null;

  function openPaste(initialText) {
    if (pasteState) { if (initialText) { $('#pa-text').value = initialText; runParse(); } return; }
    pasteState = { parsed: null, forceTemplate: null, dups: null, textChanged: false };
    var root = $('#modal-root');
    var wrap = document.createElement('div');
    wrap.className = 'overlay'; wrap.id = 'paste-modal';
    wrap.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="pa-title">' +
      '<div class="modal-h">' + icon('clipboard') + '<div><h3 id="pa-title">貼上 LINE 案件</h3><div class="sub">從 LINE 複製整段公版訊息 → 貼上 → 自動辨識 → 確認後建立案件。系統不會讀取你的 LINE，只處理你貼上的文字。</div></div><span class="spacer"></span>' +
      '<button class="icon-btn" data-pa="close" aria-label="關閉">' + icon('x') + '</button></div>' +
      '<div class="modal-b"><div class="paste-grid">' +
      '<div><div class="paste-tools">' +
      '<button class="btn sm" data-pa="clipboard">' + icon('clipboard', 'sm') + '從剪貼簿貼上</button>' +
      '<button class="btn sm" data-pa="sample-problem">載入問題公版示範</button>' +
      '<button class="btn sm" data-pa="sample-credit">載入購物金急件示範</button>' +
      '<button class="btn sm ghost" data-pa="clear">清除</button></div>' +
      '<textarea class="textarea paste-area" id="pa-text" placeholder="在這裡按 Ctrl+V 貼上 LINE 訊息…\n\n支援兩種公版：\n・問題公版（【問題件協助】工單號碼、案件類型、緊急程度…）\n・購物金急件（付款單號、購物車、應入購物金…）"></textarea>' +
      '<div style="display:flex;gap:8px;margin-top:8px;align-items:center"><button class="btn primary" data-pa="parse">' + icon('wand', 'sm') + '自動辨識</button><span class="muted" id="pa-hint" style="font-size:12px">貼上後會自動辨識</span></div>' +
      '</div>' +
      '<div id="pa-result"></div>' +
      '</div></div>' +
      '<div class="modal-f"><span class="muted" style="font-size:12px"><span class="kbd">Ctrl</span>+<span class="kbd">Enter</span> 建立 · <span class="kbd">Esc</span> 關閉</span><span class="spacer"></span>' +
      '<button class="btn" data-pa="close">取消</button><button class="btn primary lg" data-pa="create" id="pa-create" disabled>' + icon('check', 'sm') + '建立案件並設定提醒</button></div></div>';
    root.appendChild(wrap);
    renderParseResult();
    var ta = $('#pa-text');
    ta.addEventListener('paste', function () { setTimeout(runParse, 0); });
    ta.addEventListener('input', function () {
      if (pasteState.parsed) { pasteState.textChanged = true; $('#pa-hint').textContent = '文字已變更，按「自動辨識」更新結果'; }
    });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!pasteState.parsed) runParse(); else createFromPaste(); } });
    wrap.addEventListener('click', onPasteClick);
    wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) closePaste(); });
    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); closePaste(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && pasteState && pasteState.parsed && e.target.id !== 'pa-text') { e.preventDefault(); createFromPaste(); }
    });
    if (initialText) { ta.value = initialText; runParse(); } else ta.focus();
  }

  function closePaste(force) {
    var ta = $('#pa-text');
    if (!force && ta && ta.value.trim() && pasteState && !pasteState.created) {
      confirmBox('放棄這筆貼上的內容？', '關閉後，貼上的文字與辨識結果不會保留。', '放棄並關閉', true).then(function (ok) { if (ok) closePaste(true); });
      return;
    }
    var m = $('#paste-modal'); if (m) m.remove();
    pasteState = null;
  }

  function onPasteClick(e) {
    var b = e.target.closest('[data-pa]'); if (!b) return;
    var a = b.getAttribute('data-pa');
    var ta = $('#pa-text');
    if (a === 'close') closePaste();
    else if (a === 'clear') { ta.value = ''; pasteState.parsed = null; pasteState.forceTemplate = null; pasteState.dups = null; renderParseResult(); ta.focus(); }
    else if (a === 'sample-problem' || a === 'sample-credit') {
      ta.value = P.SAMPLES[a === 'sample-problem' ? 'problem' : 'shopping_credit'];
      pasteState.forceTemplate = null; runParse();
    }
    else if (a === 'parse') { pasteState.forceTemplate = null; runParse(); }
    else if (a === 'clipboard') {
      var fail = function () {
        toast('瀏覽器不允許直接讀取剪貼簿，請點一下文字框後按 Ctrl+V 貼上。', 'err', { ms: 6000 });
        ta.focus();
      };
      if (navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then(function (t) {
          if (!t) { toast('剪貼簿是空的，請先在 LINE 複製訊息', 'err'); ta.focus(); return; }
          ta.value = t; runParse();
        }, fail);
      } else fail();
    }
    else if (a === 'create') createFromPaste();
    else if (a === 'apply-desired') {
      var cand = pasteState.parsed && pasteState.parsed.desiredCandidate;
      if (cand && T.isValid(cand.ms)) {
        $('#pc-date').value = T.fmt(cand.ms, 'date'); $('#pc-time').value = T.fmt(cand.ms, 'time'); $('#pc-en').checked = true;
        $('#pc-date').dispatchEvent(new Event('change'));
        $$('[data-pick]', $('#pa-result')).forEach(function (x) { x.classList.remove('on'); });
        toast('已套用為提醒時間，請確認日期是否正確');
      }
    }
    else if (a === 'dup-open') { var id = b.getAttribute('data-id'); pasteState.created = true; closePaste(true); openCase(id); }
    else if (a === 'dup-append') {
      var did = b.getAttribute('data-id');
      svc.appendMessage(did, ta.value.trim());
      pasteState.created = true; closePaste(true);
      toast('已將這則 LINE 訊息附加到原案件歷程（原資料未變更）');
      openCase(did);
    }
    else if (a === 'dup-new') { createFromPaste(true); }
    else if (a === 'dup-cancel') { pasteState.dups = null; renderDupBox(); }
  }

  function runParse() {
    var ta = $('#pa-text'); if (!ta) return;
    if (!ta.value.trim()) { toast('請先貼上 LINE 訊息', 'err'); ta.focus(); return; }
    pasteState.parsed = P.parse(ta.value, { now: T.now(), settings: settings, forceTemplate: pasteState.forceTemplate });
    pasteState.textChanged = false; pasteState.dups = null;
    $('#pa-hint').textContent = '辨識完成，請在右側確認內容';
    renderParseResult();
  }

  function renderParseResult() {
    var box = $('#pa-result');
    var r = pasteState.parsed;
    $('#pa-create').disabled = !r;
    if (!r) {
      box.innerHTML = '<div class="parse-empty">' + icon('wand') + '<h4 style="margin:8px 0 4px;color:var(--text-2)">辨識結果會顯示在這裡</h4><div style="font-size:13px">貼上訊息，或載入示範公版試試看</div></div>';
      return;
    }
    var f = r.fields, t = r.templateType;
    var isCredit = t === 'shopping_credit';
    var confLabel = { high: '辨識信心：高', low: '辨識信心：低，請確認', none: '無法辨識' }[r.confidence];
    var defaultKey = isCredit || f.priority === 'high' ? '30m' : '1h';
    var defMs = T.quick(defaultKey, T.now(), settings).ms;
    var cand = r.desiredCandidate;
    var fw = function (k) { return r.warnings.some(function (w) { return w.field === k && w.level !== 'info'; }) ? ' flag' : ''; };

    box.innerHTML =
      '<div class="detect-bar"><b style="font-size:13px">公版類型</b>' +
      '<select class="select" id="pf-template" style="height:30px">' +
      '<option value=""' + (!t ? ' selected' : '') + '>（請選擇）</option>' +
      '<option value="problem"' + (t === 'problem' ? ' selected' : '') + '>問題公版</option>' +
      '<option value="shopping_credit"' + (isCredit ? ' selected' : '') + '>購物金急件</option></select>' +
      '<span class="conf ' + (pasteState.forceTemplate ? 'high' : r.confidence) + '">' + (pasteState.forceTemplate ? '已手動指定' : confLabel) + '</span>' +
      '<span class="muted" style="font-size:11.5px;margin-left:auto">未提供的欄位保持空白</span></div>' +
      '<div id="dup-box"></div>' +
      (r.warnings.length ? '<ul class="warn-list">' + r.warnings.map(function (w) { return '<li class="' + w.level + '">' + icon(w.level === 'info' ? 'info' : 'alert', 'sm') + '<span>' + esc(w.message) + '</span></li>'; }).join('') + '</ul>' : '') +
      '<div class="section-t">公版內容</div>' +
      '<div class="grid2">' +
      (isCredit ? '' : field('工單號碼 <span class="hint">沒有可留白，會自動產生助手 ID</span>', '<input class="input mono" id="pf-ticketNumber" value="' + esc(f.ticketNumber) + '">')) +
      field(isCredit ? '付款單號' : '付款編號', '<input class="input mono' + fw('paymentNumber') + '" id="pf-paymentNumber" value="' + esc(f.paymentNumber) + '">') +
      field('FB', '<input class="input" id="pf-fb" value="' + esc(f.fb) + '">') +
      field(isCredit ? '購物車' : '購物車／場次', '<input class="input" id="pf-cart" value="' + esc(f.cart) + '">') +
      (isCredit ? field('應入購物金 <span class="hint">僅記錄金額，不會入帳</span>', '<div class="input-prefix"><span>$</span><input class="input' + fw('amount') + '" id="pf-amount" inputmode="decimal" value="' + (f.amount == null ? esc((r.rawValues.amount || '').replace(/^\s*\$/, '')) : f.amount) + '"></div>') :
        field('聯絡平台', '<select class="select' + fw('channel') + '" id="pf-channel">' + optionList(M.CHANNELS, f.channel, '（未填）') + '</select>')) +
      (isCredit ? '' : field('案件類型', '<select class="select' + fw('caseType') + '" id="pf-caseType">' + optionList(M.CASE_TYPES.filter(function (x) { return x.code !== 'shopping_credit'; }), f.caseType, '（未填）') + '</select>')) +
      field('緊急程度' + (r.priorityDefaulted ? ' <span class="hint">購物金急件預設高</span>' : ''), '<select class="select' + fw('priority') + '" id="pf-priority">' + optionList(M.PRIORITIES, f.priority, '（未填）') + '</select>') +
      '<div class="span2">' + field(isCredit ? '希望完成／回覆時間' : '希望回覆時間', '<input class="input" id="pf-desiredReplyText" value="' + esc(f.desiredReplyText) + '">') + '</div>' +
      (cand ? '<div class="span2"><div class="candidate">' + icon('clock', 'sm') +
        (T.isValid(cand.ms) ? '<span>可能是 <b>' + T.fmt(cand.ms, 'fullwd') + '</b>' + (cand.reasons.length ? '（' + esc(cand.reasons.join('；')) + '）' : '') + '，系統不會自動套用。</span><button class="btn sm" data-pa="apply-desired">確認並套用為提醒時間</button>'
          : '<span>' + esc(cand.reasons.join('；')) + '，請在下方手動設定提醒。</span>') + '</div></div>' : '') +
      '<div class="span2">' + field('狀況', '<textarea class="textarea' + fw('situation') + '" id="pf-situation" rows="3">' + esc(f.situation) + '</textarea>') + '</div>' +
      '</div>' +
      '<div class="section-t">我的工作設定</div>' +
      '<div class="grid2">' +
      field('目前狀態', '<select class="select" id="pf-status">' + optionList(M.STATUSES.filter(function (s) { return s.code !== 'completed'; }), 'pending') + '</select>') +
      field('下一步待辦', '<input class="input" id="pf-nextStep" placeholder="例如：詢問倉庫庫存">') +
      '<div class="span2"><div class="field"><span class="field-label">提醒時間 <span class="hint">台灣時間，可自行調整</span></span>' + reminderPickerHtml('pc', defMs) + '</div></div>' +
      '<div class="span2">' + field('我的處理備註', '<textarea class="textarea" id="pf-notes" rows="2" placeholder="只記在自己的工作助手，不會改動原始 LINE 內容"></textarea>') + '</div>' +
      '</div>';
    bindReminderPicker(box, 'pc');
    var chip = $('[data-pick="' + defaultKey + '"]', box); if (chip) chip.classList.add('on');
    $('#pf-template').onchange = function (e) {
      pasteState.forceTemplate = e.target.value || null;
      runParse();
    };
    renderDupBox();
  }

  function readPasteForm() {
    var r = pasteState.parsed;
    var t = $('#pf-template').value || null;
    function v(id) { var el = $('#pf-' + id); return el ? el.value.trim() : ''; }
    var input = {
      templateType: t,
      ticketNumber: v('ticketNumber'), paymentNumber: v('paymentNumber'), fb: v('fb'), cart: v('cart'),
      channel: $('#pf-channel') ? v('channel') : (r.fields.channel || ''),
      caseType: t === 'shopping_credit' ? 'shopping_credit' : v('caseType'),
      priority: v('priority'), desiredReplyText: v('desiredReplyText'), situation: $('#pf-situation').value.trim(),
      status: v('status'), nextStep: v('nextStep'), notes: $('#pf-notes').value.trim(),
      rawLineMessage: r.rawLineMessage, amount: null
    };
    if ($('#pf-amount')) {
      var s = v('amount').replace(/[$,\s]|NT/gi, '');
      if (s !== '') {
        var err = P.validateAmount(s);
        if (err || isNaN(Number(s))) return { error: '應入購物金：' + (err || '請輸入數字'), field: 'pf-amount' };
        input.amount = Number(s);
      }
    }
    if (!t) return { error: '請先選擇公版類型', field: 'pf-template' };
    var en = $('#pc-en').checked;
    if (en) {
      var ms = T.fromInputs($('#pc-date').value, $('#pc-time').value);
      if (!T.isValid(ms)) return { error: '請填寫完整的提醒日期與時間，或關閉「設定提醒」', field: 'pc-date' };
      input.reminderAt = T.toISO(ms);
    }
    return { input: input };
  }

  function createFromPaste(allowDuplicate) {
    if (!pasteState || !pasteState.parsed) { runParse(); return; }
    if (pasteState.textChanged) {
      confirmBox('文字已變更', '貼上的文字在辨識後有修改，要先重新辨識嗎？<br>（選「直接建立」會使用目前右側表單的內容，原始訊息則保存修改後的文字）', '直接建立').then(function (ok) {
        if (ok) { pasteState.parsed.rawLineMessage = $('#pa-text').value.trim(); pasteState.textChanged = false; createFromPaste(allowDuplicate); }
      });
      return;
    }
    var r = readPasteForm();
    if (r.error) { toast(r.error, 'err'); var el = $('#' + r.field); if (el) { el.classList.add('invalid'); el.focus(); } return; }
    if (!allowDuplicate) {
      var dups = svc.findDuplicates(r.input);
      if (dups.length) { pasteState.dups = dups; renderDupBox(); $('#dup-box').scrollIntoView({ block: 'nearest' }); return; }
    }
    try {
      var c = svc.create(r.input);
      pasteState.created = true;
      closePaste(true);
      if (LIST_VIEWS.indexOf(state.view) < 0 || !viewFilter(state.view, c, T.now())) state.view = 'all';
      state.selectedId = c.caseId; state.dirty = false;
      saveUI();
      toast('已建立案件 ' + M.displayId(c) + (c.reminderEnabled ? '，' + T.fmt(c.reminderAt, 'smart') + ' 提醒' : '（未設定提醒）'));
      renderAll(true);
    } catch (e) { toast(e.message, 'err'); }
  }

  function renderDupBox() {
    var box = $('#dup-box'); if (!box) return;
    var d = pasteState.dups;
    if (!d || !d.length) { box.innerHTML = ''; return; }
    var exact = d[0].strength === 'exact';
    box.innerHTML = '<div class="dup-box"><h4>' + icon('alert', 'sm') + (exact ? '這筆工單已有追蹤紀錄，是否開啟原案件？' : '找到可能重複的案件，請確認') + '</h4>' +
      '<div style="font-size:12.5px;color:var(--warn-text)">系統不會覆蓋原案件資料。你可以開啟原案件、把這則訊息附加到原案件歷程，或仍建立新案件。</div>' +
      d.slice(0, 4).map(function (x) {
        var c = x.case;
        return '<div class="dup-item"><div style="flex:1;min-width:180px"><div class="mini-title">' + idHtml(c) + ' ' + statusBadge(c.status) + '</div>' +
          '<div class="mini-sub">' + esc(x.reasons.join('、')) + ' · ' + esc([c.fb, c.cart].filter(Boolean).join(' · ')) + ' · 更新 ' + T.fmt(c.updatedAt, 'smart') + '</div></div>' +
          '<button class="btn sm primary" data-pa="dup-open" data-id="' + esc(c.caseId) + '">開啟原案件</button>' +
          '<button class="btn sm" data-pa="dup-append" data-id="' + esc(c.caseId) + '">附加到原案件歷程</button></div>';
      }).join('') +
      '<div style="display:flex;gap:6px;justify-content:flex-end;margin-top:8px"><button class="btn sm ghost" data-pa="dup-cancel">返回修改</button><button class="btn sm" data-pa="dup-new">仍建立新案件</button></div></div>';
  }

  // ------------------------------------------------------------------ 處理紀錄
  function renderActivity() {
    var view = $('#view');
    view.setAttribute('data-for', 'activity');
    var types = [['', '全部操作'], ['status', '狀態變更'], ['reminder', '提醒'], ['note', '處理紀錄'], ['create', '建立／完成']];
    var q = state.activityQ.trim().toLowerCase();
    var rows = svc.activity().filter(function (a) {
      var h = a.entry;
      if (state.activityType === 'status' && ['status_changed', 'reopened', 'completed'].indexOf(h.action) < 0) return false;
      if (state.activityType === 'reminder' && M.REMINDER_ACTIONS.indexOf(h.action) < 0) return false;
      if (state.activityType === 'note' && ['note_added', 'notes_updated', 'field_updated', 'message_appended'].indexOf(h.action) < 0) return false;
      if (state.activityType === 'create' && ['created', 'completed'].indexOf(h.action) < 0) return false;
      if (q && [a.displayId, a.caseId, a.fb, h.note, h.actionLabel].join(' ').toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var shown = rows.slice(0, 300);
    view.innerHTML = '<div class="view-scroll"><div class="panel">' +
      '<div class="toolbar" style="border-radius:var(--radius) var(--radius) 0 0"><div class="top-search" style="margin:0;max-width:320px">' + icon('search', 'sm') +
      '<input id="act-q" type="search" placeholder="搜尋案件、FB、紀錄內容…" value="' + esc(state.activityQ) + '"></div>' +
      '<select class="select" id="act-type">' + types.map(function (t) { return '<option value="' + t[0] + '"' + (state.activityType === t[0] ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select>' +
      '<span class="count">共 ' + rows.length + ' 筆' + (rows.length > 300 ? '（顯示最新 300 筆）' : '') + '</span></div>' +
      (shown.length ? shown.map(function (a) {
        var h = a.entry, act = h.actionLabel || h.action;
        if (h.toStatus && (h.action === 'status_changed' || h.action === 'reopened')) act += '：' + M.statusLabel(h.fromStatus) + ' → ' + M.statusLabel(h.toStatus);
        return '<div class="act-row" data-action="open-case" data-id="' + esc(a.caseId) + '"><span class="tl-time">' + T.fmt(h.at, 'smart') + '</span>' +
          '<span class="mono" style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(a.displayId) + '</span>' +
          '<span class="muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(a.fb || '') + '</span>' +
          '<span><b style="font-weight:600">' + esc(act) + '</b>' + (h.note ? '<span class="dim"> · ' + esc(h.note.length > 120 ? h.note.slice(0, 120) + '…' : h.note) + '</span>' : '') + '</span></div>';
      }).join('') : '<div class="empty">' + icon('history') + '<h4>沒有符合的紀錄</h4></div>') +
      '</div></div>';
    var qi = $('#act-q');
    qi.addEventListener('input', function () { state.activityQ = qi.value; var pos = qi.selectionStart; renderActivity(); var n = $('#act-q'); n.focus(); n.setSelectionRange(pos, pos); });
    $('#act-type').onchange = function (e) { state.activityType = e.target.value; renderActivity(); };
  }

  // ------------------------------------------------------------------ 提醒設定
  function renderSettings() {
    var view = $('#view');
    view.setAttribute('data-for', 'settings');
    var engine = window.__pcdEngine;
    var perm = engine.permission();
    var permText = {
      granted: ['ok', '已允許瀏覽器通知'], denied: ['err', '瀏覽器通知已被封鎖，請到瀏覽器網址列左側的網站設定中開啟'],
      'default': ['warn', '尚未允許瀏覽器通知'], unsupported: ['err', '這個瀏覽器不支援網頁通知，只能使用頁面內提醒'],
      file: ['warn', '以檔案方式（file://）開啟時，多數瀏覽器不允許網頁通知。請改用 start-demo 指令以 http://localhost 開啟。']
    }[perm] || ['warn', perm];
    var k = counts(T.now());

    view.innerHTML = '<div class="view-scroll"><div class="settings">' +
      '<section class="card"><h3>工作時間與快捷提醒</h3><p class="desc">影響「今天下班前」「明天早上」快捷選項。所有時間都是台灣時間（Asia/Taipei）。</p>' +
      '<div class="grid3">' +
      field('上班時間', '<input class="input" type="time" id="st-workStart" value="' + settings.workStart + '">') +
      field('下班時間', '<input class="input" type="time" id="st-workEnd" value="' + settings.workEnd + '">') +
      field('「今天下班前」提前', '<select class="select" id="st-eod">' + [0, 15, 30, 60].map(function (m) { return '<option value="' + m + '"' + (+settings.eodLeadMinutes === m ? ' selected' : '') + '>' + (m ? '下班前 ' + m + ' 分鐘' : '下班時間整點') + '</option>'; }).join('') + '</select>') +
      field('「明天早上」提醒時間', '<input class="input" type="time" id="st-morning" value="' + settings.morningTime + '">') +
      '</div><div style="margin-top:12px;display:flex;gap:8px;align-items:center"><button class="btn primary" data-action="save-settings">儲存設定</button><span class="muted" id="st-preview" style="font-size:12.5px"></span></div></section>' +

      '<section class="card"><h3>通知</h3><p class="desc">頁面每 ' + settings.checkIntervalSec + ' 秒檢查一次到期提醒，每個提醒只通知一次（以通知去重識別 notificationKey 判斷）。</p>' +
      '<div class="notice ' + permText[0] + '" style="margin-bottom:6px">' + icon(permText[0] === 'ok' ? 'checkCircle' : 'info', 'sm') + '<div>' + permText[1] + '</div></div>' +
      '<div class="set-row"><div class="set-l"><b>瀏覽器通知</b><span>頁面在背景分頁時，也會跳出系統通知（頁面需保持開啟）</span></div>' +
      (perm === 'default' ? '<button class="btn" data-action="perm">允許瀏覽器通知</button>' : '') +
      '<label class="switch"><input type="checkbox" id="st-browser"' + (settings.browserNotify ? ' checked' : '') + '>啟用</label></div>' +
      '<div class="set-row"><div class="set-l"><b>提示音</b><span>提醒到期時播放短提示音</span></div><label class="switch"><input type="checkbox" id="st-sound"' + (settings.sound ? ' checked' : '') + '>啟用</label></div>' +
      '<div class="set-row"><div class="set-l"><b>通知測試</b><span>測試不會寫入任何案件資料</span></div>' +
      '<button class="btn" data-action="test-inpage">' + icon('bell', 'sm') + '測試頁面內提醒</button>' +
      '<button class="btn" data-action="test-browser">' + icon('monitor', 'sm') + '測試瀏覽器通知</button>' +
      '<button class="btn" data-action="test-1min" title="把目前選取或第一筆未完成案件設為 1 分鐘後提醒">建立 1 分鐘後的真實提醒</button></div>' +
      '<div class="notice warn" style="margin-top:12px">' + icon('alert', 'sm') + '<div><b>DEMO 提醒限制（請務必了解）</b>' +
      '<ul class="limits"><li>這是普通網頁：<b>關閉網頁、關閉瀏覽器、電腦休眠時不會提醒</b>，也不保證準時。</li>' +
      '<li>分頁在背景時，瀏覽器可能放慢計時器；回到頁面時會立即補檢查並顯示逾期案件。</li>' +
      '<li>沒有系統匣常駐、開機自動啟動、Windows 通知中心整合，這些都<b>尚未實作</b>，將由另一位工程師的 Windows 桌面 APP 負責。</li></ul></div></div>' +
      '</section>' +

      '<section class="card"><h3>外觀</h3><p class="desc">適合長時間使用的淺色／深色主題。</p><div class="tabs" id="st-theme">' +
      [['light', '淺色'], ['dark', '深色'], ['system', '跟隨系統']].map(function (t) { return '<button class="' + (settings.theme === t[0] ? 'on' : '') + '" data-action="set-theme" data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div></section>' +

      '<section class="card"><h3>DEMO 資料</h3><p class="desc">目前為 <b>DEMO 儲存模式</b>：案件只存在這台電腦的瀏覽器（localStorage），' + (storageOk ? '重新整理頁面後仍會保留' : '<b style="color:var(--danger-text)">此瀏覽器無法使用本機儲存，重新整理後資料會消失</b>') + '。全部為虛構資料，沒有連接 Ragic、KDocs、千易 ERP、正式 LINE 或任何金流。</p>' +
      '<div class="set-row"><div class="set-l"><b>重設示範資料</b><span>清除目前所有案件，重新產生 10 筆示範案件（時間以現在為基準）</span></div><button class="btn danger-outline" data-action="reset-demo">' + icon('refresh', 'sm') + '重設示範資料</button></div>' +
      '<div class="set-row"><div class="set-l"><b>匯出 JSON</b><span>下載全部案件（與 API 相同的資料模型），可交給桌面 APP 工程師測試</span></div><button class="btn" data-action="export">' + icon('download', 'sm') + '匯出 JSON</button></div>' +
      '<div class="set-row"><div class="set-l"><b>目前資料</b><span>' + (k.open + k.completed) + ' 筆案件 · ' + k.open + ' 筆未完成 · 資料模型 schemaVersion ' + M.SCHEMA_VERSION + '</span></div></div>' +
      '</section>' +

      '<section class="card"><h3>' + icon('code', 'sm') + ' API 契約測試（給 Windows 桌面 APP 工程師）</h3><p class="desc">在瀏覽器內直接呼叫與 <span class="mono">docs/API.md</span> 相同的路由實作（DEMO 身分：demo-user）。這不是線上 API；正式版必須加上登入驗證。</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">' +
      '<select class="select" id="api-preset" style="width:auto">' +
      [['GET', '/api/problem-cases?status=open', '', '讀取個人未完成案件'],
        ['GET', '/api/problem-cases/reminders/due', '', '取得到期提醒'],
        ['GET', '/api/problem-cases/reminders/due?withinMinutes=120', '', '取得 2 小時內將到期的提醒'],
        ['GET', '/api/problem-cases/{selected}', '', '讀取單筆案件（目前選取）'],
        ['PATCH', '/api/problem-cases/{selected}', '{\n  "expectedVersion": {version},\n  "changes": { "status": "in_progress" },\n  "note": "由桌面 APP 更新狀態"\n}', '更新案件狀態'],
        ['POST', '/api/problem-cases/{selected}/snooze', '{\n  "minutes": 30,\n  "expectedVersion": {version}\n}', '延後提醒 30 分鐘'],
        ['POST', '/api/problem-cases/parse', JSON.stringify({ rawLineMessage: P.SAMPLES.shopping_credit }, null, 2), '解析 LINE 訊息（不儲存）']
      ].map(function (p, i) { return '<option value="' + i + '" data-m="' + p[0] + '" data-p="' + esc(p[1]) + '" data-b="' + esc(p[2]) + '">' + p[0] + ' ' + esc(p[3]) + '</option>'; }).join('') + '</select>' +
      '<select class="select" id="api-method" style="width:90px"><option>GET</option><option>POST</option><option>PATCH</option></select>' +
      '<input class="input mono" id="api-path" style="flex:1;min-width:240px"></div>' +
      '<textarea class="textarea mono" id="api-body" rows="4" placeholder="Request body（JSON）" style="font-size:12px"></textarea>' +
      '<div style="margin-top:8px;display:flex;gap:8px"><button class="btn primary" data-action="api-send">送出</button><span class="muted" style="font-size:12px;align-self:center">會實際修改 DEMO 資料（與畫面同一份）</span></div>' +
      '<pre class="api-out" id="api-out">（回應會顯示在這裡）</pre></section>' +
      '</div></div>';

    function preview() {
      var tmp = { workStart: $('#st-workStart').value, workEnd: $('#st-workEnd').value, eodLeadMinutes: +$('#st-eod').value, morningTime: $('#st-morning').value };
      var e = T.quick('eod', T.now(), tmp), m = T.quick('tomorrow', T.now(), tmp);
      $('#st-preview').textContent = '今天下班前 → ' + (T.isValid(e.ms) ? T.fmt(e.ms, 'time') : '今天已過') + '；明天早上 → ' + T.fmt(m.ms, 'md') + ' ' + T.fmt(m.ms, 'time');
    }
    ['#st-workStart', '#st-workEnd', '#st-eod', '#st-morning'].forEach(function (s) { $(s).addEventListener('change', preview); });
    preview();
    $('#st-browser').onchange = function (e) { settings.browserNotify = e.target.checked; saveSettings(); toast(e.target.checked ? '已啟用瀏覽器通知' : '已關閉瀏覽器通知'); };
    $('#st-sound').onchange = function (e) { settings.sound = e.target.checked; saveSettings(); };
    function applyPreset() {
      var o = $('#api-preset').selectedOptions[0];
      var sel = state.selectedId || (allCases().filter(function (c) { return c.status !== 'completed'; })[0] || {}).caseId || 'PCD-000000-000';
      var cur = repo.get(sel);
      $('#api-method').value = o.getAttribute('data-m');
      $('#api-path').value = o.getAttribute('data-p').replace('{selected}', sel);
      $('#api-body').value = o.getAttribute('data-b').replace(/\{version\}/g, cur ? cur.version : 1);
    }
    $('#api-preset').onchange = applyPreset;
    applyPreset();
  }

  // ------------------------------------------------------------------ 提醒下拉
  function toggleBell(anchor) {
    var dd = $('#dropdown-root');
    if (dd.innerHTML) { dd.innerHTML = ''; return; }
    var now = T.now();
    var due = svc.dueReminders();
    var soon = nextReminder(now).filter(function (c) { return T.parse(c.reminderAt) - now < 3 * 3600000; });
    var r = anchor.getBoundingClientRect();
    dd.innerHTML = '<div class="dropdown" style="top:' + (r.bottom + 6) + 'px;right:' + Math.max(10, window.innerWidth - r.right) + 'px">' +
      '<div class="panel-h">' + icon('bell', 'sm') + '到期提醒<span class="right"><button class="btn sm ghost" data-action="nav" data-view="overdue">查看全部</button></span></div>' +
      (due.length ? '<ul class="mini-list">' + due.map(function (c) {
        return '<li data-action="open-case" data-id="' + esc(c.caseId) + '"><div class="mini-main"><div class="mini-title">' + idHtml(c) + '</div><div class="mini-sub">' + esc(M.caseTypeLabel(c.caseType) + ' · ' + (c.fb || '')) + '</div></div>' +
          '<div class="mini-right"><div class="rem overdue" style="margin-bottom:4px">' + T.relative(c.reminderAt, now) + '</div><button class="btn sm" data-action="snooze-quick" data-id="' + esc(c.caseId) + '" data-min="30">延後 30 分</button></div></li>';
      }).join('') + '</ul>' : '<div class="empty" style="padding:24px">' + icon('checkCircle') + '<h4>沒有到期的提醒</h4></div>') +
      (soon.length ? '<div class="panel-h" style="border-top:1px solid var(--border);font-size:13px">接下來 3 小時</div><ul class="mini-list">' + soon.map(function (c) { return miniItem(c, now); }).join('') + '</ul>' : '') +
      '<div class="notice warn" style="margin:10px">' + icon('info', 'sm') + '<div>關閉網頁後不會提醒。正式 Windows 背景通知由桌面 APP 負責。</div></div></div>';
  }

  // ------------------------------------------------------------------ 導覽 / 選取
  function guardDirty() {
    if (!state.dirty) return Promise.resolve(true);
    return dialog({
      title: '有尚未儲存的變更', body: '<p style="margin:0">目前案件有修改尚未儲存，要怎麼處理？</p>',
      okLabel: '儲存後繼續', cancelLabel: '取消',
      onMount: function (root) {
        var b = document.createElement('button');
        b.className = 'btn danger-outline'; b.textContent = '放棄修改';
        root.querySelector('[data-ok]').before(b);
        b.onclick = function () { state.dirty = false; root.querySelector('[data-ok]').setAttribute('data-discard', '1'); root.querySelector('[data-ok]').click(); };
      },
      onOk: function (root) {
        if (root.querySelector('[data-ok]').getAttribute('data-discard')) return 'discard';
        return saveDetail({ silent: true }) ? 'saved' : false;
      }
    }).then(function (r) { if (r === 'discard') state.dirty = false; return !!r; });
  }

  function navigate(view, opts) {
    opts = opts || {};
    return guardDirty().then(function (ok) {
      if (!ok) return;
      state.view = view;
      if (opts.status !== undefined) state.status = opts.status;
      else if (LIST_VIEWS.indexOf(view) >= 0 && view !== 'all') state.status = '';
      if (opts.keepSelection !== true && LIST_VIEWS.indexOf(view) >= 0 && state.selectedId) {
        var c = repo.get(state.selectedId);
        if (!c || !viewFilter(view, c, T.now())) state.selectedId = null;
      }
      state.sidebarOpen = false;
      $('#dropdown-root').innerHTML = '';
      saveUI();
      renderAll(true);
    });
  }

  function openCase(id) {
    var c = repo.get(id); if (!c) return;
    guardDirty().then(function (ok) {
      if (!ok) return;
      if (LIST_VIEWS.indexOf(state.view) < 0 || !viewFilter(state.view, c, T.now())) {
        state.view = c.status === 'completed' ? 'completed' : 'all';
        state.status = '';
      }
      state.selectedId = id; state.dirty = false; state.historyFilter = 'all';
      state.sidebarOpen = false;
      $('#dropdown-root').innerHTML = '';
      saveUI();
      renderAll(true);
      var row = $('.row.selected'); if (row) row.scrollIntoView({ block: 'nearest' });
    });
  }

  function selectCase(id) {
    if (id === state.selectedId) { var p = $('#detail'); if (p) p.classList.add('open'); return; }
    guardDirty().then(function (ok) {
      if (!ok) return;
      state.selectedId = id; state.dirty = false; state.historyFilter = 'all';
      saveUI();
      renderTable();
      renderDetail(true);
    });
  }

  function afterChange(forceDetail) {
    renderSidebar(); renderTopbar();
    if (LIST_VIEWS.indexOf(state.view) >= 0) { renderTable(); renderDetail(!!forceDetail); }
    else if (state.view === 'dashboard') renderDashboard();
  }

  function renderAll(forceDetail) {
    renderSidebar();
    renderTopbar();
    var view = $('#view');
    if (LIST_VIEWS.indexOf(state.view) >= 0) {
      if (view.getAttribute('data-for') !== 'list') view.removeAttribute('data-for');
      renderListView();
      if (forceDetail) renderDetail(true);
      $('#toolbar') && renderToolbarValues();
    } else {
      view.removeAttribute('data-for');
      if (state.view === 'dashboard') renderDashboard();
      else if (state.view === 'activity') renderActivity();
      else if (state.view === 'settings') renderSettings();
    }
  }
  function renderToolbarValues() {
    var s = $('#f-status'); if (s) s.value = state.status;
  }

  function applyTheme() {
    var t = settings.theme;
    if (t === 'system') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
  }

  // ------------------------------------------------------------------ 事件
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    var dd = $('#dropdown-root');
    if (dd.innerHTML && !e.target.closest('.dropdown') && !(el && el.getAttribute('data-action') === 'bell')) dd.innerHTML = '';
    if (!el || el.closest('#paste-modal')) return;
    var a = el.getAttribute('data-action');
    var id = el.getAttribute('data-id');
    switch (a) {
      case 'nav': navigate(el.getAttribute('data-view')); break;
      case 'stat': state.q = ''; state.priority = ''; state.caseType = ''; navigate(el.getAttribute('data-view'), { status: el.getAttribute('data-status') || '' }); break;
      case 'select': selectCase(id); break;
      case 'open-case': if (id) openCase(id); else navigate(el.getAttribute('data-view') || 'today'); break;
      case 'paste': openPaste(); break;
      case 'toggle-sidebar': state.sidebarOpen = !state.sidebarOpen; renderSidebar(); break;
      case 'theme':
        settings.theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        saveSettings(); applyTheme(); renderTopbar(); if (state.view === 'settings') renderSettings(); break;
      case 'set-theme': settings.theme = el.getAttribute('data-v'); saveSettings(); applyTheme(); renderTopbar(); renderSettings(); break;
      case 'bell': toggleBell(el); break;
      case 'clear-filters': state.q = ''; state.priority = ''; state.caseType = ''; state.status = ''; renderToolbar(); renderTable(); renderChipRow(); break;
      case 'close-detail':
        guardDirty().then(function (ok) { if (!ok) return; state.selectedId = null; state.dirty = false; saveUI(); renderTable(); renderDetail(true); });
        break;
      case 'save': saveDetail(); break;
      case 'snooze':
        if (state.dirty) { if (!saveDetail({ silent: true })) return; }
        doSnooze(state.selectedId, +el.getAttribute('data-min')); break;
      case 'snooze-quick': e.stopPropagation(); doSnooze(id, +el.getAttribute('data-min')); $('#dropdown-root').innerHTML = ''; break;
      case 'complete': doComplete(); break;
      case 'reopen': doReopen(); break;
      case 'add-note': addNote(); break;
      case 'reload-detail': state.dirty = false; renderDetail(true); break;
      case 'hist-filter':
        state.historyFilter = el.getAttribute('data-v');
        var cc = repo.get(state.selectedId);
        if (cc) { $('#hist').innerHTML = historyHtml(cc); $$('[data-action="hist-filter"]').forEach(function (b) { b.classList.toggle('on', b === el); }); }
        break;
      case 'detail-quick': {
        var q = T.quick(el.getAttribute('data-quick'), T.now(), settings);
        if (!T.isValid(q.ms)) { toast(q.warning, 'err'); break; }
        $('[data-f="remDate"]').value = T.fmt(q.ms, 'date');
        $('[data-f="remTime"]').value = T.fmt(q.ms, 'time');
        $('[data-f="reminderEnabled"]').checked = true;
        $$('[data-action="detail-quick"]').forEach(function (b) { b.classList.toggle('on', b === el); });
        markDirty();
        var rsEl = $('#rem-status'); if (rsEl) { rsEl.className = 'rem-status upcoming'; rsEl.innerHTML = icon('clock', 'sm') + '將改為 ' + T.fmt(q.ms, 'fullwd') + ' 提醒（尚未儲存）'; }
        break;
      }
      case 'copy-summary': {
        var c1 = repo.get(state.selectedId);
        if (c1) copyText(svc.summaryText(c1)).then(function (ok) { toast(ok ? '已複製案件摘要，可貼到 LINE 回覆前鋒客服' : '複製失敗，請手動選取', ok ? '' : 'err'); });
        break;
      }
      case 'copy-raw': {
        var c2 = repo.get(state.selectedId);
        if (c2) copyText(c2.rawLineMessage || '').then(function (ok) { toast(ok ? '已複製原始 LINE 訊息' : '複製失敗', ok ? '' : 'err'); });
        break;
      }
      case 'copy-id': {
        var c3 = repo.get(state.selectedId);
        if (c3) copyText(M.displayId(c3)).then(function (ok) { toast(ok ? '已複製 ' + M.displayId(c3) : '複製失敗', ok ? '' : 'err'); });
        break;
      }
      case 'save-settings': {
        var ws = $('#st-workStart').value, we = $('#st-workEnd').value, mo = $('#st-morning').value;
        if (!ws || !we || !mo) { toast('請填寫完整的時間', 'err'); break; }
        if (T.hmToMinutes(we) <= T.hmToMinutes(ws)) { toast('下班時間必須晚於上班時間', 'err'); break; }
        settings.workStart = ws; settings.workEnd = we; settings.morningTime = mo; settings.eodLeadMinutes = +$('#st-eod').value;
        saveSettings(); toast('已儲存工作時間設定'); break;
      }
      case 'perm':
        window.__pcdEngine.requestPermission().then(function (p) {
          toast(p === 'granted' ? '已允許瀏覽器通知' : '未取得通知權限（' + p + '），仍可使用頁面內提醒', p === 'granted' ? '' : 'err');
          renderSettings();
        });
        break;
      case 'test-inpage': window.__pcdEngine.test('inpage'); break;
      case 'test-browser': {
        var eng = window.__pcdEngine;
        var go = function () {
          if (eng.test('browser')) toast('已送出測試瀏覽器通知，請看螢幕右下角');
          else toast(eng.permission() === 'file' ? '以 file:// 開啟時瀏覽器不允許通知，請用 http://localhost 開啟' : '尚未允許瀏覽器通知或已在設定中關閉，已改用頁面內提醒', 'err');
          if (!eng.canBrowserNotify()) eng.test('inpage');
        };
        if (eng.permission() === 'default') eng.requestPermission().then(function () { renderSettings(); go(); }); else go();
        break;
      }
      case 'test-1min': {
        var target = (state.selectedId && repo.get(state.selectedId) && repo.get(state.selectedId).status !== 'completed') ? state.selectedId :
          (allCases().filter(function (c) { return c.status !== 'completed'; })[0] || {}).caseId;
        if (!target) { toast('沒有未完成的案件可設定', 'err'); break; }
        var tc = svc.update(target, { reminderAt: T.toISO(T.now() + 60000), reminderEnabled: true }, { note: '通知測試：設定 1 分鐘後提醒' });
        toast('已將 ' + M.displayId(tc) + ' 設為 ' + T.fmt(tc.reminderAt, 'time') + ' 提醒，請保持頁面開啟');
        renderSidebar(); renderTopbar();
        break;
      }
      case 'reset-demo':
        confirmBox('重設示範資料？', '目前所有案件與歷程都會被清除，並重新產生 10 筆虛構示範案件。此動作無法復原。', '重設', true).then(function (ok) {
          if (!ok) return;
          repo.replaceAll(PCD.seed.build());
          state.selectedId = null; state.dirty = false; state.q = ''; state.priority = ''; state.caseType = ''; state.status = '';
          saveUI(); toast('已重設示範資料'); renderAll(true);
        });
        break;
      case 'export': {
        var blob = new Blob([JSON.stringify({ exportedAt: T.toISO(T.now()), schemaVersion: M.SCHEMA_VERSION, storageMode: 'demo-local', data: svc.exportAll().map(PCD.api.toDTO) }, null, 2)], { type: 'application/json' });
        var a2 = document.createElement('a');
        a2.href = URL.createObjectURL(blob);
        a2.download = 'problem-cases-demo-' + T.fmt(T.now(), 'date') + '.json';
        document.body.appendChild(a2); a2.click(); a2.remove();
        toast('已匯出 JSON'); break;
      }
      case 'api-send': {
        var body = null, txt = $('#api-body').value.trim();
        if (txt) { try { body = JSON.parse(txt); } catch (err) { $('#api-out').textContent = 'Request body 不是有效的 JSON：' + err.message; break; } }
        var res = apiHandle($('#api-method').value, $('#api-path').value.trim(), body, { userId: 'demo-user' });
        $('#api-out').textContent = 'HTTP ' + res.status + '\n' + JSON.stringify(res.body, null, 2);
        renderSidebar(); renderTopbar();
        break;
      }
    }
  });

  document.addEventListener('keydown', function (e) {
    var row = e.target.closest && e.target.closest('.row[data-id]');
    if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectCase(row.getAttribute('data-id')); return; }
    if (row && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      var sib = e.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
      if (sib && sib.classList.contains('row')) sib.focus();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && $('#detail') && state.selectedId && !$('.overlay')) { e.preventDefault(); saveDetail(); }
    if (e.key === 'Escape' && $('#dropdown-root').innerHTML) $('#dropdown-root').innerHTML = '';
  });

  // 在頁面任何非輸入區按 Ctrl+V：直接開啟貼上視窗並辨識
  document.addEventListener('paste', function (e) {
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if ($('.overlay') && !$('#paste-modal')) return;
    var text = (e.clipboardData || window.clipboardData).getData('text');
    if (!text || !text.trim()) return;
    e.preventDefault();
    openPaste(text);
  });

  if (window.matchMedia) {
    var mq = matchMedia('(prefers-color-scheme: dark)');
    var onMq = function () { if (settings.theme === 'system') { applyTheme(); renderTopbar(); } };
    if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
  }

  window.addEventListener('beforeunload', function (e) { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

  // 其他分頁修改資料時同步畫面
  repo.onChange(function (ev) { if (ev.external) afterChange(false); });

  // ------------------------------------------------------------------ 提醒引擎
  var engine = new PCD.ReminderEngine(svc, {
    getSettings: function () { return settings; },
    onFire: function (c, info) { reminderToast(c, info); },
    onOpen: function (id) { openCase(id); },
    onTick: function (fired) {
      // 每次檢查都更新相對時間與計數（不打斷正在編輯的內容）
      renderSidebar(); renderTopbar();
      if (LIST_VIEWS.indexOf(state.view) >= 0) { renderTable(); renderDetail(false); }
      else if (state.view === 'dashboard') renderDashboard();
      if (fired.length) document.title = '(' + fired.length + ') 提醒｜問題件助理';
    }
  });
  window.__pcdEngine = engine;
  window.addEventListener('focus', function () { document.title = '問題件助理｜Problem Case Desk（DEMO）'; });

  // 對外提供（除錯／桌面 APP 工程師在 Console 測試用）
  window.ProblemCaseDesk = { service: svc, api: apiHandle, parser: P, time: T, model: M };

  applyTheme();
  renderAll(true);
  engine.start();

  // 深層連結：/#case=PCD-261124-001（桌面 APP 通知的「開啟」按鈕可直接帶到案件）
  function openFromHash() {
    var m = /case=([^&]+)/.exec(location.hash || '');
    if (!m) return;
    var id = decodeURIComponent(m[1]);
    if (repo.get(id)) openCase(id); else toast('找不到案件 ' + id, 'err');
  }
  window.addEventListener('hashchange', openFromHash);
  openFromHash();
  if (!storageOk) toast('此瀏覽器無法使用本機儲存，重新整理後資料會消失', 'err', { ms: 8000 });
})();
