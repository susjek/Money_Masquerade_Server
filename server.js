'use strict';
// Money Masquerade — servidor online: HTTP (sirve el juego) + WebSocket (salas con código).
// La lógica del juego es engine.js, el MISMO motor del modo contra bots, sin cambios. Aquí solo hay red, límites y limpieza de salas.
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto'), os = require('os');
const { WebSocketServer } = require('ws');

const DEFAULTS = {
  port: +process.env.PORT || 3000,
  enginePath: process.env.MM_ENGINE || path.join(__dirname, 'engine.js'),
  publicDir: process.env.MM_PUBLIC || path.join(__dirname, 'public'),
  maxRooms: +process.env.MAX_ROOMS || 300,            // salas simultáneas
  maxConnsPerIp: +process.env.MAX_CONNS_PER_IP || 25, // conexiones simultáneas por IP
  maxPayload: 4096,                                   // bytes por mensaje (los mensajes del juego son pequeños)
  burst: 40, refill: 12,                              // límite de mensajes por conexión: ráfaga 40, 12 por segundo
  maxBadJoins: 8, badJoinWindowMs: 60000, blockMs: 120000, // 8 códigos errados en 1 min => bloqueo de 2 min (evita adivinar códigos)
  lobbyGraceMs: 90000,                                // en sala de espera, quien se desconecta más de 90 s sale de la sala
  idleMs: 30 * 60000,                                 // salas de espera/terminadas sin nadie: se borran a los 30 min
  abandonMs: 10 * 60000,                              // partida en curso sin nadie conectado: se cierra a los 10 min
  pingMs: 25000,
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
  trustProxy: process.env.TRUST_PROXY === '1' || !!process.env.RENDER,
  quiet: false,
  fast: false,
};

// Carga el motor en un contexto aislado. En el navegador el motor trae un reemplazo de crypto basado en Math.random;
// aquí se quita y se le entrega el crypto real de Node (identificadores y tokens aleatorios seguros).
function loadEngine(file, opts = {}) {
  let src = fs.readFileSync(file, 'utf8');
  const SHIM = /^const crypto=\{randomBytes:[^\n]*\n/;
  if (!SHIM.test(src)) throw new Error('El motor no empieza con el reemplazo de crypto esperado: ' + file);
  src = src.replace(SHIM, '');
  const ctx = vm.createContext({ Math, Date, console, setTimeout, clearTimeout, crypto, ...(opts.fast ? { FASTMODE: 1 } : {}) });   // fast: SOLO para pruebas (fases cortas)
  vm.runInContext(src + '\n;globalThis.__E={bc,handle,rooms,checkAdvance,advance,plist};', ctx, { filename: 'engine.js' });
  return ctx.__E;
}

function createGameServer(opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const E = loadEngine(cfg.enginePath, { fast: cfg.fast });
  const stats = { engineErrors: 0, lastError: null, samples: [] };   // excepciones del motor ante mensajes inválidos (se capturan; el servidor sigue)
  const log = (...a) => { if (!cfg.quiet) console.log(...a); };
  const meta = new Map();            // código de sala -> { seen }
  const ips = new Map();             // ip -> { conns, bad: [timestamps], blockedUntil }
  const graceTimers = new Map();     // "código:id" -> timer
  const rec = ip => { let r = ips.get(ip); if (!r) ips.set(ip, r = { conns: 0, bad: [], blockedUntil: 0 }); return r; };
  const clientIp = req => { if (cfg.trustProxy) { const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); if (f) return f; } return req.socket.remoteAddress || '?'; };
  const sendErr = (ws, m) => { try { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'err', m })); } catch (e) {} };
  const rooms = () => E.rooms;

  // ---------- HTTP ----------
  // Archivos de la app instalable: lista CERRADA (nada fuera de esta lista se puede leer, así no hay recorrido de carpetas).
  const IMG = 'public, max-age=86400', NOCACHE = 'no-cache';
  const STATIC = { '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json; charset=utf-8', NOCACHE], '/sw.js': ['sw.js', 'text/javascript; charset=utf-8', NOCACHE],
    '/icons/icon-192.png': ['icons/icon-192.png', 'image/png', IMG], '/icons/icon-512.png': ['icons/icon-512.png', 'image/png', IMG], '/icons/maskable-512.png': ['icons/maskable-512.png', 'image/png', IMG],
    '/icons/apple-touch-icon.png': ['icons/apple-touch-icon.png', 'image/png', IMG], '/icons/favicon-48.png': ['icons/favicon-48.png', 'image/png', IMG], '/favicon.ico': ['icons/favicon-48.png', 'image/png', IMG] };
  const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
  const server = http.createServer((req, res) => {
    const u = String(req.url || '/').split('?')[0];
    if (u === '/health') {
      const rs = Object.values(rooms());
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...SEC });
      return res.end(JSON.stringify({ ok: true, rooms: rs.length, players: rs.reduce((n, r) => n + r.order.length, 0), uptime: Math.round(process.uptime()) }));
    }
    if (u === '/info') {   // direcciones de la red local, SOLO para quien abre el juego desde el propio equipo del servidor (en internet no devuelve nada)
      const lo = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
      const lan = []; if (lo) try { const ifs = os.networkInterfaces(); for (const k of Object.keys(ifs)) for (const i of ifs[k]) if (i.family === 'IPv4' && !i.internal) lan.push(i.address); } catch (e) {}
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...SEC });
      return res.end(JSON.stringify(lo ? { lan, port: server.address() && server.address().port } : {}));
    }
    if (u === '/' || u === '/index.html') {
      return fs.readFile(path.join(cfg.publicDir, 'index.html'), (e, d) => {
        if (e) { res.writeHead(500, SEC); return res.end('Falta public/index.html'); }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...SEC }); res.end(d);
      });
    }
    const st = STATIC[u];
    if (st) return fs.readFile(path.join(cfg.publicDir, st[0]), (e, d) => {
      if (e) { res.writeHead(404, SEC); return res.end('No encontrado'); }
      res.writeHead(200, { 'Content-Type': st[1], 'Cache-Control': st[2], ...SEC }); res.end(d);
    });
    res.writeHead(404, SEC); res.end('No encontrado');
  });

  // ---------- WebSocket ----------
  const wss = new WebSocketServer({
    server, maxPayload: cfg.maxPayload, perMessageDeflate: false,
    verifyClient: (info) => !cfg.allowedOrigins.length || !info.origin || cfg.allowedOrigins.includes('*') || cfg.allowedOrigins.includes(info.origin),
  });

  function removeFromLobby(r, id) {   // misma regla que el mensaje «leave» del motor en la sala de espera
    if (!rooms()[r.code] || r.phase !== 'lobby' || !r.players[id] || r.players[id].ws) return;
    delete r.players[id]; r.order = r.order.filter(i => i !== id);
    if (r.hostId === id) r.hostId = r.order.find(i => r.players[i].ws) || r.order[0] || null;
    if (!r.order.length) { delete rooms()[r.code]; meta.delete(r.code); } else E.bc(r);
  }
  function onClose(ws) {
    const r = ws.room; if (!r || !ws.pid) return; const p = r.players[ws.pid];
    if (!p || p.ws !== ws) return;
    p.ws = null;
    if (r.phase === 'lobby') {
      const key = r.code + ':' + p.id; clearTimeout(graceTimers.get(key));
      graceTimers.set(key, setTimeout(() => { graceTimers.delete(key); removeFromLobby(r, p.id); }, cfg.lobbyGraceMs));
    } else E.checkAdvance(r);
    if (rooms()[r.code]) E.bc(r);
  }
  function onMessage(ws, m, ip, rc) {
    const now = Date.now(), inRoom = ws.room && ws.pid && ws.room.players && ws.room.players[ws.pid];
    if (m.t === 'create') {
      if (inRoom) return sendErr(ws, 'Ya estás en una sala.');
      if (Object.keys(rooms()).length >= cfg.maxRooms) return sendErr(ws, 'El servidor está lleno. Inténtalo en unos minutos.');
    }
    if (m.t === 'join') {
      if (rc.blockedUntil > now) return sendErr(ws, 'Demasiados intentos con códigos incorrectos. Espera un par de minutos.');
      if (inRoom && String(m.code || '').toUpperCase() !== ws.room.code) return sendErr(ws, 'Ya estás en una sala.');
    }
    try { E.handle(ws, m); } catch (e) { stats.engineErrors++; stats.lastError = String(e && e.message); if (stats.samples.length < 20) stats.samples.push({ t: m.t, error: stats.lastError }); log('error del motor:', e && e.message); sendErr(ws, 'Error interno. Inténtalo de nuevo.'); }
    if (m.t === 'join') {
      if (ws.room) rc.bad.length = 0;
      else { rc.bad = rc.bad.filter(t => now - t < cfg.badJoinWindowMs); rc.bad.push(now); if (rc.bad.length >= cfg.maxBadJoins) rc.blockedUntil = now + cfg.blockMs; }
    }
    if (ws.room) { const k = ws.room.code; clearTimeout(graceTimers.get(k + ':' + ws.pid)); graceTimers.delete(k + ':' + ws.pid); if (!meta.has(k)) meta.set(k, { seen: now }); }
  }
  wss.on('connection', (ws, req) => {
    const ip = clientIp(req), rc = rec(ip);
    if (rc.conns >= cfg.maxConnsPerIp) { ws.close(1013, 'Demasiadas conexiones'); return; }
    rc.conns++; ws.isAlive = true; ws.tokens = cfg.burst; ws.tsRef = Date.now(); ws.viol = 0;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const now = Date.now(); ws.tokens = Math.min(cfg.burst, ws.tokens + (now - ws.tsRef) / 1000 * cfg.refill); ws.tsRef = now;
      if (ws.tokens < 1) { if (++ws.viol > 60) ws.close(1008, 'Demasiados mensajes'); return; }
      ws.tokens--;
      let m; try { m = JSON.parse(data.toString('utf8')); } catch (e) { return; }
      if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string' || m.t.length > 16) return;
      onMessage(ws, m, ip, rc);
    });
    ws.on('close', () => { rc.conns = Math.max(0, rc.conns - 1); onClose(ws); });
    ws.on('error', () => {});
  });

  // ---------- Reloj de fases, limpieza y latidos ----------
  const tick = setInterval(() => {
    const t = Date.now();
    for (const r of Object.values(rooms())) {
      const m = meta.get(r.code) || (meta.set(r.code, { seen: t }), meta.get(r.code));
      if (E.plist(r).some(p => p.ws)) m.seen = t;
      const idle = t - m.seen;
      if (r.phase === 'lobby' || r.phase === 'end') { if (idle > cfg.idleMs) { delete rooms()[r.code]; meta.delete(r.code); } continue; }
      if (idle > cfg.abandonMs) { delete rooms()[r.code]; meta.delete(r.code); continue; }
      if (t >= r.deadline) { E.advance(r); E.bc(r); }
    }
    for (const [ip, r] of ips) if (!r.conns && r.blockedUntil < t && !r.bad.length) ips.delete(ip);
  }, 500);
  const ping = setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; try { ws.ping(); } catch (e) {} } }, cfg.pingMs);
  tick.unref && tick.unref(); ping.unref && ping.unref();

  function listen(port = cfg.port) { return new Promise(res => server.listen(port, () => res(server.address().port))); }
  function close() {
    clearInterval(tick); clearInterval(ping); for (const t of graceTimers.values()) clearTimeout(t);
    for (const ws of wss.clients) ws.terminate();
    return new Promise(res => wss.close(() => server.close(() => res())));
  }
  return { server, wss, E, cfg, listen, close, ips, meta, stats };
}

module.exports = { createGameServer, loadEngine, DEFAULTS, start };

function start() {
  const gs = createGameServer();
  gs.listen().then(P => {
    console.log('\n  MONEY MASQUERADE — servidor online listo\n  En este equipo:                http://localhost:' + P);
    try { const ifs = os.networkInterfaces(); for (const k of Object.keys(ifs)) for (const i of ifs[k]) if (i.family === 'IPv4' && !i.internal) console.log('  Para tus amigos (misma WiFi):  http://' + i.address + ':' + P); } catch (e) {}
    if (process.env.RENDER_EXTERNAL_URL) console.log('  Dirección pública (Render):    ' + process.env.RENDER_EXTERNAL_URL);
    console.log('  Para jugar por internet: mira LEEME-JUGAR-ONLINE.md\n');
  });
  const stop = () => gs.close().then(() => process.exit(0)); process.on('SIGTERM', stop); process.on('SIGINT', stop);
  return gs;
}
if (require.main === module) start();
