(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let ws = null, S = null, H = null, stateAt = 0, authed = false, pin = sessionStorage.getItem('housie.pin') || '';
  let lastLen = null, delay = 400, hostSeq = null;
  const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

  function connect() {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
    ws.onopen = () => { delay = 400; if (pin) send({ t: 'hostAuth', pin }); };
    ws.onmessage = (e) => handle(JSON.parse(e.data));
    ws.onclose = () => { setTimeout(() => { if (!ws || ws.readyState > 1) connect(); }, delay); delay = Math.min(delay * 1.7, 5000); };
  }
  function handle(m) {
    if (m.t === 'hostOk') {
      authed = true; sessionStorage.setItem('housie.pin', pin);
      $('login').classList.add('hidden'); $('dash').classList.remove('hidden');
      showTab(sessionStorage.getItem('housie.hostTab') || 'housie');
      $('hLink').textContent = location.origin;
      keepAwake();
    } else if (m.t === 'hostBad') {
      pin = ''; sessionStorage.removeItem('housie.pin');
      $('pinMsg').textContent = m.locked ? 'Too many wrong tries. Wait a few minutes, then try again.' : 'Wrong PIN. Try again.';
    } else if (m.t === 'state') {
      S = m; stateAt = Date.now();
      if (lastLen !== null && m.called.length === lastLen + 1 && $('hSpeak').checked) speak(m.current);
      lastLen = m.called.length;
      // announce winners aloud so the whole room hears who won
      if (hostSeq === null) hostSeq = m.event ? m.event.seq : 0;
      else if (m.event && m.event.seq > hostSeq) {
        hostSeq = m.event.seq;
        if ($('hSpeak').checked) {
          if (m.event.kind === 'win') speak(`${m.event.prize}! Won by ${m.event.names.join(' and ')}. Congratulations!`, true);
          else if (m.event.kind === 'end') speak('The game is over. Thank you all for playing!', true);
        }
      }
      paint();
    } else if (m.t === 'host') {
      H = m; paintHost(); paintKb(); paintCd();
    } else if (m.t === 'hostNote') {
      note(m.text);
    }
  }
  function note(text) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = text; document.body.appendChild(d); setTimeout(() => d.remove(), 6000); }

  // ---------- tabs: Housie · Kunte Bille · Countdown · Guests ----------
  function showTab(t) {
    sessionStorage.setItem('housie.hostTab', t);
    document.querySelectorAll('#tabs .tabBtn').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('#dash .hostGrid > .panel[data-tab]').forEach((p) => p.classList.toggle('tabHide', p.dataset.tab !== t));
  }
  document.querySelectorAll('#tabs .tabBtn').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

  // ---------- Kunte Bille ----------
  function paintKb() {
    const k = H && H.kb; if (!k) return;
    $('kbReg').textContent = k.registered; $('kbWait').textContent = k.waiting; $('kbBatch').textContent = k.batch;
    if (document.activeElement !== $('kbSize')) $('kbSize').value = k.size;
    const mg = $('kbMagic');
    mg.disabled = k.drawing; mg.classList.toggle('go', !k.drawing && k.waiting > 0);
    mg.textContent = k.drawing ? '✨ The magic is happening… ✨' : '✨ Magic! Pick the players ✨';
    $('kbOpen').textContent = k.open ? 'Close registration' : 'Open registration';
    const g = $('kbGroup'); g.innerHTML = '';
    if (!k.group.length) g.textContent = k.batch ? 'The group has been cleared.' : 'Nobody has been drawn yet.';
    k.group.forEach((p) => {
      const d = document.createElement('div'); d.className = 'plRow';
      const n = document.createElement('span'); n.textContent = (p.online ? '● ' : '○ ') + p.name; n.style.color = p.online ? 'var(--teal-d)' : 'var(--muted)';
      const b = document.createElement('button'); b.className = 'btn small red'; b.textContent = 'Not here'; b.onclick = () => send({ t: 'kbReplace', id: p.id });
      d.append(n, b); g.appendChild(d);
    });
    $('kbHistPanel').classList.toggle('hidden', !k.history.length);
    const h = $('kbHist'); h.innerHTML = '';
    k.history.slice().reverse().forEach((x) => { const d = document.createElement('div'); d.style.cssText = 'margin-bottom:10px;line-height:1.45'; const t = document.createElement('b'); t.textContent = `Round ${x.batch}: `; d.append(t, x.names.join(', ')); h.appendChild(d); });
  }
  $('kbMagic').onclick = () => {
    const again = !!(H && H.kb && H.kb.group.length); // a group is still playing: ask first, so a second press (a toddler!) cannot quietly use up more guests
    if (again && !ask('A group is still playing. Draw ANOTHER group now? Those players are not told that the first group is cancelled. (Tap Cancel if you pressed by mistake.)')) return;
    $('kbMagic').disabled = true; $('kbMagic').textContent = '✨ The magic is happening… ✨';
    send({ t: 'kbMagic', size: +$('kbSize').value || 10, again });
  };
  $('kbOpen').onclick = () => send({ t: 'kbOpen', value: !(H && H.kb && H.kb.open) });
  $('kbClear').onclick = () => send({ t: 'kbClear' });
  $('kbAgain').onclick = () => { if (ask('Let everyone who registered be drawn again, including those who already had a turn?')) send({ t: 'kbAgain' }); };
  $('kbReset').onclick = () => { if (ask('Reset Kunte Bille? All registrations and earlier rounds are cleared.')) send({ t: 'kbReset' }); };

  // ---------- Countdown Stopper ----------
  const KIND = { stop: 'Stop the clock', colours: 'Colour order', digits: 'Number order' };
  let spoke = null;
  function paintCd() {
    const c = H && H.cd; if (!c) return;
    const r = c.running;
    $('cdState').textContent = r
      ? `Round ${r.id} is live: ${KIND[r.kind]}, ${r.level}${r.practice ? ', practice' : ''}${r.kind === 'stop' ? `. Target ${r.params.T.toFixed(r.params.step === 100 ? 1 : 2)}, counting down from ${r.params.S} s` : ''}. ${r.answered} guest${r.answered === 1 ? ' has' : 's have'} played so far.`
      : 'No round running. Pick a round below.';
    ['cdStop', 'cdCol', 'cdDig'].forEach((id) => { $(id).disabled = !!r; });
    $('cdEnd').disabled = !r;
    const L = $('cdLast'); L.innerHTML = '';
    if (!c.last) L.textContent = 'No rounds yet.';
    else {
      const x = c.last;
      const t = document.createElement('div'); t.innerHTML = '<b></b>'; t.firstChild.textContent = `Round ${x.rid}: ${KIND[x.kind]} (${x.level})${x.practice ? ', practice' : ''}`; L.appendChild(t);
      const ch = document.createElement('div'); ch.style.cssText = 'margin:6px 0;font-weight:800;color:var(--teal-d)';
      ch.textContent = x.champion ? `🏆 ${x.kind === 'stop' && !x.champion.exact ? 'Closest' : 'Champion'}: ${x.champion.name} · ${x.champion.detail}` : 'Nobody played.';
      L.appendChild(ch);
      L.appendChild(document.createTextNode(`${x.played} played · ${x.winnerCount} ${x.kind === 'stop' ? 'exact stops' : 'correct answers'}`));
      x.winners.forEach((w) => { const d = document.createElement('div'); d.textContent = `${w.name} · ${w.detail}`; L.appendChild(d); });
    }
    if (spoke === null) spoke = c.last ? c.last.rid : 0;
    else if (c.last && c.last.rid !== spoke) {
      spoke = c.last.rid;
      if ($('hSpeak').checked && c.last.champion) speak(`${c.last.champion.name}! ${c.last.kind === 'stop' && !c.last.champion.exact ? 'Closest to the number.' : 'Champion of this round.'} Congratulations!`, true);
    }
    const B = $('cdBoardH'); B.innerHTML = '';
    if (!c.board.length) B.textContent = 'No points yet. The champion of a round gets 3 points, everyone else who got it right 1.';
    c.board.forEach((b) => { const d = document.createElement('div'); d.className = 'hostPrize'; const a = document.createElement('span'); a.textContent = `${b.rank}. ${b.name}`; const p = document.createElement('span'); p.textContent = `${b.pts} pts`; d.append(a, p); B.appendChild(d); });
  }
  const startCd = (kind) => send({ t: 'cdStart', kind, level: $('cdLevel').value, practice: $('cdPractice').checked });
  $('cdStop').onclick = () => startCd('stop');
  $('cdCol').onclick = () => startCd('colours');
  $('cdDig').onclick = () => startCd('digits');
  $('cdEnd').onclick = () => send({ t: 'cdEnd' });
  $('cdReset').onclick = () => { if (ask('Reset all Countdown scores?')) send({ t: 'cdReset' }); };

  $('pinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    pin = $('pin').value.trim(); $('pinMsg').textContent = '';
    send({ t: 'hostAuth', pin });
  });

  function speak(n, raw) {
    if (!('speechSynthesis' in window)) return;
    const text = raw ? String(n) : (n < 10 ? `Number ${n}` : `${n}. ${String(n).split('').join(', ')}`);
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-IN'; u.rate = 0.85;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  $('hSpeak').addEventListener('change', (e) => { if (e.target.checked) speak('Voice is on', true); });

  function paint() {
    if (!S) return;
    $('hCur').textContent = S.current || '–';
    $('hPhase').textContent = { lobby: 'Waiting to start', running: 'Game running', paused: 'Paused', finished: 'Game over' }[S.phase];
    $('hCount').textContent = S.called.length;
    $('hAuto').checked = S.auto;
    $('hPauseWin').checked = S.pauseOnWin;
    $('bStart').textContent = S.phase === 'finished' ? 'Next game (new tickets)' : 'Start game';
    $('bStart').disabled = S.phase !== 'lobby' && S.phase !== 'finished';
    $('bPause').textContent = S.phase === 'paused' ? 'Resume' : 'Pause';
    $('bPause').disabled = S.phase !== 'running' && S.phase !== 'paused';
    $('bCall').disabled = S.phase !== 'running' && S.phase !== 'paused';
    $('bFinish').disabled = S.phase === 'finished';
    if (document.activeElement !== $('tSec')) $('tSec').value = S.intervalSec;
    const box = $('hPrizes'); box.innerHTML = '';
    $('prizeHint').classList.toggle('hidden', S.phase !== 'lobby');
    if (S.phase === 'lobby' && H && H.allPrizes) { // before the game: tick the prizes you have
      const on = new Set(S.prizes.map((p) => p.id));
      H.allPrizes.forEach((p) => {
        const l = document.createElement('label'); l.className = 'hostPrize'; l.style.justifyContent = 'flex-start';
        const c = document.createElement('input'); c.type = 'checkbox'; c.checked = on.has(p.id); c.dataset.id = p.id;
        c.style.cssText = 'width:20px;height:20px;margin-right:10px';
        c.onchange = () => send({ t: 'setPrizes', ids: [...box.querySelectorAll('input:checked')].map((x) => x.dataset.id) });
        const s = document.createElement('span'); s.textContent = p.name;
        l.append(c, s); box.appendChild(l);
      });
    } else S.prizes.forEach((p) => {
      const d = document.createElement('div'); d.className = 'hostPrize';
      const a = document.createElement('span'); a.textContent = p.name;
      const b = document.createElement('span'); b.textContent = p.winners.length ? '🏆 ' + p.winners.join(', ') : '–';
      d.append(a, b); box.appendChild(d);
    });
    const g = $('hBoard'); g.innerHTML = '';
    const called = new Set(S.called);
    for (let n = 1; n <= 90; n++) {
      const d = document.createElement('div');
      d.className = 'bn' + (called.has(n) ? ' on' : '') + (S.current === n ? ' cur' : '');
      d.textContent = n; g.appendChild(d);
    }
  }
  function paintHost() {
    $('hPlayers').textContent = H.players;
    $('hOnline').textContent = H.online;
    if (document.activeElement !== $('tMin')) $('tMin').value = H.targetMin;
    paintPlayers();
    if (S && S.phase === 'lobby') paint(); // the prize tick-boxes need the list of all prizes that arrives here
    $('hHistPanel').classList.toggle('hidden', !H.history.length);
    const hist = $('hHist'); hist.innerHTML = '';
    H.history.slice().reverse().forEach((g) => {
      const d = document.createElement('div'); d.style.cssText = 'margin-bottom:12px;line-height:1.45';
      const t = document.createElement('b'); t.textContent = `Game ${g.round}` + (g.over ? '' : ' (ended early)') + ` · ${g.numbers} numbers`;
      d.appendChild(t);
      if (!g.prizes.length) d.appendChild(document.createElement('div')).textContent = 'No winners';
      g.prizes.forEach((p) => { const r = document.createElement('div'); r.textContent = `${p.name}: ${p.winners.join(', ')}`; d.appendChild(r); });
      hist.appendChild(d);
    });
    const box = $('hLog'); box.innerHTML = '';
    if (!H.log.length) box.textContent = 'No claims yet.';
    H.log.slice().reverse().forEach((l) => {
      const d = document.createElement('div'); d.className = l.ok ? 'ok' : 'no';
      d.textContent = new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '  ' + (l.ok ? '🏆 ' : '✗ ') + l.text;
      box.appendChild(d);
    });
  }
  function paintPlayers() {
    const q = $('pSearch').value.trim().toLowerCase();
    const box = $('pList'); box.innerHTML = '';
    const rows = H.list.filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 60);
    if (!rows.length) { box.textContent = q ? 'No guest with that name.' : 'No guests yet.'; return; }
    rows.forEach((p) => {
      const d = document.createElement('div'); d.className = 'plRow';
      const n = document.createElement('span');
      n.textContent = (p.online ? '● ' : '○ ') + p.name + (p.late ? '  (joined late)' : '');
      n.style.color = p.online ? 'var(--teal-d)' : 'var(--muted)';
      const b = document.createElement('button'); b.className = 'btn small red'; b.textContent = 'Remove';
      b.onclick = () => { if (confirm(`Remove ${p.name} from the game? They will need to join again.`)) send({ t: 'kick', id: p.id }); };
      d.append(n, b); box.appendChild(d);
    });
  }
  $('pSearch').addEventListener('input', () => { if (H) paintPlayers(); });

  function tick() {
    if (S) {
      let t = '', e = '';
      if (S.phase === 'running' && S.nextInMs !== null) {
        const left = Math.max(0, Math.ceil((S.nextInMs - (Date.now() - stateAt)) / 1000));
        t = `Next number in ${left}s`;
      } else if (S.phase === 'running') t = 'Manual mode: tap "Call next number"';
      else if (S.phase === 'paused') t = 'Paused. Tap Resume when you are ready.';
      $('hNext').textContent = t;
      if ((S.phase === 'running' || S.phase === 'paused') && H) {
        const remaining = Math.max(0, H.expectedCalls - S.called.length);
        const unwon = S.prizes.filter((p) => !p.won).length;
        const secs = remaining * S.intervalSec + unwon * H.holdSec;
        const mins = Math.round(secs / 60);
        e = remaining ? `Estimated finish: about ${mins} min from now` : 'Should finish any moment now';
      }
      $('hEst').textContent = e;
    }
    setTimeout(tick, 500);
  }

  const ask = (msg) => confirm(msg);
  $('bStart').onclick = () => send({ t: S && S.phase === 'finished' ? 'newRound' : 'start' });
  $('bPause').onclick = () => send({ t: S && S.phase === 'paused' ? 'unpause' : 'pause' });
  $('bCall').onclick = () => send({ t: 'callNow' });
  $('hAuto').onchange = (e) => send({ t: 'setAuto', value: e.target.checked });
  $('hPauseWin').onchange = (e) => send({ t: 'setPauseOnWin', value: e.target.checked });
  $('bTarget').onclick = () => send({ t: 'setTarget', value: +$('tMin').value });
  $('bSec').onclick = () => send({ t: 'setInterval', value: +$('tSec').value });
  $('bFinish').onclick = () => { if (ask('End this game now? Prizes nobody has won yet stay unawarded. Afterwards you can start the next game.')) send({ t: 'finish' }); };
  $('bRound').onclick = () => { if (ask('Abandon this game and start a new one? Everyone gets a fresh ticket and the numbers are cleared. The winners so far are saved under "Earlier games".')) send({ t: 'newRound' }); };
  $('bReset').onclick = () => { if (ask('Reset EVERYTHING? All players will have to join again.')) send({ t: 'resetAll' }); };

  // keep the host screen awake so spoken numbers never stop, and reconnect quickly after a signal drop
  let lock = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch { /* ignore */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (authed) keepAwake();
    if (!ws || ws.readyState > 1) connect();
  });
  setInterval(() => { send({ t: 'ping' }); }, 15000);

  connect();
  tick();
})();

