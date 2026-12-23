// sk8: serves the game and passes messages between players in the same room.
// Run: npm install && npm start      Open: http://localhost:3000/?room=basin
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000, MAX = 12, FILE = path.join(__dirname, 'sk8.html');

// The art is 95% of the file. Send it once as its own download that browsers keep, so the page itself is small.
let page = null, art = null, artUrl = '', stamp = 0;
function load() {
  const t = fs.statSync(FILE).mtimeMs;
  if (t === stamp) return;
  let html = fs.readFileSync(FILE, 'utf8');
  const a = html.indexOf('<script id="assets"'), s = html.indexOf('>', a) + 1, e = html.indexOf('</script>', s);
  if (a > 0 && e > s) {
    art = Buffer.from(html.slice(s, e).trim(), 'base64');
    artUrl = '/art-' + crypto.createHash('md5').update(art).digest('hex').slice(0, 12) + '.bin';
    html = html.slice(0, a) + '<script id="assets" type="text/plain" data-src="' + artUrl + '">' + html.slice(e);
  } else { art = null; artUrl = ''; }
  const raw = Buffer.from(html);
  page = { raw, gz: zlib.gzipSync(raw, { level: 9 }), tag: '"' + crypto.createHash('md5').update(raw).digest('hex') + '"' };
  stamp = t;
}
try { load(); } catch (e) { console.log('sk8.html is missing: put it next to server.js'); }

const srv = http.createServer((q, r) => {
  const url = q.url.split('?')[0];
  if (art && url === artUrl) {
    r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': art.length, 'cache-control': 'public, max-age=31536000, immutable' });
    return r.end(art);
  }
  if (url !== '/' && url !== '/sk8.html') { r.writeHead(404); return r.end(); }
  try { load(); } catch { if (!page) { r.writeHead(500); return r.end('sk8.html is missing'); } }
  if (q.headers['if-none-match'] === page.tag) { r.writeHead(304); return r.end(); }
  const gz = /gzip/.test(q.headers['accept-encoding'] || ''), body = gz ? page.gz : page.raw;
  const h = { 'content-type': 'text/html; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-cache', etag: page.tag, vary: 'accept-encoding' };
  if (gz) h['content-encoding'] = 'gzip';
  r.writeHead(200, h); r.end(body);
});
const wss = new WebSocketServer({ server: srv, maxPayload: 4096 }), rooms = new Map();
wss.on('connection', (ws, q) => {
  const name = (new URL(q.url, 'http://x').searchParams.get('room') || 'main').slice(0, 24);
  const room = rooms.get(name) || rooms.set(name, new Set()).get(name);
  if (room.size >= MAX) return ws.close(1013, 'room full');
  room.add(ws); ws.alive = true; ws.count = 0;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (d, bin) => {
    if (++ws.count > 60) return;                       // more than a client ever needs per second
    if (!bin) { try { const m = JSON.parse(d); if (m.id) ws.pid = m.id >>> 0; } catch { return; } }
    for (const o of room) if (o !== ws && o.readyState === 1 && o.bufferedAmount < 262144) o.send(d, { binary: bin });
  });
  ws.on('close', () => { room.delete(ws); if (ws.pid) for (const o of room) o.send(JSON.stringify({ t: 'bye', id: ws.pid })); if (!room.size) rooms.delete(name); });
  ws.on('error', () => {});
});
setInterval(() => { for (const ws of wss.clients) ws.count = 0; }, 1000);
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 20000);
srv.listen(PORT, () => console.log('sk8 relay on ' + PORT));
