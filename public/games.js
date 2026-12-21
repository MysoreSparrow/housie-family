(() => {
  'use strict';
  // ---- add a new game here: one entry per icon on the hub ----
  // status 'live' opens href; 'soon' shows a greyed "Coming soon" tile.
  const GAMES = [
    { id: 'housie', icon: '🎟️', name: 'Housie', kn: 'ಹೌಸಿ', href: '/', status: 'live' },
    { id: 'more', icon: '🎈', name: 'More games', kn: 'ಇನ್ನಷ್ಟು ಆಟಗಳು', status: 'soon' },
  ];
  // The name typed here is shared with every game (Housie reads the same saved key).
  const KEY = 'housie.name';
  const $ = (id) => document.getElementById(id);
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || ''; } catch { return ''; } };
  const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode: name just isn't remembered */ } };
  const clean = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);

  function tile(g) {
    const el = document.createElement(g.status === 'live' ? 'a' : 'div');
    el.className = 'gameTile' + (g.status === 'live' ? '' : ' soon');
    if (g.status === 'live') el.href = g.href;
    const ic = document.createElement('span'); ic.className = 'ic'; ic.textContent = g.icon;
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = g.name;
    const kn = document.createElement('span'); kn.className = 'kn'; kn.textContent = g.kn;
    el.append(ic, nm, kn);
    if (g.status !== 'live') { const t = document.createElement('span'); t.className = 'tag'; t.textContent = 'Coming soon'; el.appendChild(t); }
    return el;
  }
  function show() {
    const name = read();
    $('nameForm').classList.toggle('hidden', !!name);
    $('picker').classList.toggle('hidden', !name);
    if (!name) { $('hubName').focus(); return; }
    $('who').textContent = name;
    const grid = $('grid'); grid.innerHTML = '';
    GAMES.forEach((g) => grid.appendChild(tile(g)));
  }
  $('nameForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const n = clean($('hubName').value);
    if (!n) { $('nameMsg').textContent = 'Please type your name.'; return; }
    write(n); show();
  });
  $('changeName').addEventListener('click', () => { write(''); $('hubName').value = ''; show(); });
  $('hubName').value = '';
  show();
})();
