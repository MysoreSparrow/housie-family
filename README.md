# Housie – Shanti's 60th & Swarathmika's 1st Birthday

Guests scan a QR code, type their name, get one ticket and play on their own phone.
You run the game from a host page. No app install, no big screen needed.

## Games & Fun hub (Swarathmika's 1st birthday, 27 Dec)
- **`/games`** is the entrance for all birthday games: guests scan **one QR**, type their name **once**, then tap the icon of the game they want. Housie is the first icon; the name carries into it automatically.
- To add a game, add one entry to the `GAMES` list at the top of `public/games.js` (icon, name, Kannada name, address, `status: 'live'`). Entries with `status: 'soon'` show as greyed "Coming soon" tiles.
- `npm run qr -- https://your-address` now also writes `games-qr.png` and `games-poster.html` (the hub QR to share or print). The original Housie QR (`/`) keeps working.

## What it does
- **Players (`/`)**: enter name, get a ticket, see the current number and every number called so far (pinned at the top), tap to mark, claim prizes with one tap. Optional auto-mark (with a "ready to claim" hint) and optional spoken numbers.
- **Host (`/host`, PIN protected)**: start / pause, auto-call or call manually, set the game length (default 30 min), see winners and wrong claims, speak numbers aloud so the room hears them, new round, reset.
- **Prizes**: Early Five, Top Line, Middle Line, Bottom Line, Four Corners, Full House, Second Full House. The server checks every claim, so nobody can fake a win. After each prize, auto-calling pauses ~12 s.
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
```

## Deploy for the event
1. Put this folder on GitHub (private repo is fine).
2. On Render.com create a **Web Service** from the repo (Node, build `npm install`, start `npm start`, instance type **Starter**).
3. Add environment variables: `HOST_PIN` (your secret PIN) and `DATA_DIR` = `/var/data`.
4. Add a **Disk** (1 GB) with mount path `/var/data` so the game survives a restart. (`render.yaml` does steps 2–4 automatically if you create a Blueprint.)
5. `npm run qr -- https://your-address.onrender.com` creates `qr.png` and a printable `qr-poster.html`.
6. Read `HOST-GUIDE.md` before the event. After the event, delete the service so it stops billing.
