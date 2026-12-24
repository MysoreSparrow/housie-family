# Game Time – Shanti's 60th & Swarathmika's 1st Birthday

Guests scan a QR code, type their name **once**, and land on a games home with three games: **Housie**, **Kunte Bille** and **Countdown Stopper**. They play on their own phone. You run everything from one host page. No app install, no big screen needed.

## What it does
- **Players (`/`)**: one login, then a games home. **Housie**: get a ticket, see the current number and every number called so far (pinned at the top), tap to mark, claim prizes with one tap. Optional auto-mark (with a "ready to claim" hint) and optional spoken numbers. **Kunte Bille**: register; when the host (the baby!) presses the Magic button a random group is chosen and told on their phones. **Countdown Stopper**: quick rounds of stop-the-clock, colour order and number order, with a leaderboard.
- **Host (`/host`, PIN protected)**: four tabs. *Housie*: start / pause (as long as you like), auto-call or call manually, game length (default 30 min), winners and wrong claims, speak numbers aloud, new game, reset. *Kunte Bille*: group size, the Magic button, replace a no-show, new cycle. *Countdown*: start any round, level (Easy unless you choose otherwise), practice mode, leaderboard. *Guests*: everyone who has come in.
- **Prizes**: Early Five, Top Line, Middle Line, Bottom Line, Four Corners, Full House, Second Full House. The server checks every claim, so nobody can fake a win. After each prize the game pauses until the host resumes it (switchable).
- **Countdown Stopper rules**: the server draws the random numbers and colours, and checks every answer. For stop-the-clock the phone measures the time of its own tap (so network lag does not matter) and the server verifies it is plausible. The champion of a round gets 3 points, everyone else who was exact or correct 1.
- **Pace**: at the default 30 min target numbers are called every ~26 s, and a game is about 65 numbers.

## Built for real-life trouble
- Phones that sleep or lose signal reconnect by themselves and re-sync (same ticket, all numbers).
- Late joiners are welcome and are told that only numbers called after they join count for them.
- Same name twice: the app asks "Is that you?" (restore ticket) or makes them "Name 2".
- Game state is saved to disk. After a crash or restart the game returns paused, ready to resume.
- Host PIN guessing is rate-limited. Names are sanitised. Garbage messages cannot crash the server.

## Run it on your own computer (to try it)
```
npm install
$env:HOST_PIN="123456"   # PowerShell
npm start
```
Open http://localhost:3000 (players) and http://localhost:3000/host (host).
If you don't set HOST_PIN, a random PIN is printed in the console.

## Tests
```
npm test            # 300 simulated phones play a whole game
npm run test:edge   # edge cases: late joiners, same names, PIN lockout, new rounds, bad input
npm run test:persist # crash and restart recovery
npm run test:games  # the portal, Kunte Bille (register and magic draw) and every Countdown round kind
npm run test:portal # 300 phones in all three games at once
npm run test:chaos  # 300 phones constantly dropping and reconnecting, a server crash mid-game, a flaky host
npm run test:evening # a whole evening in real time (about 5 minutes): 300 phones, all three games together, slow and dropped phones, a server crash with a group drawn and a round running, 40 late guests
REAL_MIN=15 node test/chaos.js 300   # a real-time 15 minute Housie game at real pace, human-speed claims, phones dropping now and then
```

## Deploy for the event
1. Put this folder on GitHub (private repo is fine).
2. On Render.com create a **Web Service** from the repo (Node, build `npm install`, start `npm start`, instance type **Starter**).
3. Add environment variables: `HOST_PIN` (your secret PIN), `DATA_DIR` = `/var/data` and `NODE_VERSION` = `22` (the tests pass on Node 22).
4. Add a **Disk** (1 GB) with mount path `/var/data` so the game survives a restart. (`render.yaml` does steps 2–4 automatically if you create a Blueprint.)
5. `npm run qr -- https://your-address.onrender.com` creates `qr.png` and a printable `qr-poster.html`.
6. Read `HOST-GUIDE.md` before the event, and print `RUN-OF-SHOW.html` (a two-page sheet for the host: order of the evening, what to press, what to say, what to do when something goes wrong). After the event, delete the service so it stops billing.
