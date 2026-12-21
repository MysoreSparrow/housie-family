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
  console.log('Created qr.png and qr-poster.html for ' + url);
})();
