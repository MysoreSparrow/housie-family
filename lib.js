'use strict';
// Shared game rules: ticket generation and claim checking.
const crypto = require('crypto');

const PRIZES = [
  { id: 'early5', name: 'Early Five', kn: 'ಮೊದಲ ಐದು' },
  { id: 'top', name: 'Top Line', kn: 'ಮೇಲಿನ ಸಾಲು' },
  { id: 'middle', name: 'Middle Line', kn: 'ಮಧ್ಯದ ಸಾಲು' },
  { id: 'bottom', name: 'Bottom Line', kn: 'ಕೆಳಗಿನ ಸಾಲು' },
  { id: 'corners', name: 'Four Corners', kn: 'ನಾಲ್ಕು ಮೂಲೆ' },
  { id: 'full1', name: 'Full House', kn: 'ಪೂರ್ಣ ಮನೆ' },
  { id: 'full2', name: 'Second Full House', kn: 'ಎರಡನೇ ಪೂರ್ಣ ಮನೆ' },
];

const rint = (n) => crypto.randomInt(n);

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = rint(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// A standard housie ticket: 3 rows x 9 columns, 5 numbers per row (15 total),
// every column has 1-3 numbers, column c holds numbers from its own decade, ascending downwards.
function makeTicket() {
  for (;;) {
    const mask = [];
    const colCount = Array(9).fill(0);
    for (let r = 0; r < 3; r++) {
      const row = Array(9).fill(false);
      shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]).slice(0, 5).forEach((c) => {
        row[c] = true;
        colCount[c]++;
      });
      mask.push(row);
    }
    if (colCount.some((n) => n === 0)) continue;
    const t = [Array(9).fill(0), Array(9).fill(0), Array(9).fill(0)];
    for (let c = 0; c < 9; c++) {
      const lo = c === 0 ? 1 : c * 10;
      const hi = c === 8 ? 90 : c * 10 + 9;
      const pool = [];
      for (let n = lo; n <= hi; n++) pool.push(n);
      const picked = shuffle(pool).slice(0, colCount[c]).sort((a, b) => a - b);
      let k = 0;
      for (let r = 0; r < 3; r++) if (mask[r][c]) t[r][c] = picked[k++];
    }
    return t;
  }
}

function validTicket(t) {
  if (!Array.isArray(t) || t.length !== 3) return false;
  const seen = new Set();
  for (let r = 0; r < 3; r++) {
    if (t[r].length !== 9 || t[r].filter(Boolean).length !== 5) return false;
  }
  for (let c = 0; c < 9; c++) {
    const lo = c === 0 ? 1 : c * 10;
    const hi = c === 8 ? 90 : c * 10 + 9;
    let prev = 0;
    let cnt = 0;
    for (let r = 0; r < 3; r++) {
      const n = t[r][c];
      if (!n) continue;
      cnt++;
      if (n < lo || n > hi || n <= prev || seen.has(n)) return false;
      prev = n;
      seen.add(n);
    }
    if (cnt < 1) return false;
  }
  return seen.size === 15;
}

function check(prizeId, ticket, called) {
  const set = called instanceof Set ? called : new Set(called);
  const has = (n) => set.has(n);
  const row = (r) => ticket[r].filter(Boolean);
  const all = ticket.flat().filter(Boolean);
  switch (prizeId) {
    case 'early5': return all.filter(has).length >= 5;
    case 'top': return row(0).every(has);
    case 'middle': return row(1).every(has);
    case 'bottom': return row(2).every(has);
    case 'corners': {
      const t = row(0), b = row(2);
      return [t[0], t[t.length - 1], b[0], b[b.length - 1]].every(has);
    }
    case 'full1':
    case 'full2': return all.every(has);
    default: return false;
  }
}

// How many more numbers does this ticket still need for the prize? (0 = ready to claim)
function missing(prizeId, ticket, called) {
  const set = called instanceof Set ? called : new Set(called);
  const row = (r) => ticket[r].filter(Boolean);
  const all = ticket.flat().filter(Boolean);
  const need = (nums) => nums.filter((n) => !set.has(n)).length;
  switch (prizeId) {
    case 'early5': return Math.max(0, 5 - all.filter((n) => set.has(n)).length);
    case 'top': return need(row(0));
    case 'middle': return need(row(1));
    case 'bottom': return need(row(2));
    case 'corners': { const t = row(0), b = row(2); return need([t[0], t[t.length - 1], b[0], b[b.length - 1]]); }
    case 'full1':
    case 'full2': return need(all);
    default: return 99;
  }
}

module.exports = { PRIZES, rint, shuffle, makeTicket, validTicket, check, missing };
