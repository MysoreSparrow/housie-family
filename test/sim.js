'use strict';
// Load test: starts the server in fast mode, joins N simulated phones, plays a whole game.
// Run: node test/sim.js [players]
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');
const { validTicket, check, makeTicket } = require('../lib');

const N = Number(process.argv[2] || 300);
const PORT = 3199;
const PIN = '4321';
const URL = `ws://localhost:${PORT}`;
const assert = (c, m) => { if (!c) { console.error('FAIL: ' + m); process.exitCode = 1; throw new Error(m); } };

// ticket sanity
for (let i = 0; i < 20000; i++) assert(validTicket(makeTicket()), 'invalid ticket generated');
console.log('20,000 generated tickets are all valid');

const DIR = path.join(__dirname, '.simdata');
require('fs').rmSync(DIR, { recursive: true, force: true }); // start clean: the server would otherwise restore the last run's game and guests
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, PORT, HOST_PIN: PIN, HOUSIE_FAST: '1', DATA_DIR: DIR }, stdio: ['ignore', 'pipe', 'inherit'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await sleep(800);
  const players = [];
  let wrongClaimsRejected = 0, joinedCount = 0;
  const wins = {};
  let finalState = null;

  const open = (onMsg) => new Promise((res) => { const ws = new WebSocket(URL); ws.on('open', () => res(ws)); ws.on('message', (d) => onMsg(ws, JSON.parse(d))); });

  // host
  let hostWs, hostState = null;
  hostWs = await open((ws, m) => { if (m.t === 'state') { hostState = m; if (m.phase === 'paused') setTimeout(() => ws.send(JSON.stringify({ t: 'unpause' })), 30); } }); // the game pauses after every prize; this host taps Resume at once
  hostWs.send(JSON.stringify({ t: 'hostAuth', pin: 'wrong' }));
  hostWs.send(JSON.stringify({ t: 'hostAuth', pin: PIN }));

  // players
  for (let i = 0; i < N; i++) {
    const p = { name: 'Player' + i, called: new Set(), ticket: null, token: null };
    p.ws = await open((ws, m) => {
      if (m.t === 'welcome') { p.ticket = m.ticket; p.token = m.token; p.name = m.name; joinedCount++; assert(validTicket(m.ticket), 'server sent invalid ticket'); }
      if (m.t === 'state') {
        p.called = new Set(m.called);
        finalState = m;
        if (m.phase === 'running' || m.phase === 'paused') {
          for (const pr of m.prizes) {
            if (pr.open && !p.tried?.has(pr.id) && check(pr.id, p.ticket, p.called) && !(pr.id === 'full2' && !m.prizes.find((x) => x.id === 'full1').won)) {
              (p.tried ||= new Set()).add(pr.id);
              setTimeout(() => p.ws.send(JSON.stringify({ t: 'claim', prize: pr.id })), Math.random() * 60);
            }
          }
        }
      }
      if (m.t === 'nameTaken') p.ws.send(JSON.stringify({ t: 'join', name: 'Same Name', mode: 'new' }));
      if (m.t === 'claimResult' && m.ok) wins[m.prize] = (wins[m.prize] || 0) + 1;
    });
    p.ws.send(JSON.stringify({ t: 'join', name: i % 25 === 0 ? 'Same Name' : p.name }));
    players.push(p);
  }
  await sleep(500);
  assert(joinedCount === N, `joined ${joinedCount}/${N}`);
  const names = new Set(players.map((p) => p.name));
  assert(names.size === N, 'duplicate names were not made unique');
  console.log(`${N} players joined with unique names`);

  // invalid claim before start + wrong claim after start must be rejected
  const early = players[0];
  let rejected = null;
  early.ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'claimResult' && !m.ok) rejected = m.msg; });
  early.ws.send(JSON.stringify({ t: 'claim', prize: 'full1' }));
  await sleep(200);
  assert(rejected, 'claim before start should be rejected');
  wrongClaimsRejected++;

  // reconnect keeps the same ticket
  const p5 = players[5];
  const oldTicket = JSON.stringify(p5.ticket);
  p5.ws.close();
  let resumed = null;
  const ws2 = await open((ws, m) => { if (m.t === 'welcome') resumed = m; });
  ws2.send(JSON.stringify({ t: 'resume', token: p5.token }));
  await sleep(300);
  assert(resumed && JSON.stringify(resumed.ticket) === oldTicket && resumed.name === p5.name, 'resume must restore same ticket and name');
  console.log('reconnect restores the same ticket');

  hostWs.send(JSON.stringify({ t: 'setInterval', value: 0.06 }));
  hostWs.send(JSON.stringify({ t: 'start' }));
  const t0 = Date.now();
  while ((!finalState || finalState.phase !== 'finished') && Date.now() - t0 < 60000) await sleep(200);
  assert(finalState && finalState.phase === 'finished', 'game did not finish');
  console.log(`game finished after ${finalState.called.length} numbers in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  assert(new Set(finalState.called).size === finalState.called.length, 'a number was called twice');
  for (const pr of finalState.prizes) {
    assert(pr.winners.length >= 1, pr.name + ' has no winner');
    console.log(`  ${pr.name}: ${pr.winners.length} winner(s)`);
  }
  // no one ticket wins both full houses
  const f1 = finalState.prizes.find((p) => p.id === 'full1').winners, f2 = finalState.prizes.find((p) => p.id === 'full2').winners;
  assert(!f1.some((n) => f2.includes(n)), 'same player won both full houses');
  console.log('ALL CHECKS PASSED');
  srv.kill();
  process.exit(0);
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });
