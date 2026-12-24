'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { PRIZES, rint, makeTicket, check, missing } = require('./lib');
const { createGames } = require('./games');

const PORT = process.env.PORT || 3000;
let HOST_PIN = process.env.HOST_PIN ? String(process.env.HOST_PIN).trim() : ''; // trim: a stray space or newline pasted into Render would lock the host out
if (!HOST_PIN) {
  HOST_PIN = String(100000 + crypto.randomInt(900000));
  console.warn(`HOST_PIN is not set. A random PIN was generated for this run: ${HOST_PIN}  (set a HOST_PIN environment variable to choose your own)`);
}
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_PLAYERS = 800;
const FAST = process.env.HOUSIE_FAST === '1'; // test mode: allows very short intervals / holds
const MIN_INTERVAL = FAST ? 0.05 : 6;
const CLAIM_WINDOW_MS = FAST ? 150 : 4000; // other valid claims inside this window share the prize
const HOLD_MS = FAST ? 200 : 12000; // pause auto-calling after a win so people can celebrate
const EXPECTED_CALLS = 65; // typical numbers called before the 2nd full house with ~300 tickets
const SECONDS_PER_PRIZE_PAUSE = 12;


// ---------- state ----------
const freshPrizes = (ids) => PRIZES.filter((p) => !ids || ids.includes(p.id)).map((p) => ({ id: p.id, name: p.name, kn: p.kn, status: 'open', winners: [], closeAt: 0 }));
const intervalFor = (min) => Math.max(MIN_INTERVAL, Math.min(60, Math.round((min * 60 - PRIZES.length * SECONDS_PER_PRIZE_PAUSE) / EXPECTED_CALLS)));

let S;
let games = null;        // Kunte Bille + Countdown Stopper (games.js), created once the socket server exists
let pendingGames = null; // their saved state, handed over when they are created
const players = new Map(); // token -> { id, token, name, ticket, joinedAt, entered, lastClaim }
let idCounter = 0;
const nextId = () => ++idCounter;
function initState(keepSettings) {
  const prev = S || {};
  S = {
    round: keepSettings ? (prev.round || 0) + 1 : 1,
    phase: 'lobby', // lobby | running | paused | finished
    called: [],
    current: null,
    prizes: freshPrizes(keepSettings && prev.prizes ? prev.prizes.map((p) => p.id) : null), // a new game keeps the host's choice of prizes
    history: keepSettings ? prev.history || [] : [], // winners of the games before this one
    auto: keepSettings ? prev.auto : true,
    pauseOnWin: keepSettings ? prev.pauseOnWin !== false : true, // stop after each prize so the host can announce it and hand over the gift
    targetMin: keepSettings ? prev.targetMin : 30,
    intervalSec: keepSettings ? prev.intervalSec : intervalFor(30),
    nextCallAt: 0,
    startedAt: 0,
    event: null,
    seq: prev.seq || 0, // never resets, so phones always notice new winner events
    log: [],
  };
}
initState(false);

function load() {
  try {
    const d = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (d && d.S) {
      S = d.S;
      S.history = S.history || [];
      pendingGames = d.games || null;
      if (S.phase === 'running') S.phase = 'paused';
      S.nextCallAt = 0;
      for (const p of d.players || []) players.set(p.token, { ...p, id: p.id || nextId(), lastClaim: 0 });
      for (const p of players.values()) idCounter = Math.max(idCounter, p.id);
      console.log(`Restored game: round ${S.round}, ${players.size} players, ${S.called.length} numbers called`);
    }
  } catch (e) { /* first run */ }
}
let saveTimer = null;
function saveNow() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const data = { S, games: games ? games.snapshot() : pendingGames, players: [...players.values()].map((p) => ({ id: p.id, token: p.token, name: p.name, ticket: p.ticket, joinedAt: p.joinedAt || 0, entered: !!p.entered })) };
    fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(data));
    fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch (e) { console.error('save failed', e.message); }
}
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 250);
}
// keep the game safe if the host machine restarts or crashes
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { saveNow(); process.exit(0); });
process.on('uncaughtException', (e) => console.error('uncaught', e));
process.on('unhandledRejection', (e) => console.error('unhandled', e));
load();

// ---------- http ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json' };
// The shared-link preview (WhatsApp etc.) needs absolute web addresses. We do not know ours until we are running, so the page carries __ORIGIN__ and we fill it in from the request.
function originOf(req) {
  const host = String(req.headers.host || '');
  if (!/^[A-Za-z0-9.-]+(:\d+)?$/.test(host)) return ''; // anything odd: leave the addresses relative rather than echo it into the page
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}
const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (url === '/health') { res.writeHead(200); return res.end('ok'); }
  if (url === '/') url = '/index.html';
  if (url === '/host') url = '/host.html';
  const file = path.normalize(path.join(PUBLIC_DIR, url));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const ext = path.extname(file);
    if (url === '/index.html') buf = Buffer.from(buf.toString('utf8').replace(/__ORIGIN__/g, originOf(req)));
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); // files are tiny; never let a phone run an out-of-date copy
    res.end(buf);
  });
});

// ---------- websocket ----------
const wss = new WebSocketServer({ server, maxPayload: 4096, perMessageDeflate: false });
const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
function broadcast(obj) {
  const s = JSON.stringify(obj);
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(s);
}

function publicState() {
  const now = Date.now();
  return {
    t: 'state',
    round: S.round,
    phase: S.phase,
    players: players.size, // "42 guests are here" on the waiting screen
    called: S.called,
    current: S.current,
    auto: S.auto,
    pauseOnWin: S.pauseOnWin !== false, // (a saved game from before this option existed counts as "on")
    intervalSec: S.intervalSec,
    nextInMs: S.phase === 'running' && S.auto && S.nextCallAt ? Math.max(0, S.nextCallAt - now) : null,
    prizes: S.prizes.map((p) => ({ id: p.id, name: p.name, kn: p.kn, won: p.status === 'won', open: p.status === 'open' || now < p.closeAt, winners: p.winners.map((w) => w.name) })),
    event: S.event,
  };
}
function hostInfo() {
  const live = new Set();
  for (const c of wss.clients) if (c.token && c.readyState === 1) live.add(c.token);
  const list = [...players.values()].map((p) => ({ id: p.id, name: p.name, online: live.has(p.token), late: (p.joinedAt || 0) > 0 }));
  const online = list.filter((p) => p.online).length;
  return { t: 'host', ...games.hostInfo(live), players: players.size, online, list, history: S.history, allPrizes: PRIZES.map((p) => ({ id: p.id, name: p.name })), log: S.log.slice(-40), targetMin: S.targetMin, expectedCalls: EXPECTED_CALLS, holdSec: HOLD_MS / 1000 };
}
let hostDirty = false;
function pushState() { broadcast(publicState()); hostDirty = true; save(); }
setInterval(() => {
  if (!hostDirty) return;
  hostDirty = false;
  const s = JSON.stringify(hostInfo());
  for (const ws of wss.clients) if (ws.isHost && ws.readyState === 1) ws.send(s);
}, 500);
games = createGames({ players, wss, send, FAST, save, saveNow, markDirty: () => { hostDirty = true; } });
games.restore(pendingGames);

// ---------- game engine ----------
let timer = null;
function schedule(ms) {
  clearTimeout(timer);
  timer = null;
  if (S.phase !== 'running' || !S.auto || S.called.length >= 90) { S.nextCallAt = 0; return; }
  S.nextCallAt = Date.now() + ms;
  timer = setTimeout(callNumber, ms);
}
function callNumber() {
  if (S.phase !== 'running' && S.phase !== 'paused') return false;
  const left = [];
  for (let n = 1; n <= 90; n++) if (!S.called.includes(n)) left.push(n);
  if (!left.length) return false;
  const n = left[rint(left.length)];
  S.called.push(n);
  S.current = n;
  schedule(S.intervalSec * 1000);
  saveNow(); // a number phones have seen must survive a crash
  pushState();
  if (S.called.length >= 90) { // every number is out: close the game after a short grace period
    const round = S.round;
    setTimeout(() => { if (S.round === round && S.called.length >= 90) finish(); }, 20000);
  }
  return true;
}
function pauseGame() {
  S.phase = 'paused';
  clearTimeout(timer);
  S.nextCallAt = 0;
}
function finish() {
  if (S.phase === 'finished') return;
  S.phase = 'finished';
  clearTimeout(timer);
  S.nextCallAt = 0;
  S.event = { seq: ++S.seq, kind: 'end' };
  pushState();
}
function addLog(text, ok) { S.log.push({ at: Date.now(), text, ok }); if (S.log.length > 100) S.log.shift(); hostDirty = true; }

function sanitizeName(raw) {
  return String(raw || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
}
function uniqueName(name, token) {
  const taken = (n) => [...players.values()].some((p) => p.token !== token && p.name.toLowerCase() === n.toLowerCase());
  if (!taken(name)) return name;
  for (let i = 2; i < 1000; i++) { const n = `${name} ${i}`; if (!taken(n)) return n; }
  return name;
}

function welcome(ws, p) {
  ws.token = p.token; // "online" is worked out from open sockets, so it can never drift
  hostDirty = true;
  send(ws, { t: 'welcome', token: p.token, name: p.name, ticket: p.ticket, round: S.round, joinedAt: p.joinedAt || 0 });
  send(ws, publicState());
  games.onWelcome(ws, p);
}

function handleClaim(ws, msg) {
  const p = players.get(ws.token);
  const reply = (ok, text) => send(ws, { t: 'claimResult', ok, msg: text, prize: msg.prize });
  if (!p) return;
  const prize = S.prizes.find((x) => x.id === msg.prize);
  if (!prize) return;
  if (S.phase === 'lobby') return reply(false, 'The game has not started yet.');
  if (S.phase === 'finished') return reply(false, 'The game is over. Thank you for playing!');
  const now = Date.now();
  if (now - p.lastClaim < 2500) return reply(false, 'Please wait a moment…');
  p.lastClaim = now;
  if (prize.id === 'full2') {
    const f1 = S.prizes.find((x) => x.id === 'full1');
    if (f1.status === 'open') return reply(false, 'Please claim the first Full House first.');
    if (f1.winners.some((w) => w.token === p.token)) return reply(false, 'You already won the first Full House.');
  }
  if (prize.winners.some((w) => w.token === p.token)) return reply(false, 'You have already won this prize!');
  if (prize.status === 'won' && now > prize.closeAt) return reply(false, `Too late. ${prize.name} was won by ${prize.winners.map((w) => w.name).join(', ')}.`);
  // fairness: a late joiner's ticket only counts numbers called after they joined
  const eff = S.called.slice(p.joinedAt || 0);
  if (!check(prize.id, p.ticket, eff)) {
    const n = missing(prize.id, p.ticket, eff);
    addLog(`${p.name}: too early for ${prize.name} (needs ${n} more)`, false);
    return reply(false, `Not yet! You still need ${n} more number${n === 1 ? '' : 's'} for ${prize.name}. Keep playing!`);
  }
  if (prize.status === 'open') {
    prize.status = 'won';
    prize.closeAt = now + CLAIM_WINDOW_MS;
    if (S.phase === 'running' && S.auto && S.nextCallAt) schedule(Math.max(S.nextCallAt - now, HOLD_MS));
    const round = S.round;
    setTimeout(() => {
      if (S.round !== round) return; // the host has already moved on to another game
      if (S.prizes[S.prizes.length - 1].status === 'won') finish(); // the last prize of this game has gone: game over
      else if (S.pauseOnWin !== false && S.phase === 'running') pauseGame(); // time to announce it and hand over the gift; the host taps Resume
      pushState();
    }, CLAIM_WINDOW_MS + 60);
  }
  prize.winners.push({ token: p.token, name: p.name });
  S.event = { seq: ++S.seq, kind: 'win', prize: prize.name, names: prize.winners.map((w) => w.name) };
  addLog(`${p.name} won ${prize.name}`, true);
  reply(true, `Congratulations! You won ${prize.name}!`);
  saveNow(); // never lose an announced win
  pushState();
}

function hostCommand(ws, msg) {
  switch (msg.t) {
    case 'start':
      if (S.phase !== 'lobby') return;
      S.phase = 'running';
      S.startedAt = Date.now();
      schedule(FAST ? 200 : 4000);
      pushState();
      break;
    case 'pause':
      if (S.phase !== 'running') return;
      pauseGame();
      pushState();
      break;
    case 'unpause': // (named apart from the guests' "resume", which restores a ticket)
      if (S.phase !== 'paused') return;
      S.phase = 'running';
      schedule(FAST ? 100 : 3000);
      pushState();
      break;
    case 'callNow':
      callNumber();
      break;
    case 'setAuto':
      S.auto = !!msg.value;
      if (S.phase === 'running') schedule(S.auto ? S.intervalSec * 1000 : 0);
      pushState();
      break;
    case 'setPauseOnWin':
      S.pauseOnWin = !!msg.value;
      pushState();
      break;
    case 'setInterval': {
      const v = Number(msg.value);
      if (!(v >= MIN_INTERVAL && v <= 90)) return;
      S.intervalSec = v;
      if (S.phase === 'running') schedule(v * 1000);
      pushState();
      break;
    }
    case 'setTarget': {
      const m = Number(msg.value);
      if (!(m >= 10 && m <= 90)) return;
      S.targetMin = m;
      S.intervalSec = intervalFor(m);
      if (S.phase === 'running') schedule(S.intervalSec * 1000);
      pushState();
      break;
    }
    case 'finish':
      finish();
      break;
    case 'setPrizes': { // which prizes this game has: only before it starts
      if (S.phase !== 'lobby' || !Array.isArray(msg.ids)) return;
      let ids = PRIZES.map((p) => p.id).filter((id) => msg.ids.includes(id));
      if (!ids.includes('full1')) ids = ids.filter((id) => id !== 'full2'); // the second Full House only follows the first
      if (!ids.length) return;
      S.prizes = freshPrizes(ids);
      pushState();
      break;
    }
    case 'newRound': {
      clearTimeout(timer);
      const done = S.called.length ? { round: S.round, numbers: S.called.length, over: S.phase === 'finished', prizes: S.prizes.filter((p) => p.winners.length).map((p) => ({ name: p.name, winners: p.winners.map((w) => w.name) })) } : null;
      initState(true);
      if (done) S.history.push(done); // winners are never lost when the next game starts
      for (const p of players.values()) { p.ticket = makeTicket(); p.joinedAt = 0; p.entered = false; }
      for (const c of wss.clients) if (c.token && players.has(c.token)) welcome(c, players.get(c.token));
      pushState();
      break;
    }
    case 'kick': { // remove one player (e.g. an unsuitable name); they are sent back to the join screen
      const target = [...players.values()].find((p) => p.id === msg.id);
      if (!target) return;
      players.delete(target.token);
      games.onKick(target.token);
      for (const c of wss.clients) if (c.token === target.token) { c.token = null; send(c, { t: 'needJoin' }); }
      addLog(`Host removed ${target.name}`, false);
      pushState();
      break;
    }
    case 'resetAll': {
      clearTimeout(timer);
      initState(false);
      players.clear();
      games.onReset();
      for (const c of wss.clients) if (!c.isHost) { c.token = null; send(c, { t: 'needJoin' }); }
      pushState();
      break;
    }
    default: games.onHostCommand(ws, msg);
  }
}

const pinFails = new Map(); // ip -> { n, reset }; limits PIN guessing. Very generous (100 wrong tries per 10 min): a whole venue shares one IP, so a prankster must not be able to lock the real host out
wss.on('connection', (ws, req) => {
  const xf = req.headers['x-forwarded-for'];
  ws.ip = (xf ? String(xf).split(',')[0].trim() : req.socket.remoteAddress) || '?';
  ws.isAlive = true;
  ws.isHost = false;
  ws.token = null;
  ws.pinTries = 0;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    switch (msg.t) {
      case 'join': {
        const name = sanitizeName(msg.name);
        if (!name) return send(ws, { t: 'joinError', msg: 'Please enter your name.' });
        if (typeof msg.token === 'string' && players.has(msg.token)) { // same person re-joining
          return welcome(ws, players.get(msg.token));
        }
        // same name already in the game (e.g. the guest opened the link in a different browser)?
        const same = [...players.values()].find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (same && !msg.mode) return send(ws, { t: 'nameTaken', name: same.name });
        if (same && msg.mode === 'reclaim') return welcome(ws, same);
        if (players.size >= MAX_PLAYERS) return send(ws, { t: 'joinError', msg: 'Sorry, the game is full.' });
        const token = crypto.randomBytes(12).toString('hex');
        const p = { id: nextId(), token, name: uniqueName(name, token), ticket: makeTicket(), joinedAt: S.called.length, lastClaim: 0 };
        players.set(token, p);
        save();
        return welcome(ws, p);
      }
      case 'resume': {
        const p = typeof msg.token === 'string' && players.get(msg.token);
        if (!p) return send(ws, { t: 'needJoin' });
        return welcome(ws, p);
      }
      case 'claim':
        if (ws.token) handleClaim(ws, msg);
        return;
      case 'enter': { // the guest opened Housie: numbers called before this moment do not count for their ticket
        const p = ws.token && players.get(ws.token);
        if (!p || msg.game !== 'housie' || p.entered) return;
        p.entered = true;
        const was = p.joinedAt || 0;
        if (S.phase === 'running' || S.phase === 'paused') p.joinedAt = Math.max(was, S.called.length);
        save();
        if (p.joinedAt !== was) welcome(ws, p);
        return;
      }
      case 'kbReg': case 'cdStop': case 'cdAnswer':
        if (ws.token) games.onMessage(ws, msg);
        return;
      case 'ping':
        return send(ws, { t: 'pong' });
      case 'hostAuth': {
        const now = Date.now();
        const f = pinFails.get(ws.ip);
        if (ws.pinTries >= 6 || (f && f.n >= 100 && now < f.reset)) { send(ws, { t: 'hostBad', locked: true }); return ws.close(); }
        const a = Buffer.from(String(msg.pin || ''));
        const b = Buffer.from(HOST_PIN);
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          pinFails.delete(ws.ip);
          ws.isHost = true;
          send(ws, { t: 'hostOk' });
          send(ws, publicState());
          send(ws, hostInfo());
        } else {
          ws.pinTries++;
          const cur = f && now < f.reset ? f : { n: 0, reset: now + 10 * 60 * 1000 };
          cur.n++;
          pinFails.set(ws.ip, cur);
          send(ws, { t: 'hostBad' });
        }
        return;
      }
      default:
        if (ws.isHost) hostCommand(ws, msg);
    }
  });
  ws.on('close', () => { hostDirty = true; });
  ws.on('error', () => {});
  send(ws, { t: 'hello', phase: S.phase, called: S.called.length });
});

// re-sync every phone every 15 s so nobody stays out of date after a bad signal
setInterval(() => { if (wss.clients.size) { broadcast(publicState()); games.resync(); } }, 15000);

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* ignore */ }
  }
}, 30000);

server.listen(PORT, () => console.log(`Housie server running on http://localhost:${PORT}  (host page: /host)`));

