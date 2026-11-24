/**
 * 問題件助理｜本機 DEMO 伺服器（無任何外部依賴，Node 18+）
 *
 *   node server/mock-api-server.js            → http://localhost:5178
 *
 * 1. 提供網頁 DEMO（靜態檔案）
 * 2. 提供 /api/problem-cases 模擬 API，讓 Windows 桌面 APP 工程師依 docs/API.md 開發串接
 *
 * ⚠ 這只是「模擬 API」：
 *   - 資料存在 server/data/mock-db.json（虛構資料），與瀏覽器 DEMO 的 localStorage 是兩份不同資料
 *   - 只接受固定的 DEMO Token，只監聽 127.0.0.1，不可部署到公開網路
 *   - 正式版必須改成真正的登入驗證（見 docs/PRODUCTION.md）
 */
'use strict';
var http = require('http');
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var core = path.join(ROOT, 'js', 'core');
['time', 'model', 'parser', 'repository', 'case-service', 'api', 'seed'].forEach(function (f) { require(path.join(core, f + '.js')); });
var PCD = require(path.join(core, 'ns.js'));

var PORT = Number(process.env.PORT) || 5178;
var HOST = '127.0.0.1';
var DEMO_TOKEN = process.env.PCD_DEMO_TOKEN || 'demo-token-not-for-production';
var DB_FILE = path.join(__dirname, 'data', 'mock-db.json');

function loadDb() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) { return null; }
}
function persist(list) {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(list, null, 2));
}
var initial = loadDb();
var repo = new PCD.repository.MemoryRepository(initial || PCD.seed.build(), persist);
if (!initial) persist(repo.all());

var handle = PCD.api.createHandler(function (auth) {
  return new PCD.CaseService(repo, { source: auth.source || 'api', ownerId: auth.userId });
});

function authFrom(req) {
  var h = req.headers.authorization || '';
  var m = /^Bearer\s+(.+)$/i.exec(h);
  if (!m || m[1] !== DEMO_TOKEN) return null;
  var client = String(req.headers['x-client'] || 'api').toLowerCase();
  return { userId: 'demo-user', source: client === 'desktop' ? 'desktop' : 'api' };
}

var MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.svg': 'image/svg+xml' };

function sendJSON(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body, null, 2));
}

http.createServer(function (req, res) {
  var url = req.url || '/';
  if (url.indexOf('/api/') === 0) {
    if (url === '/api/demo/reset' && req.method === 'POST') {
      if (!authFrom(req)) return sendJSON(res, 401, { error: { code: 'UNAUTHORIZED', message: '未登入或憑證無效' } });
      repo.replaceAll(PCD.seed.build());
      return sendJSON(res, 200, { data: { reset: true, count: repo.all().length } });
    }
    var chunks = [];
    req.on('data', function (c) { chunks.push(c); if (chunks.length > 200) req.destroy(); });
    req.on('end', function () {
      var body = null;
      if (chunks.length) {
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch (e) { return sendJSON(res, 400, { error: { code: 'BAD_JSON', message: 'Request body 不是有效的 JSON' } }); }
      }
      var r = handle(req.method, url, body, authFrom(req));
      sendJSON(res, r.status, r.body);
    });
    return;
  }
  // 靜態檔案
  var p = decodeURIComponent(url.split('?')[0]);
  if (p === '/') p = '/index.html';
  var file = path.normalize(path.join(ROOT, p));
  if (file.indexOf(ROOT) !== 0 || file.indexOf(path.join(ROOT, 'server')) === 0) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, function (err, data) {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(PORT, HOST, function () {
  console.log('問題件助理 DEMO：  http://localhost:' + PORT);
  console.log('模擬 API：        http://localhost:' + PORT + '/api/problem-cases');
  console.log('DEMO Token：      Authorization: Bearer ' + DEMO_TOKEN + '（僅限本機測試）');
});
