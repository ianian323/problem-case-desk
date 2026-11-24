/**
 * 案件邏輯層：建立、修改、狀態、提醒、歷程、重複檢查。
 * 不碰 DOM，網站 UI、模擬 API、未來後端都共用同一套規則。
 */
(function (PCD) {
  'use strict';
  var T = PCD.time, M = PCD.model, clone = PCD.repository.clone;

  function ServiceError(code, message, status, extra) {
    this.code = code; this.message = message; this.status = status || 400;
    if (extra) for (var k in extra) this[k] = extra[k];
  }

  function norm(s) { return String(s || '').replace(/\s+/g, '').toUpperCase(); }

  function CaseService(repo, opts) {
    opts = opts || {};
    this.repo = repo;
    this.now = opts.now || T.now;
    this.source = opts.source || 'web';
    this.ownerId = opts.ownerId || 'demo-user';
  }

  CaseService.prototype._touch = function (c, nowMs) {
    c.updatedAt = T.toISO(nowMs);
    c.version = (c.version || 0) + 1;
    c.nextReminderAt = c.reminderEnabled && c.status !== 'completed' ? c.reminderAt : null;
    return c;
  };

  CaseService.prototype._load = function (id, expectedVersion) {
    var c = this.repo.get(id);
    if (!c || (c.ownerId && c.ownerId !== this.ownerId)) throw new ServiceError('NOT_FOUND', '找不到案件 ' + id, 404);
    if (expectedVersion != null && expectedVersion !== c.version) {
      throw new ServiceError('VERSION_CONFLICT', '案件已在其他地方被更新，請重新載入後再修改。', 409, { current: c });
    }
    return c;
  };

  CaseService.prototype._push = function (c, action, data, nowMs) {
    c.history.push(M.historyEntry(action, data, nowMs, this.source));
  };

  CaseService.prototype.list = function () {
    var owner = this.ownerId;
    return this.repo.all().filter(function (c) { return !c.ownerId || c.ownerId === owner; });
  };
  CaseService.prototype.get = function (id) { return this._load(id); };

  function validateFields(input) {
    if (input.amount !== null && input.amount !== undefined && input.amount !== '') {
      var err = PCD.parser.validateAmount(input.amount);
      if (err) throw new ServiceError('VALIDATION', '應入購物金：' + err, 422, { field: 'amount' });
    }
    if (input.status && !M.find(M.STATUSES, input.status)) throw new ServiceError('VALIDATION', '未知的狀態 ' + input.status, 422, { field: 'status' });
    if (input.priority && !M.find(M.PRIORITIES, input.priority)) throw new ServiceError('VALIDATION', '未知的緊急程度', 422, { field: 'priority' });
    if (input.caseType && !M.find(M.CASE_TYPES, input.caseType)) throw new ServiceError('VALIDATION', '未知的案件類型', 422, { field: 'caseType' });
    if (input.reminderAt && !T.isValid(T.parse(input.reminderAt))) throw new ServiceError('VALIDATION', '提醒時間格式錯誤', 422, { field: 'reminderAt' });
  }

  /**
   * 建立案件。input 可含公版欄位 + status/reminderAt/notes/nextStep/rawLineMessage
   */
  CaseService.prototype.create = function (input) {
    input = input || {};
    validateFields(input);
    var nowMs = this.now();
    var c = M.emptyCase();
    var all = this.repo.all();
    c.caseId = M.newCaseId(all.map(function (x) { return x.caseId; }), nowMs);
    c.ownerId = this.ownerId;
    c.templateType = input.templateType || null;
    M.EDITABLE_FIELDS.forEach(function (k) { if (input[k] !== undefined && input[k] !== null) c[k] = input[k]; });
    c.amount = input.amount === '' || input.amount === undefined ? null : (input.amount === null ? null : Number(input.amount));
    c.rawLineMessage = input.rawLineMessage || '';
    c.notes = input.notes || '';
    c.nextStep = input.nextStep || '';
    c.status = input.status || 'pending';
    c.createdAt = T.toISO(nowMs);
    var hasIdentifier = c.ticketNumber || c.paymentNumber || c.fb || c.cart || c.rawLineMessage || c.situation;
    if (!hasIdentifier) throw new ServiceError('VALIDATION', '請至少貼上 LINE 訊息，或填寫工單號碼／付款編號／FB／購物車其中一項。', 422);

    this._push(c, 'created', { toStatus: c.status, note: input.createNote || ('由「' + M.templateLabel(c.templateType) + '」建立') }, nowMs);
    if (input.reminderAt && c.status !== 'completed') {
      c.reminderAt = T.toISO(T.parse(input.reminderAt));
      c.reminderEnabled = true;
      this._push(c, 'reminder_set', { reminderAt: c.reminderAt, note: '提醒時間 ' + T.fmt(c.reminderAt, 'fullwd') }, nowMs);
    }
    if (c.status === 'completed') c.completedAt = T.toISO(nowMs);
    this._touch(c, nowMs);
    c.version = 1;
    return this.repo.put(c);
  };

  /**
   * 修改案件。changes 可含：公版欄位、status、reminderAt、reminderEnabled、notes、nextStep
   * meta: { note, expectedVersion }
   */
  CaseService.prototype.update = function (id, changes, meta) {
    meta = meta || {};
    changes = changes || {};
    validateFields(changes);
    var nowMs = this.now();
    var c = this._load(id, meta.expectedVersion);
    var self = this;
    var noteUsed = false;

    // 1. 公版欄位
    var diffs = [];
    M.EDITABLE_FIELDS.forEach(function (k) {
      if (!(k in changes)) return;
      var v = changes[k];
      if (k === 'amount') v = v === '' || v === null || v === undefined ? null : Number(v);
      if ((c[k] == null ? '' : String(c[k])) !== (v == null ? '' : String(v))) {
        diffs.push({ field: k, from: c[k], to: v });
        c[k] = v;
      }
    });
    if (diffs.length) {
      this._push(c, 'field_updated', {
        changes: diffs,
        note: diffs.map(function (d) { return M.FIELD_LABELS[d.field] + '：' + (d.from == null || d.from === '' ? '（空白）' : fmtVal(d.field, d.from)) + ' → ' + (d.to == null || d.to === '' ? '（空白）' : fmtVal(d.field, d.to)); }).join('；')
      }, nowMs);
    }

    // 2. 備註 / 下一步
    var nchg = [];
    if ('notes' in changes && (changes.notes || '') !== (c.notes || '')) { nchg.push('個人備註'); c.notes = changes.notes || ''; }
    if ('nextStep' in changes && (changes.nextStep || '') !== (c.nextStep || '')) { nchg.push('下一步待辦'); c.nextStep = changes.nextStep || ''; }
    if (nchg.length) this._push(c, 'notes_updated', { note: '更新' + nchg.join('、') + (c.nextStep && nchg.indexOf('下一步待辦') >= 0 ? '：' + c.nextStep : '') }, nowMs);

    // 3. 狀態
    if (changes.status && changes.status !== c.status) {
      var from = c.status, to = changes.status;
      if (to === 'completed') {
        this._complete(c, meta.note, nowMs);
      } else if (from === 'completed') {
        c.status = to; c.completedAt = null;
        this._push(c, 'reopened', { fromStatus: from, toStatus: to, note: meta.note || '' }, nowMs);
      } else {
        c.status = to;
        this._push(c, 'status_changed', { fromStatus: from, toStatus: to, note: meta.note || '' }, nowMs);
      }
      noteUsed = true;
    }

    // 4. 提醒
    if (c.status !== 'completed' && ('reminderAt' in changes || 'reminderEnabled' in changes)) {
      var newAt = 'reminderAt' in changes ? (changes.reminderAt ? T.toISO(T.parse(changes.reminderAt)) : null) : c.reminderAt;
      var newEnabled = 'reminderEnabled' in changes ? !!changes.reminderEnabled : (newAt ? true : c.reminderEnabled);
      if (!newAt) newEnabled = false;
      if (newAt !== c.reminderAt || newEnabled !== c.reminderEnabled) {
        if (!newEnabled) {
          this._push(c, 'reminder_cleared', { reminderAt: c.reminderAt, note: '取消提醒' + (c.reminderAt ? '（原 ' + T.fmt(c.reminderAt, 'full') + '）' : '') }, nowMs);
        } else {
          this._push(c, 'reminder_set', { reminderAt: newAt, note: (c.reminderEnabled && c.reminderAt ? '重新設定提醒：' + T.fmt(c.reminderAt, 'short') + ' → ' : '設定提醒：') + T.fmt(newAt, 'fullwd') }, nowMs);
        }
        c.reminderAt = newAt;
        c.reminderEnabled = newEnabled;
      }
    }

    // 5. 處理紀錄
    if (meta.note && !noteUsed) this._push(c, 'note_added', { note: meta.note }, nowMs);

    this._touch(c, nowMs);
    return this.repo.put(c);
  };

  function fmtVal(field, v) {
    if (field === 'caseType') return M.caseTypeLabel(v);
    if (field === 'priority') return M.priorityLabel(v);
    if (field === 'amount') return '$' + Number(v).toLocaleString('zh-TW');
    return String(v).length > 40 ? String(v).slice(0, 40) + '…' : String(v);
  }

  CaseService.prototype._complete = function (c, note, nowMs) {
    var from = c.status;
    c.status = 'completed';
    c.completedAt = T.toISO(nowMs);
    this._push(c, 'completed', { fromStatus: from, toStatus: 'completed', note: note || '' }, nowMs);
    if (c.reminderEnabled) {
      this._push(c, 'reminder_cleared', { reminderAt: c.reminderAt, note: '案件完成，自動停止提醒' }, nowMs);
    }
    c.reminderEnabled = false;
    c.reminderAt = null;
  };

  CaseService.prototype.addNote = function (id, note, meta) {
    if (!note || !String(note).trim()) throw new ServiceError('VALIDATION', '請輸入處理紀錄內容', 422);
    return this.update(id, {}, { note: String(note).trim(), expectedVersion: meta && meta.expectedVersion });
  };

  CaseService.prototype.complete = function (id, note, meta) {
    var nowMs = this.now();
    var c = this._load(id, meta && meta.expectedVersion);
    if (c.status === 'completed') throw new ServiceError('INVALID_STATE', '案件已是完成狀態', 409);
    this._complete(c, note, nowMs);
    this._touch(c, nowMs);
    return this.repo.put(c);
  };

  /** 重新開啟：可同時設定新狀態與提醒 */
  CaseService.prototype.reopen = function (id, opts) {
    opts = opts || {};
    var nowMs = this.now();
    var c = this._load(id, opts.expectedVersion);
    if (c.status !== 'completed') throw new ServiceError('INVALID_STATE', '只有已完成的案件可以重新開啟', 409);
    var to = opts.status && opts.status !== 'completed' ? opts.status : 'in_progress';
    c.status = to; c.completedAt = null;
    this._push(c, 'reopened', { fromStatus: 'completed', toStatus: to, note: opts.note || '' }, nowMs);
    if (opts.reminderAt) {
      c.reminderAt = T.toISO(T.parse(opts.reminderAt)); c.reminderEnabled = true;
      this._push(c, 'reminder_set', { reminderAt: c.reminderAt, note: '重新開啟後設定提醒：' + T.fmt(c.reminderAt, 'fullwd') }, nowMs);
    }
    this._touch(c, nowMs);
    return this.repo.put(c);
  };

  /** 延後提醒：minutes 或 until（ISO） */
  CaseService.prototype.snooze = function (id, opts) {
    opts = opts || {};
    var nowMs = this.now();
    var c = this._load(id, opts.expectedVersion);
    if (c.status === 'completed') throw new ServiceError('INVALID_STATE', '已完成的案件不會再提醒，請先重新開啟', 409);
    var target = opts.until ? T.parse(opts.until) : T.floorMinute(nowMs) + (Number(opts.minutes) || 30) * 60000;
    if (!T.isValid(target)) throw new ServiceError('VALIDATION', '延後時間格式錯誤', 422);
    var prev = c.reminderEnabled ? c.reminderAt : null;
    c.reminderAt = T.toISO(target); c.reminderEnabled = true;
    this._push(c, 'reminder_snoozed', {
      reminderAt: c.reminderAt,
      note: (opts.minutes ? '延後 ' + opts.minutes + ' 分鐘' : '延後') + '：' + (prev ? T.fmt(prev, 'short') + ' → ' : '') + T.fmt(c.reminderAt, 'fullwd')
    }, nowMs);
    this._touch(c, nowMs);
    return this.repo.put(c);
  };

  /** 追加同一案件的新 LINE 訊息（不覆蓋任何既有欄位） */
  CaseService.prototype.appendMessage = function (id, raw) {
    var nowMs = this.now();
    var c = this._load(id);
    this._push(c, 'message_appended', { note: raw }, nowMs);
    this._touch(c, nowMs);
    return this.repo.put(c);
  };

  /** 記錄提醒已送出（通知去重）。同一 notificationKey 只記錄一次 */
  CaseService.prototype.markNotified = function (id, key, info) {
    var nowMs = this.now();
    var c = this._load(id);
    if (!key || key !== M.notificationKey(c)) return { case: c, duplicate: false, stale: true };
    if (c.lastNotifiedKey === key) return { case: c, duplicate: true };
    c.lastNotifiedKey = key;
    c.lastNotifiedAt = T.toISO(nowMs);
    this._push(c, 'reminder_fired', { reminderAt: c.reminderAt, note: '提醒已送出（' + ((info && info.channel) || '頁面內提醒') + '）' }, nowMs);
    c.updatedAt = T.toISO(nowMs);   // 送出通知不算資料修改，不增加 version
    return { case: this.repo.put(c), duplicate: false };
  };

  /** 到期（或 withinMinutes 分鐘內將到期）的提醒 */
  CaseService.prototype.dueReminders = function (opts) {
    opts = opts || {};
    var nowMs = this.now();
    var limit = nowMs + (Number(opts.withinMinutes) || 0) * 60000;
    return this.list().filter(function (c) {
      return c.status !== 'completed' && c.reminderEnabled && c.reminderAt && T.parse(c.reminderAt) <= limit;
    }).sort(function (a, b) { return T.parse(a.reminderAt) - T.parse(b.reminderAt); });
  };

  /**
   * 重複案件檢查（不會覆蓋任何資料，只回傳候選讓使用者決定）
   * exact：同工單號碼；possible：同付款編號，或同購物車 + 同案件類型
   */
  CaseService.prototype.findDuplicates = function (input) {
    var t = norm(input.ticketNumber), p = norm(input.paymentNumber), cart = norm(input.cart), type = input.caseType;
    var out = [];
    this.list().forEach(function (c) {
      var reasons = [], strength = null;
      if (t && norm(c.ticketNumber) === t) { reasons.push('工單號碼相同'); strength = 'exact'; }
      if (p && norm(c.paymentNumber) === p) { reasons.push('付款編號相同'); strength = strength || 'possible'; }
      if (cart && type && norm(c.cart) === cart && c.caseType === type) { reasons.push('購物車與案件類型相同'); strength = strength || 'possible'; }
      if (strength) out.push({ caseId: c.caseId, strength: strength, reasons: reasons, case: c });
    });
    return out.sort(function (a, b) { return (a.strength === 'exact' ? 0 : 1) - (b.strength === 'exact' ? 0 : 1); });
  };

  /** 匯出 / 匯入（DEMO 備份用） */
  CaseService.prototype.exportAll = function () { return clone(this.list()); };

  /** 處理紀錄（全部案件的歷程攤平） */
  CaseService.prototype.activity = function () {
    var out = [];
    this.list().forEach(function (c) {
      (c.history || []).forEach(function (h) { out.push({ caseId: c.caseId, displayId: M.displayId(c), fb: c.fb, entry: h }); });
    });
    return out.sort(function (a, b) { return T.parse(b.entry.at) - T.parse(a.entry.at); });
  };

  /** 複製給前鋒客服的案件摘要 */
  CaseService.prototype.summaryText = function (c) {
    var lines = ['【問題件處理進度】'];
    if (c.ticketNumber) lines.push('工單號碼：' + c.ticketNumber);
    else lines.push('案件編號：' + c.caseId + '（問題件助理）');
    if (c.paymentNumber) lines.push('付款編號：' + c.paymentNumber);
    if (c.fb) lines.push('FB：' + c.fb);
    if (c.cart) lines.push('購物車／場次：' + c.cart);
    lines.push('案件類型：' + M.caseTypeLabel(c.caseType));
    if (c.amount != null) lines.push('應入購物金：$' + Number(c.amount).toLocaleString('zh-TW') + '（處理中，以實際入帳為準）');
    lines.push('目前狀態：' + M.statusLabel(c.status));
    var lastNote = null;
    for (var i = c.history.length - 1; i >= 0; i--) {
      var h = c.history[i];
      if ((h.action === 'note_added' || h.action === 'status_changed' || h.action === 'completed') && h.note) { lastNote = h.note; break; }
    }
    if (lastNote) lines.push('處理說明：' + lastNote);
    if (c.nextStep && c.status !== 'completed') lines.push('下一步：' + c.nextStep);
    if (c.status !== 'completed' && c.reminderEnabled && c.reminderAt) lines.push('預計 ' + T.fmt(c.reminderAt, 'short') + ' 前再回覆進度');
    return lines.join('\n');
  };

  PCD.CaseService = CaseService;
  PCD.ServiceError = ServiceError;
})(typeof module !== 'undefined' && module.exports ? require('./ns.js') : (window.PCD = window.PCD || {}));
