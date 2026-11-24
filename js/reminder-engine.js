/**
 * 網頁 DEMO 的提醒引擎（只在頁面開啟時運作）
 *
 * ⚠ 限制：普通網頁關閉、電腦休眠或分頁被瀏覽器凍結時，不保證能準時提醒。
 *   正式的 Windows 背景通知（系統匣常駐、通知中心、開機自動啟動）由另一個桌面 APP 負責，
 *   桌面 APP 應透過 GET /api/problem-cases/reminders/due + POST /reminders/ack 取得與回報提醒。
 */
(function (PCD) {
  'use strict';
  var M = PCD.model;

  function ReminderEngine(service, opts) {
    this.svc = service;
    this.opts = opts || {};
    this.timer = null;
    this.audioCtx = null;
  }

  ReminderEngine.prototype.start = function () {
    var self = this;
    this.stop();
    var sec = (this.opts.getSettings && this.opts.getSettings().checkIntervalSec) || 15;
    this.timer = setInterval(function () { self.check(); }, sec * 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) self.check(); });
    window.addEventListener('focus', function () { self.check(); });
    setTimeout(function () { self.check(); }, 800);
  };
  ReminderEngine.prototype.stop = function () { if (this.timer) clearInterval(this.timer); this.timer = null; };

  /** 檢查到期提醒；同一 notificationKey 只通知一次（多分頁共用 localStorage 去重） */
  ReminderEngine.prototype.check = function () {
    var self = this;
    var fired = [];
    this.svc.dueReminders().forEach(function (c) {
      var key = M.notificationKey(c);
      if (!key || c.lastNotifiedKey === key) return;
      var useBrowser = self.canBrowserNotify();
      var r = self.svc.markNotified(c.caseId, key, { channel: useBrowser ? '頁面內提醒＋瀏覽器通知' : '頁面內提醒' });
      if (r.duplicate || r.stale) return;
      fired.push(r.case);
      self.deliver(r.case, key);
    });
    if (this.opts.onTick) this.opts.onTick(fired);
    return fired;
  };

  ReminderEngine.prototype.canBrowserNotify = function () {
    var s = this.opts.getSettings ? this.opts.getSettings() : {};
    return s.browserNotify !== false && typeof Notification !== 'undefined' && Notification.permission === 'granted';
  };

  ReminderEngine.prototype.deliver = function (c, key, isTest) {
    var s = this.opts.getSettings ? this.opts.getSettings() : {};
    var title = (isTest ? '［測試］' : '') + (c.priority === 'high' ? '【急】' : '') + '問題件提醒｜' + M.displayId(c);
    var body = [M.caseTypeLabel(c.caseType), c.fb, M.statusLabel(c.status)].filter(Boolean).join(' · ') + (c.nextStep ? '\n下一步：' + c.nextStep : '');
    if (this.opts.onFire) this.opts.onFire(c, { title: title, body: body, isTest: !!isTest });
    if (s.sound !== false) this.beep();
    if (this.canBrowserNotify()) {
      try {
        var n = new Notification(title, { body: body, tag: key, requireInteraction: c.priority === 'high' });
        var self = this;
        n.onclick = function () { window.focus(); if (self.opts.onOpen) self.opts.onOpen(c.caseId); n.close(); };
        return true;
      } catch (e) { /* 部分瀏覽器（如行動版）不支援建構式通知 */ }
    }
    return false;
  };

  ReminderEngine.prototype.requestPermission = function () {
    if (typeof Notification === 'undefined') return Promise.resolve('unsupported');
    if (Notification.permission !== 'default') return Promise.resolve(Notification.permission);
    try {
      var p = Notification.requestPermission();
      return p && p.then ? p : Promise.resolve(Notification.permission);
    } catch (e) { return Promise.resolve(Notification.permission); }
  };

  ReminderEngine.prototype.permission = function () {
    if (typeof Notification === 'undefined') return 'unsupported';
    if (location.protocol === 'file:') return Notification.permission === 'granted' ? 'granted' : 'file';
    return Notification.permission;
  };

  /** 測試通知：不寫入任何案件資料 */
  ReminderEngine.prototype.test = function (kind) {
    var fake = { caseId: 'TEST', ticketNumber: 'R-測試通知', caseType: 'resend', fb: '測試顧客', status: 'in_progress', priority: 'high', nextStep: '這是一則測試通知，不會影響任何案件' };
    if (kind === 'browser') {
      if (!this.canBrowserNotify()) return false;
      var n = new Notification('［測試］問題件提醒｜R-測試通知', { body: '瀏覽器通知運作正常。注意：關閉此網頁後不會再收到提醒。', tag: 'pcd-test-' + Date.now() });
      setTimeout(function () { n.close(); }, 8000);
      return true;
    }
    this.deliver(fake, 'test', true);
    return true;
  };

  ReminderEngine.prototype.beep = function () {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.audioCtx = this.audioCtx || new Ctx();
      var ctx = this.audioCtx, t = ctx.currentTime;
      [0, 0.18].forEach(function (d) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, t + d);
        g.gain.exponentialRampToValueAtTime(0.12, t + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.15);
        o.connect(g); g.connect(ctx.destination); o.start(t + d); o.stop(t + d + 0.16);
      });
    } catch (e) { /* 瀏覽器尚未允許播放音效時略過 */ }
  };

  PCD.ReminderEngine = ReminderEngine;
})(window.PCD = window.PCD || {});
