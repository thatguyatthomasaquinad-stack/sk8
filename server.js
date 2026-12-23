// sk8 relay: serves the game file and passes messages between players in the same room.
// Run: npm install && npm start      Open: http://localhost:3000/?room=basin
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000, MAX = 12, FILE = path.join(__dirname, 'sk8.html');
const srv = http.createServer((q, r) => {
  if (q.url.split('?')[0] !== '/') { r.writeHead(404); return r.end(); }
  fs.readFile(FILE, (e, d) => { r.writeHead(e ? 500 : 200, { 'content-type': 'text/html; charset=utf-8' }); r.end(e ? 'sk8.html is missing' : d); });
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
