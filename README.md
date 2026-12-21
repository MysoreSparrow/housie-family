# Housie – Shanti's 60th & Swarathmika's 1st Birthday

Guests scan a QR code, type their name, get one ticket and play on their own phone.
You run the game from a host page. No app install, no big screen needed.

## What it does
- **Players (`/`)**: enter name, get a ticket, see the current number and every number called so far (pinned at the top), tap to mark, claim prizes with one tap. Optional auto-mark and optional spoken numbers.
- **Host (`/host`, PIN protected)**: start / pause, auto-call or call manually, set the game length (default 30 min), see winners and wrong claims, speak numbers aloud so the room hears them, new round, reset.
- **Prizes**: Early Five, Top Line, Middle Line, Bottom Line, Four Corners, Full House, Second Full House. The server checks every claim, so nobody can fake a win. After each prize, auto-calling pauses ~12 s.
- **Pace**: at the default 30 min target numbers are called every ~26 s, and a game is about 65 numbers.

## Run it on your own computer (to try it)
```
npm install
set HOST_PIN=1234        (PowerShell: $env:HOST_PIN="1234")
npm start
```
Open http://localhost:3000 (players) and http://localhost:3000/host (host).

## Test
`npm test` simulates 300 phones playing a whole game.

## Deploy for the event
See the step-by-step guide that came with this project (Render.com + GitHub), summarised:
1. Put this folder on GitHub (private repo is fine).
2. On Render.com create a **Web Service** from the repo (Node, start command `npm start`, instance type **Starter**), add environment variable `HOST_PIN`.
3. Render gives you an address like `https://housie-family.onrender.com`.
4. `npm run qr -- https://housie-family.onrender.com` creates `qr.png` and a printable `qr-poster.html`.
5. After the event, delete the service on Render so it stops billing.

Game state is saved to disk, but Render's disk is wiped when you redeploy, so **do not redeploy during the event**.
