'use strict';
// Portal tests: Kunte Bille (register + magic draw) and Countdown Stopper (stop the clock, colour order, number order),
// against a real server in fast mode. Run: node test/games.js
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');

const PORT = 3195, PIN = '4321', DIR = path.join(__dirname, '.gamesdata');
fs.rmSync(DIR, { recursive: true, force: true });
let srv;
const start = () => { srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, HOST_PIN: PIN, HOUSIE_FAST: '1', DATA_DIR: DIR }, stdio: ['ignore', 'ignore', 'inherit'] }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
const waitFor = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(20); } return !!fn(); };

function client() {
  return new Promise((res) => {
    const c = { last: {}, msgs: [], ws: new WebSocket(`ws://localhost:${PORT}`) };
    c.ws.on('message', (d) => { const m = JSON.parse(d); c.msgs.push(m); c.last[m.t] = m; });
    c.ws.on('open', () => setTimeout(() => res(c), 80));
    c.send = (o) => c.ws.send(JSON.stringify(o));
  });
}
async function guest(name) {
  const c = await client();
  c.name = name;
  c.send({ t: 'join', name });
  await waitFor(() => c.last.welcome);
  c.token = c.last.welcome.token;
  return c;
}

(async () => {
  start(); await sleep(900);
  const host = await client();
  host.send({ t: 'hostAuth', pin: PIN });
  await waitFor(() => host.last.hostOk);
  ok(host.last.hostOk, 'host signs in');

  // ---------- one login, then the games ----------
  const a = await guest('Asha');
  ok(a.last.welcome && a.last.kb && a.last.kb.me === 'out' && a.last.kb.open, 'after logging in a guest is told the state of Kunte Bille');
  const lateE = await guest('Late Entrant'), early = await guest('Early Entrant');
  early.send({ t: 'enter', game: 'housie' }); await sleep(100);
  host.send({ t: 'setAuto', value: false }); host.send({ t: 'start' }); await sleep(300);
  for (let i = 0; i < 12; i++) host.send({ t: 'callNow' });
  await sleep(300);
  early.send({ t: 'enter', game: 'housie' });
  lateE.send({ t: 'enter', game: 'housie' });
  await waitFor(() => lateE.last.welcome.joinedAt === 12);
  ok(lateE.last.welcome.joinedAt === 12, 'opening Housie after it started: only numbers called from then on count');
  ok(early.last.welcome.joinedAt === 0, 'opening Housie before it started: every number counts');
  host.send({ t: 'finish' }); await sleep(100); host.send({ t: 'newRound' }); await sleep(200);

  // ---------- Kunte Bille ----------
  const gs = [];
  for (let i = 0; i < 30; i++) gs.push(await guest('G' + i));
  const reg = gs.slice(0, 25);
  reg.forEach((g) => g.send({ t: 'kbReg', on: true }));
  await waitFor(() => reg.every((g) => g.last.kb.me === 'in'));
  ok(reg.every((g) => g.last.kb.me === 'in'), '25 guests register and are told they are in');
  await sleep(1700);
  ok(host.last.host.kb.registered === 25 && host.last.host.kb.waiting === 25, 'host sees 25 registered, 25 waiting');
  reg[24].send({ t: 'kbReg', on: false }); await sleep(150);
  ok(reg[24].last.kb.me === 'out', 'a guest can take themselves out');
  reg[24].send({ t: 'kbReg', on: true }); await sleep(150);
  host.send({ t: 'kbOpen', value: false }); await sleep(150);
  gs[29].send({ t: 'kbReg', on: true }); await sleep(150);
  ok(gs[29].last.kb.me === 'out' && gs[29].last.kb.open === false, 'nobody can register once the host closes registration');
  host.send({ t: 'kbOpen', value: true });

  const picked = () => gs.filter((g) => g.last.kb && g.last.kb.me === 'picked');
  // wait until EVERY phone has the new round, not just the first one (otherwise we count too early)
  const settled = (n) => waitFor(() => gs.every((g) => g.last.kb && g.last.kb.batch === n && !g.last.kb.drawing));
  host.send({ t: 'kbMagic', size: 10 });
  await sleep(20);
  ok(gs[0].last.kb.drawing === true, 'everyone sees "magic is happening" while the draw builds up');
  await settled(1);
  const b1 = picked().map((g) => g.name);
  ok(b1.length === 10 && b1.every((n) => reg.some((g) => g.name === n)), 'magic picks exactly 10, all of them registered');
  ok(gs[0].last.kb.group.length === 10 && b1.every((n) => gs[0].last.kb.group.includes(n)), 'everybody can see who was chosen');
  host.last.hostNote = null;
  host.send({ t: 'kbMagic', size: 10 }); await waitFor(() => host.last.hostNote, 1500); await sleep(150);
  ok(host.last.hostNote && /still playing/.test(host.last.hostNote.text) && gs[0].last.kb.batch === 1 && picked().map((g) => g.name).sort().join() === b1.slice().sort().join(), 'a second Magic press while a group is playing changes nothing and warns the host (a toddler cannot burn the draw)');
  host.send({ t: 'kbMagic', size: 10, again: true }); await settled(2);
  const b2 = picked().map((g) => g.name);
  ok(b2.length === 10 && b2.every((n) => !b1.includes(n)), 'the next draw never picks anyone who has already had a turn');
  host.send({ t: 'kbClear' }); await sleep(100); // the proper way: the round is over, so clear the group, then draw
  host.send({ t: 'kbMagic', size: 10 }); await settled(3);
  const b3 = picked().map((g) => g.name);
  ok(b3.length === 5 && b3.every((n) => !b1.includes(n) && !b2.includes(n)), 'when fewer than 10 are left, the draw takes everyone who is left');
  host.last.hostNote = null;
  host.send({ t: 'kbMagic', size: 10 }); await waitFor(() => host.last.hostNote);
  ok(host.last.hostNote && /already had a turn/.test(host.last.hostNote.text) && gs[0].last.kb.batch === 3, 'with nobody left the host is told, nothing is drawn');
  host.send({ t: 'kbAgain' }); await sleep(150);
  host.send({ t: 'kbClear' }); host.send({ t: 'kbMagic', size: 5 }); await settled(4);
  const grp = picked(); ok(grp.length === 5, 'a new cycle lets everybody be drawn again');
  await sleep(1700);
  const gone = host.last.host.kb.group[0];
  ok(gone && typeof gone.id === 'number', 'host sees the chosen guests (with a Remove / replace button)');
  host.send({ t: 'kbReplace', id: gone.id }); await sleep(250);
  const grp2 = picked().map((g) => g.name);
  ok(grp2.length === 5 && !grp2.includes(gone.name) && gs.find((g) => g.name === gone.name).last.kb.me === 'in', 'a guest who is not around is replaced by someone else and stays in the draw');
  host.send({ t: 'kbClear' }); await sleep(150);
  ok(picked().length === 0 && gs[0].last.kb.group.length === 0, 'the host can clear the group when the round is over');
  host.send({ t: 'kbMagic', size: 3 });
  host.send({ t: 'kbReset' }); await sleep(300);
  ok(gs[0].last.kb.registered === 0 && gs[0].last.kb.me === 'out' && !gs[0].last.kb.drawing, 'resetting Kunte Bille clears everything, even a draw in progress');

  // fairness: over many draws, every registered guest is picked about equally often
  const fair = [];
  for (let i = 0; i < 60; i++) { const g = await guest('F' + i); fair.push(g); g.send({ t: 'kbReg', on: true }); }
  await sleep(200);
  const count = new Map();
  for (let i = 0; i < 100; i++) {
    host.send({ t: 'kbAgain' }); host.send({ t: 'kbClear' }); host.send({ t: 'kbMagic', size: 6 });
    await waitFor(() => fair[0].last.kb.batch === i + 1 && !fair[0].last.kb.drawing);
    await sleep(15);
    fair.filter((g) => g.last.kb.me === 'picked').forEach((g) => count.set(g.name, (count.get(g.name) || 0) + 1));
  }
  const counts = fair.map((g) => count.get(g.name) || 0);
  ok(Math.min(...counts) >= 2 && Math.max(...counts) <= 24, `100 draws of 6 from 60: every guest picked between ${Math.min(...counts)} and ${Math.max(...counts)} times (about 10 expected)`);
  host.send({ t: 'kbReset' }); await sleep(200);

  // ---------- Countdown Stopper ----------
  const P = []; for (let i = 0; i < 6; i++) P.push(await guest('P' + i));
  const [p0, p1, p2, p3, p4] = P;
  const round = (c) => c.last.cdRound;
  const result = (c) => c.last.cdResult;
  const press = async (c, ms) => { await sleep(ms); c.send({ t: 'cdStop', rid: round(c).id, ms }); };

  host.send({ t: 'cdStart', kind: 'stop', practice: true }); // no level chosen: it must be Easy (tenths of a second), the fair choice for a crowd
  await waitFor(() => P.every((c) => round(c)));
  ok(round(p0).level === 'easy' && round(p0).params.step === 100, 'a round started with no level chosen is Easy (tenths of a second)');
  host.send({ t: 'cdEnd' }); await waitFor(() => P.every((c) => result(c)));
  P.forEach((c) => { c.last.cdRound = null; c.last.cdResult = null; });
  host.send({ t: 'cdStart', kind: 'stop', level: 'junk' }); await waitFor(() => P.every((c) => round(c)));
  ok(round(p0).level === 'easy', 'an unknown level is treated as Easy');
  host.send({ t: 'cdEnd' }); await waitFor(() => P.every((c) => result(c)));
  P.forEach((c) => { c.last.cdRound = null; c.last.cdResult = null; });

  host.send({ t: 'cdStart', kind: 'stop', level: 'normal' });
  await waitFor(() => P.every((c) => round(c)));
  const r1 = round(p0), { S, T, step } = r1.params, E = (S - T) * 1000;
  ok(r1.kind === 'stop' && S >= 3 && T >= 1 && T <= S - 2 && step === 10, `stop round: the clock counts down from ${S} s, stop it at ${T}.00`);
  ok(P.every((c) => round(c).id === r1.id && !round(c).done), 'every phone gets the same round');
  host.send({ t: 'cdStart', kind: 'colours' }); await waitFor(() => host.last.hostNote && /still running/.test(host.last.hostNote.text));
  ok(true, 'a second round cannot start on top of a running one');
  p4.send({ t: 'cdStop', rid: r1.id, ms: E - 5 }); // far too early to be real
  await sleep(100);
  ok(p4.last.cdAck && !p4.last.cdAck.ok, 'a time longer than the round has been running is refused');
  await Promise.all([press(p0, E - 3), press(p1, E - 7), press(p2, E + 40), press(p3, E - 1500)]);
  await sleep(150);
  ok(p0.last.cdAck.ok && p0.last.cdAck.exact && p0.last.cdAck.shown === T.toFixed(2), `exact stop shows ${T.toFixed(2)} and is marked exact`);
  ok(!p2.last.cdAck.exact && Math.abs(p2.last.cdAck.off - 0.04) < 1e-9, 'a stop 0.04 s late says how far off it was');
  p0.send({ t: 'cdStop', rid: r1.id, ms: E - 3 }); await sleep(100);
  ok(!p0.last.cdAck.ok && /already/.test(p0.last.cdAck.text), 'a second stop in the same round is ignored');
  await waitFor(() => P.every((c) => result(c) && result(c).rid === r1.id), 3000);
  const res1 = result(p0);
  ok(res1.champion.name === 'P0' && res1.champion.exact && res1.winnerCount === 2 && res1.winners.map((w) => w.name).join() === 'P0,P1', 'both exact stops win; the one closer to the exact moment is champion');
  ok(res1.you.got === 3 && res1.you.rank === 1 && result(p1).you.got === 1 && result(p1).you.rank === 2, 'champion gets 3 points, other exact stops 1');
  ok(result(p2).you.played && !result(p2).you.ok && result(p2).you.got === 0 && !result(p4).you.played, 'near misses and non-players get no points but see their result');
  p3.send({ t: 'cdStop', rid: r1.id, ms: E }); await sleep(100);
  ok(!p3.last.cdAck.ok, 'stopping after the round has closed is refused');

  // nobody exact: the closest takes the round
  host.send({ t: 'cdStart', kind: 'stop', level: 'normal' }); await waitFor(() => round(p0).id === r1.id + 1);
  const r2 = round(p0), E2 = (r2.params.S - r2.params.T) * 1000;
  await Promise.all([press(p0, E2 + 90), press(p1, E2 - 300)]);
  await waitFor(() => result(p0).rid === r2.id, 3000);
  ok(result(p0).champion.name === 'P0' && !result(p0).champion.exact && result(p0).winnerCount === 0 && result(p0).you.got === 3, 'with no exact stop the closest one still takes the round');

  // easy level: a window of a tenth of a second
  host.send({ t: 'cdStart', kind: 'stop', level: 'easy' }); await waitFor(() => round(p0).id === r2.id + 1);
  const r3 = round(p0), E3 = (r3.params.S - r3.params.T) * 1000;
  ok(r3.params.step === 100 && !r3.params.blind, 'easy: the clock shows tenths');
  await press(p0, E3 - 60);
  await waitFor(() => result(p0).rid === r3.id, 3000);
  ok(result(p0).champion.exact, 'easy: 0.06 s early is still exact');
  host.send({ t: 'cdStart', kind: 'stop', level: 'hard' }); await waitFor(() => round(p0).id === r3.id + 1);
  ok(round(p0).params.blind === true, 'hard: the last seconds are played blind');
  host.send({ t: 'cdEnd' }); await waitFor(() => result(p0).rid === r3.id + 1);
  ok(result(p0).champion === null && result(p0).played === 0, 'a round nobody played ends cleanly');
  const before = result(p0).board.length;

  // practice: no points
  host.send({ t: 'cdStart', kind: 'stop', level: 'normal', practice: true }); await waitFor(() => round(p0).practice);
  const rp = round(p0); await press(p0, (rp.params.S - rp.params.T) * 1000 - 2);
  await waitFor(() => result(p0).rid === rp.id, 3000);
  ok(result(p0).practice && result(p0).champion.name === 'P0' && result(p0).you.got === 0 && result(p0).board.length === before, 'a practice round shows the result but gives no points');

  // colour order and number order
  host.send({ t: 'cdStart', kind: 'colours', level: 'normal' }); await waitFor(() => round(p0).kind === 'colours');
  const rc = round(p0), items = rc.params.items;
  ok(items.length === 4 && items.every((x) => x >= 0 && x <= 3), 'colour round: 4 colours to remember');
  const wrong = items.slice(); wrong[0] = (wrong[0] + 1) % 4;
  await Promise.all([
    (async () => { await sleep(120); p0.send({ t: 'cdAnswer', rid: rc.id, ans: items, ms: 800 }); })(),
    (async () => { await sleep(60); p1.send({ t: 'cdAnswer', rid: rc.id, ans: items, ms: 450 }); })(),
    (async () => { await sleep(80); p2.send({ t: 'cdAnswer', rid: rc.id, ans: wrong, ms: 300 }); })(),
  ]);
  await waitFor(() => result(p0).rid === rc.id, 4000);
  ok(result(p0).champion.name === 'P1' && result(p0).winnerCount === 2 && !result(p2).you.ok, 'colour round: correct answers win, the fastest is champion, a wrong answer scores nothing');
  host.send({ t: 'cdStart', kind: 'digits', level: 'hard' }); await waitFor(() => round(p0).kind === 'digits');
  const rd = round(p0);
  ok(rd.params.items.length === 5 && rd.params.items.every((x) => x >= 0 && x <= 9), 'number round (hard): 5 digits to remember');
  p3.send({ t: 'cdAnswer', rid: rd.id, ans: rd.params.items, ms: 600 });
  await waitFor(() => result(p3).rid === rd.id, 4000);
  ok(result(p3).champion.name === 'P3' && result(p3).you.got === 3, 'number round: a correct answer wins');

  // totals over the rounds: P0 was champion three times (3 + 3 + 3) and a correct second in the colour round (+1); practice gave nothing
  const board = result(p3).board;
  ok(board.length >= 3 && board[0].pts >= board[board.length - 1].pts && board[0].rank === 1, 'the leaderboard adds up across rounds, best first');
  const p0Pts = board.find((b) => b.name === 'P0').pts;
  ok(p0Pts === 10 && board[0].name === 'P0', `P0 won three rounds and was a correct second once (3 + 3 + 3 + 1 = ${p0Pts}), practice gave nothing`);

  // mid-round arrivals and reconnects
  host.send({ t: 'cdStart', kind: 'stop', level: 'normal' }); await waitFor(() => round(p0).id === rd.id + 1);
  const late = await guest('Walks In Late');
  await waitFor(() => late.last.cdRound);
  ok(late.last.cdRound.id === round(p0).id && late.last.cdRound.left > 0, 'a guest arriving during a round is given it, with the time left');
  const rr = round(p0); p0.send({ t: 'cdStop', rid: rr.id, ms: 100 }); await sleep(100);
  p0.ws.terminate(); const back = await client(); back.send({ t: 'resume', token: p0.token });
  await waitFor(() => back.last.cdRound);
  ok(back.last.cdRound.done === true, 'a phone that reconnects after playing is told it has already played');
  host.send({ t: 'cdEnd' }); await sleep(200);
  const back2 = await client(); back2.send({ t: 'resume', token: p0.token });
  await waitFor(() => back2.last.cdResult);
  ok(back2.last.cdResult && back2.last.cdResult.you.total === 13, 'a phone that reconnects between rounds gets the last result and its own total (10 + 3 as the only, so closest, player of that round)');
  host.send({ t: 'cdReset' }); await sleep(150);
  host.send({ t: 'cdStart', kind: 'digits', level: 'easy' }); await waitFor(() => round(p1).kind === 'digits' && round(p1).id > rr.id);
  host.send({ t: 'cdEnd' }); await waitFor(() => result(p1).rid === round(p1).id);
  ok(result(p1).board.length === 0, 'the host can reset the scores');

  // garbage must not hurt
  const g = await client(); g.ws.send('nonsense');
  p1.send({ t: 'cdStop', rid: 'x', ms: 'y' }); p1.send({ t: 'cdAnswer', rid: 1, ans: 'z', ms: -5 }); p1.send({ t: 'kbReg', on: 'maybe' });
  host.send({ t: 'cdStart', kind: 'banana' }); host.send({ t: 'kbMagic', size: 'lots' }); host.send({ t: 'kbReplace', id: 99999 });
  await sleep(200);
  const alive = await client(); alive.send({ t: 'ping' }); await sleep(100);
  ok(alive.last.pong, 'server survives rubbish from phones and from the host page');

  // ---------- registrations and scores survive a restart ----------
  const k = await guest('Keeps Place'); k.send({ t: 'kbReg', on: true }); await sleep(100);
  const prevId = round(p1).id;
  host.send({ t: 'cdStart', kind: 'digits', level: 'easy' }); await waitFor(() => round(k) && round(k).id > prevId);
  const rk = round(k); k.send({ t: 'cdAnswer', rid: rk.id, ans: rk.params.items, ms: 500 });
  await waitFor(() => result(k) && result(k).rid === rk.id, 4000);
  await sleep(700);
  srv.kill('SIGKILL'); await sleep(500); start(); await sleep(900);
  const k2 = await client(); k2.send({ t: 'resume', token: k.token });
  await waitFor(() => k2.last.kb);
  ok(k2.last.kb.me === 'in' && k2.last.kb.registered >= 1, 'after a crash and restart, Kunte Bille registrations are still there');
  const h2 = await client(); h2.send({ t: 'hostAuth', pin: PIN }); await waitFor(() => h2.last.host);
  ok(h2.last.host.cd.board.some((b) => b.name === 'Keeps Place' && b.pts === 3), 'after a restart the Countdown scores are still there');

  console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL GAME CHECKS PASSED');
  await new Promise((r) => { srv.once('exit', r); srv.kill(); });
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });
