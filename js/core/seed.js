/**
 * 示範資料（全部為虛構資料，與公司正式資料無關）
 * 時間以「現在」為基準動態產生，確保每次重設都有：尚未提醒 / 今日到期 / 已逾期 / 已完成
 */
(function (PCD) {
  'use strict';
  var T = PCD.time, M = PCD.model;
  var MIN = 60000, H = 3600000;

  function build(nowMs) {
    nowMs = T.floorMinute(nowMs || T.now());
    var endToday = T.startOfDay(nowMs) + T.DAY - MIN;
    function todayAt(offset) { var t = nowMs + offset; return t > endToday ? Math.max(nowMs + 5 * MIN, endToday) : t; }
    var tomorrowMorning = T.atTimeOfDay(nowMs + T.DAY, '09:30');
    var tomorrowAfternoon = T.atTimeOfDay(nowMs + T.DAY, '15:00');
    var seq = 0;

    function mk(o) {
      seq++;
      var c = M.emptyCase();
      var created = nowMs + o.createdOffset;
      var p = T.parts(created);
      c.caseId = 'PCD-' + String(p.y).slice(2) + T.pad(p.mo) + T.pad(p.d) + '-9' + (seq < 10 ? '0' : '') + seq;
      var parsed = PCD.parser.parse(o.raw, { now: created });
      c.templateType = parsed.templateType;
      Object.keys(parsed.fields).forEach(function (k) { c[k] = parsed.fields[k]; });
      c.rawLineMessage = parsed.rawLineMessage;
      c.createdAt = T.toISO(created);
      c.notes = o.notes || '';
      c.nextStep = o.nextStep || '';
      c.history = [];
      var status = 'pending';
      var lastAt = created;
      function push(action, offset, data) {
        var at = nowMs + offset; lastAt = Math.max(lastAt, at);
        c.history.push(M.historyEntry(action, data, at, 'web'));
      }
      push('created', o.createdOffset, { toStatus: 'pending', note: '由「' + M.templateLabel(c.templateType) + '」建立（示範資料）' });
      (o.steps || []).forEach(function (s) {
        if (s.status) { push(s.status === 'completed' ? 'completed' : 'status_changed', s.at, { fromStatus: status, toStatus: s.status, note: s.note || '' }); status = s.status; }
        else if (s.reminder) push('reminder_set', s.at, { reminderAt: T.toISO(s.reminder), note: '設定提醒：' + T.fmt(s.reminder, 'fullwd') });
        else if (s.cleared) push('reminder_cleared', s.at, { note: '案件完成，自動停止提醒' });
        else push('note_added', s.at, { note: s.note });
      });
      c.status = status;
      if (status === 'completed') {
        c.completedAt = T.toISO(lastAt); c.reminderEnabled = false; c.reminderAt = null;
      } else if (o.reminder) {
        c.reminderAt = T.toISO(o.reminder); c.reminderEnabled = true;
        if (!c.history.some(function (h) { return h.action === 'reminder_set'; })) {
          push('reminder_set', o.createdOffset + MIN, { reminderAt: c.reminderAt, note: '設定提醒：' + T.fmt(o.reminder, 'fullwd') });
        }
        if (o.reminder <= nowMs) { // 已逾期：示範資料視為先前已提醒過，避免一開頁就跳出
          c.lastNotifiedKey = M.notificationKey(c); c.lastNotifiedAt = T.toISO(o.reminder);
          push('reminder_fired', o.reminder - nowMs, { reminderAt: c.reminderAt, note: '提醒已送出（頁面內提醒）' });
        }
      }
      c.history.sort(function (a, b) { return T.parse(a.at) - T.parse(b.at); });
      c.updatedAt = T.toISO(lastAt);
      c.version = c.history.length;
      c.nextReminderAt = c.reminderEnabled ? c.reminderAt : null;
      return c;
    }

    var list = [
      mk({ // 1 補寄｜處理中｜今日到期｜高
        createdOffset: -2 * H,
        raw: '問題公版\n【問題件協助】\n工單號碼：R-261124-0158\nFB：王小美 Mei Wang\n付款編號：P2611230112\n購物車／場次：11/23 晚場 #A12\n聯絡平台：LINE\n案件類型：補寄\n緊急程度：高\n希望回覆時間：今天下班前\n狀況：顧客收到的保溫杯組缺少杯蓋，\n已提供開箱照片，希望可以盡快補寄。',
        steps: [{ at: -110 * MIN, status: 'in_progress', note: '已核對開箱照片，確認缺件' }, { at: -100 * MIN, note: '已在倉庫群組提出補寄申請' }],
        reminder: todayAt(90 * MIN), nextStep: '確認倉庫是否已排補寄單號'
      }),
      mk({ // 2 換貨｜等待倉庫｜已逾期｜中
        createdOffset: -26 * H,
        raw: '【問題件協助】\n工單號碼：R-261123-0094\nFB：陳志明\n付款編號：P2611210338\n購物車／場次：11/21 午場 #C03\n聯絡平台：FB\n案件類型：換貨\n緊急程度：中\n希望回覆時間：11/24 中午前\n狀況：洋裝尺寸 M 太小，顧客想換 L，商品吊牌未拆。',
        steps: [{ at: -25 * H, status: 'in_progress' }, { at: -24 * H, status: 'waiting_warehouse', note: '詢問倉庫 L 號庫存與換貨流程' }],
        reminder: nowMs - 40 * MIN, nextStep: '倉庫回覆庫存後，通知前鋒客服寄回方式', notes: '倉庫窗口：阿凱（虛構）'
      }),
      mk({ // 3 貨況｜待處理｜尚未提醒（明天早上）｜低
        createdOffset: -50 * MIN,
        raw: '問題\n【問題件協助】\n工單號碼：R-261124-0201\nFB：Amy Huang\n付款編號：P2611220765\n購物車／場次：11/22 晚場 #B21\n聯絡平台：LINE\n案件類型：貨況\n緊急程度：低\n希望回覆時間：\n狀況：顧客詢問包裹目前到哪裡，物流顯示已出貨三天。',
        reminder: tomorrowMorning, nextStep: '查物流單號貨態'
      }),
      mk({ // 4 退貨｜等待主管｜已逾期｜高
        createdOffset: -6 * H,
        raw: '【問題件協助】\n工單號碼：R-261124-0047\nFB：李大同 Tony Lee\n付款編號：P2611200519\n購物車／場次：11/20 晚場 #A05\n聯絡平台：FB\n案件類型：退貨\n緊急程度：高\n希望回覆時間：今天 15:00\n狀況：顧客表示收到的鍋具有凹痕，要求退貨退款，\n已超過七天鑑賞期一天，需要主管確認是否可以通融。',
        steps: [{ at: -5.5 * H, status: 'in_progress' }, { at: -5 * H, status: 'waiting_manager', note: '已將照片與訂單資料提供主管，等待裁示' }],
        reminder: nowMs - 2 * H - 15 * MIN, nextStep: '主管同意後通知前鋒客服退貨流程'
      }),
      mk({ // 5 退款｜等待其他單位（財務）｜尚未提醒（明天下午）｜中
        createdOffset: -28 * H,
        raw: '【問題件協助】\n工單號碼：R-261123-0122\nFB：周佳穎\n付款編號：P2611180044\n購物車／場次：11/18 午場 #D11\n聯絡平台：LINE\n案件類型：退款\n緊急程度：中\n希望回覆時間：11/26\n狀況：退貨已於 11/22 入倉，顧客詢問退款何時入帳。',
        steps: [{ at: -27 * H, status: 'in_progress' }, { at: -26 * H, status: 'waiting_other', note: '已請財務確認退款排程（虛構單位）' }],
        reminder: tomorrowAfternoon, nextStep: '財務回覆後告知顧客預計入帳日'
      }),
      mk({ // 6 購物金急件｜待處理｜今日到期（25 分）｜高
        createdOffset: -15 * MIN,
        raw: '購物金急件\n付款單號：P2611230981\n購物車：1123 午場 #C15\nFB：張家豪 Hao Chang\n應入購物金：$1,280\n希望完成／回覆時間：今天 18:00 前\n狀況：商品缺貨無法出貨，已和顧客談好改入購物金，\n顧客晚上想用購物金下單。',
        reminder: todayAt(25 * MIN), nextStep: '向主管申請購物金入帳（DEMO 不會實際入帳）'
      }),
      mk({ // 7 購物金急件｜已完成
        createdOffset: -30 * H,
        raw: '購物金公版\n付款單號：P2611210207\n購物車：1121 晚場 #A30\nFB：黃怡君\n應入購物金：$450\n希望完成／回覆時間：11/23 下班前\n狀況：運費重複收取，顧客同意退為購物金。',
        steps: [{ at: -29 * H, status: 'in_progress' }, { at: -28 * H, status: 'waiting_manager', note: '送主管核准' }, { at: -24 * H, note: '主管已核准' }, { at: -23 * H, status: 'completed', note: '已確認入帳並回覆前鋒客服' }]
      }),
      mk({ // 8 補寄｜已完成（範例歷程）
        createdOffset: -32 * H,
        raw: '【問題件協助】\n工單號碼：R-261123-0031\nFB：吳小芳\n付款編號：P2611190870\n購物車／場次：11/19 晚場 #B02\n聯絡平台：LINE\n案件類型：補寄\n緊急程度：中\n希望回覆時間：明天下午\n狀況：贈品未附，顧客希望補寄。',
        steps: [
          { at: -31.75 * H, status: 'in_progress' },
          { at: -30.5 * H, status: 'waiting_warehouse', note: '詢問倉庫贈品庫存' },
          { at: -27 * H, note: '已收到倉庫回覆，可補寄' },
          { at: -26.7 * H, status: 'completed', note: '補寄單號已提供前鋒客服' }
        ]
      }),
      mk({ // 9 其他｜待處理｜未設定提醒
        createdOffset: -20 * MIN,
        raw: '公版\n【問題件協助】\n工單號碼：\nFB：Kevin 林\n付款編號：P2611240015\n購物車／場次：11/24 午場 #A02\n聯絡平台：LINE\n案件類型：其他\n緊急程度：\n希望回覆時間：\n狀況：顧客想修改收件地址，\n訂單尚未出貨。'
      }),
      mk({ // 10 貨況｜處理中｜今日到期（稍晚）
        createdOffset: -3 * H,
        raw: '【問題件協助】\n工單號碼：R-261124-0110\nFB：許雅婷\n付款編號：P2611230402\n購物車／場次：11/23 午場 #D08\n聯絡平台：FB\n案件類型：貨況\n緊急程度：中\n希望回覆時間：今天下午三點\n狀況：超商取貨通知顯示已到店，但顧客到店找不到包裹。',
        steps: [{ at: -170 * MIN, status: 'in_progress', note: '已向物流提出查件' }],
        reminder: todayAt(3 * H), nextStep: '物流回覆查件結果後告知前鋒客服'
      })
    ];
    return list;
  }

  PCD.seed = { build: build };
})(typeof module !== 'undefined' && module.exports ? require('./ns.js') : (window.PCD = window.PCD || {}));
