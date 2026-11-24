/**
 * 問題件助理｜資料模型（網站與 Windows 桌面 APP 共用契約）
 * SCHEMA_VERSION 變更時須同步更新 docs/DATA_MODEL.md 與 docs/API.md
 */
(function (PCD) {
  'use strict';
  var T = PCD.time;

  var SCHEMA_VERSION = 1;

  var TEMPLATE_TYPES = {
    problem: { label: '問題公版', keywords: ['問題公版', '公版', '問題'] },
    shopping_credit: { label: '購物金急件', keywords: ['購物金急件', '購物金公版'] }
  };

  var STATUSES = [
    { code: 'pending', label: '待處理', group: 'open' },
    { code: 'in_progress', label: '處理中', group: 'open' },
    { code: 'waiting_warehouse', label: '等待倉庫', group: 'waiting' },
    { code: 'waiting_manager', label: '等待主管', group: 'waiting' },
    { code: 'waiting_other', label: '等待其他單位', group: 'waiting' },
    { code: 'completed', label: '已完成', group: 'done' }
  ];

  var CASE_TYPES = [
    { code: 'shipping_status', label: '貨況' },
    { code: 'resend', label: '補寄' },
    { code: 'exchange', label: '換貨' },
    { code: 'return', label: '退貨' },
    { code: 'refund', label: '退款' },
    { code: 'other', label: '其他' },
    { code: 'shopping_credit', label: '購物金' }   // 由「購物金急件」公版自動帶入，非 LINE 欄位
  ];

  var PRIORITIES = [
    { code: 'high', label: '高', rank: 3 },
    { code: 'medium', label: '中', rank: 2 },
    { code: 'low', label: '低', rank: 1 }
  ];

  var CHANNELS = [{ code: 'LINE', label: 'LINE' }, { code: 'FB', label: 'FB' }];

  var HISTORY_ACTIONS = {
    created: '建立案件',
    status_changed: '修改狀態',
    note_added: '處理紀錄',
    field_updated: '修改案件資料',
    notes_updated: '更新個人備註／下一步',
    reminder_set: '設定提醒',
    reminder_snoozed: '延後提醒',
    reminder_cleared: '取消提醒',
    reminder_fired: '提醒到期',
    completed: '標記完成',
    reopened: '重新開啟',
    message_appended: '追加 LINE 訊息'
  };
  var REMINDER_ACTIONS = ['reminder_set', 'reminder_snoozed', 'reminder_cleared', 'reminder_fired'];

  /** 可由使用者編輯的結構化欄位（原始 LINE 文字 rawLineMessage 永遠不可修改） */
  var EDITABLE_FIELDS = ['ticketNumber', 'paymentNumber', 'fb', 'cart', 'channel', 'caseType', 'priority', 'amount', 'desiredReplyText', 'situation'];
  var FIELD_LABELS = {
    ticketNumber: '工單號碼', paymentNumber: '付款編號', fb: 'FB', cart: '購物車／場次',
    channel: '聯絡平台', caseType: '案件類型', priority: '緊急程度', amount: '應入購物金',
    desiredReplyText: '希望回覆／完成時間', situation: '狀況', status: '處理狀態',
    reminderAt: '提醒時間', notes: '個人備註', nextStep: '下一步待辦'
  };

  function find(list, code) {
    for (var i = 0; i < list.length; i++) if (list[i].code === code) return list[i];
    return null;
  }
  function label(list, code, fallback) { var x = find(list, code); return x ? x.label : (fallback == null ? '' : fallback); }

  function statusLabel(c) { return label(STATUSES, c, c); }
  function caseTypeLabel(c) { return label(CASE_TYPES, c, '未填'); }
  function priorityLabel(c) { return label(PRIORITIES, c, '未填'); }
  function priorityRank(c) { var p = find(PRIORITIES, c); return p ? p.rank : 2; }
  function isWaiting(status) { var s = find(STATUSES, status); return !!s && s.group === 'waiting'; }

  function rid(prefix) {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /**
   * 工作助手自己的案件 ID：PCD-YYMMDD-NNN
   * 注意：這不是 R! 正式工單號碼，正式工單號碼存放於 ticketNumber。
   */
  function newCaseId(existingIds, nowMs) {
    var p = T.parts(nowMs || T.now());
    var prefix = 'PCD-' + String(p.y).slice(2) + T.pad(p.mo) + T.pad(p.d) + '-';
    var max = 0;
    (existingIds || []).forEach(function (id) {
      if (id && id.indexOf(prefix) === 0) {
        var n = parseInt(id.slice(prefix.length), 10);
        if (n > max) max = n;
      }
    });
    var next = String(max + 1);
    while (next.length < 3) next = '0' + next;
    return prefix + next;
  }

  function historyEntry(action, data, nowMs, source) {
    data = data || {};
    return {
      id: rid('h_'),
      at: T.toISO(nowMs || T.now()),
      action: action,
      actionLabel: HISTORY_ACTIONS[action] || action,
      fromStatus: data.fromStatus || null,
      toStatus: data.toStatus || null,
      note: data.note || '',
      changes: data.changes || null,     // [{ field, from, to }]
      reminderAt: data.reminderAt || null,
      by: data.by || 'me',
      source: source || 'web'            // web | desktop | api
    };
  }

  function emptyCase() {
    return {
      schemaVersion: SCHEMA_VERSION,
      caseId: null,
      templateType: null,
      ticketNumber: '',
      paymentNumber: '',
      fb: '',
      cart: '',
      channel: '',
      caseType: '',
      priority: '',
      amount: null,
      desiredReplyText: '',
      situation: '',
      status: 'pending',
      reminderAt: null,
      reminderEnabled: false,
      createdAt: null,
      updatedAt: null,
      completedAt: null,
      rawLineMessage: '',
      notes: '',
      nextStep: '',
      history: [],
      // ---- 正式版預留欄位 ----
      ownerId: 'demo-user',          // 使用者身分（正式版由登入身分帶入）
      version: 1,                    // 資料版本號（樂觀鎖）
      lastNotifiedAt: null,          // 已提醒時間
      lastNotifiedKey: null,         // 最後一次已送出的通知去重識別
      nextReminderAt: null           // 下次提醒時間（= reminderEnabled ? reminderAt : null）
    };
  }

  /** 通知去重識別：同一案件同一提醒時間只通知一次 */
  function notificationKey(c) {
    return c && c.reminderEnabled && c.reminderAt ? c.caseId + '@' + c.reminderAt : null;
  }

  /**
   * 提醒狀態：none | upcoming | today | overdue | completed
   */
  function reminderState(c, nowMs) {
    if (c.status === 'completed') return 'completed';
    if (!c.reminderEnabled || !c.reminderAt) return 'none';
    nowMs = nowMs || T.now();
    var ms = T.parse(c.reminderAt);
    if (ms <= nowMs) return 'overdue';
    if (T.isSameDay(ms, nowMs)) return 'today';
    return 'upcoming';
  }

  /** 顯示用識別碼：有工單號碼顯示工單，否則顯示助手案件 ID */
  function displayId(c) { return c.ticketNumber || c.caseId; }

  PCD.model = {
    SCHEMA_VERSION: SCHEMA_VERSION, TEMPLATE_TYPES: TEMPLATE_TYPES, STATUSES: STATUSES, CASE_TYPES: CASE_TYPES,
    PRIORITIES: PRIORITIES, CHANNELS: CHANNELS, HISTORY_ACTIONS: HISTORY_ACTIONS, REMINDER_ACTIONS: REMINDER_ACTIONS,
    EDITABLE_FIELDS: EDITABLE_FIELDS, FIELD_LABELS: FIELD_LABELS,
    find: find, statusLabel: statusLabel, caseTypeLabel: caseTypeLabel, priorityLabel: priorityLabel,
    priorityRank: priorityRank, isWaiting: isWaiting, templateLabel: function (t) { return TEMPLATE_TYPES[t] ? TEMPLATE_TYPES[t].label : '未辨識'; },
    rid: rid, newCaseId: newCaseId, historyEntry: historyEntry, emptyCase: emptyCase,
    notificationKey: notificationKey, reminderState: reminderState, displayId: displayId
  };
})(typeof module !== 'undefined' && module.exports ? require('./ns.js') : (window.PCD = window.PCD || {}));
