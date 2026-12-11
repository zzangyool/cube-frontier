'use strict';
// ===== Cube Frontier LAN server =====
// Serves the game files and relays WebSocket messages between the host's game (the world's owner)
// and friends on the same network. No packages needed: only Node.js itself.
//
//   node server.js            (port 8080)
//   node server.js 9000       (another port)
//   node server.js --no-open  (don't open the browser)

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { exec } = require('child_process');

const ROOT = __dirname;
const args = process.argv.slice(2);
const PORT = parseInt(args.find(a => /^\d+$/.test(a)) || process.env.PORT || '8080', 10);
const OPEN = !args.includes('--no-open');
const MAX_FRAME = 64 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      // virtual adapters (WSL, Hyper-V, VirtualBox, VMware, Docker) go last
      const virtual = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|Docker|vbox|Loopback/i.test(name);
      out.push({ address: a.address, virtual });
    }
  }
  // virtual adapters only confuse friends; show them only when there is nothing else
  const real = out.filter(a => !a.virtual);
  return (real.length ? real : out).map(a => a.address);
}

// ---------------------------------------------------------------- rooms
let host = null;                 // the socket of the player who opened the world to LAN
const clients = new Map();       // id -> socket
let nextId = 1;
let info = null;                 // { world, host, players[] } reported by the host

function status() {
  return {
    game: 'cube-frontier', open: !!host, world: info ? info.world : null, host: info ? info.host : null,
    players: info ? info.players : [], addresses: lanAddresses(), port: PORT,
  };
}

function onMessage(sock, text) {
  let m;
  try { m = JSON.parse(text); } catch (e) { return; }
  if (!m || typeof m.t !== 'string') return;
  if (sock === host) {
    if (m.t === 'info') { info = { world: String(m.world || ''), host: String(m.host || ''), players: Array.isArray(m.players) ? m.players.map(String) : [] }; return; }
    const to = m.to, ex = m.ex, kick = m.t === 'reject' || m.t === 'kick';
    delete m.to; delete m.ex;
    const out = JSON.stringify(m);
    if (typeof to === 'number') {
      const c = clients.get(to);
      if (c) { c.sendText(out); if (kick) setTimeout(() => c.close(), 200); }
    } else {
      for (const [id, c] of clients) if (id !== ex) c.sendText(out);
    }
  } else if (sock.clientId) {
    m.from = sock.clientId;
    if (host) host.sendText(JSON.stringify(m));
  }
}

function onOpen(sock, role) {
  if (role === 'host') {
    if (host) { sock.sendText(JSON.stringify({ t: 'error', msg: '이 서버에는 이미 다른 방장이 LAN 게임을 열어 두었습니다.' })); sock.close(); return; }
    host = sock;
    sock.sendText(JSON.stringify({ t: 'hosting', addresses: lanAddresses(), port: PORT }));
    log('방장이 LAN 게임을 열었습니다.');
  } else {
    if (!host) { sock.sendText(JSON.stringify({ t: 'error', msg: '아직 열린 LAN 게임이 없습니다. 방장이 게임 메뉴에서 "LAN에 공개"를 눌러야 합니다.' })); sock.close(); return; }
    const id = nextId++;
    sock.clientId = id;
    clients.set(id, sock);
    host.sendText(JSON.stringify({ t: 'join', from: id }));
    log(`플레이어 접속 (#${id}, ${sock.remote})`);
  }
}

function onClose(sock) {
  if (sock === host) {
    host = null; info = null;
    for (const c of clients.values()) { c.sendText(JSON.stringify({ t: 'hostgone' })); c.close(); }
    clients.clear();
    log('방장이 LAN 게임을 닫았습니다.');
  } else if (sock.clientId && clients.get(sock.clientId) === sock) {
    clients.delete(sock.clientId);
    if (host) host.sendText(JSON.stringify({ t: 'leave', from: sock.clientId }));
    log(`플레이어 나감 (#${sock.clientId})`);
  }
}

// ---------------------------------------------------------------- minimal WebSocket (RFC 6455)
class Socket {
  constructor(raw, remote) {
    this.raw = raw; this.remote = remote;
    this.buf = Buffer.alloc(0);
    this.frags = []; this.fragOp = 0;
    this.closed = false;
    this.alive = true;
    raw.setNoDelay(true);
    raw.on('data', d => this.onData(d));
    raw.on('close', () => this.finish());
    raw.on('error', () => this.finish());
  }

  onData(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) {
        if (b.length < 10) return;
        const hi = b.readUInt32BE(2), lo = b.readUInt32BE(6);
        len = hi * 4294967296 + lo; off = 10;
      }
      if (len > MAX_FRAME) { this.close(); return; }
      const mOff = off; if (masked) off += 4;
      if (b.length < off + len) return;
      const payload = Buffer.from(b.subarray(off, off + len));
      if (masked) for (let i = 0; i < len; i++) payload[i] ^= b[mOff + (i & 3)];
      this.buf = b.subarray(off + len);
      this.onFrame(fin, op, payload);
      if (this.closed) return;
    }
  }

  onFrame(fin, op, payload) {
    if (op === 0x8) { this.close(); return; }
    if (op === 0x9) { this.writeFrame(0xA, payload); return; }
    if (op === 0xA) { this.alive = true; return; }
    if (op === 0x1 || op === 0x2) { this.frags = [payload]; this.fragOp = op; }
    else if (op === 0x0) this.frags.push(payload);
    else return;
    if (!fin) return;
    const data = Buffer.concat(this.frags);
    this.frags = [];
    if (this.fragOp === 0x1) onMessage(this, data.toString('utf8'));
  }

  writeFrame(op, payload) {
    if (this.closed) return;
    const len = payload.length;
    let head;
    if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
    else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[1] = 127; head.writeUInt32BE(Math.floor(len / 4294967296), 2); head.writeUInt32BE(len >>> 0, 6); }
    head[0] = 0x80 | op;
    this.raw.write(Buffer.concat([head, payload]));
  }

  sendText(s) { this.writeFrame(0x1, Buffer.from(s, 'utf8')); }

  close() {
    if (this.closed) return;
    try { this.writeFrame(0x8, Buffer.alloc(0)); } catch (e) { /* already gone */ }
    this.finish();
    try { this.raw.end(); } catch (e) { /* ignore */ }
  }

  finish() {
    if (this.closed) return;
    this.closed = true;
    onClose(this);
  }
}

// ---------------------------------------------------------------- HTTP
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(status()));
    return;
  }
  if (url.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch (e) { res.writeHead(400); res.end(); return; }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(ROOT, rel));
  const parts = path.relative(ROOT, file).split(path.sep);
  if (!file.startsWith(ROOT + path.sep) || parts.some(p => p.startsWith('.')) || parts[0] === 'node_modules') {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
    // tell the page it came from the LAN server (elsewhere it uses room codes instead)
    if (path.basename(file) === 'index.html') data = Buffer.from(data.toString('utf8').replace('</head>', '<script>window.CUBE_LAN_SERVER = true;</script></head>'));
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

server.on('upgrade', (req, raw) => {
  const url = new URL(req.url, 'http://x');
  const key = req.headers['sec-websocket-key'];
  if (url.pathname !== '/ws' || !key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { raw.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  raw.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  const sock = new Socket(raw, (req.socket.remoteAddress || '').replace(/^::ffff:/, ''));
  onOpen(sock, url.searchParams.get('role') === 'host' ? 'host' : 'client');
});

// keep connections alive through idle periods; drop dead ones
setInterval(() => {
  for (const s of [host, ...clients.values()]) {
    if (!s) continue;
    if (!s.alive) { s.close(); continue; }
    s.alive = false;
    s.writeFrame(0x9, Buffer.alloc(0));
  }
}, 20000).unref();

function log(s) { console.log(`[${new Date().toLocaleTimeString()}] ${s}`); }

server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error(`\n포트 ${PORT}을(를) 이미 다른 프로그램이 쓰고 있습니다. 다른 포트로 실행하세요:  node server.js 8081\n`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  const addrs = lanAddresses();
  console.log('');
  console.log('  ===== 큐브 프론티어 LAN 서버 =====');
  console.log('');
  console.log(`  방장(이 컴퓨터):  http://localhost:${PORT}`);
  if (addrs.length) {
    console.log('  친구 접속 주소:   ' + addrs.map(a => `http://${a}:${PORT}`).join('\n                    '));
  } else console.log('  (네트워크 주소를 찾지 못했습니다. Wi-Fi나 유선 연결을 확인하세요.)');
  console.log('');
  console.log('  1. 방장은 위의 localhost 주소에서 월드를 연 뒤, 게임 메뉴(ESC)에서 "LAN에 공개"를 누르세요.');
  console.log('  2. 같은 공유기(와이파이)에 연결된 친구는 "친구 접속 주소"를 브라우저에 입력하고 "LAN 게임 참가"를 누르세요.');
  console.log('  Windows 방화벽 창이 뜨면 "개인 네트워크"에서 허용해 주세요. 종료하려면 이 창을 닫거나 Ctrl+C를 누르세요.');
  console.log('');
  if (OPEN) {
    const u = `http://localhost:${PORT}`;
    const cmd = process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`;
    exec(cmd, () => {});
  }
});
