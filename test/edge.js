'use strict';
// Edge-case tests against a real server in fast mode. Run: node test/edge.js
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');
const WebSocket = require('ws');

const PORT = 3198, PIN = '9876', DIR = path.join(__dirname, '.edgedata');
fs.rmSync(DIR, { recursive: true, force: true }); // start clean: the server would otherwise restore the guests saved by the last run
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, PORT, HOST_PIN: PIN, HOUSIE_FAST: '1', DATA_DIR: DIR }, stdio: ['ignore', 'ignore', 'inherit'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };

function client() {
  return new Promise((res) => {
    const c = { msgs: [], last: {}, ws: new WebSocket(`ws://localhost:${PORT}`) };
    c.ws.on('message', (d) => { const m = JSON.parse(d); c.msgs.push(m); c.last[m.t] = m; });
    c.ws.on('open', () => setTimeout(() => res(c), 100)); // let the server's hello arrive
    c.send = (o) => c.ws.send(JSON.stringify(o));
  });
}

(async () => {
  await sleep(800);
  const host = await client();
  host.send({ t: 'hostAuth', pin: PIN });
  await sleep(150);
  ok(host.last.hostOk, 'host can sign in with the right PIN');

  // PIN guessing is blocked
  const bad = await client();
  for (let i = 0; i < 8; i++) bad.send({ t: 'hostAuth', pin: '0000' });
  await sleep(300);
  ok(!bad.last.hostOk && bad.msgs.some((m) => m.t === 'hostBad'), 'wrong PIN is refused');
  ok(bad.msgs.some((m) => m.locked), 'repeated wrong PINs get locked out');

  // ping / pong and hello
  const a = await client();
  ok(a.last.hello && a.last.hello.phase === 'lobby', 'new connection receives hello with the game phase');
  a.send({ t: 'ping' }); await sleep(100);
  ok(a.last.pong, 'ping gets a pong');

  // the preview card that WhatsApp shows needs absolute web addresses; the server fills in its own
  const get = (p, headers = {}) => new Promise((res) => http.get({ port: PORT, path: p, headers }, (r) => { const bufs = []; r.on('data', (d) => bufs.push(d)); r.on('end', () => res({ status: r.statusCode, type: r.headers['content-type'], body: Buffer.concat(bufs) })); }).on('error', () => res({ status: 0, body: Buffer.alloc(0) })));
  const pg = (await get('/', { host: 'games.example.org', 'x-forwarded-proto': 'https' })).body.toString();
  ok(pg.includes('property="og:image" content="https://games.example.org/preview.jpg"') && !pg.includes('__ORIGIN__'), 'the shared-link preview carries the real https address');
  const odd = (await get('/', { host: 'evil"><script>x</script>' })).body.toString();
  ok(!odd.includes('<script>x') && !odd.includes('__ORIGIN__'), 'a strange Host header is never echoed into the page');
  const img = await get('/preview.jpg');
  ok(img.status === 200 && img.type === 'image/jpeg' && img.body.length > 20000 && img.body.length < 300000, 'the preview image is served as a JPEG of a sensible size');

  // join, same-name handling, reclaim
  a.send({ t: 'join', name: '  Anita  <b>' }); await sleep(150);
  ok(a.last.welcome && a.last.welcome.name === 'Anita b', 'name is trimmed and <> stripped');
  const b = await client();
  b.send({ t: 'join', name: 'anita b' }); await sleep(150);
  ok(b.last.nameTaken && !b.last.welcome, 'same name asks "is that you?" instead of creating a duplicate');
  b.send({ t: 'join', name: 'anita b', mode: 'reclaim' }); await sleep(150);
  ok(b.last.welcome && JSON.stringify(b.last.welcome.ticket) === JSON.stringify(a.last.welcome.ticket), 'reclaim restores the same ticket on a new device');
  const c2 = await client();
  c2.send({ t: 'join', name: 'anita b' }); await sleep(100);
  c2.send({ t: 'join', name: 'anita b', mode: 'new' }); await sleep(150);
  ok(c2.last.welcome && c2.last.welcome.name === 'anita b 2', 'a different person with the same name gets a numbered name');
  const empty = await client();
  empty.send({ t: 'join', name: '   ' }); await sleep(100);
  ok(empty.last.joinError, 'empty name is rejected');

  ok(c2.last.state.players === 2, 'the state tells a new guest how many guests are here (for the waiting screen)');

  // the host chooses which prizes this game has (before it starts)
  host.send({ t: 'setPrizes', ids: ['early5', 'full2', 'corners'] }); await sleep(150);
  ok(host.last.state.prizes.map((p) => p.id).join() === 'early5,corners', 'the second Full House is dropped when the first one is not in the game');
  host.send({ t: 'setPrizes', ids: [] }); await sleep(100);
  ok(host.last.state.prizes.length === 2, 'a game with no prizes at all is refused');
  host.send({ t: 'setPrizes', ids: ['early5', 'top', 'full1'] }); await sleep(150);
  ok(host.last.state.prizes.length === 3 && a.last.state.prizes.length === 3, 'players see the prizes the host picked');

  // claims before the game starts
  a.send({ t: 'claim', prize: 'early5' }); await sleep(100);
  ok(a.last.claimResult && !a.last.claimResult.ok, 'claim before start is rejected');

  // start, call 40 numbers by hand, then a late joiner must not get credit for them
  host.send({ t: 'setAuto', value: false });
  host.send({ t: 'start' });
  for (let i = 0; i < 40; i++) host.send({ t: 'callNow' });
  await sleep(400);
  ok(host.last.state.called.length === 40 && new Set(host.last.state.called).size === 40, '40 distinct numbers called');
  host.send({ t: 'pause' }); await sleep(150);
  ok(host.last.state.phase === 'paused', 'host can pause');
  host.send({ t: 'unpause' }); await sleep(150);
  ok(host.last.state.phase === 'running', 'host can resume after a pause');
  const late = await client();
  ok(late.last.hello.phase === 'running' && late.last.hello.called === 40, 'late joiner is told a game is already under way');
  late.send({ t: 'join', name: 'Latecomer' }); await sleep(150);
  ok(late.last.welcome.joinedAt === 40, 'late joiner records how many numbers were already called');
  for (const prize of ['early5', 'top', 'full1']) {
    late.send({ t: 'claim', prize }); await sleep(2600);
    ok(late.last.claimResult && !late.last.claimResult.ok, `late joiner cannot claim ${prize} with numbers called before joining`);
  }

  ok(/still need \d+ more number/.test(late.last.claimResult.msg), 'a too-early claim says how many numbers are still needed');

  // host can see the guest list and remove someone
  await sleep(1700);
  const lst = host.last.host && host.last.host.list;
  ok(lst && lst.length === 3 && lst.every((x) => typeof x.id === 'number'), 'host receives the guest list');
  const lateEntry = lst.find((x) => x.name === 'Latecomer');
  ok(lateEntry && lateEntry.late && lateEntry.online, 'guest list shows who is online and who joined late');
  host.send({ t: 'kick', id: lateEntry.id }); await sleep(250);
  ok(late.last.needJoin, 'a removed guest is sent back to the join screen');

  // claim spam cooldown
  a.send({ t: 'claim', prize: 'top' }); a.send({ t: 'claim', prize: 'top' }); await sleep(150);
  ok(a.msgs.filter((m) => m.t === 'claimResult').pop().msg.startsWith('Please wait'), 'rapid repeat claims are throttled');

  // winner events keep increasing across rounds (clients rely on this)
  host.send({ t: 'setAuto', value: false });
  for (let i = 0; i < 50; i++) host.send({ t: 'callNow' });
  await sleep(400);
  const seqBefore = host.last.state.event ? host.last.state.event.seq : 0;
  host.send({ t: 'newRound' }); await sleep(300);
  ok(host.last.state.called.length === 0 && host.last.state.phase === 'lobby', 'new round clears numbers');
  ok(a.last.welcome.round === 2 && a.last.welcome.joinedAt === 0, 'players get a fresh ticket and joinedAt resets');
  ok(host.last.state.prizes.length === 3, 'a new game keeps the prizes the host picked');
  host.send({ t: 'setPrizes', ids: ['early5'] }); await sleep(150);
  ok(host.last.state.prizes.length === 1, 'prizes can be changed between games');
  host.send({ t: 'setPrizes', ids: ['early5', 'top', 'full1'] }); await sleep(100);
  host.send({ t: 'start' }); await sleep(100);
  host.send({ t: 'finish' }); await sleep(200);
  ok(host.last.state.event && host.last.state.event.seq > seqBefore, 'event numbers keep counting up after a new round');
  ok(host.last.state.phase === 'finished', 'host can end the game');
  a.send({ t: 'claim', prize: 'early5' }); await sleep(100);
  ok(!a.last.claimResult.ok, 'claims after the game ends are rejected');
  host.send({ t: 'newRound' }); await sleep(300);
  ok(host.last.state.phase === 'lobby' && a.last.welcome.round === 3, 'the host can start the next game straight after one ends');
  await sleep(1700);
  ok(host.last.host.history.length === 1 && host.last.host.history[0].numbers > 0, 'the game before is remembered in the host\'s "Earlier games"');

  // the game stops after a prize so the host can announce it and hand over the gift, then carries on from the same place
  host.send({ t: 'setPrizes', ids: ['early5', 'top', 'full1'] }); await sleep(100);
  host.send({ t: 'setAuto', value: false }); host.send({ t: 'start' }); await sleep(300);
  ok(host.last.state.phase === 'running' && host.last.state.pauseOnWin === true, 'pausing after each prize is on by default');
  const mine = a.last.welcome.ticket.flat().filter(Boolean);
  for (let i = 0; i < 90 && host.last.state.called.filter((n) => mine.includes(n)).length < 5; i++) { host.send({ t: 'callNow' }); await sleep(25); }
  await sleep(700); // past the claim cooldown
  a.send({ t: 'claim', prize: 'early5' }); await sleep(500);
  ok(a.last.claimResult.ok, 'a valid claim wins the prize');
  ok(host.last.state.phase === 'paused', 'the game pauses by itself once a prize is won');
  const callsAtPause = host.last.state.called.length;
  await sleep(300);
  ok(host.last.state.called.length === callsAtPause, 'no numbers are called while the host hands over the gift');
  host.send({ t: 'unpause' }); await sleep(250);
  ok(host.last.state.phase === 'running' && host.last.state.called.length >= callsAtPause, 'the host resumes the same game, with every number kept');
  host.send({ t: 'setPauseOnWin', value: false }); await sleep(100);
  ok(host.last.state.pauseOnWin === false, 'the host can switch off pausing after each prize');

  // reset everything sends players back to the join screen
  host.send({ t: 'resetAll' }); await sleep(300);
  ok(a.last.needJoin, 'reset sends players back to join');
  const r = await client();
  r.send({ t: 'resume', token: 'does-not-exist' }); await sleep(100);
  ok(r.last.needJoin, 'unknown ticket token asks the player to join again');

  // garbage input must not crash the server
  const g = await client();
  g.ws.send('not json'); g.ws.send('{"t":123}'); g.send({ t: 'claim', prize: {} }); g.send({ t: 'join', name: 42 });
  await sleep(200);
  const alive = await client();
  alive.send({ t: 'ping' }); await sleep(100);
  ok(alive.last.pong, 'server survives garbage messages');

  console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL EDGE CHECKS PASSED');
  srv.kill();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });
