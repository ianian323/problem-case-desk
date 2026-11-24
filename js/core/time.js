/**
 * 台灣時間（Asia/Taipei, UTC+8，無日光節約）工具。
 * 所有對外時間一律使用 ISO 8601 含 +08:00 時區字串，例如 2026-11-24T14:00:00+08:00
 * 與瀏覽器 / 電腦本身時區設定無關。
 */
(function (PCD) {
  'use strict';
  var OFFSET = 8 * 3600 * 1000;
  var DAY = 86400000;

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function now() { return Date.now(); }

  function parts(ms) {
    var d = new Date(ms + OFFSET);
    return {
      y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(),
      h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), wd: d.getUTCDay()
    };
  }

  function fromParts(y, mo, d, h, mi) {
    return Date.UTC(y, mo - 1, d, h || 0, mi || 0, 0) - OFFSET;
  }

  function isValid(ms) { return typeof ms === 'number' && !isNaN(ms); }

  function toISO(ms) {
    if (!isValid(ms)) return null;
    var p = parts(ms);
    return p.y + '-' + pad(p.mo) + '-' + pad(p.d) + 'T' + pad(p.h) + ':' + pad(p.mi) + ':' + pad(p.s) + '+08:00';
  }

  function parse(iso) {
    if (!iso) return NaN;
    if (typeof iso === 'number') return iso;
    return Date.parse(iso);
  }

  function startOfDay(ms) { var p = parts(ms); return fromParts(p.y, p.mo, p.d, 0, 0); }
  function isSameDay(a, b) { return startOfDay(a) === startOfDay(b); }
  function floorMinute(ms) { return Math.floor(ms / 60000) * 60000; }

  var WD = ['日', '一', '二', '三', '四', '五', '六'];

  /** 顯示格式 */
  function fmt(ms, style) {
    if (typeof ms === 'string') ms = parse(ms);
    if (!isValid(ms)) return '';
    var p = parts(ms);
    var hm = pad(p.h) + ':' + pad(p.mi);
    switch (style) {
      case 'time': return hm;
      case 'date': return p.y + '-' + pad(p.mo) + '-' + pad(p.d);          // <input type=date>
      case 'md': return p.mo + '/' + p.d;
      case 'full': return p.y + '/' + pad(p.mo) + '/' + pad(p.d) + ' ' + hm;
      case 'fullwd': return p.y + '/' + pad(p.mo) + '/' + pad(p.d) + '（' + WD[p.wd] + '）' + hm;
      case 'smart': {
        var n = now();
        if (isSameDay(ms, n)) return '今天 ' + hm;
        if (isSameDay(ms, n + DAY)) return '明天 ' + hm;
        if (isSameDay(ms, n - DAY)) return '昨天 ' + hm;
        return pad(p.mo) + '/' + pad(p.d) + ' ' + hm;
      }
      default: return pad(p.mo) + '/' + pad(p.d) + ' ' + hm;
    }
  }

  /** 相對時間：「35 分鐘後」「已逾期 2 小時」 */
  function relative(ms, nowMs) {
    if (typeof ms === 'string') ms = parse(ms);
    if (!isValid(ms)) return '';
    nowMs = nowMs || now();
    var diff = ms - nowMs;
    var abs = Math.abs(diff);
    var mins = Math.round(abs / 60000);
    var text;
    if (mins < 1) text = '不到 1 分鐘';
    else if (mins < 60) text = mins + ' 分鐘';
    else if (mins < 60 * 24) {
      var h = Math.floor(mins / 60), m = mins % 60;
      text = h + ' 小時' + (m ? ' ' + m + ' 分' : '');
    } else text = Math.floor(mins / 1440) + ' 天';
    return diff >= 0 ? text + '後' : '已逾期 ' + text;
  }

  /** 由 <input type=date> + <input type=time> 的值組成台灣時間 */
  function fromInputs(dateStr, timeStr) {
    if (!dateStr || !timeStr) return NaN;
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
    var tm = /^(\d{1,2}):(\d{2})/.exec(timeStr);
    if (!dm || !tm) return NaN;
    return fromParts(+dm[1], +dm[2], +dm[3], +tm[1], +tm[2]);
  }

  function hmToMinutes(hm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(hm || '');
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }

  function atTimeOfDay(dayMs, hm) {
    var p = parts(dayMs);
    var mins = hmToMinutes(hm) || 0;
    return fromParts(p.y, p.mo, p.d, Math.floor(mins / 60), mins % 60);
  }

  var DEFAULT_SETTINGS = {
    workStart: '09:00',
    workEnd: '18:00',
    eodLeadMinutes: 30,      // 今天下班前提醒：下班前 N 分鐘
    morningTime: '09:30',    // 明天早上提醒
    checkIntervalSec: 15
  };

  /**
   * 快捷提醒選項。回傳 { ms, label, warning }
   * key: 30m | 1h | 2h | eod | tomorrow
   */
  function quick(key, nowMs, settings) {
    settings = settings || DEFAULT_SETTINGS;
    nowMs = floorMinute(nowMs || now());
    switch (key) {
      case '30m': return { ms: nowMs + 30 * 60000, label: '30 分鐘後' };
      case '1h': return { ms: nowMs + 60 * 60000, label: '1 小時後' };
      case '2h': return { ms: nowMs + 120 * 60000, label: '2 小時後' };
      case 'eod': {
        var end = atTimeOfDay(nowMs, settings.workEnd || '18:00') - (settings.eodLeadMinutes || 0) * 60000;
        if (end <= nowMs) {
          return { ms: NaN, label: '今天下班前', warning: '今天的下班前提醒時間（' + fmt(end, 'time') + '）已經過了，請改選其他時間。' };
        }
        return { ms: end, label: '今天下班前' };
      }
      case 'tomorrow': return { ms: atTimeOfDay(nowMs + DAY, settings.morningTime || '09:30'), label: '明天早上' };
    }
    return { ms: NaN, label: '' };
  }

  var QUICK_OPTIONS = [
    { key: '30m', label: '30 分鐘後' },
    { key: '1h', label: '1 小時後' },
    { key: '2h', label: '2 小時後' },
    { key: 'eod', label: '今天下班前' },
    { key: 'tomorrow', label: '明天早上' }
  ];

  PCD.time = {
    OFFSET: OFFSET, DAY: DAY, TIMEZONE: 'Asia/Taipei',
    pad: pad, now: now, parts: parts, fromParts: fromParts, isValid: isValid,
    toISO: toISO, parse: parse, startOfDay: startOfDay, isSameDay: isSameDay, floorMinute: floorMinute,
    fmt: fmt, relative: relative, fromInputs: fromInputs, hmToMinutes: hmToMinutes, atTimeOfDay: atTimeOfDay,
    quick: quick, QUICK_OPTIONS: QUICK_OPTIONS, DEFAULT_SETTINGS: DEFAULT_SETTINGS
  };
})(typeof module !== 'undefined' && module.exports ? require('./ns.js') : (window.PCD = window.PCD || {}));
