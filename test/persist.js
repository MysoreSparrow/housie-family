'use strict';
// Does the game survive a server crash/restart? Run: node test/persist.js
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');

const PORT = 3197, PIN = '5555', DIR = path.join(__dirname, '.persistdata');
fs.rmSync(DIR, { recursive: true, force: true });
const start = () => spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, HOST_PIN: PIN, HOUSIE_FAST: '1', DATA_DIR: DIR }, stdio: ['ignore', 'ignore', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const client = () => new Promise((res) => { const c = { last: {}, ws: new WebSocket(`ws://localhost:${PORT}`) }; c.ws.on('message', (d) => { const m = JSON.parse(d); c.last[m.t] = m; }); c.ws.on('open', () => setTimeout(() => res(c), 100)); c.send = (o) => c.ws.send(JSON.stringify(o)); });

(async () => {
  let s = start(); await sleep(800);
  const host = await client(); host.send({ t: 'hostAuth', pin: PIN });
  const p = await client(); p.send({ t: 'join', name: 'Ravi' }); await sleep(200);
  const { token, ticket } = p.last.welcome;
  host.send({ t: 'setAuto', value: false }); host.send({ t: 'start' });
  for (let i = 0; i < 12; i++) host.send({ t: 'callNow' });
  await sleep(2200); // let the autosave run
  const called = host.last.state.called.slice();
  s.kill('SIGKILL'); await sleep(500);
  s = start(); await sleep(900);
  const p2 = await client(); p2.send({ t: 'resume', token }); await sleep(200);
  const good = p2.last.welcome && JSON.stringify(p2.last.welcome.ticket) === JSON.stringify(ticket)
    && JSON.stringify(p2.last.state.called) === JSON.stringify(called) && p2.last.state.phase === 'paused';
  console.log(good ? 'PASS after a crash: same ticket, same 12 numbers, game paused ready for the host to resume' : 'FAIL state not restored');
  await new Promise((r) => { s.once('exit', r); s.kill(); }); // let the server stop writing before its data folder is deleted
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  process.exit(good ? 0 : 1);
})();
