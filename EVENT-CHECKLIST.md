# Event checklist: things only you can do

## A few weeks before
- [ ] **Deploy it** (Render account, add card, create the web service, set `HOST_PIN` and `DATA_DIR=/var/data`, attach the 1 GB disk; if you do not use the blueprint, also set `NODE_VERSION=22`). Do this at least a week early.
- [ ] **Choose a short, friendly address** (the service name becomes the address, e.g. `shanti-housie.onrender.com`). It is printed under the QR for people who cannot scan.
- [ ] **Have a Kannada speaker proofread** the Kannada text: the How-to-play card and Help answers (`public/app.js`, lists `STEPS` and `FAQ`), the games home and the Kunte Bille / Countdown lines (`public/index.html` and `public/games.js`), the guest sheet (`scripts/make-qr.js`) and the prize names. I wrote it carefully but a native reader should check it. Pay special attention to the three game names, ಹೌಸಿ, ಕುಂಟೆಬಿಲ್ಲೆ and ಕೌಂಟ್‌ಡೌನ್, and to the "You are chosen" line.
- [ ] **Decide how Kunte Bille is played in real life**: where the play area is, how many boxes, who is the helper who calls chosen names, and how many players per round.
- [ ] **Practise the three games once on the host page**: a Housie game, a Kunte Bille draw and one practice round of each Countdown kind. Everyone should know where the Magic button is.
- [ ] **Decide the prizes** in real life (what does the Early Five winner actually get?). Tell the host who hands them out.
- [ ] **Decide who is host** and who are the 3–4 **family helpers**.

## A week before: dress rehearsal (the most important item)
- [ ] Open the live address on 3–5 real phones (include an older phone, an iPhone and an Android) and one very non-technical relative. Watch them use it without helping. Note where they hesitate.
- [ ] Play a full game with auto-calling and the voice on.
- [ ] Test the speaker: can the whole room hear the host phone?
- [ ] Check the **venue's mobile signal** at the spot where people will sit. Ask the venue whether they have guest Wi-Fi and its password. Put the Wi-Fi name and password on the guest sheet or poster if so.
- [ ] After the rehearsal, tap **Reset everything** on the host page.

## 2–3 days before
- [ ] Run `npm run qr -- https://your-address` and print `qr-poster.html` (1 large) and `guest-sheet.html` (one per table, plus spares). Scan the printed QR with a phone to prove it works. Check the print preview of the guest sheet: if it spills onto a second page, choose "Fit to page" (or a smaller scale) so it stays one sheet.
- [ ] Print `RUN-OF-SHOW.html` (two pages: Chrome, Ctrl+P, tick "Background graphics", "Fit to page") for the host, and a second copy for the helper who sits next to the host. Decide the order of the evening on it; the blocks can be swapped, shortened or dropped.
- [ ] Put the host PIN somewhere safe (not on the poster, and not on the run of show).
- [ ] Charge devices. Bring a power bank for the host phone and a charging cable.
- [ ] Optional: send the link in the family WhatsApp group the day before so some people can try it at home.

## On the day
- [ ] Host: open `/host`, enter the PIN, tick **Speak numbers**, plug into the speaker, keep the screen on.
- [ ] Put the QR poster at the entrance and a guest sheet on every table.
- [ ] Do an announcement before starting: "Scan the QR and type your name once. You will see three games. Open Housie: numbers turn green by themselves, and when a line is complete, tap the glowing button. Open Kunte Bille to put your name in for the hopping game."
- [ ] For Countdown Stopper, run a **practice round** first so everyone has seen the STOP button once.
- [ ] Press **Start game** once most people have joined (about 10 to 15 minutes after the doors open).
- [ ] Do **not** redeploy or change settings on Render while the game is running.

## After the event
- [ ] Delete the Render service (and its disk) so billing stops.
- [ ] Optional: keep the GitHub repo private for next time.

## Things that could still go wrong that the app cannot fix
| Risk | What to do |
|---|---|
| The venue has no mobile signal or very weak signal | Check at the rehearsal. Ask the venue for Wi-Fi. Without any internet, phone-based play does not work. Have a fallback (printed tickets or a small paper game). |
| Venue Wi-Fi collapses with 300 phones | Tell guests to use their own mobile data. The app is very light (a few KB per number). |
| Some guests have no smartphone or no data | Pair them with a family member, or have a few spare phones for helpers. |
| Render has an outage | Rare. Keep the host's phone with the Render dashboard open. As a fallback, paper tambola. |
| A guest does not want to type in English | Names can be typed in Kannada. The keyboard language is their phone's choice. |
| Prank names | Use **Remove** on the **Guests** tab of the host page. |
| A guest's phone is very slow or old | Countdown Stopper times the tap on the phone itself, so a slow phone can be a few hundredths late. **Easy** (tenths of a second) is the default for exactly this reason. Keep **Normal** for a final round only, or use the colour and number rounds. |
| The host gets distracted | The game keeps running by itself. Put a helper next to the host. |
