# Host quick guide (keep this open on the day)

## Before guests arrive
1. Open `<your address>/host` on your phone or laptop and enter the host PIN.
2. Tick **Speak numbers on this device**, then turn the volume up. Connect to a speaker if you can.
3. Keep the host screen on and the page open. (It asks the phone to stay awake.)
4. Put the QR poster where people can see it, and a printed **guest sheet** on each table (see below).
5. Choose 3 or 4 **family helpers** and show them the "Find a guest" box on the host page (see "Helping a guest").

## Running the game
- **Start game** when most people have joined. The first number comes after 4 seconds. Guests can still join after it starts.
- Numbers are called automatically (about every 26 s for a 30 minute game). Change the game length or the seconds between numbers on the host page. For older guests, slower is kinder: try 30 s.
- **Pause / Resume** any time, for as long as you like. Nothing limits a pause: no timer ever restarts the game, phones stay connected, and every number already called stays on every ticket. Tap **Resume** and the next number comes about 3 seconds later.
- **Call next number now** to speed up, or untick **Auto-call** to call every number yourself.
- When someone wins, the app checks the ticket itself, shows the winner a celebration screen, tells everyone else who won (a pop-up on every phone), and reads the winner's name aloud from the host phone. The winner is told to show their screen to you.
- The game then **pauses by itself after every prize** (the tick-box "Pause after every prize" on the host page, on by default) so you can announce the winner and hand over the gift in your own time. Tap **Resume** when you are ready. The winners are listed next to each prize on the host page, first claimer first, and the log shows the time of each claim. Untick the box if you would rather the game carried on by itself (it then waits 12 seconds after a win).
- If two people complete a prize on the same number, both win it (claims within 4 seconds of each other are shared).
- The game ends by itself when its last prize is won (normally the second Full House). **End game now** is there if you need it.

## Prizes in a game
A full game has 7 prizes: Early Five, Top Line, Middle Line, Bottom Line, Four Corners, Full House and Second Full House. They can be won in any order, except that the Second Full House only opens after the first one is won, and nobody can win both.
- Before you press Start, the **Prizes** panel has tick-boxes. Untick any prize you don't have. Unticking Full House also removes the Second Full House.
- The choice is locked once the game starts. It carries over to the next game, and you can change it again in between.

## Ending a game and starting the next one
- When a game ends, the big button turns into **Next game (new tickets)**. Tap it: everyone's phone shows "A new game!" with a fresh ticket and the numbers are cleared. Then tick prizes if you like and press **Start game**.
- To give up on a game halfway (wrong settings, a mix-up), use **Abandon this game, start a new one** at the bottom. It asks first.
- Nothing is lost: the winners of every earlier game stay listed under **Earlier games** on the host page, so you can still hand out prizes.
- **Reset everything** is different: it also removes all players and the Earlier games list.

## What the app does for people who are not comfortable with phones
- **Auto-mark is on by default.** Numbers turn green by themselves. Players only need to tap a prize button.
- **"Ready! Claim now"**: when a ticket completes a prize, that button glows, the phone vibrates and a message says which prize to claim.
- **A "How to play" card** (English + Kannada) is on the first screen, and a **? Help** button is always at the top of the game screen with answers to the most common problems.
- **Bigger text** switch on the main screen.
- A wrong claim is never a penalty. It says "Not yet! You still need 2 more numbers for Top Line."
- If the signal drops the app says so in plain words, reconnects by itself, and shows a **Refresh page** button if it takes long.
- A phone that locks or sleeps catches up automatically when it wakes.
- Closed the page or opened the link in another browser? They type the same name and tap **That's me** to get the same ticket back.

## Helping a guest (family helpers)
On the host page, in the **Players** box, type a name into **Find a guest**. You can see whether they are online (● = online, ○ = offline). If a phone is stuck, ask them to tap **? Help → Refresh page**. If their name is unsuitable, tap **Remove**. They simply join again with a new name.

## Rules the app enforces
- Players can only claim what their ticket really has.
- Someone who joins late only gets credit for numbers called after they joined (they are told this).
- A player can't win both Full Houses.

## Most common problems and what happens
| Problem | What happens / what to do |
|---|---|
| Can't scan the QR (glare, old camera) | The web address is printed under the QR. They can type it. Helpers can also send the link on WhatsApp. |
| Link will not open / "can't reach" | The page shows "We cannot reach the game yet. Check Wi-Fi or mobile data" with a **Try again** button. Suggest mobile data if venue Wi-Fi is overloaded. |
| Opened inside WhatsApp / Instagram | Works. If something looks odd, "Open in Chrome / Safari" from the ⋮ menu. |
| Phone screen went dark | Nothing to do. It catches up when unlocked. |
| Page closed or refreshed | Same ticket returns by itself. If they used a different browser: same name → **That's me**. |
| Two guests, same name | The second taps **No, I'm a different person** and becomes "Name 2". |
| Writing too small | Tap **Bigger text**. |
| No sound on a guest's phone | Voice on guests' phones is optional. The room hears the host's speaker. |
| Guest claims but app says "Not yet" | Correct. It says how many numbers are missing. Auto-mark and the glowing button prevent most of these. |
| Host phone died or page closed | Open `/host` again and enter the PIN. The game keeps running without you. |
| Server restarted | The game comes back **paused**. Open the host page and tap **Resume**. |
| Numbers feel too slow or too fast | Change **Seconds between numbers** on the host page and tap Apply. |
| Everything is broken | Reload the host page. Check the Render dashboard logs. Last resort: **Reset everything** (everyone joins again). |

## After the game
- Another game? See "Ending a game and starting the next one" above.
- Delete the service on Render when the event is over so it stops billing.

## Printing the guest materials
After deploying, run `npm run qr -- https://your-address` once. It creates:
- `qr-poster.html`: a big poster for the entrance.
- `guest-sheet.html`: an A4 sheet with the QR, 4 simple steps and a troubleshooting box in English and Kannada. Print one per table.
- `qr.png`: the plain QR to send by WhatsApp.
Open each file in Chrome, press Ctrl+P, tick "Background graphics", and print or save as PDF.
