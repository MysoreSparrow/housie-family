(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  let ws = null;
  let token = LS.get('housie.token', null);
  const me = { name: '', ticket: null, round: 0 };
  let S = null;            // latest public game state
  let stateAt = 0;         // when we received it
  let marks = new Set();   // numbers the player tapped
  let reconnectDelay = 400;
  let joined = false;
  let lastLen = null;
  let seenSeq = null;
  const shownWin = new Set();

  const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

  // ---------- connection ----------
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}`);
    ws.onopen = () => {
      reconnectDelay = 400;
      $('conn').classList.add('hidden');
      if (token) send({ t: 'resume', token }); else showJoin();
    };
    ws.onmessage = (e) => { try { handle(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = () => {
      if (joined) $('conn').classList.remove('hidden');
      setTimeout(connect, reconnectDelay + Math.random() * 600);
      reconnectDelay = Math.min(reconnectDelay * 1.7, 5000);
    };
    ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
  }

  function handle(m) {
    switch (m.t) {
      case 'welcome':
        token = m.token; LS.set('housie.token', token);
        me.name = m.name; me.ticket = m.ticket; me.round = m.round;
        marks = new Set(LS.get(`housie.marks.${token}.${me.round}`, []));
        LS.set('housie.name', me.name);
        showGame();
        buildTicket();
        break;
      case 'state': {
        const first = !S;
        S = m; stateAt = Date.now();
        if (seenSeq === null) seenSeq = m.event ? m.event.seq : 0;
        if (lastLen !== null && m.called.length === lastLen + 1) onNewNumber(m.current);
        lastLen = m.called.length;
        if (m.event && m.event.seq > seenSeq) { seenSeq = m.event.seq; onEvent(m.event); }
        if (joined) { paintTop(); paintTicket(); paintPrizes(); }
        if (first) tick();
        break;
      }
      case 'claimResult':
        toast(m.msg, !m.ok);
        break;
      case 'needJoin':
        token = null; LS.del('housie.token'); joined = false; showJoin();
        break;
      case 'joinError':
        $('joinMsg').textContent = m.msg; $('joinBtn').disabled = false;
        break;
    }
  }

  // ---------- join ----------
  function showJoin() {
    joined = false;
    $('game').classList.add('hidden');
    $('join').classList.remove('hidden');
    $('joinBtn').disabled = false;
    $('nameInput').value = LS.get('housie.name', '') || '';
  }
  $('joinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('nameInput').value.trim();
    if (!name) { $('joinMsg').textContent = 'Please type your name.'; return; }
    if (!ws || ws.readyState !== 1) { $('joinMsg').textContent = 'Connecting… please try again in a moment.'; return; }
    $('joinMsg').textContent = '';
    $('joinBtn').disabled = true;
    send({ t: 'join', name, token: token || undefined });
    setTimeout(() => { if (!joined) $('joinBtn').disabled = false; }, 4000);
  });

  function showGame() {
    joined = true;
    $('join').classList.add('hidden');
    $('game').classList.remove('hidden');
    $('myName').textContent = me.name;
    $('autoMark').checked = LS.get('housie.auto', false);
    $('speakOn').checked = LS.get('housie.speak', false);
    window.scrollTo(0, 0);
    keepAwake();
    if (S) { paintTop(); paintPrizes(); }
  }

  // ---------- ticket ----------
  function buildTicket() {
    const t = $('ticket');
    t.innerHTML = '';
    me.ticket.forEach((row) => row.forEach((n) => {
      const d = document.createElement('div');
      if (!n) { d.className = 'cell blank'; }
      else {
        d.className = 'cell num';
        d.textContent = n;
        d.dataset.n = n;
        d.addEventListener('click', () => {
          if (marks.has(n)) marks.delete(n); else marks.add(n);
          LS.set(`housie.marks.${token}.${me.round}`, [...marks]);
          paintTicket();
        });
      }
      t.appendChild(d);
    }));
    paintTicket();
  }
  function paintTicket() {
    if (!me.ticket) return;
    const auto = $('autoMark').checked;
    const called = new Set(S ? S.called : []);
    let count = 0;
    document.querySelectorAll('#ticket .cell.num').forEach((d) => {
      const n = +d.dataset.n;
      const on = marks.has(n) || (auto && called.has(n));
      d.classList.toggle('marked', on);
      d.classList.toggle('now', !!S && S.current === n && S.phase !== 'finished');
      if (on) count++;
    });
    $('markCount').textContent = `${count} of 15 marked`;
  }
  $('autoMark').addEventListener('change', (e) => { LS.set('housie.auto', e.target.checked); paintTicket(); });
  $('speakOn').addEventListener('change', (e) => {
    LS.set('housie.speak', e.target.checked);
    if (e.target.checked) speak('Voice is on', true);
  });

  // ---------- top panel ----------
  function paintTop() {
    if (!S) return;
    const n = S.current;
    const curEl = $('curNum');
    curEl.textContent = n || '–';
    const phaseText = {
      lobby: 'Waiting for the host to start…',
      running: 'Game on!',
      paused: 'Game paused for a moment',
      finished: 'Game over. Thank you for playing! 🙏',
    }[S.phase];
    $('statusLine').textContent = phaseText;
    $('countTxt').textContent = `${S.called.length} / 90 called`;
    const strip = $('strip');
    strip.innerHTML = '';
    if (!S.called.length) {
      const e = document.createElement('span'); e.className = 'empty'; e.textContent = 'No numbers yet'; strip.appendChild(e);
    } else {
      S.called.slice().reverse().forEach((x, i) => {
        const c = document.createElement('div');
        c.className = 'chip' + (i === 0 ? ' latest' : '');
        c.textContent = x;
        strip.appendChild(c);
      });
      strip.scrollLeft = 0;
    }
  }
  function onNewNumber(n) {
    const m = $('medal');
    m.classList.remove('pop'); void m.offsetWidth; m.classList.add('pop');
    if ($('speakOn').checked) speak(n);
  }
  function tick() {
    if (S && joined) {
      let txt = '';
      if (S.phase === 'running' && S.nextInMs !== null) {
        const left = Math.max(0, Math.ceil((S.nextInMs - (Date.now() - stateAt)) / 1000));
        txt = left > 0 ? ` · next in ${left}s` : ' · calling…';
      }
      $('nextTxt').textContent = txt;
    }
    setTimeout(tick, 400);
  }
  $('boardBtn').addEventListener('click', showBoard);

  // ---------- prizes ----------
  function paintPrizes() {
    if (!S) return;
    const box = $('prizes');
    const live = S.phase === 'running' || S.phase === 'paused';
    const full1 = S.prizes.find((p) => p.id === 'full1');
    box.innerHTML = '';
    S.prizes.forEach((p) => {
      const b = document.createElement('button');
      const mine = p.winners.includes(me.name);
      let cls = 'prize', status = '', disabled = true;
      if (p.won && !p.open) {
        cls += ' won' + (mine ? ' mine' : '');
        status = '🏆 ' + (p.winners.length > 2 ? `${p.winners[0]} +${p.winners.length - 1}` : p.winners.join(', '));
      } else if (p.id === 'full2' && !full1.won) {
        cls += ' locked'; status = 'After Full House';
      } else if (!live) {
        cls += ' locked'; status = S.phase === 'finished' ? 'Closed' : 'Not started';
      } else if (mine) {
        cls += ' won mine'; status = '🏆 You won!';
      } else {
        cls += ' claimable'; disabled = false;
        status = p.won ? 'Tap if you too!' : 'Tap to claim';
      }
      b.className = cls; b.disabled = disabled && !(p.won && !p.open);
      if (disabled) b.disabled = true;
      b.innerHTML = '';
      const a = document.createElement('div'); a.className = 'pn'; a.textContent = p.name;
      const k = document.createElement('div'); k.className = 'pk kn'; k.textContent = p.kn;
      const s = document.createElement('div'); s.className = 'ps'; s.textContent = status;
      b.append(a, k, s);
      if (!disabled) b.addEventListener('click', () => send({ t: 'claim', prize: p.id }));
      box.appendChild(b);
    });
  }

  // ---------- events (winners) ----------
  function onEvent(ev) {
    if (ev.kind === 'win') {
      toast(`🎉 ${ev.names.join(', ')} won ${ev.prize}!`, false, 6000);
      if (ev.names.includes(me.name) && !shownWin.has(ev.prize)) {
        shownWin.add(ev.prize);
        showWin(ev.prize);
      }
    } else if (ev.kind === 'end') {
      showFinal();
    }
  }
  function petals() {
    const icons = ['🌼', '🪷', '✨', '🌸', '🪔'];
    for (let i = 0; i < 34; i++) {
      const s = document.createElement('div');
      s.className = 'petal';
      s.textContent = icons[i % icons.length];
      s.style.left = Math.random() * 100 + 'vw';
      s.style.animationDuration = 3 + Math.random() * 3.5 + 's';
      s.style.animationDelay = Math.random() * 1.2 + 's';
      document.body.appendChild(s);
      setTimeout(() => s.remove(), 8000);
    }
  }
  function overlay(build, closeOnTap) {
    const root = $('overlayRoot');
    root.innerHTML = '';
    const o = document.createElement('div');
    o.className = 'overlay';
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    build(sheet, () => { root.innerHTML = ''; });
    o.appendChild(sheet);
    if (closeOnTap) o.addEventListener('click', (e) => { if (e.target === o) root.innerHTML = ''; });
    root.appendChild(o);
  }
  function showWin(prize) {
    petals();
    overlay((sheet, close) => {
      sheet.classList.add('winBig');
      sheet.innerHTML = `<div class="em">🏆</div><h3></h3><p></p>`;
      sheet.querySelector('h3').textContent = 'You won!';
      sheet.querySelector('p').textContent = `${prize}. Congratulations, ${me.name}! 🎉`;
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Wonderful!'; b.onclick = close;
      sheet.appendChild(b);
    }, true);
  }
  function showFinal() {
    overlay((sheet, close) => {
      const h = document.createElement('h3'); h.textContent = 'Game over 🙏'; sheet.appendChild(h);
      const ul = document.createElement('ul'); ul.className = 'finalList';
      S.prizes.forEach((p) => {
        const li = document.createElement('li');
        li.textContent = p.name + ': ';
        const sp = document.createElement('span'); sp.textContent = p.winners.length ? p.winners.join(', ') : '–';
        li.appendChild(sp); ul.appendChild(li);
      });
      sheet.appendChild(ul);
      const p = document.createElement('p'); p.style.textAlign = 'center'; p.style.fontWeight = '700';
      p.textContent = "Thank you for celebrating Shanti's 60th and Swarathmika's 1st birthday with us!";
      sheet.appendChild(p);
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Close'; b.onclick = close; sheet.appendChild(b);
    }, true);
  }
  function showBoard() {
    overlay((sheet, close) => {
      const h = document.createElement('h3'); h.textContent = 'All numbers'; sheet.appendChild(h);
      const g = document.createElement('div'); g.className = 'board';
      const called = new Set(S ? S.called : []);
      for (let n = 1; n <= 90; n++) {
        const d = document.createElement('div');
        d.className = 'bn' + (called.has(n) ? ' on' : '') + (S && S.current === n ? ' cur' : '');
        d.textContent = n; g.appendChild(d);
      }
      sheet.appendChild(g);
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Close'; b.onclick = close; sheet.appendChild(b);
    }, true);
  }
  let toastTimer = null;
  function toast(text, bad, ms) {
    const root = $('toastRoot');
    root.innerHTML = '';
    const d = document.createElement('div');
    d.className = 'toast' + (bad ? ' bad' : '');
    d.textContent = text;
    root.appendChild(d);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { root.innerHTML = ''; }, ms || 3500);
  }

  // ---------- voice + wake lock ----------
  function speak(n, raw) {
    if (!('speechSynthesis' in window)) return;
    let text = raw ? String(n) : (n < 10 ? `Number ${n}` : `${n}. ${String(n).split('').join(', ')}`);
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-IN'; u.rate = 0.9;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch { /* ignore */ }
  }
  let lock = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch { /* ignore */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && joined) keepAwake(); });

  connect();
})();

