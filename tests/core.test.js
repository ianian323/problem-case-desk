/* 核心邏輯測試：node tests/core.test.js */
'use strict';
var path = require('path');
var core = path.join(__dirname, '..', 'js', 'core');
['time', 'model', 'parser', 'repository', 'case-service', 'api', 'seed'].forEach(function (f) { require(path.join(core, f + '.js')); });
var PCD = require(path.join(core, 'ns.js'));
var T = PCD.time;

var passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.message)); }
}
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
function ok(v, msg) { if (!v) throw new Error(msg || 'assertion failed'); }

var NOW = T.fromParts(2026, 11, 24, 10, 0);

console.log('Parser');
test('問題公版範例完整解析', function () {
  var r = PCD.parser.parse(PCD.parser.SAMPLES.problem, { now: NOW });
  eq(r.templateType, 'problem'); eq(r.confidence, 'high');
  eq(r.fields.ticketNumber, 'R-261124-0732'); eq(r.fields.fb, '林小晴 Qing Lin');
  eq(r.fields.paymentNumber, 'P2611230457'); eq(r.fields.cart, '11/23 晚場 #B07');
  eq(r.fields.channel, 'LINE'); eq(r.fields.caseType, 'resend'); eq(r.fields.priority, 'high');
  ok(r.fields.situation.split('\n').length === 3, '狀況應保留 3 行');
  eq(r.fields.amount, null);
});
test('購物金急件範例：無工單、預設高優先、金額', function () {
  var r = PCD.parser.parse(PCD.parser.SAMPLES.shopping_credit, { now: NOW });
  eq(r.templateType, 'shopping_credit'); eq(r.fields.ticketNumber, '');
  eq(r.fields.amount, 1280); eq(r.fields.caseType, 'shopping_credit'); eq(r.fields.priority, 'high');
  ok(r.priorityDefaulted); eq(r.fields.desiredReplyText, '明天中午');
  eq(T.fmt(r.desiredCandidate.ms, 'full'), '2026/11/25 12:00'); ok(r.desiredCandidate.needsConfirm);
});
test('半形冒號、多餘空白、欄位順序打亂', function () {
  var r = PCD.parser.parse('  狀況 :  顧客說沒收到  \n FB:   Test User \n案件類型 : 貨況\n工單號碼:  R-1 \n緊急程度:低', { now: NOW });
  eq(r.templateType, 'problem'); eq(r.fields.fb, 'Test User'); eq(r.fields.ticketNumber, 'R-1');
  eq(r.fields.caseType, 'shipping_status'); eq(r.fields.priority, 'low'); eq(r.fields.situation, '顧客說沒收到');
});
test('未填公版選項（低／中／高、LINE／FB）視為空白', function () {
  var r = PCD.parser.parse('【問題件協助】\n工單號碼：\n聯絡平台：LINE／FB\n案件類型：貨況／補寄／換貨／退貨／退款／其他\n緊急程度：低／中／高\n狀況：', { now: NOW });
  eq(r.fields.channel, ''); eq(r.fields.caseType, ''); eq(r.fields.priority, ''); eq(r.fields.ticketNumber, '');
});
test('狀況內含冒號仍視為狀況內容', function () {
  var r = PCD.parser.parse('購物金急件\n付款單號：P1\n應入購物金：$300\n狀況：第一行\n顧客說：明天要用\n第三行', { now: NOW });
  eq(r.fields.situation, '第一行\n顧客說：明天要用\n第三行');
});
test('金額格式：NT$、逗號、無效金額', function () {
  eq(PCD.parser.parseAmount('NT$ 2,500').value, 2500);
  eq(PCD.parser.parseAmount('$99.5').value, 99.5);
  ok(PCD.parser.parseAmount('三百元').error);
  var r = PCD.parser.parse('購物金急件\n付款單號：P2\n應入購物金：$abc', { now: NOW });
  ok(r.warnings.some(function (w) { return w.level === 'error' && w.field === 'amount'; }));
});
test('無法辨識的文字 → 不猜公版', function () {
  var r = PCD.parser.parse('你好，請問今天會出貨嗎？', { now: NOW });
  eq(r.templateType, null); eq(r.confidence, 'none');
});
test('希望時間：歧義一律需確認', function () {
  var p = PCD.parser.parseDesiredTime;
  eq(T.fmt(p('11/25 14:00', NOW).ms, 'full'), '2026/11/25 14:00');
  ok(p('11/25 14:00', NOW).reasons.length > 0, '缺年份應提示');
  eq(T.fmt(p('今天下午三點', NOW).ms, 'time'), '15:00');
  eq(T.fmt(p('3點半', NOW).ms, 'time'), '15:30');
  ok(p('11/26', NOW).dateOnly);
  ok(!T.isValid(p('盡快', NOW).ms));
  eq(T.fmt(p('今天下班前', NOW).ms, 'time'), '17:30');
});

console.log('CaseService');
var repo = new PCD.repository.MemoryRepository([]);
var clock = NOW;
var svc = new PCD.CaseService(repo, { now: function () { return clock; } });
var c1;
test('建立案件：產生助手 ID，不冒充工單號碼', function () {
  var r = PCD.parser.parse(PCD.parser.SAMPLES.shopping_credit, { now: NOW });
  c1 = svc.create(Object.assign({}, r.fields, { templateType: r.templateType, rawLineMessage: r.rawLineMessage, reminderAt: T.toISO(NOW + 30 * 60000) }));
  eq(c1.caseId, 'PCD-261124-001'); eq(c1.ticketNumber, ''); ok(c1.reminderEnabled);
  eq(c1.history.map(function (h) { return h.action; }), ['created', 'reminder_set']);
});
test('重複檢查：同付款單號 → possible；同工單 → exact', function () {
  var d = svc.findDuplicates({ paymentNumber: 'p2611220981 ' });
  eq(d.length, 1); eq(d[0].strength, 'possible');
  svc.create({ ticketNumber: 'R-9', fb: 'x' });
  eq(svc.findDuplicates({ ticketNumber: 'R-9' })[0].strength, 'exact');
});
test('狀態變更留下歷程，版本號遞增，版本衝突', function () {
  var v = c1.version;
  c1 = svc.update(c1.caseId, { status: 'waiting_manager' }, { note: '送主管', expectedVersion: v });
  eq(c1.version, v + 1);
  var last = c1.history[c1.history.length - 1];
  eq([last.action, last.fromStatus, last.toStatus, last.note], ['status_changed', 'pending', 'waiting_manager', '送主管']);
  var threw = false;
  try { svc.update(c1.caseId, { status: 'in_progress' }, { expectedVersion: v }); } catch (e) { threw = e.code === 'VERSION_CONFLICT'; }
  ok(threw, '應拋出 VERSION_CONFLICT');
});
test('到期提醒 + 通知去重', function () {
  clock = NOW + 31 * 60000;
  eq(svc.dueReminders().length, 1);
  var key = PCD.model.notificationKey(c1);
  eq(svc.markNotified(c1.caseId, key).duplicate, false);
  eq(svc.markNotified(c1.caseId, key).duplicate, true);
});
test('延後提醒、完成後停止提醒、重新開啟可再設定', function () {
  c1 = svc.snooze(c1.caseId, { minutes: 30 });
  eq(T.parse(c1.reminderAt), T.floorMinute(clock) + 30 * 60000);
  c1 = svc.complete(c1.caseId, '已入帳');
  ok(!c1.reminderEnabled); eq(c1.reminderAt, null); ok(c1.completedAt);
  eq(svc.dueReminders({ withinMinutes: 9999 }).length, 0);
  var n = c1.history.length;
  c1 = svc.reopen(c1.caseId, { reminderAt: T.toISO(clock + 3600000) });
  eq(c1.status, 'in_progress'); ok(c1.reminderEnabled); ok(c1.history.length === n + 2, '歷程不得消失');
});
test('金額驗證', function () {
  var threw = false;
  try { svc.create({ fb: 'a', amount: -5 }); } catch (e) { threw = e.field === 'amount'; }
  ok(threw);
});

console.log('API');
var handle = PCD.api.createHandler(function () { return svc; });
var AUTH = { userId: 'demo-user' };
test('未登入 → 401', function () { eq(handle('GET', '/api/problem-cases', null, null).status, 401); });
test('GET 列表 / 單筆 / due', function () {
  eq(handle('GET', '/api/problem-cases?status=all', null, AUTH).body.data.length, 2);
  eq(handle('GET', '/api/problem-cases/' + c1.caseId, null, AUTH).body.data.caseId, c1.caseId);
  clock += 2 * 3600000;
  var due = handle('GET', '/api/problem-cases/reminders/due', null, AUTH).body.data;
  eq(due.length, 1); ok(due[0].notificationKey);
  var ack = handle('POST', '/api/problem-cases/reminders/ack', { caseId: due[0].caseId, notificationKey: due[0].notificationKey, deviceId: 'pc-1' }, AUTH);
  eq(ack.body.data.duplicate, false);
  eq(handle('GET', '/api/problem-cases/reminders/due', null, AUTH).body.data.length, 0);
});
test('POST 重複 → 409；PATCH 版本衝突 → 409', function () {
  var r = handle('POST', '/api/problem-cases', { rawLineMessage: PCD.parser.SAMPLES.shopping_credit, parse: true }, AUTH);
  eq(r.status, 409); eq(r.body.error.code, 'DUPLICATE_SUSPECTED');
  var p = handle('PATCH', '/api/problem-cases/' + c1.caseId, { expectedVersion: 1, changes: { status: 'pending' } }, AUTH);
  eq(p.status, 409);
});
test('其他使用者看不到案件', function () {
  var other = new PCD.CaseService(repo, { ownerId: 'someone-else' });
  eq(other.list().length, 0);
});

console.log('Seed');
test('示範資料涵蓋各種狀態', function () {
  var list = PCD.seed.build(NOW);
  ok(list.length >= 8);
  var states = {}; list.forEach(function (c) { states[PCD.model.reminderState(c, NOW)] = true; });
  ['none', 'upcoming', 'today', 'overdue', 'completed'].forEach(function (s) { ok(states[s], '缺少 ' + s); });
  var types = {}; list.forEach(function (c) { types[c.caseType] = true; });
  ['resend', 'exchange', 'shipping_status', 'return', 'refund', 'shopping_credit'].forEach(function (t) { ok(types[t], '缺少類型 ' + t); });
  ok(list.some(function (c) { return c.status === 'waiting_warehouse'; }));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
