/**
 * LINE 公版解析器（問題公版／購物金急件）
 * 原則：只解析使用者主動貼上的文字；未提供的欄位保持空白，不自行編造；
 *       日期不完整或有歧義時只給「候選時間」並要求人員確認。
 */
(function (PCD) {
  'use strict';
  var T = PCD.time;

  // 欄位定義：labels 為正規化後（去空白、／→/、英文大寫）的標籤
  var FIELD_DEFS = [
    { key: 'ticketNumber', labels: ['工單號碼', '工單編號', '工單號'] },
    { key: 'fb', labels: ['FB', 'FB名稱', '臉書'] },
    { key: 'paymentNumber', labels: ['付款編號', '付款單號'] },
    { key: 'cart', labels: ['購物車/場次', '購物車', '場次', '購物車/直播場次'] },
    { key: 'channel', labels: ['聯絡平台', '聯絡平臺'] },
    { key: 'caseType', labels: ['案件類型'] },
    { key: 'priority', labels: ['緊急程度'] },
    { key: 'amount', labels: ['應入購物金'] },
    { key: 'desiredReplyText', labels: ['希望回覆時間', '希望完成/回覆時間', '希望回覆/完成時間', '希望完成時間'] },
    { key: 'situation', labels: ['狀況', '狀況說明'], multiline: true }
  ];
  var LABEL_MAP = {};
  FIELD_DEFS.forEach(function (f) { f.labels.forEach(function (l) { LABEL_MAP[l] = f; }); });

  var PROBLEM_HEADER = /【\s*問題件協助\s*】/;
  var CREDIT_KEYWORDS = ['購物金急件', '購物金公版'];
  var PROBLEM_KEYWORDS = ['問題公版', '公版', '問題'];

  var CASE_TYPE_WORDS = [
    ['貨況', 'shipping_status'], ['補寄', 'resend'], ['換貨', 'exchange'],
    ['退貨', 'return'], ['退款', 'refund'], ['其他', 'other']
  ];
  var PRIORITY_WORDS = [['高', 'high'], ['中', 'medium'], ['低', 'low']];

  function toHalfWidth(s) {
    return String(s).replace(/[！-～]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    }).replace(/　/g, ' ');
  }

  function normalizeLabel(s) {
    return toHalfWidth(s)
      .replace(/^[\s・•●▪◆■\-*>]+/, '')
      .replace(/[\s​]/g, '')
      .toUpperCase();
  }

  function cleanText(text) {
    return String(text || '')
      .replace(/\r\n?/g, '\n')
      .replace(/[​‌‍﻿]/g, '');
  }

  /** 拆解「標籤：值」；支援全形／半形冒號、多餘空白 */
  function splitLabel(line) {
    var m = /^([^:：]{1,20})[:：](.*)$/.exec(line);
    if (!m) return null;
    var lbl = normalizeLabel(m[1]);
    var def = LABEL_MAP[lbl];
    if (!def) return null;
    return { def: def, label: lbl, value: m[2].trim() };
  }

  /** 若值仍是公版預設選項（含多個選項字詞），視為未填 */
  function matchOptions(value, words) {
    var hits = [];
    words.forEach(function (w) { if (value.indexOf(w[0]) >= 0) hits.push(w); });
    return hits;
  }

  function normalizeChannel(v) {
    var s = toHalfWidth(v).toUpperCase();
    var line = /LINE/.test(s), fb = /FB|FACEBOOK|臉書/.test(s);
    if (line && !fb) return { value: 'LINE' };
    if (fb && !line) return { value: 'FB' };
    if (line && fb) return { value: '', warn: '聯絡平台仍為「LINE／FB」，視為未填，請確認。' };
    return { value: '', warn: '無法判斷聯絡平台「' + v + '」，請手動選擇。' };
  }

  function normalizeCaseType(v) {
    var hits = matchOptions(v, CASE_TYPE_WORDS);
    if (hits.length === 1) return { value: hits[0][1] };
    if (hits.length > 1) return { value: '', warn: '案件類型含多個選項（' + v + '），視為未填，請選擇。' };
    return { value: '', warn: '無法判斷案件類型「' + v + '」，請手動選擇。' };
  }

  function normalizePriority(v) {
    var s = v.replace(/緊急程度/g, '');
    var hits = matchOptions(s, PRIORITY_WORDS);
    if (hits.length === 1) return { value: hits[0][1] };
    if (hits.length > 1) return { value: '', warn: '緊急程度仍為「低／中／高」或含多個選項，視為未填，請選擇。' };
    return { value: '', warn: '無法判斷緊急程度「' + v + '」，請手動選擇。' };
  }

  /** 金額：支援 $、NT$、逗號、元；只驗證格式，不代表已入帳 */
  function parseAmount(v) {
    var s = toHalfWidth(v).replace(/NT\$?|TWD|\$|元|,|\s/gi, '');
    if (s === '') return { value: null };
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return { value: null, error: '應入購物金「' + v + '」不是有效金額，請修正。' };
    var n = parseFloat(s);
    return { value: n };
  }

  function validateAmount(n) {
    if (n === null || n === undefined || n === '') return null;
    var x = Number(n);
    if (isNaN(x) || x < 0) return '金額必須是 0 以上的數字';
    if (Math.round(x * 100) !== x * 100) return '金額最多兩位小數';
    if (x > 1000000) return '金額異常偏高，請確認';
    return null;
  }

  var CN_NUM = { '一': 1, '二': 2, '兩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10, '十一': 11, '十二': 12 };

  /**
   * 解析「希望回覆時間」為候選時間。永遠不自動套用為提醒時間。
   * 回傳 { ms, dateOnly, needsConfirm, reasons[] } 或 null
   */
  function parseDesiredTime(text, nowMs, settings) {
    if (!text) return null;
    nowMs = nowMs || T.now();
    settings = settings || T.DEFAULT_SETTINGS;
    var s = toHalfWidth(text).replace(/\s+/g, '');
    if (!s) return null;
    var reasons = [];
    var today = T.parts(nowMs);
    var y = null, mo = null, d = null, explicitYear = false;
    var m;

    if ((m = /(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/.exec(s))) {
      y = +m[1]; mo = +m[2]; d = +m[3]; explicitYear = true;
      s = s.replace(m[0], ' ');
    } else if ((m = /(\d{1,2})[\/\-月](\d{1,2})日?/.exec(s))) {
      y = today.y; mo = +m[1]; d = +m[2];
      reasons.push('未提供年份，暫以 ' + y + ' 年判斷');
      s = s.replace(m[0], ' ');
    } else if ((m = /(今天|今日|明天|明日|後天)/.exec(s))) {
      var add = /明/.test(m[1]) ? 1 : (m[1] === '後天' ? 2 : 0);
      var dp = T.parts(nowMs + add * T.DAY);
      y = dp.y; mo = dp.mo; d = dp.d;
      reasons.push('「' + m[1] + '」以今天 ' + today.mo + '/' + today.d + ' 推算');
    }
    if (mo !== null && (mo < 1 || mo > 12 || d < 1 || d > 31)) {
      return { ms: NaN, dateOnly: false, needsConfirm: true, reasons: ['日期「' + text + '」不合理，請手動設定'] };
    }

    var h = null, mi = 0;
    if ((m = /(上午|早上|中午|下午|晚上|傍晚)?(\d{1,2}):(\d{2})/.exec(s))) {
      h = +m[2]; mi = +m[3];
      if (m[1] && /下午|晚上|傍晚/.test(m[1]) && h < 12) h += 12;
    } else if ((m = /(上午|早上|中午|下午|晚上|傍晚)?(\d{1,2}|十[一二]?|[一二兩三四五六七八九十])點(半|(\d{1,2})分?)?/.exec(s))) {
      h = /\d/.test(m[2]) ? +m[2] : CN_NUM[m[2]];
      mi = m[3] === '半' ? 30 : (m[4] ? +m[4] : 0);
      if (m[1]) {
        if (/下午|晚上|傍晚/.test(m[1]) && h < 12) h += 12;
        if (m[1] === '中午' && h < 6) h += 12;
      } else if (h >= 1 && h <= 7) {
        h += 12; reasons.push('未註明上午／下午，暫以下午判斷');
      }
    } else if (/下班前|下班/.test(s)) {
      var end = T.hmToMinutes(settings.workEnd) - (settings.eodLeadMinutes || 0);
      h = Math.floor(end / 60); mi = end % 60;
      reasons.push('「下班前」以 ' + T.pad(h) + ':' + T.pad(mi) + ' 判斷');
    } else if (/中午/.test(s)) {
      h = 12; mi = 0; reasons.push('「中午」以 12:00 判斷');
    } else if (/早上|上午/.test(s) && /今|明|後|\//.test(text)) {
      var mt = T.hmToMinutes(settings.morningTime);
      h = Math.floor(mt / 60); mi = mt % 60; reasons.push('「早上」以 ' + settings.morningTime + ' 判斷');
    }
    if (h !== null && (h > 23 || mi > 59)) {
      return { ms: NaN, dateOnly: false, needsConfirm: true, reasons: ['時間「' + text + '」不合理，請手動設定'] };
    }

    if (mo === null && h === null) {
      return { ms: NaN, dateOnly: false, needsConfirm: true, reasons: ['無法辨識「' + text + '」，請手動設定提醒時間'] };
    }
    if (mo === null) {
      y = today.y; mo = today.mo; d = today.d;
      reasons.push('未提供日期，暫以今天判斷');
    }
    if (h === null) {
      return { ms: NaN, dateOnly: true, date: y + '-' + T.pad(mo) + '-' + T.pad(d), needsConfirm: true, reasons: reasons.concat(['未提供時間，請補上時間']) };
    }
    var ms = T.fromParts(y, mo, d, h, mi);
    if (ms < nowMs) reasons.push('此時間已早於現在');
    return { ms: ms, dateOnly: false, needsConfirm: true, exact: explicitYear && reasons.length === 0, reasons: reasons };
  }

  function detect(lines, labelsSeen) {
    var problem = 0, credit = 0;
    var text = lines.join('\n');
    if (PROBLEM_HEADER.test(text)) problem += 5;
    if (labelsSeen.ticketNumber) problem += 3;
    if (labelsSeen.caseType) problem += 2;
    if (labelsSeen.priority) problem += 2;
    if (labelsSeen.channel) problem += 1;
    if (labelsSeen['付款編號']) problem += 1;
    if (labelsSeen['購物車/場次']) problem += 1;
    if (labelsSeen['希望回覆時間']) problem += 1;
    if (labelsSeen.amount) credit += 5;
    if (labelsSeen['付款單號']) credit += 2;
    if (labelsSeen['希望完成/回覆時間']) credit += 2;
    if (labelsSeen['購物車']) credit += 1;
    lines.forEach(function (l) {
      var t = normalizeLabel(l);
      if (CREDIT_KEYWORDS.indexOf(t) >= 0) credit += 4;
      else if (PROBLEM_KEYWORDS.indexOf(t) >= 0) problem += 2;
    });
    var type = null;
    if (problem > credit) type = 'problem';
    else if (credit > problem) type = 'shopping_credit';
    var top = Math.max(problem, credit), margin = Math.abs(problem - credit);
    return {
      templateType: type,
      confidence: !type ? 'none' : (top >= 4 && margin >= 3 ? 'high' : 'low'),
      scores: { problem: problem, shopping_credit: credit }
    };
  }

  /**
   * 主解析函式
   * @param {string} raw 使用者貼上的 LINE 文字
   * @param {object} opts { now, settings, forceTemplate }
   */
  function parse(raw, opts) {
    opts = opts || {};
    var text = cleanText(raw);
    var lines = text.split('\n');
    var fields = {
      ticketNumber: '', paymentNumber: '', fb: '', cart: '', channel: '',
      caseType: '', priority: '', amount: null, desiredReplyText: '', situation: ''
    };
    var rawValues = {};
    var labelsSeen = {};
    var warnings = [];
    var unrecognized = [];
    var current = null;

    lines.forEach(function (line) {
      var trimmed = line.trim();
      var hit = splitLabel(trimmed);
      if (hit) {
        labelsSeen[hit.def.key] = true;
        labelsSeen[hit.label] = true;
        current = hit.def;
        if (rawValues[hit.def.key] !== undefined && rawValues[hit.def.key] !== '') {
          warnings.push({ level: 'warn', field: hit.def.key, message: '「' + hit.label + '」出現多次，已使用第一次的內容。' });
          current = null;
          return;
        }
        rawValues[hit.def.key] = hit.value;
        return;
      }
      if (!trimmed) {
        if (current && current.multiline && rawValues[current.key]) rawValues[current.key] += '\n';
        return;
      }
      if (PROBLEM_HEADER.test(trimmed)) { current = null; return; }
      var nl = normalizeLabel(trimmed);
      if (CREDIT_KEYWORDS.indexOf(nl) >= 0 || PROBLEM_KEYWORDS.indexOf(nl) >= 0) { current = null; return; }
      if (current && current.multiline) {
        rawValues[current.key] = (rawValues[current.key] ? rawValues[current.key] + '\n' : '') + trimmed;
        return;
      }
      unrecognized.push(trimmed);
    });

    if (rawValues.situation) rawValues.situation = rawValues.situation.replace(/\n{3,}/g, '\n\n').trim();

    var det = detect(lines, labelsSeen);
    var templateType = opts.forceTemplate || det.templateType;

    // 文字欄位直接保留原值
    ['ticketNumber', 'paymentNumber', 'fb', 'cart', 'desiredReplyText', 'situation'].forEach(function (k) {
      if (rawValues[k]) fields[k] = rawValues[k];
    });

    if (rawValues.channel) {
      var ch = normalizeChannel(rawValues.channel);
      fields.channel = ch.value;
      if (ch.warn) warnings.push({ level: 'warn', field: 'channel', message: ch.warn });
    }
    if (rawValues.caseType) {
      var ct = normalizeCaseType(rawValues.caseType);
      fields.caseType = ct.value;
      if (ct.warn) warnings.push({ level: 'warn', field: 'caseType', message: ct.warn });
    }
    if (rawValues.priority) {
      var pr = normalizePriority(rawValues.priority);
      fields.priority = pr.value;
      if (pr.warn) warnings.push({ level: 'warn', field: 'priority', message: pr.warn });
    }
    if (rawValues.amount) {
      var am = parseAmount(rawValues.amount);
      fields.amount = am.value;
      if (am.error) warnings.push({ level: 'error', field: 'amount', message: am.error });
    }

    var priorityDefaulted = false;
    if (templateType === 'shopping_credit') {
      fields.caseType = 'shopping_credit';
      if (!fields.priority) {
        fields.priority = 'high'; priorityDefaulted = true;
        warnings.push({ level: 'info', field: 'priority', message: '購物金急件預設為「高」優先，可自行調整。' });
      }
      if (!rawValues.amount) {
        warnings.push({ level: 'warn', field: 'amount', message: '未填「應入購物金」。' });
      }
      if (!fields.paymentNumber) warnings.push({ level: 'warn', field: 'paymentNumber', message: '未填「付款單號」。' });
    } else if (templateType === 'problem') {
      if (!fields.ticketNumber) warnings.push({ level: 'info', field: 'ticketNumber', message: '未填工單號碼，建立時將使用助手案件 ID（非 R! 工單號碼）。' });
      if (!fields.caseType && !rawValues.caseType) warnings.push({ level: 'warn', field: 'caseType', message: '未填「案件類型」。' });
      if (!fields.priority && !rawValues.priority) warnings.push({ level: 'warn', field: 'priority', message: '未填「緊急程度」。' });
    } else {
      warnings.push({ level: 'error', field: 'templateType', message: '無法辨識是哪一種公版，請手動選擇公版類型。' });
    }
    if (templateType && det.confidence === 'low' && !opts.forceTemplate) {
      warnings.push({ level: 'warn', field: 'templateType', message: '公版辨識信心度偏低，請確認公版類型是否正確。' });
    }
    if (!fields.situation) warnings.push({ level: 'warn', field: 'situation', message: '未填「狀況」。' });
    if (unrecognized.length) {
      warnings.push({ level: 'warn', field: null, message: '有 ' + unrecognized.length + ' 行無法對應到公版欄位，已保留在原始訊息中：「' + unrecognized.slice(0, 2).join('」「') + (unrecognized.length > 2 ? '」…' : '」') });
    }

    var desiredCandidate = fields.desiredReplyText ? parseDesiredTime(fields.desiredReplyText, opts.now, opts.settings) : null;
    if (desiredCandidate) {
      warnings.push({
        level: 'info', field: 'desiredReplyText',
        message: '希望時間「' + fields.desiredReplyText + '」' + (T.isValid(desiredCandidate.ms) ? '可能是 ' + T.fmt(desiredCandidate.ms, 'fullwd') + '，' : '') + '請確認後再套用為提醒時間。'
      });
    }

    return {
      templateType: templateType,
      detectedTemplateType: det.templateType,
      confidence: det.confidence,
      scores: det.scores,
      fields: fields,
      rawValues: rawValues,
      priorityDefaulted: priorityDefaulted,
      desiredCandidate: desiredCandidate,
      warnings: warnings,
      unrecognizedLines: unrecognized,
      rawLineMessage: text.trim()
    };
  }

  var SAMPLES = {
    problem: [
      '【問題件協助】',
      '工單號碼：R-261124-0732',
      'FB：林小晴 Qing Lin',
      '付款編號：P2611230457',
      '購物車／場次：11/23 晚場 #B07',
      '聯絡平台：LINE',
      '案件類型：補寄',
      '緊急程度：高',
      '希望回覆時間：今天 17:00 前',
      '狀況：顧客收到的保養組少了一瓶化妝水（50ml），',
      '已提供開箱照片，麻煩協助確認是否可以補寄。',
      '顧客希望週末前收到。'
    ].join('\n'),
    shopping_credit: [
      '購物金急件',
      '付款單號：P2611220981',
      '購物車：1122 午場 #C15',
      'FB：張家豪 Hao Chang',
      '應入購物金：$1,280',
      '希望完成／回覆時間：明天中午',
      '狀況：商品缺貨無法出貨，已和顧客談好改入購物金，',
      '顧客詢問何時可以使用。'
    ].join('\n')
  };

  PCD.parser = {
    parse: parse, parseDesiredTime: parseDesiredTime, parseAmount: parseAmount, validateAmount: validateAmount,
    normalizeLabel: normalizeLabel, toHalfWidth: toHalfWidth, FIELD_DEFS: FIELD_DEFS, SAMPLES: SAMPLES
  };
})(typeof module !== 'undefined' && module.exports ? require('./ns.js') : (window.PCD = window.PCD || {}));
