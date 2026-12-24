'use strict';
// A whole family evening in REAL time (no compressed clocks), with 300 phones. About 5 minutes. Run: node test/evening.js [guests]
//   - everybody comes in, Housie runs by itself in the background the whole time
//   - Countdown rounds with human-speed taps: phones that lose signal mid-round, slow phones, the host closing the page, a round ended early
//   - Kunte Bille draws: phones dropping while the magic happens, a no-show replaced, a second Magic press while a group plays
//   - the server is killed at the worst moment (a group has just been drawn, a Countdown round is running), then 40 more guests arrive
// Every number is checked two ways where it can be, e.g. the leaderboard against the points the rounds should have given out.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');
const WebSocket = require('ws');

const N = +process.argv[2] || 300, LATE = 40, PORT = 3194, PIN = '7531', DIR = path.join(__dirname, '.eveningdata');
fs.rmSync(DIR, { recursive: true, force: true });
const T0 = Date.now();
const clock = () => { const s = Math.round((Date.now() - T0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const say = (m) => console.log(`[${clock()}] ${m}`);
let failed = 0;
const ok = (c, m) => { console.log(`[${clock()}] ${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(40); } return !!fn(); };
const gauss = () => { let s = 0; for (let i = 0; i < 12; i++) s += Math.random(); return s - 6; };
const pick = (arr, n) => { const a = arr.slice(); const out = []; while (out.length < n && a.length) out.push(a.splice(Math.floor(Math.random() * a.length), 1)[0]); return out; };

// ---------- the server, which we are allowed to kill ----------
let srv, srvErr = '';
function startServer() {
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, HOST_PIN: PIN, DATA_DIR: DIR, HOUSIE_FAST: '' }, stdio: ['ignore', 'ignore', 'pipe'] });
  srv.stderr.on('data', (d) => { srvErr += d; });
}
const serverUp = () => new Promise((res) => http.get({ port: PORT, path: '/health' }, (r) => { r.resume(); res(r.statusCode === 200); }).on('error', () => res(false)));

// ---------- a phone ----------
class Phone {
  constructor(name) { Object.assign(this, { name, token: null, ticket: null, ws: null, up: false, parked: false, last: {}, got: {}, plan: 0, held: null, lag: 0, sigma: 150, quality: 0.9, skip: 0.02, acks: [], roundAt: 0 }); }
  connect() {
    if (this.ws && this.ws.readyState <= 1) return;
    const ws = new WebSocket(`ws://localhost:${PORT}`); this.ws = ws;
    ws.on('open', () => { if (this.ws !== ws) return; this.up = true; ws.send(JSON.stringify(this.token ? { t: 'resume', token: this.token } : { t: 'join', name: this.name })); });
    ws.on('message', (d) => this.onMsg(JSON.parse(d)));
    ws.on('close', () => { if (this.ws !== ws) return; this.up = false; if (!this.parked) setTimeout(() => this.connect(), 400 + Math.random() * 1600); }); // a phone keeps trying
    ws.on('error', () => {});
  }
  send(o) { if (!this.up) return false; this.ws.send(JSON.stringify(o)); return true; }
  drop(ms) { this.parked = true; if (this.ws) this.ws.terminate(); setTimeout(() => { this.parked = false; this.connect(); }, ms); } // signal lost for a while
  onMsg(m) {
    this.last[m.t] = m; this.got[m.t] = (this.got[m.t] || 0) + 1;
    if (m.t === 'welcome') { this.token = m.token; if (!this.ticket) this.ticket = JSON.stringify(m.ticket); }
    else if (m.t === 'cdRound') {
      if (m.done) return;
      if (this.plan !== m.id) { this.plan = m.id; this.roundAt = Date.now(); this.respond(m); }
      else if (this.held) { const h = this.held; this.held = null; this.send(h); } // the signal is back: a person taps again
    } else if (m.t === 'cdAck') this.acks.push(m);
  }
  respond(m) { // what a person does: wait, tap with human timing (the time is measured on the phone, so signal delay does not change it)
    if (Math.random() < this.skip) return; // did not notice the round
    const p = m.params; let msg, at;
    if (m.kind === 'stop') {
      const E = (p.S - p.T) * 1000, ms = Math.max(0, Math.round(E + gauss() * this.sigma - this.sigma * 0.2));
      msg = { t: 'cdStop', rid: m.id, ms }; at = p.ready + ms;
    } else {
      const range = m.kind === 'colours' ? 4 : 10, ms = 400 + Math.round(Math.random() * 700);
      const ans = Math.random() < this.quality ? p.items : p.items.map((x, i) => (i === 0 ? (x + 1) % range : x));
      msg = { t: 'cdAnswer', rid: m.id, ans, ms }; at = p.ready + p.items.length * (p.show + p.gap) + ms;
    }
    setTimeout(() => { if (!this.send(msg)) this.held = msg; }, at + this.lag);
  }
}

// ---------- the host ----------
const host = { last: {}, up: false, ws: null };
host.try = () => new Promise((res) => {
  const ws = new WebSocket(`ws://localhost:${PORT}`); host.ws = ws; host.last = {};
  const t = setTimeout(() => { ws.terminate(); res(false); }, 3000);
  ws.on('open', () => { host.up = true; ws.send(JSON.stringify({ t: 'hostAuth', pin: PIN })); });
  ws.on('message', (d) => { const m = JSON.parse(d); host.last[m.t] = m; if (m.t === 'hostOk') { clearTimeout(t); res(true); } });
  ws.on('close', () => { host.up = false; });
  ws.on('error', () => {});
});
host.connect = async () => { for (let i = 0; i < 40; i++) { if (await host.try()) { await waitFor(() => host.last.host, 3000); return true; } await sleep(500); } return false; };
host.send = (o) => { if (host.up) host.ws.send(JSON.stringify(o)); };
host.close = () => { host.up = false; host.ws.terminate(); };
const hk = () => host.last.host.kb, hc = () => host.last.host.cd;

const phones = [];
let lastRid = 0, expectedPoints = 0;
const picksByBatch = new Map();
const names = () => new Set(phones.map((p) => p.name));

// ---------- Kunte Bille helpers ----------
const kbSettled = (batch) => phones.every((p) => p.last.kb && p.last.kb.batch === batch && !p.last.kb.drawing);
const kbConsistent = () => phones.every((p) => p.last.kb && (p.last.kb.me === 'picked') === p.last.kb.group.includes(p.name));
async function draw(size, batch, during) {
  host.send({ t: 'kbClear' });
  await sleep(150);
  host.send({ t: 'kbMagic', size });
  if (during) during();
  const done = await waitFor(() => kbSettled(batch), 15000);
  const group = phones.filter((p) => p.last.kb && p.last.kb.me === 'picked').map((p) => p.name);
  return { done, group };
}
const noteGroup = (batch, group) => picksByBatch.set(batch, new Set(group));

// ---------- Countdown helper ----------
async function round(kind, cmd, during) {
  const before = phones.map((p) => p.got.cdResult || 0);
  const t0 = Date.now(), rid = lastRid + 1;
  host.send({ t: 'cdStart', kind, ...cmd });
  const started = await waitFor(() => phones.every((p) => p.plan === rid), 6000);
  lastRid = rid;
  if (!started) ok(false, `${kind}: not every phone was shown the round`);
  const spread = Math.max(...phones.map((p) => p.roundAt)) - Math.min(...phones.map((p) => p.roundAt));
  const run = during ? during(t0, rid) : null;
  const got = await waitFor(() => phones.every((p, i) => (p.got.cdResult || 0) > before[i]), 45000);
  if (run) await run;
  const res = phones[0].last.cdResult;
  return { res, spread, got, rid };
}
const roundPoints = (res) => (res.practice || !res.champion ? 0 : 3 + Math.max(0, res.winnerCount - 1));

async function main() {
  startServer();
  for (let i = 0; i < 50 && !(await serverUp()); i++) await sleep(200);
  ok(await host.connect(), 'host signs in');

  // ===== 1. the doors open: guests arrive in waves =====
  say(`doors open: ${N} guests arrive in waves`);
  for (let i = 0; i < N; i += 50) {
    for (let k = 0; k < Math.min(50, N - i); k++) { const p = new Phone(`Guest ${i + k + 1}`); phones.push(p); p.connect(); }
    await sleep(1500);
  }
  await waitFor(() => phones.every((p) => p.last.welcome && p.last.kb), 15000);
  ok(phones.every((p) => p.last.welcome && p.last.welcome.ticket), `all ${N} guests are in through the one login, each with a ticket`);
  ok(new Set(phones.map((p) => p.token)).size === N, 'every guest has their own token');

  // ===== 2. Housie starts and keeps going by itself the whole evening =====
  phones.forEach((p) => p.send({ t: 'enter', game: 'housie' }));
  host.send({ t: 'setPauseOnWin', value: false }); host.send({ t: 'setAuto', value: true }); host.send({ t: 'setInterval', value: 6 }); host.send({ t: 'start' });
  ok(await waitFor(() => phones.every((p) => p.last.state && p.last.state.called.length >= 2), 25000), 'Housie is calling numbers (real 6 s pace) and every phone shows them');

  // ===== 3. Countdown: a practice round with nothing said about the level =====
  say('Countdown: practice round (the host did not choose a level)');
  const pr = await round('stop', { practice: true });
  const r0 = phones[0].last.cdRound;
  ok(pr.got && r0.level === 'easy' && r0.params.step === 100, `with no level chosen the round is Easy: the clock counts in tenths (clock from ${r0.params.S} s, stop at ${r0.params.T}.0)`);
  ok(pr.res.practice === true && hc().board.length === 0, `a practice round gives no points (${pr.res.winnerCount} exact stops out of ${pr.res.played}, board still empty)`);
  ok(pr.spread < 1500, `every phone got the round within ${pr.spread} ms of the others`);

  // ===== 4. Countdown, scored, with things going wrong =====
  say('Countdown: stop round while phones lose signal, are slow, and the host closes the page');
  const slow = pick(phones, 15), dropped = pick(phones, 18);
  slow.forEach((p) => { p.lag = 1500 + Math.random() * 2000; });
  const a = await round('stop', {}, async (t0, rid) => {
    await sleep(3500 - (Date.now() - t0)); dropped.forEach((p) => p.drop(2000 + Math.random() * 2000));
    await sleep(5500 - (Date.now() - t0)); host.close(); await sleep(800); await host.connect();
    ok(!!hc().running && hc().running.id === rid, 'the host closed the page mid-round and came back: the running round is still there');
  });
  slow.forEach((p) => { p.lag = 0; });
  expectedPoints += roundPoints(a.res);
  ok(a.got, `stop (easy): all ${N} phones got the result, including the ${dropped.length} that lost signal mid-round`);
  ok(a.res.played >= N * 0.9, `stop (easy): ${a.res.played} of ${N} answers counted (${slow.length} slow phones and ${dropped.length} dropped ones included); ${a.res.winnerCount} exact stops`);
  ok(dropped.every((p) => p.up), 'the phones that dropped are connected again');

  say('Countdown: colour round, host ends it early; three laggards tap after it closed');
  const lag3 = pick(phones, 3); lag3.forEach((p) => { p.lag = 4000; p.skip = 0; p.acks = []; });
  const b = await round('colours', { level: 'normal' }, async (t0) => { await sleep(9000 - (Date.now() - t0)); host.send({ t: 'cdEnd' }); });
  expectedPoints += roundPoints(b.res);
  ok(b.got && b.res.played >= N * 0.9, `colours: ended early by the host, all ${N} phones got the result; ${b.res.played} answers counted, ${b.res.winnerCount} correct`);
  await waitFor(() => lag3.every((p) => p.acks.length), 8000);
  ok(lag3.every((p) => p.acks.some((k) => !k.ok && /over/.test(k.text || ''))), 'a tap that arrives after the round closed is told "that round is over"');
  lag3.forEach((p) => { p.lag = 0; p.skip = 0.02; });

  say('Countdown: number round, hard, full length');
  const c = await round('digits', { level: 'hard' });
  expectedPoints += roundPoints(c.res);
  ok(c.got && c.res.played >= N * 0.9, `digits (hard): ${c.res.played} answers counted, ${c.res.winnerCount} correct`);

  // ===== 5. Kunte Bille while Housie keeps running =====
  say('Kunte Bille: 200 guests register, three draws');
  const regs = phones.slice(0, 200), nonregs = phones.slice(200);
  regs.forEach((p) => p.send({ t: 'kbReg', on: true }));
  await waitFor(() => regs.every((p) => p.last.kb.me === 'in'), 10000);
  await waitFor(() => hk().registered === 200, 4000);
  ok(hk().registered === 200 && regs.every((p) => p.last.kb.me === 'in'), 'the host sees all 200 registrations and every one of those phones says "registered"');

  const d1 = await draw(10, 1);
  ok(d1.done && d1.group.length === 10 && kbConsistent(), 'draw 1: ten guests chosen, every phone agrees on who they are');
  ok(d1.group.every((n) => regs.some((p) => p.name === n)), 'draw 1: everyone chosen was registered (nobody who stayed out was picked)');
  host.last.hostNote = null; host.send({ t: 'kbMagic', size: 10 }); await sleep(400);
  ok(!!host.last.hostNote && /still playing/.test(host.last.hostNote.text) && phones[0].last.kb.batch === 1 && !phones[0].last.kb.drawing, 'a second Magic press while the group is playing changes nothing');
  const gone = hk().group[0];
  host.send({ t: 'kbReplace', id: gone.id });
  await waitFor(() => hk().group.length === 10 && !hk().group.some((g) => g.id === gone.id), 4000);
  await sleep(300);
  const afterReplace = phones.filter((p) => p.last.kb.me === 'picked').map((p) => p.name);
  ok(afterReplace.length === 10 && !afterReplace.includes(gone.name) && kbConsistent(), `a no-show (${gone.name}) was replaced by someone else; the group is still ten and every phone agrees`);
  noteGroup(1, afterReplace);

  const wobble = pick(regs, 3);
  const d2 = await draw(10, 2, () => wobble.forEach((p) => p.drop(1500)));
  await waitFor(() => wobble.every((p) => p.up) && kbConsistent(), 8000);
  ok(d2.done && kbConsistent() && phones.filter((p) => p.last.kb.me === 'picked').length === 10, 'draw 2: three phones lost signal during the magic; once back, every phone still agrees on the group');
  noteGroup(2, phones.filter((p) => p.last.kb.me === 'picked').map((p) => p.name));

  const flat2 = [...picksByBatch.values()].flatMap((s) => [...s]);
  ok(new Set(flat2).size === flat2.length, `no guest has been picked twice so far (${flat2.length} picks)`);
  ok(nonregs.every((p) => p.last.kb.me === 'out'), 'the 100 guests who never registered were never picked');

  // ===== 6. the worst moment: the server dies the instant a group has been drawn, with a Countdown round running =====
  say('a Countdown round is running, the magic draws a group, and the server is killed that very moment');
  const rd = lastRid + 1;
  host.send({ t: 'cdStart', kind: 'stop' });
  await waitFor(() => phones.every((p) => p.plan === rd), 6000); lastRid = rd;
  await sleep(1500);
  const d3 = await draw(10, 3);
  ok(d3.done && d3.group.length === 10 && kbConsistent(), 'draw 3, while a Countdown round is on: ten more chosen');
  noteGroup(3, d3.group);
  const flat = [...picksByBatch.values()].flatMap((s) => [...s]);
  ok(new Set(flat).size === flat.length, `no guest has been picked twice so far (${flat.length} picks)`);
  const pre = {
    tickets: phones.map((p) => p.ticket), called: Math.max(...phones.map((p) => p.last.state.called.length)), board: JSON.stringify(hc().board),
    group: new Set(phones[0].last.kb.group), batch: phones[0].last.kb.batch, welcomes: phones.map((p) => p.got.welcome || 0), rid: rd,
  };
  host.close(); srv.kill('SIGKILL');
  await sleep(2000);
  const tDown = Date.now(); startServer();
  ok(await host.connect(), 'after the restart the host signs in again');
  ok(await waitFor(() => phones.every((p, i) => p.up && (p.got.welcome || 0) > pre.welcomes[i]), 60000), `all ${N} phones found their way back by themselves (${((Date.now() - tDown) / 1000).toFixed(1)} s after the restart began)`);
  ok(phones.every((p, i) => p.ticket === pre.tickets[i] && JSON.stringify(p.last.welcome.ticket) === pre.tickets[i]), 'every guest has exactly the same ticket as before the crash');
  await waitFor(() => phones.every((p) => p.last.state && p.last.state.phase === 'paused'), 10000);
  ok(phones.every((p) => p.last.state.phase === 'paused' && p.last.state.called.length >= pre.called), `Housie came back paused with every number still there (${pre.called} before, ${Math.min(...phones.map((p) => p.last.state.called.length))} after)`);
  host.send({ t: 'unpause' });
  ok(await waitFor(() => phones.every((p) => p.last.state.phase === 'running' && p.last.state.called.length > pre.called), 25000), 'Resume: Housie carries on with the next number');
  await sleep(600);
  ok(hk().registered === 200 && hk().batch === pre.batch && hk().group.length === 10 && hk().group.every((g) => pre.group.has(g.name)), 'Kunte Bille: all 200 registrations and the group on the field survived the crash');
  ok(kbConsistent(), 'Kunte Bille: every phone shows the right state after the crash');
  ok(JSON.stringify(hc().board) === pre.board && !hc().running, 'Countdown: the scores survived and the interrupted round was dropped');

  // ===== 7. forty late guests arrive after the restart =====
  say(`${LATE} late guests arrive`);
  const late = [];
  for (let i = 0; i < LATE; i++) { const p = new Phone(`Late ${i + 1}`); late.push(p); p.connect(); }
  await waitFor(() => late.every((p) => p.last.welcome && p.last.kb && p.last.state), 15000);
  ok(late.every((p) => p.last.welcome && p.last.kb.me === 'out' && p.last.kb.registered === 200 && p.last.state.called.length > 0), 'late guests get in and immediately see the real state of Kunte Bille and Housie');
  phones.push(...late);
  late.forEach((p) => { p.send({ t: 'enter', game: 'housie' }); p.send({ t: 'kbReg', on: true }); });
  await waitFor(() => late.every((p) => p.last.kb.me === 'in'), 8000);

  // ===== 8. the evening carries on =====
  say('Countdown after the crash');
  const d = await round('stop', {});
  expectedPoints += roundPoints(d.res);
  ok(d.rid > pre.rid && d.got && d.res.played >= (N + LATE) * 0.9, `a new round starts after the restart with a fresh number (${pre.rid} before, ${d.rid} now); ${d.res.played} of ${N + LATE} answers counted`);
  const e = await round('colours', { level: 'easy' });
  expectedPoints += roundPoints(e.res);
  ok(e.got && e.res.played >= (N + LATE) * 0.9, `colours (easy): ${e.res.played} answers counted, ${e.res.winnerCount} correct`);

  say('Kunte Bille after the crash');
  let batch = pre.batch;
  for (let i = 0; i < 3; i++) {
    batch++; const r = await draw(10, batch);
    ok(r.done && r.group.length === 10 && kbConsistent(), `draw ${batch} (after the restart): ten chosen, every phone agrees`);
    noteGroup(batch, r.group);
  }
  batch++; const big = await draw(100, batch); noteGroup(batch, big.group);
  ok(big.done && big.group.length === 100 && kbConsistent(), 'a big draw of 100 works');
  ok(big.group.some((n) => /^Late /.test(n)), 'late guests who registered are in the draw');
  const all = [...picksByBatch.values()].flatMap((s) => [...s]);
  ok(new Set(all).size === all.length, `across the whole evening, including the crash, nobody was picked twice (${all.length} picks)`);

  // ===== 9. the books balance =====
  const total = phones.reduce((s, p) => s + (p.last.cdResult && p.last.cdResult.you ? p.last.cdResult.you.total : 0), 0);
  ok(total === expectedPoints && expectedPoints > 0, `the leaderboard adds up: ${total} points held by the guests = ${expectedPoints} the rounds should have given (practice gave none)`);
  const bd = phones[0].last.cdResult.board;
  ok(bd.length >= 1 && bd.every((x, i) => i === 0 || x.pts <= bd[i - 1].pts), `the leaderboard is in order (top: ${bd[0].name}, ${bd[0].pts} pts)`);
  ok(!/uncaught|unhandled|save failed|TypeError|RangeError/.test(srvErr), 'the server logged no errors' + (srvErr ? ': ' + srvErr.slice(0, 200) : ''));
}

main().catch((e) => { console.error(e); failed++; }).finally(() => {
  try { srv.kill('SIGKILL'); } catch (e) { /* already gone */ }
  setTimeout(() => { fs.rmSync(DIR, { recursive: true, force: true }); console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL EVENING CHECKS PASSED'); process.exit(failed ? 1 : 0); }, 300);
});
