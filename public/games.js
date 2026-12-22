(() => {
  'use strict';
  // The games home, Kunte Bille and Countdown Stopper on the guest's phone. app.js (login, connection, Housie) is loaded first and offers HX.
  const $ = (id) => document.getElementById(id);
  const HX = window.HX;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch { /* ignore */ } };
  const mem = { // tiny helper for "which draw have I already celebrated"
    get() { try { return +localStorage.getItem('housie.kbSeen') || 0; } catch { return 0; } },
    set(n) { try { localStorage.setItem('housie.kbSeen', String(n)); } catch { /* private mode */ } },
  };

  // ---------- games home ----------
  let kb = null, round = null, roundOpen = false, result = null;
  function setSt(id, text, live) { const e = $(id); e.textContent = text; e.classList.toggle('live', !!live); }
  function paintPortal() {
    const S = HX.state;
    if (S) setSt('stHousie', { lobby: 'Starting soon', running: 'Live now', paused: 'Paused for a moment', finished: 'Game over' }[S.phase], S.phase === 'running');
    if (kb) {
      if (kb.drawing) setSt('stKb', 'Magic time! ✨', true);
      else if (kb.me === 'picked') setSt('stKb', 'You are chosen! 🎉', true);
      else if (kb.me === 'in') setSt('stKb', 'You are registered ✓', false);
      else setSt('stKb', kb.open ? 'Registration open' : 'Registration closed', kb.open);
    }
    if (roundOpen) setSt('stCd', 'Round live! Tap to play', true);
    else setSt('stCd', result && result.you.total ? `${result.you.total} point${result.you.total === 1 ? '' : 's'}` : 'Waiting for a round', false);
  }
  $('goHousie').addEventListener('click', () => HX.go('game'));
  $('goKb').addEventListener('click', () => HX.go('kb'));
  $('goCd').addEventListener('click', () => HX.go('cd'));
  HX.on('@state', paintPortal);

  // ---------- Kunte Bille ----------
  function paintKb() {
    const box = $('kbCard'); box.innerHTML = '';
    if (!kb) return;
    box.classList.toggle('picked', kb.me === 'picked' && !kb.drawing);
    if (kb.drawing) {
      box.append(el('div', 'sparkle', '✨'), el('b', null, 'The magic is happening…'), el('p', null, 'Hold your breath. The names are coming!'));
    } else if (kb.me === 'picked') {
      box.append(el('div', 'sparkle', '🎉'), el('b', null, 'You are chosen!'), el('p', null, `Kunte Bille, round ${kb.batch}. Please come to the play area now. A helper will call your name.`));
      box.append(el('p', 'kn', 'ನೀವು ಆಯ್ಕೆಯಾಗಿದ್ದೀರಿ! ದಯವಿಟ್ಟು ಈಗ ಆಟದ ಜಾಗಕ್ಕೆ ಬನ್ನಿ.'));
    } else if (kb.me === 'in') {
      box.append(el('div', 'sparkle', '✋'), el('b', null, 'You are registered ✓'));
      box.append(el('p', null, `${kb.waiting} guest${kb.waiting === 1 ? ' is' : 's are'} waiting for a turn. Keep your phone with you. When the magic picks you, this screen tells you.`));
      const b = el('button', 'btn soft', 'Take me out'); b.type = 'button';
      b.onclick = () => HX.send({ t: 'kbReg', on: false });
      box.appendChild(b);
    } else if (kb.open) {
      box.append(el('b', null, 'Want to play?'), el('p', null, `${kb.registered} guest${kb.registered === 1 ? ' has' : 's have'} registered so far.`));
      const b = el('button', 'btn', 'Register me ✋'); b.type = 'button';
      b.onclick = () => { b.disabled = true; HX.send({ t: 'kbReg', on: true }); };
      box.appendChild(b);
    } else {
      box.append(el('b', null, 'Registration is closed for now'), el('p', null, 'Please ask the host or a family helper.'));
    }
    const g = $('kbGroup');
    g.classList.toggle('hidden', !(kb.batch > 0 && kb.group.length));
    g.innerHTML = '';
    if (kb.batch > 0 && kb.group.length) {
      g.appendChild(el('h3', null, `Playing now · round ${kb.batch}`));
      const row = el('div', 'chips2'); kb.group.forEach((n) => row.appendChild(el('span', n === HX.me.name ? 'me' : '', n))); g.appendChild(row);
    }
  }
  function celebrateKb(m) {
    HX.petals(); buzz([200, 100, 200, 100, 400]);
    HX.overlay((sheet, close) => {
      sheet.classList.add('winBig');
      sheet.innerHTML = '<div class="em">✨</div><h3></h3><p></p><p class="kn"></p>';
      sheet.querySelector('h3').textContent = 'You are chosen!';
      sheet.querySelectorAll('p')[0].textContent = `Kunte Bille, round ${m.batch}. Please come to the play area now. A helper will call your name.`;
      sheet.querySelector('p.kn').textContent = 'ನೀವು ಆಯ್ಕೆಯಾಗಿದ್ದೀರಿ! ದಯವಿಟ್ಟು ಈಗ ಆಟದ ಜಾಗಕ್ಕೆ ಬನ್ನಿ.';
      const b = el('button', 'btn', 'OK, I am coming'); b.onclick = close; sheet.appendChild(b);
    }, true);
  }
  HX.on('kb', (m) => {
    const prev = kb; kb = m; paintKb(); paintPortal();
    if (m.batch < mem.get()) mem.set(0); // the host reset Kunte Bille
    if (m.me === 'picked' && !m.drawing) {
      // a live change (newly picked, or picked in a replacement) always celebrates; after a page reload only a draw not yet celebrated does
      if (prev ? (prev.me !== 'picked' || prev.batch !== m.batch) : m.batch > mem.get()) { mem.set(m.batch); celebrateKb(m); }
    }
  });
  HX.on('@welcome', () => { if (kb) paintKb(); });

  // ---------- Countdown Stopper ----------
  const COL = [
    { n: 'RED', s: '▲', bg: '#d6455d', fg: '#ffffff' },
    { n: 'GREEN', s: '●', bg: '#2f9e6f', fg: '#ffffff' },
    { n: 'BLUE', s: '■', bg: '#3b78c4', fg: '#ffffff' },
    { n: 'YELLOW', s: '★', bg: '#f2c14e', fg: '#22403a' },
  ];
  let recvAt = 0, started = 0, timers = [], raf = 0;
  const stage = () => $('cdStage');
  function clearLocal() { timers.forEach(clearTimeout); timers = []; if (raf) cancelAnimationFrame(raf); raf = 0; }
  const later = (ms, fn) => { timers.push(setTimeout(fn, ms)); };
  function msg(t) { const m = $('cdMsg'); if (m) m.textContent = t; }

  function paintPoints() {
    const y = result && result.you;
    $('cdPts').textContent = y && y.total ? `${y.total} point${y.total === 1 ? '' : 's'}${y.rank ? ` · rank ${y.rank}` : ''}` : '';
  }
  function paintBoard() {
    const b = $('cdBoard'); b.innerHTML = '';
    if (!result || !result.board.length) { b.classList.add('hidden'); return; }
    b.classList.remove('hidden');
    b.appendChild(el('h3', null, 'Leaderboard'));
    result.board.forEach((x) => {
      const r = el('div', 'lbRow' + (x.name === HX.me.name ? ' me' : ''));
      r.append(el('span', 'rk', String(x.rank)), el('span', 'nm', x.name), el('span', 'pt', `${x.pts} pt${x.pts === 1 ? '' : 's'}`));
      b.appendChild(r);
    });
    if (result.you.rank > 10) b.appendChild(el('p', 'tiny', `You: rank ${result.you.rank} of ${result.you.ranked}, ${result.you.total} points`));
  }

  function idle() {
    const s = stage(); s.innerHTML = '';
    s.append(el('div', 'cdBig', '⏰'), el('b', 'cdHead', 'Waiting for the next round'), el('p', 'cdMsg', 'Keep this screen open. The host starts each round, and your phone shows it straight away.'));
    s.appendChild(el('p', 'kn', 'ಈ ಪರದೆಯನ್ನು ತೆರೆದಿಡಿ. ಮುಂದಿನ ಸುತ್ತು ತಾನಾಗಿಯೇ ಕಾಣಿಸುತ್ತದೆ.'));
    const how = el('ul', 'cdHow');
    ['Stop the clock: tap STOP exactly when the clock shows the number you are given.', 'Colour order: watch the colours flash, then tap them in the same order.', 'Number order: the same, with numbers.'].forEach((t) => how.appendChild(el('li', null, t)));
    s.appendChild(how);
  }
  function badge(r) { return r.practice ? ' · practice, no points' : ''; }
  function ready(text, ms, then) { // 3 - 2 - 1
    const s = stage(); s.innerHTML = '';
    const n = Math.max(1, Math.round(ms / 1000));
    const big = el('div', 'cdCount', String(n));
    s.append(el('b', 'cdHead', text + badge(round)), big, el('p', 'cdMsg', 'Get ready…'));
    for (let i = 1; i < n; i++) later((ms / n) * i, () => { big.textContent = String(n - i); });
    later(ms, then);
  }

  function startRound() {
    if (!round || !roundOpen || started === round.id) return;
    started = round.id; clearLocal();
    const left = round.left - (Date.now() - recvAt), p = round.params;
    const need = round.kind === 'stop' ? p.ready + p.S * 1000 + 300 : p.ready + p.items.length * (p.show + p.gap) + 3000;
    if (round.done) { notice('You have already played this round', 'The result will appear here in a moment.'); return; }
    if (left < need) { notice('This round is already under way', 'It is too late to join this one. The next round is coming. Keep this screen open!'); return; }
    if (round.kind === 'stop') runStop(); else runMemory();
  }
  function notice(head, text) { const s = stage(); s.innerHTML = ''; s.append(el('div', 'cdBig', '⏰'), el('b', 'cdHead', head), el('p', 'cdMsg', text)); }

  function runStop() {
    const r = round, { S, T, step, blind } = r.params, dec = step === 100 ? 1 : 2, total = S * 1000;
    const valueAt = (ms) => Math.floor((total - ms) / step) * step / 1000; // identical to what the server works out
    ready('Stop the clock!', r.params.ready, () => {
      const s = stage(); s.innerHTML = '';
      const clock = el('div', 'cdClock', (total / 1000).toFixed(dec)); clock.id = 'cdClock';
      const btn = el('button', 'stopBtn', 'STOP'); btn.type = 'button';
      const target = el('div', 'cdTarget'); target.append('Stop it at ', el('b', null, T.toFixed(dec)));
      s.append(el('b', 'cdHead', 'Stop the clock!' + badge(r)), target, clock, btn, el('p', 'cdMsg', blind ? 'Hard: the numbers hide near the end. Keep counting!' : 'Tap STOP exactly when the clock shows ' + T.toFixed(dec)));
      s.lastChild.id = 'cdMsg';
      const t0 = performance.now();
      let stopped = false;
      const frame = () => {
        const ms = Math.min(total, performance.now() - t0), v = valueAt(ms);
        clock.textContent = blind && ms < total && v <= T + 1.5 ? '?'.repeat(String(Math.floor(v)).length) + '.' + '?'.repeat(dec) : v.toFixed(dec);
        if (ms >= total) { if (!stopped) { stopped = true; btn.disabled = true; msg('Time is up! You did not stop the clock this time.'); } return; }
        raf = requestAnimationFrame(frame);
      };
      const stop = () => {
        if (stopped) return;
        stopped = true; cancelAnimationFrame(raf); raf = 0;
        const ms = Math.round(Math.min(total, performance.now() - t0));
        clock.textContent = valueAt(ms).toFixed(dec); btn.disabled = true; buzz(40);
        HX.send({ t: 'cdStop', rid: r.id, ms });
        msg('Stopped at ' + valueAt(ms).toFixed(dec) + '. Waiting for the result…');
      };
      btn.addEventListener(window.PointerEvent ? 'pointerdown' : 'click', stop);
      if (window.PointerEvent) btn.addEventListener('click', stop); // keyboard and screen readers
      raf = requestAnimationFrame(frame);
    });
  }

  function runMemory() {
    const r = round, p = r.params, items = p.items, isCol = r.kind === 'colours';
    const look = (i) => (isCol ? COL[i] : { n: String(i), s: String(i), bg: '#e4efea', fg: '#22403a' });
    ready(isCol ? 'Colour order' : 'Number order', p.ready, () => {
      const s = stage(); s.innerHTML = '';
      const box = el('div', 'flashBox'); box.setAttribute('aria-hidden', 'true');
      s.append(el('b', 'cdHead', 'Watch carefully!' + badge(r)), box, el('p', 'cdMsg', `Remember the ${isCol ? 'colours' : 'numbers'} and their order. There are ${items.length}.`));
      items.forEach((it, i) => {
        later(i * (p.show + p.gap), () => {
          const c = look(it);
          box.style.background = c.bg; box.style.color = c.fg; box.textContent = '';
          box.append(el('span', 'fs', c.s), isCol ? el('span', 'fn', c.n) : '');
        });
        later(i * (p.show + p.gap) + p.show, () => { box.style.background = '#fff'; box.textContent = ''; });
      });
      later(items.length * (p.show + p.gap), pick);
    });
    function pick() {
      const s = stage(); s.innerHTML = '';
      const ans = [];
      const slots = el('div', 'slots'); items.forEach(() => slots.appendChild(el('span', 'slot', '')));
      const pad = el('div', isCol ? 'pad col' : 'pad num');
      const t0 = performance.now();
      const msgEl = el('p', 'cdMsg', 'Tap them in the same order.'); msgEl.id = 'cdMsg';
      const paintSlots = () => [...slots.children].forEach((sl, i) => {
        sl.textContent = ans[i] === undefined ? '' : (isCol ? COL[ans[i]].s : String(ans[i]));
        sl.style.background = ans[i] !== undefined && isCol ? COL[ans[i]].bg : ''; sl.style.color = ans[i] !== undefined && isCol ? COL[ans[i]].fg : '';
      });
      const order = isCol ? [0, 1, 2, 3] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
      order.forEach((v) => {
        const b = el('button', 'padBtn', isCol ? `${COL[v].s} ${COL[v].n}` : String(v)); b.type = 'button';
        if (isCol) { b.style.background = COL[v].bg; b.style.color = COL[v].fg; }
        b.onclick = () => {
          if (ans.length >= items.length) return;
          ans.push(v); buzz(20); paintSlots();
          if (ans.length === items.length) {
            pad.querySelectorAll('button').forEach((x) => { x.disabled = true; });
            HX.send({ t: 'cdAnswer', rid: r.id, ans, ms: Math.round(performance.now() - t0) });
            msg('Sent! Waiting for the others…');
          }
        };
        pad.appendChild(b);
      });
      const clear = el('button', 'btn soft small', 'Start again'); clear.type = 'button';
      clear.onclick = () => { if (ans.length < items.length) { ans.length = 0; paintSlots(); } };
      s.append(el('b', 'cdHead', 'Which order was it?' + badge(r)), slots, pad, msgEl, clear);
    }
  }

  function showResult(m) {
    clearLocal(); started = m.rid;
    const s = stage(); s.innerHTML = ''; const y = m.you;
    s.appendChild(el('b', 'cdHead', 'Round result' + badge(m)));
    if (m.champion) {
      const exactWord = m.kind === 'stop' ? (m.champion.exact ? 'Exact stop' : 'Closest') : 'Fastest';
      s.appendChild(el('div', 'champ', `🏆 ${exactWord}: ${m.champion.name} · ${m.champion.detail}`));
    } else s.appendChild(el('p', 'cdMsg', 'Nobody got it this time. On to the next round!'));
    let mine;
    if (!y.played) mine = 'You sat this one out. Join the next round!';
    else if (m.kind === 'stop') mine = y.ok ? `🎯 You stopped at ${y.detail}, exactly right!` : `You stopped at ${y.detail}. So close!`;
    else mine = y.ok ? '✅ You remembered the right order!' : 'Not quite this time. Well tried!';
    if (y.got) mine += m.practice ? '' : ` +${y.got} point${y.got === 1 ? '' : 's'}`;
    s.appendChild(el('p', 'mine', mine));
    if (m.winners.length > 1) {
      const ul = el('ul', 'cdHow'); m.winners.forEach((w) => ul.appendChild(el('li', null, `${w.name} · ${w.detail}`)));
      s.append(el('p', 'tiny', `${m.winnerCount} ${m.kind === 'stop' ? 'exact stops' : 'correct answers'}`), ul);
    }
    s.appendChild(el('p', 'tiny', 'Keep this screen open for the next round.'));
    if (y.got === 3 && !m.practice) { HX.petals(); buzz([150, 80, 150, 80, 300]); if (HX.screen !== 'cd') HX.toast('🏆 You won the Countdown round! +3 points', false, 5000); }
  }

  HX.on('cdRound', (m) => {
    if (round && round.id === m.id && roundOpen) { round = { ...m, done: m.done || round.done }; recvAt = Date.now(); return; } // a reconnect, not a new round
    clearLocal(); round = m; recvAt = Date.now(); roundOpen = true; started = 0;
    paintPortal();
    if (HX.screen === 'cd') startRound();
    else { buzz(120); HX.toast('⏰ A Countdown round is on! Tap here to play', false, 8000, () => HX.go('cd')); }
  });
  HX.on('cdAck', (m) => {
    if (!m.ok) { msg(m.text); return; }
    if (round && round.kind === 'stop') msg(m.exact ? `🎯 EXACT! You stopped at ${m.shown}. Waiting for the result…` : `You stopped at ${m.shown}, ${m.off.toFixed(2)} s off. Waiting for the result…`);
    else msg(m.correct ? '✅ Correct! Waiting for the others…' : '❌ Not quite. Waiting for the result…');
  });
  HX.on('cdResult', (m) => {
    if (round && round.id === m.rid) roundOpen = false;
    if (!round) roundOpen = false;
    result = m; paintPoints(); paintBoard(); paintPortal();
    showResult(m);
  });
  HX.on('@screen', (name) => {
    paintPortal();
    if (name !== 'cd') return;
    paintPoints(); paintBoard();
    if (roundOpen) startRound();
    else if (result) showResult(result);
    else idle();
  });
  idle();
})();
