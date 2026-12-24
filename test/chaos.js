'use strict';
// Chaos test: 300 phones that keep dropping and reconnecting, late joiners, simultaneous claims,
// junk messages, a flaky host, and a server crash (kill -9) in the middle of the game.
//   node test/chaos.js [players]              compressed stress test, about a minute
//   REAL_MIN=15 node test/chaos.js 300        a real-time game of that length: real pacing, human-speed claims,
//                                             phones dropping now and then (some for a minute, like a locked screen)
const { spawn, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');
const { check } = require('../lib');

const N = Number(process.argv[2] || 300);
const REAL = Number(process.env.REAL_MIN || 0);
const CH = REAL ? 0.01 : 1; // how often things go wrong
const PORT = 3196, PIN = '2468', DIR = path.join(__dirname, '.chaosdata');
fs.rmSync(DIR, { recursive: true, force: true });

const T0 = Date.now();
const mmss = () => { const s = Math.round((Date.now() - T0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
let srv, stderr = '', restarts = 0;
function startServer() {
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT, HOST_PIN: PIN, HOUSIE_FAST: REAL ? '' : '1', DATA_DIR: DIR }, stdio: ['ignore', 'ignore', 'pipe'],
  });
  srv.stderr.on('data', (d) => { stderr += d; });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);
const problems = [];
const bad = (m) => { if (problems.length < 40) problems.push(m); };

// measurements
const first = {}, lags = [], claimStats = {}, wins = [];
let drops = 0, peakMem = 0, peakCpu = 0, cpuPrev = null;
function sample() { // memory and CPU of the server process (Windows)
  try {
    const [ws, cpu] = execFileSync('powershell', ['-NoProfile', '-Command', `$p = Get-Process -Id ${srv.pid}; "$($p.WorkingSet64) $($p.CPU)"`], { encoding: 'utf8' }).trim().split(' ').map(Number);
    const now = Date.now(), mem = Math.round(ws / 1048576);
    peakMem = Math.max(peakMem, mem);
    let pct = '';
    if (cpuPrev && cpuPrev.pid === srv.pid) { const v = Math.round(((cpu - cpuPrev.cpu) / ((now - cpuPrev.t) / 1000)) * 100); peakCpu = Math.max(peakCpu, v); pct = `, CPU ${v}%`; }
    cpuPrev = { pid: srv.pid, cpu, t: now };
    return { mem, pct };
  } catch (e) { return { mem: '?', pct: '' }; }
}

// ---------- bots (phones) ----------
const bots = [];
let longest = []; // longest list of called numbers any client has ever seen
let running = true, botsOff = false;
class Bot {
  constructor(i, late) { this.i = i; this.late = late; this.name = 'P' + i; this.token = null; this.ticket = null; this.joinedAt = 0; this.called = []; this.claimed = new Set(); this.round = 0; this.welcomes = 0; this.ws = null; this.seen = 0; this.connAt = 0; }
  connect() {
    if (!running || botsOff) return;
    if (this.ws && this.ws.readyState <= 1) return; // already connecting or connected: a phone has one connection
    const ws = new WebSocket(`ws://localhost:${PORT}`);
    this.ws = ws;
    ws.on('open', () => { this.connAt = Date.now(); if (this.token) ws.send(JSON.stringify({ t: 'resume', token: this.token })); else ws.send(JSON.stringify({ t: 'join', name: this.name })); });
    ws.on('message', (d) => this.onMsg(JSON.parse(d)));
    // usually back within a second or two; in a real game one phone in ten is locked in a pocket for a while
    ws.on('close', () => { if (this.ws === ws && running) setTimeout(() => this.connect(), REAL && Math.random() < 0.1 ? rnd(20000, 90000) : rnd(50, 1500)); });
    ws.on('error', () => {});
  }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  onMsg(m) {
    if (m.t === 'nameTaken') this.send({ t: 'join', name: this.name, mode: 'reclaim' });
    if (m.t === 'needJoin') { this.token = null; this.send({ t: 'join', name: this.name }); bad(`${this.name} was told needJoin (lost its ticket)`); }
    if (m.t === 'claimResult') { const k = m.ok ? 'accepted' : String(m.msg).replace(/\d+/g, 'N'); claimStats[k] = (claimStats[k] || 0) + 1; }
    if (m.t === 'welcome') {
      if (this.ticket && JSON.stringify(this.ticket) !== JSON.stringify(m.ticket) && m.round === this.round) bad(`${this.name} ticket changed`);
      this.token = m.token; this.ticket = m.ticket; this.joinedAt = m.joinedAt; this.round = m.round; this.welcomes++;
      if (REAL) this.claimed.clear(); // a claim sent while the signal was down is simply tapped again
    }
    if (m.t === 'state') {
      const prev = this.called;
      if (prev.length && !prev.every((n, k) => m.called[k] === n)) bad(`${this.name} saw the called list change non-monotonically (${prev.length} -> ${m.called.length})`);
      this.called = m.called;
      const n = m.called.length;
      if (n === this.seen + 1 && Date.now() - this.connAt > 3000) { first[n] = first[n] || Date.now(); lags.push(Date.now() - first[n]); } // phone was up to date: how late did the next number reach it?
      this.seen = Math.max(this.seen, n);
      if (n > longest.length) longest = m.called.slice();
      if (!this.ticket) return;
      if (m.phase === 'running' || m.phase === 'paused') {
        const eff = m.called.slice(this.joinedAt);
        for (const p of m.prizes) {
          if (p.open && !this.claimed.has(p.id) && check(p.id, this.ticket, eff) && !(p.id === 'full2' && !m.prizes.find((x) => x.id === 'full1').won)) {
            this.claimed.add(p.id);
            setTimeout(() => this.send({ t: 'claim', prize: p.id }), REAL ? rnd(1000, 6000) : rnd(0, 60)); // a person has to notice and tap
          }
        }
        if (Math.random() < 0.01 * CH) this.send({ t: 'claim', prize: ['early5', 'top', 'middle', 'bottom', 'corners', 'full1'][Math.floor(Math.random() * 6)] }); // sometimes wrong
      }
    }
  }
}

// ---------- host ----------
const host = { ws: null, state: null, info: null, killedSnapshot: null, postRestartFirst: null, afterRestart: false, seq: 0 };
function hostConnect() {
  if (!running) return;
  const ws = new WebSocket(`ws://localhost:${PORT}`);
  host.ws = ws;
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hostAuth', pin: PIN })));
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'state') {
      host.state = m;
      const n = m.called.length;
      if (n > longest.length) longest = m.called.slice();
      first[n] = first[n] || Date.now();
      if (m.event && m.event.seq > host.seq) {
        host.seq = m.event.seq;
        if (m.event.kind === 'win') wins.push(`${mmss()}  after ${n} numbers: ${m.event.prize} -> ${m.event.names.length} winner(s) (${m.event.names.slice(0, 3).join(', ')}${m.event.names.length > 3 ? ', ...' : ''})`);
      }
      if (host.afterRestart && !host.postRestartFirst) host.postRestartFirst = m;
      if (m.phase === 'paused' && host.afterRestart && !host.resumed) { host.resumed = true; ws.send(JSON.stringify({ t: 'unpause' })); }
    }
    if (m.t === 'host') host.info = m;
  });
  ws.on('close', () => { if (host.ws === ws && running) setTimeout(hostConnect, 300); });
  ws.on('error', () => {});
}
const hsend = (o) => { if (host.ws && host.ws.readyState === 1) host.ws.send(JSON.stringify(o)); };
const openCount = () => bots.filter((b) => b.ws && b.ws.readyState === 1).length;

(async () => {
  startServer(); await sleep(900);
  hostConnect(); await sleep(300);
  // guests scan the QR code over about a minute in a real game
  for (let i = 0; i < N; i++) { const b = new Bot(i, i >= N - 40); bots.push(b); if (!b.late) setTimeout(() => b.connect(), REAL ? rnd(0, 60000) : 0); }
  await sleep(REAL ? 65000 : 1500);
  const joined = bots.filter((b) => b.ticket).length;
  console.log(`[${mmss()}] ${joined}/${N - 40} on-time players joined; 40 more will arrive late`);
  hsend(REAL ? { t: 'setTarget', value: REAL } : { t: 'setInterval', value: 0.12 });
  hsend({ t: 'start' });
  if (REAL) console.log(`[${mmss()}] host started a ${REAL}-minute game: a new number every ${host.state && host.state.intervalSec} s`);

  // chaos loop
  let killed = false, lateStarted = false, hostFlaps = 0, lastLog = Date.now();
  const t0 = Date.now(), cap = REAL ? REAL * 60000 * 1.8 : 90000;
  while (Date.now() - t0 < cap) {
    await sleep(250);
    const st = host.state;
    if (st && st.phase === 'finished') break;
    if (REAL && Date.now() - lastLog >= 60000) {
      lastLog = Date.now(); const s = sample();
      console.log(`[${mmss()}] ${st ? st.called.length : 0} numbers called, ${st ? st.phase : '?'}, ${openCount()} phones connected, server ${s.mem} MB${s.pct}, ${drops} drops so far`);
    }
    // phones drop and come back
    for (const b of bots) if (b.ws && b.ws.readyState === 1 && Math.random() < 0.12 * CH) { drops++; b.ws.terminate(); }
    // junk from random phones
    for (let k = 0; k < 5; k++) if (Math.random() < CH) { const b = bots[Math.floor(Math.random() * N)]; b.send({ t: 'claim', prize: 'nope' }); if (b.ws) { try { b.ws.send('{{{{'); b.ws.send(JSON.stringify({ t: 'join', name: 'x'.repeat(5000) })); } catch (e) { /* ignore */ } } }
    if (st && st.called.length >= (REAL ? 10 : 15) && !lateStarted) { lateStarted = true; bots.filter((b) => b.late).forEach((b, i) => setTimeout(() => b.connect(), REAL ? rnd(0, 300000) : i * 40)); }
    // the host's phone flaps and the host pauses / resumes
    if (st && Math.random() < 0.08 * CH && hostFlaps < 6) { hostFlaps++; host.ws.terminate(); }
    if (st && st.phase === 'running' && Math.random() < 0.04 * CH) hsend({ t: 'pause' });
    if (st && st.phase === 'paused' && Math.random() < (REAL ? 0.05 : 0.5)) hsend({ t: 'unpause' }); // a real host would tap Resume
    // crash the server in the middle of the game
    if (st && st.called.length >= 28 && !killed) {
      killed = true;
      host.killedSnapshot = longest.slice();
      srv.kill('SIGKILL');
      console.log(`[${mmss()}] server killed at ${longest.length} numbers called; restarting`);
      await sleep(800);
      host.afterRestart = true; restarts++;
      startServer();
    }
  }
  running = false; // stop the chaos; give everyone a moment to settle, then check
  const finished = host.state && host.state.phase === 'finished';
  // reconnect everyone calmly for the final checks
  running = true;
  for (const b of bots) if (!b.ws || b.ws.readyState > 1) b.connect();
  if (!host.ws || host.ws.readyState > 1) hostConnect();
  await sleep(2500);
  running = false;

  // ---------- verdicts ----------
  const st = host.state;
  console.log(`[${mmss()}] game ${finished ? 'FINISHED' : 'DID NOT FINISH'}; ${st ? st.called.length : '?'} numbers called, phase ${st ? st.phase : '?'}, host authenticated: ${!!host.info}; ${restarts} server crash(es)`);
  if (!finished) bad(`game did not finish within ${cap / 1000} s`);
  if (st) {
    if (new Set(st.called).size !== st.called.length) bad('duplicate number called');
    if (st.called.some((n) => n < 1 || n > 90)) bad('number out of range');
    for (const p of st.prizes) {
      if (finished && !p.winners.length) bad(`${p.name} has no winner`);
      for (const w of p.winners) {
        const b = bots.find((x) => x.name === w);
        if (!b) { bad(`winner ${w} is not a known player`); continue; }
        if (!check(p.id, b.ticket, st.called.slice(b.joinedAt))) bad(`${w} was awarded ${p.name} but the ticket does not qualify`);
      }
      if (new Set(p.winners).size !== p.winners.length) bad(`${p.name} lists a winner twice`);
    }
    const f1 = st.prizes.find((p) => p.id === 'full1').winners, f2 = st.prizes.find((p) => p.id === 'full2').winners;
    if (f1.some((n) => f2.includes(n))) bad('someone won both full houses');
    const stale = bots.filter((b) => b.ticket && b.called.length !== st.called.length).length;
    if (stale) bad(`${stale} phones were not up to date with the final numbers`);
  }
  if (host.killedSnapshot && host.postRestartFirst) {
    const snap = host.killedSnapshot, after = host.postRestartFirst.called;
    const lost = snap.length - after.length;
    if (lost > 0 || !snap.slice(0, after.length).every((n, k) => after[k] === n)) bad(`after the crash ${Math.max(lost, 0)} number(s) that phones had already seen were lost or changed`);
    else console.log(`after the crash the game came back with all ${after.length} numbers phones had seen`);
  }
  const noTicket = bots.filter((b) => !b.ticket).length;
  if (noTicket) bad(`${noTicket} players never got a ticket`);
  const names = new Set(bots.map((b) => b.ticket && b.token));
  if (names.size !== N) bad('two players share a token');
  // everyone leaves: nobody should still count as online
  botsOff = true; // from here on no phone reconnects
  for (const b of bots) { b.ws && b.ws.terminate(); }
  await sleep(500);
  host.info = null; running = true; if (host.ws) host.ws.terminate(); hostConnect(); // fresh host connection gets fresh numbers
  await sleep(2500);
  const info = host.info;
  console.log(`host view after everyone left: ${info ? info.players : '?'} players known, ${info ? info.online : '?'} online`);
  if (!info) bad('host could not reconnect');
  else if (info.online > 0) bad(`host still shows ${info.online} players online after everyone left (online counter drift)`);
  if (info && info.players !== N) bad(`server knows ${info.players} players but ${N} phones exist (duplicates or losses)`);
  running = false;
  if (/uncaught|unhandled|TypeError|ReferenceError/i.test(stderr)) bad('server logged an exception:\n' + stderr.split('\n').slice(0, 6).join('\n'));
  if (srv.exitCode !== null) bad('server process died');

  // ---------- what happened ----------
  const reconnects = bots.reduce((s, b) => s + b.welcomes, 0);
  console.log(`${reconnects} total (re)connections across ${N} phones; ${drops} forced drops`);
  if (REAL) {
    lags.sort((a, b) => a - b);
    const q = (p) => (lags.length ? lags[Math.min(lags.length - 1, Math.floor(lags.length * p))] : '?');
    console.log(`each new number reached phones that were connected: ${lags.length} samples, median ${q(0.5)} ms, 95th percentile ${q(0.95)} ms, worst ${q(1)} ms`);
    const ns = Object.keys(first).map(Number).sort((a, b) => a - b);
    const gaps = ns.filter((n) => first[n - 1]).map((n) => (first[n] - first[n - 1]) / 1000).sort((a, b) => a - b);
    if (gaps.length) console.log(`gap between numbers: median ${gaps[Math.floor(gaps.length / 2)].toFixed(1)} s, longest ${gaps[gaps.length - 1].toFixed(1)} s (includes pauses and the crash)`);
    console.log(`server memory peak ${peakMem} MB, peak CPU ${peakCpu}% of one core`);
    console.log('claims answered: ' + JSON.stringify(claimStats));
    console.log('prize timeline:\n  ' + wins.join('\n  '));
  }
  console.log(problems.length ? `\n${problems.length} PROBLEM(S):\n - ` + problems.join('\n - ') : '\nNO PROBLEMS FOUND');
  hsend({}); await new Promise((r) => { srv.once('exit', r); srv.kill(); });
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); try { srv.kill(); } catch (x) { /* ignore */ } process.exit(1); });
