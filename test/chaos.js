'use strict';
// Chaos test: 300 phones that keep dropping and reconnecting, late joiners, simultaneous claims,
// junk messages, a flaky host, and a server crash (kill -9) in the middle of the game.
// Run: node test/chaos.js [players]
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');
const { check } = require('../lib');

const N = Number(process.argv[2] || 300);
const PORT = 3196, PIN = '2468', DIR = path.join(__dirname, '.chaosdata');
fs.rmSync(DIR, { recursive: true, force: true });

let srv, stderr = '', restarts = 0;
function startServer() {
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT, HOST_PIN: PIN, HOUSIE_FAST: '1', DATA_DIR: DIR }, stdio: ['ignore', 'ignore', 'pipe'],
  });
  srv.stderr.on('data', (d) => { stderr += d; });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);
const problems = [];
const bad = (m) => { if (problems.length < 40) problems.push(m); };

// ---------- bots (phones) ----------
const bots = [];
let longest = []; // longest list of called numbers any client has ever seen
let running = true, botsOff = false;
class Bot {
  constructor(i, late) { this.i = i; this.late = late; this.name = 'P' + i; this.token = null; this.ticket = null; this.joinedAt = 0; this.called = []; this.claimed = new Set(); this.round = 0; this.welcomes = 0; this.ws = null; this.joinedOnce = false; }
  connect() {
    if (!running || botsOff) return;
    if (this.ws && this.ws.readyState <= 1) return; // already connecting or connected: a phone has one connection
    const ws = new WebSocket(`ws://localhost:${PORT}`);
    this.ws = ws;
    ws.on('open', () => { if (this.token) ws.send(JSON.stringify({ t: 'resume', token: this.token })); else ws.send(JSON.stringify({ t: 'join', name: this.name })); });
    ws.on('message', (d) => this.onMsg(JSON.parse(d)));
    ws.on('close', () => { if (this.ws === ws && running) setTimeout(() => this.connect(), rnd(50, 1500)); });
    ws.on('error', () => {});
  }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  onMsg(m) {
    if (m.t === 'nameTaken') this.send({ t: 'join', name: this.name, mode: 'reclaim' });
    if (m.t === 'needJoin') { this.token = null; this.send({ t: 'join', name: this.name }); bad(`${this.name} was told needJoin (lost its ticket)`); }
    if (m.t === 'welcome') {
      if (this.ticket && JSON.stringify(this.ticket) !== JSON.stringify(m.ticket) && m.round === this.round) bad(`${this.name} ticket changed`);
      this.token = m.token; this.ticket = m.ticket; this.joinedAt = m.joinedAt; this.round = m.round; this.welcomes++;
    }
    if (m.t === 'state') {
      const prev = this.called;
      if (prev.length && !prev.every((n, k) => m.called[k] === n)) bad(`${this.name} saw the called list change non-monotonically (${prev.length} -> ${m.called.length})`);
      this.called = m.called;
      if (m.called.length > longest.length) longest = m.called.slice();
      if (!this.ticket) return;
      if (m.phase === 'running' || m.phase === 'paused') {
        const eff = m.called.slice(this.joinedAt);
        for (const p of m.prizes) {
          if (p.open && !this.claimed.has(p.id) && check(p.id, this.ticket, eff) && !(p.id === 'full2' && !m.prizes.find((x) => x.id === 'full1').won)) {
            this.claimed.add(p.id);
            setTimeout(() => this.send({ t: 'claim', prize: p.id }), rnd(0, 60));
          }
        }
        if (Math.random() < 0.01) this.send({ t: 'claim', prize: ['early5', 'top', 'middle', 'bottom', 'corners', 'full1'][Math.floor(Math.random() * 6)] }); // sometimes wrong
      }
    }
  }
}

// ---------- host ----------
const host = { ws: null, state: null, info: null, killedSnapshot: null, postRestartFirst: null, afterRestart: false };
function hostConnect() {
  if (!running) return;
  const ws = new WebSocket(`ws://localhost:${PORT}`);
  host.ws = ws;
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hostAuth', pin: PIN })));
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'state') {
      host.state = m;
      if (m.called.length > longest.length) longest = m.called.slice();
      if (host.afterRestart && !host.postRestartFirst) host.postRestartFirst = m;
      if (m.phase === 'paused' && host.afterRestart && !host.resumed) { host.resumed = true; ws.send(JSON.stringify({ t: 'unpause' })); }
    }
    if (m.t === 'host') host.info = m;
  });
  ws.on('close', () => { if (host.ws === ws && running) setTimeout(hostConnect, 300); });
  ws.on('error', () => {});
}
const hsend = (o) => { if (host.ws && host.ws.readyState === 1) host.ws.send(JSON.stringify(o)); };

(async () => {
  startServer(); await sleep(900);
  hostConnect(); await sleep(300);
  for (let i = 0; i < N; i++) { const b = new Bot(i, i >= N - 40); bots.push(b); if (!b.late) b.connect(); }
  await sleep(1500);
  const joined = bots.filter((b) => b.ticket).length;
  console.log(`${joined}/${N - 40} on-time players joined; 40 more will arrive late`);
  hsend({ t: 'setInterval', value: 0.12 });
  hsend({ t: 'start' });

  // chaos loop
  let killed = false, lateStarted = false, hostFlaps = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    await sleep(250);
    const st = host.state;
    if (st && st.phase === 'finished') break;
    // phones drop and come back
    for (const b of bots) if (b.ws && b.ws.readyState === 1 && Math.random() < 0.12) b.ws.terminate();
    // junk from random phones
    for (let k = 0; k < 5; k++) { const b = bots[Math.floor(Math.random() * N)]; b.send({ t: 'claim', prize: 'nope' }); if (b.ws) { try { b.ws.send('{{{{'); b.ws.send(JSON.stringify({ t: 'join', name: 'x'.repeat(5000) })); } catch (e) { /* ignore */ } } }
    if (st && st.called.length >= 15 && !lateStarted) { lateStarted = true; bots.filter((b) => b.late).forEach((b, i) => setTimeout(() => b.connect(), i * 40)); }
    // the host's phone flaps and the host pauses / resumes
    if (st && Math.random() < 0.08 && hostFlaps < 6) { hostFlaps++; host.ws.terminate(); }
    if (st && st.phase === 'running' && Math.random() < 0.04) hsend({ t: 'pause' });
    if (st && st.phase === 'paused' && Math.random() < 0.5) hsend({ t: 'unpause' }); // a real host would tap Resume
    // crash the server in the middle of the game
    if (st && st.called.length >= 28 && !killed) {
      killed = true;
      host.killedSnapshot = longest.slice();
      srv.kill('SIGKILL');
      console.log(`server killed at ${longest.length} numbers called; restarting`);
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
  console.log(`game ${finished ? 'FINISHED' : 'DID NOT FINISH'}; ${st ? st.called.length : '?'} numbers called, phase ${st ? st.phase : '?'}, host authenticated: ${!!host.info}; ${restarts} server crash(es)`);
  if (!finished) bad('game did not finish within 90 s');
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
  if (info && info.online > 0) {
    const stuck = info.list.filter((p) => p.online).map((p) => +p.name.slice(1));
    console.log(`stuck-online players: ${stuck.length}, of which late joiners: ${stuck.filter((i) => i >= N - 40).length}; lowest ids: ${stuck.slice(0, 12).join(',')}`);
    console.log(`phones with an open socket at this moment: ${bots.filter((b) => b.ws && b.ws.readyState === 1).length}`);
  }
  if (!info) bad('host could not reconnect');
  else if (info.online > 0) bad(`host still shows ${info.online} players online after everyone left (online counter drift)`);
  if (info && info.players !== N) bad(`server knows ${info.players} players but ${N} phones exist (duplicates or losses)`);
  running = false;
  if (/uncaught|unhandled|TypeError|ReferenceError/i.test(stderr)) bad('server logged an exception:\n' + stderr.split('\n').slice(0, 6).join('\n'));
  if (srv.exitCode !== null) bad('server process died');
  const reconnects = bots.reduce((s, b) => s + b.welcomes, 0);
  console.log(`${reconnects} total (re)connections across ${N} phones`);
  console.log(problems.length ? `\n${problems.length} PROBLEM(S):\n - ` + problems.join('\n - ') : '\nNO PROBLEMS FOUND');
  srv.kill(); hsend({}); fs.rmSync(DIR, { recursive: true, force: true });
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); try { srv.kill(); } catch (x) { /* ignore */ } process.exit(1); });
