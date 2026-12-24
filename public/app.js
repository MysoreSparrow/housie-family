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
  const me = { name: '', ticket: null, round: 0, joinedAt: 0 };
  let pendingName = '';
  let S = null;            // latest public game state
  let stateAt = 0;         // when we received it
  let marks = new Set();   // numbers the player tapped
  let reconnectDelay = 400;
  let joined = false;
  let lastLen = null;
  let seenSeq = null;
  const shownWin = new Set();

  const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

  // ---------- screens: the login, the games home, and one screen per game ----------
  const SCREENS = ['join', 'portal', 'game', 'kb', 'cd']; // "game" is Housie
  let screen = 'join';
  function show(name) {
    const changed = screen !== name;
    screen = name;
    SCREENS.forEach((s) => $(s).classList.toggle('hidden', s !== name));
    if (changed) window.scrollTo(0, 0); // a reconnect re-shows the same screen: don't yank the page back to the top
    if (name !== 'join') LS.set('housie.screen', name);
    if (name === 'game') send({ t: 'enter', game: 'housie' }); // numbers called before this moment do not count for a late arrival
    HX.fire('screen', name);
  }
  function go(name) { try { history.pushState({ s: name }, '', '#' + name); } catch { /* ignore */ } show(name); }
  window.addEventListener('popstate', (e) => { if (joined) show(e.state && SCREENS.includes(e.state.s) ? e.state.s : 'portal'); }); // the phone's Back button returns to the games home
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('[data-back]')) { if (history.state && history.state.s && history.state.s !== 'portal') history.back(); else show('portal'); }
  });
  // what games.js (Kunte Bille, Countdown Stopper) uses from this file
  const HX = window.HX = {
    h: {}, on(t, fn) { this.h[t] = fn; }, fire(t, a) { if (this.h['@' + t]) this.h['@' + t](a); },
    send: (o) => send(o), go, toast: (...a) => toast(...a), overlay: (...a) => overlay(...a), petals: () => petals(), speak: (...a) => speak(...a),
    get screen() { return screen; }, get me() { return me; }, get state() { return S; },
  };

  // ---------- connection ----------
  let lastRx = Date.now();
  let reconnectTimer = null, slowTimer = null, failTimer = null;
  const readySeen = new Set();
  function connect() {
    clearTimeout(reconnectTimer);
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const sock = new WebSocket(`${proto}://${location.host}`);
    ws = sock;
    sock.onopen = () => {
      reconnectDelay = 400;
      lastRx = Date.now();
      clearTimeout(failTimer); $('connFail').classList.add('hidden');
      $('conn').classList.add('hidden'); clearTimeout(slowTimer);
      if (token) send({ t: 'resume', token }); else showJoin();
    };
    sock.onmessage = (e) => { lastRx = Date.now(); try { handle(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    sock.onclose = () => {
      if (sock !== ws) return;
      if (joined) {
        $('conn').classList.remove('hidden');
        $('connTxt').textContent = 'Connection lost. Please wait, it reconnects by itself.';
        $('connBtn').classList.add('hidden');
        clearTimeout(slowTimer);
        slowTimer = setTimeout(() => {
          $('connTxt').textContent = 'Still trying… please check your Wi-Fi or mobile data.';
          $('connBtn').classList.remove('hidden');
        }, 15000);
      }
      reconnectTimer = setTimeout(connect, reconnectDelay + Math.random() * 600);
      reconnectDelay = Math.min(reconnectDelay * 1.7, 5000);
    };
    sock.onerror = () => { try { sock.close(); } catch { /* ignore */ } };
  }
  // phones sleep and lose signal: check the line regularly and the moment the screen wakes up
  setInterval(() => {
    if (ws && ws.readyState === 1) { send({ t: 'ping' }); if (Date.now() - lastRx > 40000) ws.close(); }
  }, 15000);
  function wake() {
    if (!ws || ws.readyState > 1) { reconnectDelay = 400; connect(); }
    else if (ws.readyState === 1 && Date.now() - lastRx > 25000) ws.close();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  window.addEventListener('online', wake);
  window.addEventListener('pageshow', wake);

  function handle(m) {
    switch (m.t) {
      case 'hello':
        showJoinNote(m);
        break;
      case 'nameTaken':
        showNameChoice(m.name);
        break;
      case 'welcome':
        token = m.token; LS.set('housie.token', token);
        if (me.round && me.round !== m.round) { // the host started a new game
          shownWin.clear(); readySeen.clear();
          $('overlayRoot').innerHTML = ''; // close last game's "Game over" sheet
          toast('A new game! Here is your fresh ticket 🎟️', false, 5000);
        }
        me.name = m.name; me.ticket = m.ticket; me.round = m.round; me.joinedAt = m.joinedAt || 0;
        $('nameChoice').classList.add('hidden');
        marks = new Set(LS.get(`housie.marks.${token}.${me.round}`, []));
        LS.set('housie.name', me.name);
        buildTicket();
        loggedIn();
        HX.fire('welcome');
        break;
      case 'state': {
        const first = !S;
        if (joined && S && S.phase === 'lobby' && m.phase === 'running' && m.called.length <= 1) { // the wait is over
          toast("The game has started! May Lakshmi's luck be with you 🍀");
          try { if (navigator.vibrate) navigator.vibrate(200); } catch { /* ignore */ }
        }
        S = m; stateAt = Date.now();
        if (seenSeq === null) seenSeq = m.event ? m.event.seq : 0;
        if (lastLen !== null && m.called.length === lastLen + 1) onNewNumber(m.current);
        lastLen = m.called.length;
        if (m.event && m.event.seq > seenSeq) { seenSeq = m.event.seq; onEvent(m.event); }
        if (joined) { paintTop(); paintTicket(); paintPrizes(); }
        if (first) tick();
        HX.fire('state');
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
      default:
        if (HX.h[m.t]) HX.h[m.t](m); // Kunte Bille and Countdown Stopper messages
    }
  }

  // the pill at the top of the landing page: a blessing first, then cheeky lines from the family's favourite lion
  const FUNKY = [
    'Roar-some blessings from Lakshmi Narasimha',
    "Lakshmi's luck on your ticket, Narasimha's roar on your Full House!",
    'Roar only AFTER you tap Claim. Narasimha insists 😄',
    'Warning: may cause sudden shouting of HOUSIE! at a family function',
    "Payasam can wait. Full House can't! 🍮",
    'Even Narasimha waited for the right moment. Your numbers are coming!',
    "No peeking at the neighbour's ticket. Lakshmi is watching 😉",
  ];
  let funkyAt = 0;
  setInterval(() => {
    if ($('join').classList.contains('hidden')) return;
    $('funky').classList.add('out');
    setTimeout(() => { $('funky').textContent = FUNKY[++funkyAt % FUNKY.length]; $('funky').classList.remove('out'); }, 400);
  }, 5500);

  // ---------- join ----------
  function showJoin() {
    joined = false;
    show('join');
    $('joinBtn').disabled = false;
    if (!$('nameInput').value) $('nameInput').value = LS.get('housie.name', '') || ''; // never wipe what they are typing
  }
  $('joinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('nameInput').value.trim();
    if (!name) { $('joinMsg').textContent = 'Please type your name.'; return; }
    if (!ws || ws.readyState !== 1) { $('joinMsg').textContent = 'Connecting… please try again in a moment.'; return; }
    $('joinMsg').textContent = '';
    $('nameChoice').classList.add('hidden');
    $('joinBtn').disabled = true;
    pendingName = name;
    send({ t: 'join', name, token: token || undefined });
    setTimeout(() => { if (!joined) $('joinBtn').disabled = false; }, 4000);
  });
  function showNameChoice(name) {
    $('joinBtn').disabled = false;
    $('nameChoiceText').textContent = `Someone named "${name}" is already playing.`;
    $('nameChoice').classList.remove('hidden');
  }
  $('reclaimBtn').addEventListener('click', () => send({ t: 'join', name: pendingName, mode: 'reclaim' }));
  $('newNameBtn').addEventListener('click', () => send({ t: 'join', name: pendingName, mode: 'new' }));
  function showJoinNote(m) {
    const el = $('joinNote');
    if (m.phase === 'running' || m.phase === 'paused') {
      el.textContent = m.called > 0
        ? `A game is already under way (${m.called} numbers called). You can still join. Only numbers called after you join count for your ticket.`
        : 'The game is about to begin. Join now!';
    } else if (m.phase === 'finished') {
      el.textContent = 'This game has finished. Ask the host about the next round.';
    } else el.textContent = '';
  }

  // the one login is done: show the games home (or the game they were last in). A reconnect never moves them.
  function loggedIn() {
    const first = !joined;
    joined = true;
    $('myName').textContent = me.name; $('pHi').textContent = me.name; $('pWho').textContent = me.name;
    $('autoMark').checked = LS.get('housie.auto', true); // on by default: easiest for first-time players
    $('speakOn').checked = LS.get('housie.speak', false);
    $('bigText').checked = LS.get('housie.big', false);
    document.body.classList.toggle('big', $('bigText').checked);
    keepAwake();
    if (S) { paintTop(); paintPrizes(); }
    if (!first) return;
    const want = LS.get('housie.screen', 'portal');
    try { history.replaceState({ s: 'portal' }, '', '#portal'); } catch { /* ignore */ }
    if (SCREENS.includes(want) && want !== 'portal' && want !== 'join') go(want); else show('portal');
    if (!LS.get('housie.coach.' + token, false)) { LS.set('housie.coach.' + token, true); showHelp(true); }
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
        d.setAttribute('role', 'button'); d.tabIndex = 0; // usable with a screen reader or keyboard
        d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); d.click(); } });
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
    const called = new Set(S ? S.called.slice(me.joinedAt || 0) : []);
    const late = $('lateNote');
    if (me.joinedAt > 0) { late.textContent = `You joined after ${me.joinedAt} numbers were called, so only numbers called after you joined count for your ticket.`; late.classList.remove('hidden'); } else late.classList.add('hidden');
    let count = 0;
    document.querySelectorAll('#ticket .cell.num').forEach((d) => {
      const n = +d.dataset.n;
      const on = marks.has(n) || (auto && called.has(n));
      d.classList.toggle('marked', on);
      d.setAttribute('aria-label', `${n}, ${on ? 'marked' : 'not marked'}`);
      d.classList.toggle('now', !!S && S.current === n && S.phase !== 'finished');
      if (on) count++;
    });
    $('markCount').textContent = `${count} of 15 marked`;
  }
  $('autoMark').addEventListener('change', (e) => { LS.set('housie.auto', e.target.checked); paintTicket(); paintPrizes(); });

  // same rules as the server, used only to show a "ready to claim" hint to players who switch on auto-mark
  function ready(id) {
    if (!S || !me.ticket) return false;
    const set = new Set(S.called.slice(me.joinedAt || 0));
    const has = (n) => set.has(n);
    const row = (r) => me.ticket[r].filter(Boolean);
    const all = me.ticket.flat().filter(Boolean);
    switch (id) {
      case 'early5': return all.filter(has).length >= 5;
      case 'top': return row(0).every(has);
      case 'middle': return row(1).every(has);
      case 'bottom': return row(2).every(has);
      case 'corners': { const t = row(0), b = row(2); return [t[0], t[t.length - 1], b[0], b[b.length - 1]].every(has); }
      case 'full1': case 'full2': return all.every(has);
      default: return false;
    }
  }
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
      paused: 'Paused. Back in a moment 🎁',
      finished: 'Game over. Thank you for playing! 🙏',
    }[S.phase];
    $('statusLine').textContent = phaseText;
    paintWait();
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
  // guests arrive in groups while the host waits for everyone: the longer they wait, the kinder the message
  let waitingSince = 0;
  function paintWait() {
    const lobby = S.phase === 'lobby', over = S.phase === 'finished';
    $('waitCard').classList.toggle('hidden', !lobby && !over);
    if (!lobby) waitingSince = 0;
    if (over) { // between games: say thank you, and that another game may follow
      $('waitTitle').textContent = 'Game over. Thank you for playing! 🙏';
      $('waitMsg').textContent = 'The host may start another game. Please keep this page open. If there is one, you will get a fresh ticket by yourself.';
      $('waitCount').textContent = '';
      $('waitKn').classList.add('hidden');
      return;
    }
    if (!lobby) return;
    $('waitTitle').textContent = S.round > 1 ? 'Next game coming up! 🙏' : "You're in! 🙏";
    $('waitKn').classList.remove('hidden');
    if (!waitingSince) waitingSince = Date.now();
    const mins = (Date.now() - waitingSince) / 60000;
    $('waitMsg').textContent = mins < 2
      ? "The game hasn't started yet. Please keep this page open. Your numbers will appear here by themselves when we begin."
      : mins < 5
        ? "Thank you for waiting. We are letting everyone arrive so that we can all start together."
        : "Still waiting for a few more guests. Thank you for your patience! (Even Narasimha waited for exactly the right moment.) If your screen goes dark, just wake your phone. It reconnects by itself.";
    const n = S.players;
    $('waitCount').textContent = n > 1 ? `${n} guests are here so far.` : '';
  }
  function onNewNumber(n) {
    const m = $('medal');
    m.classList.remove('pop'); void m.offsetWidth; m.classList.add('pop');
    if (screen !== 'game') return; // numbers are only read out while the guest is looking at Housie
    $('srLive').textContent = `Number ${n}`; // screen-reader users hear every new number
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
      } else if (p.id === 'full2' && full1.winners.includes(me.name)) {
        cls += ' locked'; status = 'You won Full House already';
      } else if (!live) {
        cls += ' locked'; status = S.phase === 'finished' ? 'Closed' : 'Not started';
      } else if (mine) {
        cls += ' won mine'; status = '🏆 You won!';
      } else {
        cls += ' claimable'; disabled = false;
        status = p.won ? 'Tap if you too!' : 'Tap to claim';
        if ($('autoMark').checked && ready(p.id)) {
          cls += ' ready'; status = 'Ready! Claim now';
          if (!readySeen.has(p.id) && S.phase === 'running') { // nudge people who might not notice
            readySeen.add(p.id);
            toast(`You can claim ${p.name}! Tap its glowing button below.`, false, 7000);
            try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch { /* ignore */ }
          }
        }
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
    const icons = ['🌼', '🌺', '✨', '🌸', '🏵️']; // older phones show a blank box for the newest emoji, so only long-established ones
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
      sheet.querySelector('h3').textContent = 'ROAR! You won! 🦁';
      sheet.querySelector('p').textContent = `${prize}. Congratulations, ${me.name}! Lakshmi's luck was with you. Please show this screen to the host to collect your prize.`;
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
  function toast(text, bad, ms, onTap) {
    const root = $('toastRoot');
    root.innerHTML = '';
    const d = document.createElement('div');
    d.className = 'toast' + (bad ? ' bad' : '') + (onTap ? ' tap' : '');
    d.textContent = text;
    if (onTap) { d.setAttribute('role', 'button'); d.addEventListener('click', () => { root.innerHTML = ''; onTap(); }); }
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

  // ---------- help for first-time phone users (English + Kannada) ----------
  const STEPS = [
    ['Type your name and tap “Come in”.', 'ನಿಮ್ಮ ಹೆಸರು ಬರೆದು “Come in” ಒತ್ತಿ.'],
    ['Pick a game: Housie, Kunte Bille or Countdown Stopper. You can play all of them.', 'ಒಂದು ಆಟ ಆರಿಸಿ: ಹೌಸಿ, ಕುಂಟೆಬಿಲ್ಲೆ ಅಥವಾ ಕೌಂಟ್‌ಡೌನ್. ಎಲ್ಲವನ್ನೂ ಆಡಬಹುದು.'],
    ['In Housie, numbers are called one by one. The big number at the top is the newest one.', 'ಹೌಸಿಯಲ್ಲಿ ಸಂಖ್ಯೆಗಳನ್ನು ಒಂದೊಂದಾಗಿ ಕರೆಯಲಾಗುತ್ತದೆ. ಮೇಲಿನ ದೊಡ್ಡ ಸಂಖ್ಯೆ ಹೊಸದು.'],
    ['Numbers on your ticket turn green by themselves when they are called.', 'ನಿಮ್ಮ ಟಿಕೆಟ್‌ನ ಸಂಖ್ಯೆ ಕರೆದಾಗ ಅದು ತಾನಾಗಿಯೇ ಹಸಿರಾಗುತ್ತದೆ.'],
    ['When a line or the whole ticket is green, tap that prize button.', 'ಒಂದು ಸಾಲು ಅಥವಾ ಇಡೀ ಟಿಕೆಟ್ ಹಸಿರಾದಾಗ, ಆ ಬಹುಮಾನದ ಬಟನ್ ಒತ್ತಿ.'],
  ];
  const FAQ = [
    ['The screen looks stuck or no new numbers come',
     'Wait a few seconds. It reconnects by itself. Still stuck? Tap “Refresh page” below.',
     'ಹೊಸ ಸಂಖ್ಯೆ ಬರುತ್ತಿಲ್ಲ', 'ಕೆಲವು ಸೆಕೆಂಡು ಕಾಯಿರಿ, ತಾನಾಗಿಯೇ ಮತ್ತೆ ಸಂಪರ್ಕವಾಗುತ್ತದೆ. ಇನ್ನೂ ಬರದಿದ್ದರೆ ಕೆಳಗಿನ “Refresh page” ಒತ್ತಿ.'],
    ['I closed the page or opened the link again',
     'Scan the QR again and type the same name. When it asks “Is that you?”, tap “That’s me”. You get the same ticket back.',
     'ನಾನು ಪುಟ ಮುಚ್ಚಿಬಿಟ್ಟೆ', 'QR ಮತ್ತೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ, ಅದೇ ಹೆಸರು ಬರೆಯಿರಿ. “Is that you?” ಎಂದು ಕೇಳಿದರೆ “That’s me” ಒತ್ತಿ. ಅದೇ ಟಿಕೆಟ್ ಸಿಗುತ್ತದೆ.'],
    ['My phone screen went dark',
     'That is fine. Unlock your phone and the game comes back by itself.',
     'ಫೋನ್ ಸ್ಕ್ರೀನ್ ಕತ್ತಲಾಯಿತು', 'ತೊಂದರೆ ಇಲ್ಲ. ಫೋನ್ ಅನ್‌ಲಾಕ್ ಮಾಡಿ, ಆಟ ತಾನಾಗಿಯೇ ಮರಳುತ್ತದೆ.'],
    ['How do I win?',
     'Complete a prize (for example a full line) and tap its button. If it says “Not yet”, keep playing. The app tells you how many numbers you still need.',
     'ಹೇಗೆ ಗೆಲ್ಲುವುದು?', 'ಒಂದು ಬಹುಮಾನ (ಉದಾ: ಒಂದು ಸಾಲು) ಪೂರ್ಣವಾದಾಗ ಅದರ ಬಟನ್ ಒತ್ತಿ. “Not yet” ಎಂದರೆ ಆಡುತ್ತಿರಿ. ಇನ್ನೂ ಎಷ್ಟು ಸಂಖ್ಯೆ ಬೇಕು ಎಂದು ತಿಳಿಸುತ್ತದೆ.'],
    ['I want to mark the numbers myself',
     'Untick “Auto-mark numbers”, then tap a number on your ticket to mark it. Tap it again to un-mark.',
     'ನಾನೇ ಗುರುತು ಹಾಕಲು ಬಯಸುತ್ತೇನೆ', '“Auto-mark numbers” ಅನ್ನು ಆಫ್ ಮಾಡಿ, ಟಿಕೆಟ್‌ನ ಸಂಖ್ಯೆ ಒತ್ತಿ. ಮತ್ತೆ ಒತ್ತಿದರೆ ಗುರುತು ಹೋಗುತ್ತದೆ.'],
    ['The writing is too small',
     'Tap “Bigger text” on the main screen.',
     'ಅಕ್ಷರ ಚಿಕ್ಕದಾಗಿದೆ', 'ಮುಖ್ಯ ಪರದೆಯಲ್ಲಿ “Bigger text” ಒತ್ತಿ.'],
    ['I cannot hear the numbers',
     'Tap “Speak numbers”, turn the volume up and switch off silent mode. You can also just read the number at the top.',
     'ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿಲ್ಲ', '“Speak numbers” ಒತ್ತಿ, ವಾಲ್ಯೂಮ್ ಹೆಚ್ಚಿಸಿ, ಸೈಲೆಂಟ್ ಮೋಡ್ ಆಫ್ ಮಾಡಿ. ಮೇಲಿನ ದೊಡ್ಡ ಸಂಖ್ಯೆಯನ್ನೂ ನೋಡಬಹುದು.'],
    ['Still stuck?',
     'Please ask a family helper. They can look up your name and help you.',
     'ಇನ್ನೂ ತೊಂದರೆ ಇದೆಯೇ?', 'ಮನೆಯ ಸಹಾಯಕರನ್ನು ಕೇಳಿ. ಅವರು ನಿಮ್ಮ ಹೆಸರು ನೋಡಿ ಸಹಾಯ ಮಾಡುತ್ತಾರೆ.'],
  ];
  function stepList(host, from) {
    const ol = document.createElement('ol'); ol.className = 'steps';
    STEPS.slice(from || 0).forEach(([en, kn]) => {
      const li = document.createElement('li');
      const a = document.createElement('div'); a.className = 'en'; a.textContent = en;
      const b = document.createElement('div'); b.className = 'kn2 kn'; b.textContent = kn;
      li.append(a, b); ol.appendChild(li);
    });
    host.appendChild(ol);
  }
  function showHelp(first) {
    overlay((sheet, close) => {
      const h = document.createElement('h3');
      h.textContent = first ? `Welcome, ${me.name}!` : 'How to play';
      sheet.appendChild(h);
      stepList(sheet, first ? 1 : 0); // the welcome popup skips "type your name": they already did that
      if (!first) {
        const t = document.createElement('h4'); t.textContent = 'Common questions · ಸಾಮಾನ್ಯ ಪ್ರಶ್ನೆಗಳು'; sheet.appendChild(t);
        FAQ.forEach(([q, a, qk, ak]) => {
          const d = document.createElement('details');
          const s = document.createElement('summary'); s.textContent = q;
          const k = document.createElement('div'); k.className = 'kn qk'; k.textContent = qk;
          const pa = document.createElement('p'); pa.textContent = a;
          const pk = document.createElement('p'); pk.className = 'kn'; pk.textContent = ak;
          s.appendChild(k); d.append(s, pa, pk); sheet.appendChild(d);
        });
        const rb = document.createElement('button'); rb.className = 'btn soft'; rb.textContent = 'Refresh page'; rb.onclick = () => location.reload(); sheet.appendChild(rb);
      }
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = first ? 'Got it, let’s play!' : 'Close'; b.onclick = close; sheet.appendChild(b);
    }, true);
  }
  $('helpBtn').addEventListener('click', () => showHelp(false));
  $('helpBtn2').addEventListener('click', () => showHelp(false));
  $('helpBtn3').addEventListener('click', () => showHelp(false));
  $('bigText').addEventListener('change', (e) => { LS.set('housie.big', e.target.checked); document.body.classList.toggle('big', e.target.checked); });
  $('connBtn').addEventListener('click', () => location.reload());
  $('retryBtn').addEventListener('click', () => location.reload());
  (function buildHow() {
    const c = $('howCard');
    const h = document.createElement('h2'); h.textContent = 'How to play · ಆಡುವ ವಿಧಾನ'; c.appendChild(h);
    stepList(c);
  })();

  // first load: friendly message if the phone cannot reach the game
  if (!('WebSocket' in window)) {
    $('connFailText').textContent = 'This browser is too old for the game. Please open the link in Chrome or Safari.';
    $('connFail').classList.remove('hidden'); $('retryBtn').classList.add('hidden');
  } else {
    failTimer = setTimeout(() => {
      $('connFailText').textContent = 'We cannot reach the game yet. Please check that your Wi-Fi or mobile data is on, then tap Try again.';
      $('connFail').classList.remove('hidden');
    }, 8000);
    connect();
  }
})();

