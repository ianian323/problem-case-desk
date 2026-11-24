/**
 * API 契約的參考實作（路由 → CaseService）。
 * 同一份程式同時用於：
 *   1. 瀏覽器 DEMO 的「API 契約測試」面板（PCD.api.handle）
 *   2. server/mock-api-server.js（Node 本機模擬伺服器，給 Windows 桌面 APP 開發測試）
 * 規格說明見 docs/API.md
 */
(function (PCD) {
  'use strict';
  var T = PCD.time, M = PCD.model;

  var API_VERSION = '2026-11-24';

  function toDTO(c) {
    var o = PCD.repository.clone(c);
    o.notificationKey = M.notificationKey(c);
    o.reminderState = M.reminderState(c, T.now());
    o.displayId = M.displayId(c);
    return o;
  }

  function reminderDTO(c, nowMs) {
    var at = T.parse(c.reminderAt);
    return {
      caseId: c.caseId,
      displayId: M.displayId(c),
      notificationKey: M.notificationKey(c),
      reminderAt: c.reminderAt,
      overdueMinutes: Math.max(0, Math.floor((nowMs - at) / 60000)),
      alreadyNotified: c.lastNotifiedKey === M.notificationKey(c),
      title: (c.priority === 'high' ? '【急】' : '') + M.caseTypeLabel(c.caseType) + '｜' + M.displayId(c),
      body: [c.fb, c.cart, M.statusLabel(c.status)].filter(Boolean).join(' · ') + (c.nextStep ? '\n下一步：' + c.nextStep : ''),
      priority: c.priority || null,
      status: c.status,
      version: c.version
    };
  }

  function ok(status, data, meta) {
    return { status: status, body: { data: data, meta: Object.assign({ apiVersion: API_VERSION, serverTime: T.toISO(T.now()) }, meta || {}) } };
  }
  function fail(e) {
    var status = e.status || 500;
    var err = { code: e.code || 'INTERNAL', message: e.message || String(e) };
    if (e.field) err.field = e.field;
    if (e.current) err.current = toDTO(e.current);
    if (e.candidates) err.candidates = e.candidates;
    return { status: status, body: { error: err, meta: { apiVersion: API_VERSION, serverTime: T.toISO(T.now()) } } };
  }

  /**
   * @param {function(auth):CaseService} serviceFor 依登入身分取得對應的 service（個人案件存取限制）
   */
  function createHandler(serviceFor) {
    return function handle(method, rawPath, body, auth) {
      try {
        if (!auth || !auth.userId) return fail({ status: 401, code: 'UNAUTHORIZED', message: '未登入或憑證無效' });
        var svc = serviceFor(auth);
        var u = rawPath.split('?');
        var path = u[0].replace(/\/+$/, '');
        var q = {};
        (u[1] || '').split('&').forEach(function (kv) {
          if (!kv) return; var p = kv.split('='); q[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' '));
        });
        body = body || {};
        var base = '/api/problem-cases';
        if (path.indexOf(base) !== 0) return fail({ status: 404, code: 'NOT_FOUND', message: '未知的路徑' });
        var rest = path.slice(base.length).split('/').filter(Boolean);
        var nowMs = svc.now();

        // GET /api/problem-cases
        if (rest.length === 0 && method === 'GET') {
          var list = svc.list();
          var st = q.status || 'open';
          if (st === 'open') list = list.filter(function (c) { return c.status !== 'completed'; });
          else if (st !== 'all') { var set = st.split(','); list = list.filter(function (c) { return set.indexOf(c.status) >= 0; }); }
          if (q.updatedSince) { var since = T.parse(q.updatedSince); list = list.filter(function (c) { return T.parse(c.updatedAt) > since; }); }
          if (q.q) {
            var kw = q.q.toLowerCase();
            list = list.filter(function (c) { return [c.caseId, c.ticketNumber, c.paymentNumber, c.fb, c.cart, c.situation].join(' ').toLowerCase().indexOf(kw) >= 0; });
          }
          list.sort(function (a, b) { return T.parse(b.updatedAt) - T.parse(a.updatedAt); });
          var limit = Math.min(Number(q.limit) || 200, 500);
          return ok(200, list.slice(0, limit).map(toDTO), { count: Math.min(list.length, limit), total: list.length });
        }
        // POST /api/problem-cases/parse
        if (rest.length === 1 && rest[0] === 'parse' && method === 'POST') {
          return ok(200, PCD.parser.parse(body.rawLineMessage || '', { forceTemplate: body.templateType }));
        }
        // GET /api/problem-cases/reminders/due
        if (rest.length === 2 && rest[0] === 'reminders' && rest[1] === 'due' && method === 'GET') {
          var due = svc.dueReminders({ withinMinutes: q.withinMinutes });
          if (q.includeNotified !== 'true') due = due.filter(function (c) { return c.lastNotifiedKey !== M.notificationKey(c) || T.parse(c.reminderAt) > nowMs; });
          return ok(200, due.map(function (c) { return reminderDTO(c, nowMs); }), { count: due.length });
        }
        // POST /api/problem-cases/reminders/ack
        if (rest.length === 2 && rest[0] === 'reminders' && rest[1] === 'ack' && method === 'POST') {
          if (!body.caseId || !body.notificationKey) return fail({ status: 422, code: 'VALIDATION', message: '需要 caseId 與 notificationKey' });
          var r = svc.markNotified(body.caseId, body.notificationKey, { channel: body.channel || 'Windows 通知（' + (body.deviceId || 'desktop') + '）' });
          return ok(200, { caseId: body.caseId, notificationKey: body.notificationKey, duplicate: !!r.duplicate, stale: !!r.stale });
        }
        if (rest.length === 0 && method === 'POST') {
          var input = body;
          if (body.rawLineMessage && body.parse) {
            var parsed = PCD.parser.parse(body.rawLineMessage, { forceTemplate: body.templateType });
            input = Object.assign({}, parsed.fields, { templateType: parsed.templateType, rawLineMessage: parsed.rawLineMessage }, body.overrides || {});
            input.reminderAt = body.reminderAt; input.status = body.status; input.notes = body.notes; input.nextStep = body.nextStep;
          }
          if (!body.allowDuplicate) {
            var dups = svc.findDuplicates(input);
            if (dups.length) return fail({ status: 409, code: 'DUPLICATE_SUSPECTED', message: '可能是重複案件，請確認後以 allowDuplicate: true 重送，或改開啟原案件。', candidates: dups.map(function (d) { return { caseId: d.caseId, strength: d.strength, reasons: d.reasons }; }) });
          }
          return ok(201, toDTO(svc.create(input)));
        }

        var id = rest[0];
        if (rest.length === 1 && method === 'GET') return ok(200, toDTO(svc.get(id)));
        if (rest.length === 1 && method === 'PATCH') {
          return ok(200, toDTO(svc.update(id, body.changes || {}, { note: body.note, expectedVersion: body.expectedVersion })));
        }
        if (rest.length === 2 && method === 'POST') {
          var action = rest[1];
          if (action === 'history') return ok(201, toDTO(svc.addNote(id, body.note, { expectedVersion: body.expectedVersion })));
          if (action === 'snooze') return ok(200, toDTO(svc.snooze(id, { minutes: body.minutes, until: body.until, expectedVersion: body.expectedVersion })));
          if (action === 'complete') return ok(200, toDTO(svc.complete(id, body.note, { expectedVersion: body.expectedVersion })));
          if (action === 'reopen') return ok(200, toDTO(svc.reopen(id, { status: body.status, reminderAt: body.reminderAt, note: body.note, expectedVersion: body.expectedVersion })));
        }
        return fail({ status: 405, code: 'METHOD_NOT_ALLOWED', message: method + ' ' + path + ' 不支援' });
      } catch (e) {
        return fail(e);
      }
    };
  }

  PCD.api = { createHandler: createHandler, toDTO: toDTO, reminderDTO: reminderDTO, API_VERSION: API_VERSION };
})(typeof module !== 'undefined' && module.exports ? require('./ns.js') : (window.PCD = window.PCD || {}));
