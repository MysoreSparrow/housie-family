'use strict';
// 300 phones, all three games at once, against a real server in fast mode. Run: node test/portal.js 300
// Housie runs by itself in the background while the guests register for Kunte Bille (12 draws) and play Countdown rounds.
// Also prints a small Monte Carlo of how many guests out of N can be expected to hit a Countdown stop exactly.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');

const N = +process.argv[2] || 300, PORT = 3197, PIN = '8642', DIR = path.join(__dirname, '.portaldata');
fs.rmSync(DIR, { recursive: true, force: true });
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, HOST_PIN: PIN, HOUSIE_FAST: '1', DATA_DIR: DIR }, stdio: ['ignore', 'ignore', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(25); } return !!fn(); };
const gauss = () => { let s = 0; for (let i = 0; i < 12; i++) s += Math.random(); return s - 6; }; // ~N(0,1)
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];

function client(name) {
  return new Promise((res) => {
    const c = { name, last: {}, got: {}, ws: new WebSocket(`ws://localhost:${PORT}`) };
    c.ws.on('message', (d) => {
      const m = JSON.parse(d); c.last[m.t] = m; c.got[m.t] = (c.got[m.t] || 0) + 1;
      if (m.t === 'cdRound' && !m.done) { c.round = m; c.roundAt = Date.now(); if (c.onRound) c.onRound(m); }
      if (m.t === 'cdResult') c.resultAt = Date.now();
    });
    c.ws.on('open', () => { c.send = (o) => c.ws.send(JSON.stringify(o)); if (name) c.send({ t: 'join', name }); setTimeout(() => res(c), 30); });
    c.ws.on('error', () => {});
  });
}

(async () => {
  await sleep(1000);
  const host = await client(null); host.send({ t: 'hostAuth', pin: PIN }); await waitFor(() => host.last.hostOk);
  ok(host.last.hostOk, 'host signs in');

  // ---- everybody comes in through the one login, in waves ----
  const gs = [];
  for (let i = 0; i < N; i += 50) {
    const wave = await Promise.all(Array.from({ length: Math.min(50, N - i) }, (_, k) => client(`Guest ${i + k + 1}`)));
    gs.push(...wave); await sleep(60);
  }
  await waitFor(() => gs.every((g) => g.last.welcome && g.last.kb), 10000);
  ok(gs.every((g) => g.last.welcome && g.last.welcome.ticket), `all ${N} guests got in through the one login and have a ticket`);
  ok(gs.every((g) => g.last.kb && g.last.kb.me === 'out'), 'every phone was told the state of Kunte Bille on arrival');
  ok(new Set(gs.map((g) => g.last.welcome.token)).size === N, 'every guest has their own token');

  // ---- Housie keeps running by itself in the background ----
  gs.forEach((g) => g.send({ t: 'enter', game: 'housie' }));
  host.send({ t: 'setPauseOnWin', value: false }); host.send({ t: 'setAuto', value: true }); host.send({ t: 'start' });

  // ---- Kunte Bille: everyone registers, 12 draws of 25 pick every guest exactly once ----
  gs.forEach((g) => g.send({ t: 'kbReg', on: true }));
  await waitFor(() => gs.every((g) => g.last.kb.me === 'in'), 10000);
  ok(gs.every((g) => g.last.kb.me === 'in'), `all ${N} register for Kunte Bille`);
  await sleep(1800);
  ok(host.last.host.kb.registered === N, 'the host sees every registration');
  const seen = new Map(); let draws = 0;
  for (let k = 1; k <= Math.ceil(N / 25); k++) {
    host.send({ t: 'kbClear' }); host.send({ t: 'kbMagic', size: 25 }); // the round is over: clear the group, then draw the next
    await waitFor(() => gs.every((g) => g.last.kb.batch === k && !g.last.kb.drawing), 6000);
    const pk = gs.filter((g) => g.last.kb.me === 'picked'); draws++;
    pk.forEach((g) => seen.set(g.name, (seen.get(g.name) || 0) + 1));
    if (pk.length !== Math.min(25, N - (k - 1) * 25)) ok(false, `draw ${k} picked ${pk.length}`);
  }
  ok(draws === Math.ceil(N / 25) && seen.size === N && [...seen.values()].every((v) => v === 1), `${draws} draws picked all ${N} guests exactly once, nobody twice`);
  host.send({ t: 'kbMagic', size: 25 }); await waitFor(() => host.last.hostNote, 3000);
  ok(!!host.last.hostNote, 'the next draw with nobody left tells the host instead of drawing');
  host.send({ t: 'kbClear' }); await sleep(300);

  // ---- Countdown Stopper: stop the clock, easy and normal; colour order; number order ----
  const play = async (kind, level, sigma) => {
    gs.forEach((g) => { g.round = null; g.resultAt = 0; g.onRound = (m) => {
      const p = m.params;
      if (kind === 'stop') { const E = (p.S - p.T) * 1000, ms = Math.max(0, Math.round(E + gauss() * sigma - sigma * 0.2)); setTimeout(() => g.send({ t: 'cdStop', rid: m.id, ms }), p.ready + ms); }
      else { const ms = 400 + Math.round(Math.random() * 600), ans = Math.random() < 0.7 ? p.items : p.items.map((x) => (x + 1) % (kind === 'colours' ? 4 : 10)); setTimeout(() => g.send({ t: 'cdAnswer', rid: m.id, ans, ms }), p.ready + p.items.length * (p.show + p.gap) + ms); }
    }; });
    const t0 = Date.now();
    host.send({ t: 'cdStart', kind, level, practice: false });
    await waitFor(() => gs.every((g) => g.round), 5000);
    const gotRound = Math.max(...gs.map((g) => g.roundAt)) - t0;
    const before = gs.map((g) => (g.got.cdResult || 0));
    await waitFor(() => gs.every((g, i) => (g.got.cdResult || 0) > before[i]), 15000);
    const res = gs[0].last.cdResult;
    const lag = Math.max(...gs.map((g) => g.resultAt)) - Math.min(...gs.map((g) => g.resultAt));
    return { res, gotRound, lag, all: gs.every((g, i) => (g.got.cdResult || 0) > before[i]) };
  };
  const rows = [];
  for (const [kind, level, sigma] of [['stop', 'easy', 120], ['stop', 'normal', 120], ['colours', 'normal'], ['digits', 'hard']]) {
    const r = await play(kind, level, sigma);
    ok(r.all, `${kind} ${level}: all ${N} phones got the round (${r.gotRound} ms) and the result (spread ${r.lag} ms)`);
    ok(r.res.played >= N * 0.97, `${kind} ${level}: ${r.res.played} of ${N} answers counted`);
    ok(!!r.res.champion, `${kind} ${level}: there is a champion (${r.res.champion && r.res.champion.name}, ${r.res.champion && r.res.champion.detail})`);
    rows.push(`${kind} ${level}: ${r.res.winnerCount} ${kind === 'stop' ? 'exact stops' : 'correct answers'} out of ${r.res.played}`);
  }
  console.log('  ' + rows.join('\n  '));
  const b = gs[0].last.cdResult.board;
  ok(b.length >= 1 && b[0].rank === 1 && b.every((x, i) => i === 0 || x.pts <= b[i - 1].pts), 'the leaderboard is in order, best first');
  const total = gs.reduce((s, g) => s + (g.last.cdResult.you ? g.last.cdResult.you.total : 0), 0);
  ok(total > 0, `points were given out (${total} across the guests)`);

  // ---- Housie was running the whole time ----
  const hs = host.last.state || gs[0].last.state;
  ok(gs.every((g) => g.last.state && g.last.state.called.length > 0), 'Housie kept calling numbers to every phone while the other games ran');
  ok(gs.every((g) => g.last.state.called.length >= 1) && new Set(gs.map((g) => g.last.state.called.length)).size <= 3, 'every phone has (nearly) the same numbers as the others');

  // ---- how many exact stops to expect? Monte Carlo of human timing ----
  const mc = (step, sigma) => { let hits = 0; const T = 2000; for (let t = 0; t < T; t++) { const E = 0; const ms = E + gauss() * sigma - sigma * 0.2; if (ms > E - step && ms <= E) hits++; } return hits / T; };
  console.log(`  Monte Carlo: chance one guest stops exactly, and expected exact stops among ${N} guests`);
  for (const sg of [60, 100, 150, 250]) console.log(`    timing spread ${String(sg).padStart(3)} ms: tenths ${(mc(100, sg) * 100).toFixed(1)}% -> ${Math.round(mc(100, sg) * N)} guests;  hundredths ${(mc(10, sg) * 100).toFixed(1)}% -> ${Math.round(mc(10, sg) * N)} guests`);

  srv.kill('SIGKILL'); await sleep(200); fs.rmSync(DIR, { recursive: true, force: true });
  console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL PORTAL CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); srv.kill('SIGKILL'); process.exit(1); });
