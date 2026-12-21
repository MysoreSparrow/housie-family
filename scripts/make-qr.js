'use strict';
// Usage: node scripts/make-qr.js https://your-housie-address.onrender.com
// Writes qr.png and qr-poster.html (a printable A4 poster) into the project folder.
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');

const url = process.argv[2];
if (!url || !/^https?:\/\//.test(url)) {
  console.error('Please give the full web address, e.g.\n  node scripts/make-qr.js https://housie-family.onrender.com');
  process.exit(1);
}
const out = path.join(__dirname, '..');

(async () => {
  const opts = { errorCorrectionLevel: 'H', margin: 2, width: 1000, color: { dark: '#1c3a34', light: '#ffffff' } };
  await QRCode.toFile(path.join(out, 'qr.png'), url, opts);
  const dataUrl = await QRCode.toDataURL(url, opts);
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Housie QR poster</title>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Noto+Sans+Kannada:wght@500;700&family=Nunito:wght@700;800&display=swap" rel="stylesheet">
<style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; background: #f6f2e9; font-family: 'Nunito', sans-serif; color: #22403a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 210mm; height: 297mm; margin: 0 auto; padding: 16mm; background: #f6f2e9; border-top: 3mm solid #2f7f73; border-bottom: 3mm solid #2f7f73; text-align: center; display: flex; flex-direction: column; justify-content: space-between; align-items: center; }
.kn { font-family: 'Noto Sans Kannada', sans-serif; color: #2f7f73; font-size: 22pt; margin: 0; }
h1 { font-family: 'Cormorant Garamond', serif; font-size: 96pt; line-height: 1; margin: 0; color: #236358; letter-spacing: 4px; }
.occ { font-family: 'Cormorant Garamond', serif; font-size: 28pt; font-weight: 700; margin: 4mm 0 0; line-height: 1.25; }
.occ span { color: #a8445a; }
.qr { background: #fff; padding: 8mm; border-radius: 8mm; border: 1.5mm solid #cfe3da; }
.qr img { width: 112mm; height: 112mm; display: block; }
.how { font-size: 20pt; font-weight: 800; line-height: 1.55; }
.how b { color: #2f7f73; }
.url { font-size: 13pt; color: #6f857e; word-break: break-all; }
</style></head><body><div class="page">
<div><p class="kn">ಶ್ರೀ ಗಣೇಶಾಯ ನಮಃ</p><h1>Housie</h1>
<p class="occ"><span>Shanti's</span> 60th Year<br>&amp; <span>Swarathmika's</span> 1st Birthday</p></div>
<div class="qr"><img src="${dataUrl}" alt="QR code"></div>
<div><p class="how"><b>1.</b> Scan with your phone camera<br><b>2.</b> Type your name<br><b>3.</b> Play and shout HOUSIE!</p>
<p class="url">${url}</p></div>
</div></body></html>`;
  fs.writeFileSync(path.join(out, 'qr-poster.html'), html);

  // A4 guest instruction sheet: print and place on tables, or hand to elders. English + Kannada.
  const steps = [
    ['Open your phone camera and point it at the square code. Tap the link that appears.', 'ಫೋನ್ ಕ್ಯಾಮೆರಾ ತೆರೆದು ಈ ಚೌಕದ ಕೋಡ್ ಕಡೆಗೆ ಹಿಡಿಯಿರಿ. ಕಾಣುವ ಲಿಂಕ್ ಒತ್ತಿ.'],
    ['Type your name and tap “Get my ticket”.', 'ನಿಮ್ಮ ಹೆಸರು ಬರೆದು “Get my ticket” ಒತ್ತಿ.'],
    ['Numbers are called one by one. The big number at the top is the newest. Your ticket turns the numbers green by itself.', 'ಸಂಖ್ಯೆಗಳನ್ನು ಒಂದೊಂದಾಗಿ ಕರೆಯುತ್ತಾರೆ. ಮೇಲಿನ ದೊಡ್ಡ ಸಂಖ್ಯೆ ಹೊಸದು. ನಿಮ್ಮ ಟಿಕೆಟ್ ಸಂಖ್ಯೆಗಳನ್ನು ತಾನಾಗಿಯೇ ಹಸಿರು ಮಾಡುತ್ತದೆ.'],
    ['When a line or the whole ticket is green, tap that prize button. The app checks it for you.', 'ಒಂದು ಸಾಲು ಅಥವಾ ಇಡೀ ಟಿಕೆಟ್ ಹಸಿರಾದಾಗ, ಆ ಬಹುಮಾನದ ಬಟನ್ ಒತ್ತಿ. ಆಪ್ ತಾನೇ ಪರಿಶೀಲಿಸುತ್ತದೆ.'],
  ];
  const faq = [
    ['No new numbers / screen stuck', 'Wait a few seconds; it reconnects by itself. Still stuck? Tap “? Help”, then “Refresh page”.', 'ಕೆಲವು ಸೆಕೆಂಡು ಕಾಯಿರಿ. ಇನ್ನೂ ಸಿಲುಕಿದ್ದರೆ “? Help” ಒತ್ತಿ, ನಂತರ “Refresh page”.'],
    ['I closed the page', 'Scan again, type the same name, tap “That’s me”. You get the same ticket.', 'ಮತ್ತೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ, ಅದೇ ಹೆಸರು ಬರೆದು “That’s me” ಒತ್ತಿ. ಅದೇ ಟಿಕೆಟ್ ಸಿಗುತ್ತದೆ.'],
    ['Phone screen went dark', 'That is fine. Unlock the phone and the game comes back.', 'ತೊಂದರೆ ಇಲ್ಲ. ಫೋನ್ ಅನ್‌ಲಾಕ್ ಮಾಡಿ, ಆಟ ಮರಳುತ್ತದೆ.'],
    ['Writing too small', 'Tap “Bigger text”.', '“Bigger text” ಒತ್ತಿ.'],
    ['The link will not open', 'Check Wi-Fi or mobile data is on. Open it in Chrome or Safari. Or ask a helper.', 'ವೈ-ಫೈ ಅಥವಾ ಮೊಬೈಲ್ ಡೇಟಾ ಆನ್ ಇದೆಯೇ ನೋಡಿ. Chrome ಅಥವಾ Safari ನಲ್ಲಿ ತೆರೆಯಿರಿ. ಅಥವಾ ಸಹಾಯಕರನ್ನು ಕೇಳಿ.'],
    ['Anything else', 'Ask a family helper. We are happy to help!', 'ಮನೆಯ ಸಹಾಯಕರನ್ನು ಕೇಳಿ. ಸಂತೋಷದಿಂದ ಸಹಾಯ ಮಾಡುತ್ತೇವೆ!'],
  ];
  const stepHtml = steps.map((s, i) => `<li><span class="n">${i + 1}</span><div><div class="en">${s[0]}</div><div class="kn">${s[1]}</div></div></li>`).join('');
  const faqHtml = faq.map((f) => `<div class="q"><b>${f[0]}</b><div>${f[1]}</div><div class="kn">${f[2]}</div></div>`).join('');
  const sheet = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Housie guest sheet</title>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Noto+Sans+Kannada:wght@400;700&family=Nunito:wght@600;800&display=swap" rel="stylesheet">
<style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; background: #f6f2e9; font-family: 'Nunito', sans-serif; color: #22403a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 210mm; min-height: 297mm; margin: 0 auto; padding: 12mm 14mm; background: #f6f2e9; border-top: 3mm solid #2f7f73; }
.kn { font-family: 'Noto Sans Kannada', sans-serif; color: #5b7a72; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 8mm; }
h1 { font-family: 'Cormorant Garamond', serif; font-size: 50pt; margin: 0; color: #236358; line-height: 1; }
.occ { font-family: 'Cormorant Garamond', serif; font-size: 17pt; font-weight: 700; margin: 2mm 0 0; }
.occ span { color: #a8445a; }
.qr { background: #fff; border: 1.2mm solid #cfe3da; border-radius: 5mm; padding: 3mm; flex: 0 0 auto; }
.qr img { width: 52mm; height: 52mm; display: block; }
h2 { font-family: 'Cormorant Garamond', serif; color: #236358; font-size: 22pt; margin: 6mm 0 2mm; }
ol { list-style: none; margin: 0; padding: 0; }
li { display: flex; gap: 4mm; align-items: flex-start; padding: 2.4mm 0; }
.n { flex: 0 0 9mm; height: 9mm; border-radius: 50%; background: #2f7f73; color: #fff; font-weight: 800; font-size: 14pt; display: grid; place-items: center; }
.en { font-size: 14pt; font-weight: 800; line-height: 1.3; }
li .kn { font-size: 12pt; margin-top: 1mm; line-height: 1.5; }
.faq { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; }
.q { background: #fff; border: 1px solid #dfe8e3; border-radius: 3mm; padding: 3mm 4mm; font-size: 11pt; line-height: 1.35; }
.q b { color: #236358; font-size: 11.5pt; }
.q .kn { font-size: 10pt; margin-top: 1mm; }
.url { margin-top: 5mm; text-align: center; font-weight: 800; font-size: 13pt; word-break: break-all; }
</style></head><body><div class="page">
<div class="head"><div><h1>Housie</h1><p class="occ"><span>Shanti's</span> 60th Year &amp; <span>Swarathmika's</span> 1st Birthday</p><p class="kn" style="margin:2mm 0 0">ಶ್ರೀ ಗಣೇಶಾಯ ನಮಃ</p></div><div class="qr"><img src="${dataUrl}" alt="QR code"></div></div>
<h2>How to play · ಆಡುವ ವಿಧಾನ</h2><ol>${stepHtml}</ol>
<h2>If something goes wrong · ತೊಂದರೆ ಆದರೆ</h2><div class="faq">${faqHtml}</div>
<p class="url">${url}</p>
</div></body></html>`;
  fs.writeFileSync(path.join(out, 'guest-sheet.html'), sheet);
  // ---- the Games & Fun hub (all birthday games live behind this one QR) ----
  const gamesUrl = url.replace(/\/+$/, '') + '/games';
  await QRCode.toFile(path.join(out, 'games-qr.png'), gamesUrl, opts);
  const gDataUrl = await QRCode.toDataURL(gamesUrl, opts);
  const gPoster = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Games &amp; Fun QR poster</title>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Noto+Sans+Kannada:wght@500;700&family=Nunito:wght@700;800&display=swap" rel="stylesheet">
<style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; background: #f6f2e9; font-family: 'Nunito', sans-serif; color: #22403a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 210mm; height: 297mm; margin: 0 auto; padding: 16mm; background: #f6f2e9; border-top: 3mm solid #e9ac3d; border-bottom: 3mm solid #e9ac3d; text-align: center; display: flex; flex-direction: column; justify-content: space-between; align-items: center; }
.kn { font-family: 'Noto Sans Kannada', sans-serif; color: #2f7f73; font-size: 22pt; margin: 0; }
h1 { font-family: 'Cormorant Garamond', serif; font-size: 80pt; line-height: 1; margin: 0; color: #236358; }
.occ { font-family: 'Cormorant Garamond', serif; font-size: 30pt; font-weight: 700; margin: 4mm 0 0; line-height: 1.25; }
.occ span { color: #a8445a; }
.qr { background: #fff; padding: 8mm; border-radius: 8mm; border: 1.5mm solid #fbeccb; }
.qr img { width: 112mm; height: 112mm; display: block; }
.how { font-size: 20pt; font-weight: 800; line-height: 1.55; }
.how b { color: #2f7f73; }
.url { font-size: 13pt; color: #6f857e; word-break: break-all; }
</style></head><body><div class="page">
<div><p class="kn">ಶ್ರೀ ಗಣೇಶಾಯ ನಮಃ</p><h1>Games &amp; Fun</h1>
<p class="occ"><span>Swarathmika's</span> 1st Birthday<br>27 December</p></div>
<div class="qr"><img src="${gDataUrl}" alt="QR code"></div>
<div><p class="how"><b>1.</b> Scan with your phone camera<br><b>2.</b> Type your name once<br><b>3.</b> Pick a game and play!</p>
<p class="url">${gamesUrl}</p></div>
</div></body></html>`;
  fs.writeFileSync(path.join(out, 'games-poster.html'), gPoster);
  console.log('Created qr.png, qr-poster.html and guest-sheet.html (Housie) for ' + url);
  console.log('Created games-qr.png and games-poster.html (Games & Fun hub) for ' + gamesUrl);
})();
