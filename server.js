// Synergy Tool Coda - gestione code "prendi il numero" in tempo reale
// Server senza dipendenze obbligatorie: i dati restano solo in memoria (si azzerano alla chiusura/riavvio).
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const VERSION = '1.10';
const DONATE_URL = String(process.env.DONATE_URL || 'https://paypal.me/RenatoSynergyTool').trim();
const DEFAULT_PIN = '1234';
const ADMIN_PIN = String(process.env.ADMIN_PIN || DEFAULT_PIN);
const THROTTLE = process.env.NO_THROTTLE ? 0 : 4000; // anti-doppio-ritiro biglietto (ms)
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const ONLINE = !!PUBLIC_URL;
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------------------------------------------------------------- notifiche push (OPZIONALE)
// Si attiva SOLO se la libreria 'web-push' è installata e ci sono le chiavi VAPID
// (variabili d'ambiente, tipicamente online su Render). Se manca qualcosa resta
// disattivata e l'app funziona esattamente come prima (avviso con suono/vibrazione a pagina aperta).
let webpush = null;
try { webpush = require('web-push'); } catch (e) { /* libreria assente: push disattivata */ }
const VAPID_PUBLIC = String(process.env.VAPID_PUBLIC || '').trim();
const VAPID_PRIVATE = String(process.env.VAPID_PRIVATE || '').trim();
const VAPID_SUBJECT = String(process.env.VAPID_SUBJECT || 'mailto:info@synergytool.it').trim();
let PUSH_ON = !!(webpush && VAPID_PUBLIC && VAPID_PRIVATE);
if (PUSH_ON) {
  try { webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE); }
  catch (e) { console.error('Chiavi VAPID non valide, push disattivata:', e.message); PUSH_ON = false; }
}
const pushSubs = new Map(); // endpoint -> { sub, lang }
const idSubs = new Map();   // numero biglietto (stringa) -> Set(endpoint)
function linkIds(endpoint, ids) {
  if (!Array.isArray(ids)) return;
  for (const id of ids) {
    if (typeof id !== 'string') continue;
    if (!idSubs.has(id)) idSubs.set(id, new Set());
    idSubs.get(id).add(endpoint);
  }
}
function sendPushToId(id, build) {
  if (!PUSH_ON) return;
  const eps = idSubs.get(id);
  if (!eps || !eps.size) return;
  for (const ep of [...eps]) {
    const rec = pushSubs.get(ep);
    if (!rec) { eps.delete(ep); continue; }
    // Blindato: una subscription non valida non deve MAI interrompere l'azione del gestore
    try {
      const payload = JSON.stringify(build(rec.lang));
      Promise.resolve(webpush.sendNotification(rec.sub, payload)).catch((err) => {
        const sc = err && err.statusCode;
        if (sc === 404 || sc === 410) { pushSubs.delete(ep); eps.delete(ep); } // iscrizione scaduta
      });
    } catch (e) { /* iscrizione non valida: ignora, l'app continua normale */ }
  }
}

// ---------------------------------------------------------------- stato in memoria
const state = {
  issued: 0,     // ultimo numero consegnato
  serving: 0,    // numero attualmente chiamato (0 = ancora nessuno)
  served: 0,     // quanti numeri sono stati serviti
  open: true,    // se false, non si ritirano nuovi numeri
  callTs: 0,     // istante dell'ultima chiamata (serve a far suonare l'avviso, anche su "richiama")
  recent: [],    // ultimi numeri chiamati (per il tabellone), max 6
};

// ---------------------------------------------------------------- utilità
function lanAddresses() {
  const out = [];
  for (const [ifname, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal) continue;
      if (a.address.startsWith('169.254.')) continue;
      out.push({ ip: a.address, name: ifname });
    }
  }
  const score = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  out.sort((a, b) => score(a.ip) - score(b.ip));
  return out;
}

function sendJson(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 20000) { data = ''; req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

function isAdmin(req, url) {
  const pin = req.headers['x-admin-pin'] || url.searchParams.get('pin') || '';
  const a = Buffer.from(String(pin));
  const b = Buffer.from(ADMIN_PIN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const lastPost = new Map();
function tooFast(req, ms) {
  const fwd = ONLINE ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  const key = fwd || req.socket.remoteAddress || '';
  const now = Date.now();
  const prev = lastPost.get(key) || 0;
  if (now - prev < ms) return true;
  lastPost.set(key, now);
  return false;
}

// ---------------------------------------------------------------- tempo reale (SSE)
const clients = new Set();

function snapshot() {
  return {
    issued: state.issued,
    serving: state.serving,
    served: state.served,
    open: state.open,
    waiting: Math.max(0, state.issued - state.serving),
    callTs: state.callTs,
    recent: state.recent.slice(0, 6),
    version: VERSION,
  };
}

function broadcastMsg(data) {
  const msg = 'data: ' + JSON.stringify(data) + '\n\n';
  for (const res of clients) res.write(msg);
}
function broadcast() { broadcastMsg(snapshot()); }

function openStream(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Content-Encoding': 'identity',
    'Cache-Control': 'no-store, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  res.write('data: ' + JSON.stringify(snapshot()) + '\n\n');
  clients.add(res);
  req.on('close', () => clients.delete(res));
}

setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20000);

// manda le notifiche push per una chiamata al numero n (e "preparati" al successivo)
function notifyCall(n) {
  if (!PUSH_ON || n <= 0) return;
  sendPushToId(String(n), (lang) => lang === 'en'
    ? { title: 'It’s your turn!', body: 'Number ' + n + ' – please go to the desk.', tag: 'coda-turn', url: '/' }
    : { title: 'È il tuo turno!', body: 'Numero ' + n + ' – vai allo sportello.', tag: 'coda-turn', url: '/' });
  sendPushToId(String(n + 1), (lang) => lang === 'en'
    ? { title: 'You’re next', body: 'Number ' + (n + 1) + ' – get ready, almost there.', tag: 'coda-next', url: '/' }
    : { title: 'Sei il prossimo', body: 'Numero ' + (n + 1) + ' – preparati, manca poco.', tag: 'coda-next', url: '/' });
}

// ---------------------------------------------------------------- file statici
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
};
function serveStatic(res, pathname) {
  const routes = { '/': 'index.html', '/admin': 'admin.html', '/display': 'display.html', '/qr': 'qr.html' };
  const rel = routes[pathname] || pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Pagina non trovata'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

function info() {
  return {
    version: VERSION,
    defaultPin: ADMIN_PIN === DEFAULT_PIN,
    donateUrl: /^https:\/\//.test(DONATE_URL) ? DONATE_URL : '',
    port: PORT,
    publicUrl: PUBLIC_URL ? PUBLIC_URL + '/' : '',
    addresses: ONLINE ? [] : lanAddresses(),
    vapidPublicKey: PUSH_ON ? VAPID_PUBLIC : '',
  };
}

// ---------------------------------------------------------------- API
async function handleApi(req, res, url) {
  const p = url.pathname, m = req.method;

  if (m === 'GET' && p === '/api/stream') return openStream(req, res);
  if (m === 'GET' && p === '/api/state') return sendJson(res, 200, snapshot());
  if (m === 'GET' && p === '/api/info') return sendJson(res, 200, info());

  // ritira un numero
  if (m === 'POST' && p === '/api/take') {
    if (!state.open) return sendJson(res, 403, { error: 'La coda è chiusa in questo momento.' });
    if (tooFast(req, THROTTLE)) return sendJson(res, 429, { error: 'Hai appena ritirato un numero, attendi qualche secondo.' });
    if (state.issued - state.serving >= 2000) return sendJson(res, 503, { error: 'Coda piena, riprova tra poco.' });
    state.issued += 1;
    broadcast();
    return sendJson(res, 200, { ok: true, number: state.issued, serving: state.serving });
  }

  // registrazione per le notifiche push (facoltativa)
  if (m === 'POST' && p === '/api/subscribe') {
    if (!PUSH_ON) return sendJson(res, 200, { ok: false, push: false });
    const b = await readBody(req);
    const sub = b && b.subscription;
    if (!sub || typeof sub.endpoint !== 'string' || !sub.endpoint) return sendJson(res, 400, { error: 'subscription mancante' });
    if (pushSubs.size > 5000 && !pushSubs.has(sub.endpoint)) return sendJson(res, 503, { error: 'Troppe iscrizioni' });
    const lang = b.lang === 'en' ? 'en' : 'it';
    pushSubs.set(sub.endpoint, { sub, lang });
    linkIds(sub.endpoint, b.ids);
    return sendJson(res, 200, { ok: true, push: true });
  }

  // --- admin
  if (!p.startsWith('/api/admin/')) return sendJson(res, 404, { error: 'Non trovato' });
  if (!isAdmin(req, url)) return sendJson(res, 401, { error: 'PIN errato' });

  if (m === 'GET' && p === '/api/admin/info') return sendJson(res, 200, info());
  if (m !== 'POST') return sendJson(res, 404, { error: 'Non trovato' });

  const b = await readBody(req);

  switch (p) {
    case '/api/admin/next':
      // chiama il prossimo numero, se c'è qualcuno in attesa
      if (state.serving >= state.issued) return sendJson(res, 200, { ok: true, empty: true });
      state.serving += 1;
      state.served += 1;
      state.callTs = Date.now();
      state.recent.unshift(state.serving);
      state.recent = state.recent.slice(0, 6);
      notifyCall(state.serving);
      break;
    case '/api/admin/recall':
      // richiama lo stesso numero (fa risuonare l'avviso)
      if (state.serving <= 0) return sendJson(res, 200, { ok: true, empty: true });
      state.callTs = Date.now();
      notifyCall(state.serving);
      break;
    case '/api/admin/back':
      // annulla l'ultima chiamata (torna indietro di uno)
      if (state.serving <= 0) break;
      state.serving -= 1;
      if (state.served > 0) state.served -= 1;
      state.recent.shift();
      state.callTs = Date.now();
      break;
    case '/api/admin/open':
      state.open = !!b.open;
      break;
    case '/api/admin/reset':
      // azzera tutto (nuova giornata)
      state.issued = 0; state.serving = 0; state.served = 0; state.recent = []; state.callTs = Date.now();
      idSubs.clear();
      break;
    default:
      return sendJson(res, 404, { error: 'Non trovato' });
  }
  broadcast();
  return sendJson(res, 200, { ok: true });
}

// ---------------------------------------------------------------- avvio
const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end(); }
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((e) => { console.error(e); sendJson(res, 500, { error: 'Errore del server' }); });
  } else if (req.method === 'GET') {
    serveStatic(res, url.pathname);
  } else { res.writeHead(405); res.end(); }
});
server.keepAliveTimeout = 65000;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\n  La porta ${PORT} è già in uso: il programma è forse già aperto in un'altra finestra.\n`);
  else console.error(e);
  process.exit(1);
});
server.listen(PORT, '0.0.0.0', () => {
  if (ONLINE) { console.log(`Synergy Tool Coda v${VERSION} online su ${PUBLIC_URL} (porta ${PORT})`); return; }
  const ips = lanAddresses(); const line = '='.repeat(60);
  console.log('\n' + line);
  console.log('  SYNERGY TOOL CODA  v' + VERSION);
  console.log(line);
  console.log(`  Pannello gestore (su questo PC):  http://localhost:${PORT}/admin`);
  console.log(`  Schermo in sala (tabellone):      http://localhost:${PORT}/display`);
  console.log(`  PIN gestore: ${ADMIN_PIN}`);
  if (ips.length) {
    console.log('\n  Indirizzo per i clienti (stessa rete Wi-Fi):');
    for (const a of ips) console.log(`     http://${a.ip}:${PORT}    (${a.name})`);
  } else {
    console.log('\n  ATTENZIONE: nessuna rete trovata. Collega il PC al Wi-Fi e riavvia.');
  }
  console.log('\n  QR code da mostrare/stampare:  http://localhost:' + PORT + '/qr');
  console.log('\n  Per chiudere: chiudi questa finestra (i dati verranno cancellati).');
  console.log(line + '\n');
});
