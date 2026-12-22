'use strict';
// The two games that sit beside Housie in the portal:
//   Kunte Bille      guests register, the host's magic button draws who plays each round
//   Countdown Stopper  quick rounds for everyone at once: stop the clock exactly, or repeat a colour / number order
// Everything here is decided by the server; phones only show things and report what the player did.
const { rint } = require('./lib');

function createGames({ players, wss, send, FAST, save, saveNow, markDirty }) {
  const DRAW_MS = FAST ? 60 : 3000;          // the "magic is happening" build-up before names appear
  const STOP_READY = FAST ? 100 : 3000;      // 3-2-1 before the clock starts
  const STOP_GRACE = FAST ? 600 : 6000;      // time after the clock reaches zero for slow phones
  const MEM_READY = FAST ? 100 : 2000;
  const MEM_SHOW = FAST ? 40 : 700;          // each colour / number is shown this long
  const MEM_GAP = FAST ? 20 : 250;
  const MEM_ANSWER = FAST ? 1500 : 15000;    // time to answer once the sequence has been shown
  const S_MIN = FAST ? 3 : 8, S_MAX = FAST ? 4 : 15; // how many seconds the clock counts down from
  const COLOURS = 4;                         // red, green, blue, yellow (phones also show names and shapes)

  const nameOf = (t) => (players.get(t) || {}).name || '?';
  const note = (ws, text) => send(ws, { t: 'hostNote', text });
  const toInt = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : NaN; };

  // ============ Kunte Bille ============
  const KB = { open: true, size: 10, registered: new Set(), played: new Set(), chosen: [], batch: 0, drawing: false, history: [] };
  let kbTimer = null;
  const pool = (exclude) => [...KB.registered].filter((t) => players.has(t) && !KB.played.has(t) && !(exclude || []).includes(t));
  const kbShared = () => ({ t: 'kb', open: KB.open, drawing: KB.drawing, batch: KB.batch, registered: KB.registered.size, waiting: pool().length, group: KB.chosen.map(nameOf) });
  const kbFor = (token, sh) => ({ ...sh, me: KB.chosen.includes(token) ? 'picked' : KB.registered.has(token) ? 'in' : 'out' });
  function kbBroadcast() {
    const sh = kbShared();
    for (const ws of wss.clients) if (ws.token && ws.readyState === 1) send(ws, kbFor(ws.token, sh));
    markDirty();
  }
  function draw(size, exclude) { // fair random pick, nobody twice
    const p = pool(exclude), out = [];
    for (let i = 0; i < size && p.length; i++) out.push(p.splice(rint(p.length), 1)[0]);
    return out;
  }
  function kbHost(ws, msg) {
    switch (msg.t) {
      case 'kbOpen':
        KB.open = !!msg.value; break;
      case 'kbMagic': {
        if (KB.drawing) return;
        const size = Math.max(1, Math.min(100, toInt(msg.size) || KB.size));
        KB.size = size;
        if (!pool().length) return note(ws, KB.registered.size ? 'Everyone who registered has already had a turn. Tap "New cycle" to let everyone be drawn again.' : 'Nobody has registered yet.');
        // a group is still playing: a second press (a toddler on a big button!) must not quietly draw more guests out of the pool
        if (KB.chosen.length && msg.again !== true) return note(ws, 'A group is still playing. Tap "Round finished: clear the group" first, or confirm to draw another group.');
        KB.drawing = true;
        kbBroadcast();
        kbTimer = setTimeout(() => {
          kbTimer = null; KB.drawing = false;
          const picks = draw(size);
          KB.batch++; KB.chosen = picks;
          picks.forEach((t) => KB.played.add(t));
          KB.history.push({ batch: KB.batch, names: picks.map(nameOf) });
          if (KB.history.length > 60) KB.history.shift();
          saveNow(); kbBroadcast();
        }, DRAW_MS);
        return;
      }
      case 'kbReplace': { // a chosen guest is not around: draw someone else in their place
        const gone = [...players.values()].find((p) => p.id === msg.id);
        if (!gone || !KB.chosen.includes(gone.token)) return;
        KB.chosen = KB.chosen.filter((t) => t !== gone.token);
        KB.played.delete(gone.token); // they did not play, so they stay in the draw for a later round
        const [rep] = draw(1, [gone.token]);
        if (rep) { KB.chosen.push(rep); KB.played.add(rep); }
        const h = KB.history[KB.history.length - 1];
        if (h && h.batch === KB.batch) h.names = KB.chosen.map(nameOf);
        break;
      }
      case 'kbClear': KB.chosen = []; break;           // this round is over
      case 'kbAgain': KB.played.clear(); break;        // new cycle: everyone can be drawn again
      case 'kbReset':
        clearTimeout(kbTimer); kbTimer = null;
        Object.assign(KB, { drawing: false, batch: 0, chosen: [], history: [] }); KB.registered.clear(); KB.played.clear();
        break;
      default: return;
    }
    save(); kbBroadcast();
  }
  function kbReg(ws, msg) {
    const t = ws.token;
    if (!players.has(t)) return;
    if (msg.on) { if (KB.open) KB.registered.add(t); }
    else { KB.registered.delete(t); KB.played.delete(t); KB.chosen = KB.chosen.filter((x) => x !== t); }
    save(); markDirty();
    send(ws, kbFor(t, kbShared()));
  }

  // ============ Countdown Stopper ============
  const CD = { rid: 0, round: null, timer: null, scores: new Map() }; // scores: token -> { pts, champs }
  const cdOpen = () => CD.round && !CD.round.closed;
  const level = (v) => (['easy', 'normal', 'hard'].includes(v) ? v : 'easy'); // Easy when nothing is said: tenths of a second give a crowd plenty of exact stops
  const fmt = (ms, step) => (Math.floor(ms / step) * step / 1000).toFixed(step === 100 ? 1 : 2);

  function makeRound(kind, lv, practice) {
    const r = { id: ++CD.rid, kind, level: lv, practice: !!practice, startedAt: Date.now(), closed: false, resp: new Map(), seq: 0 };
    if (kind === 'stop') {
      const S = S_MIN + rint(S_MAX - S_MIN + 1);                // counts down from S seconds
      const lo = FAST ? 1 : 2;
      const T = lo + rint(S - 2 - lo + 1);                      // stop it at T seconds: always at least 2 s into the count
      r.params = { S, T, step: lv === 'easy' ? 100 : 10, blind: lv === 'hard', ready: STOP_READY };
      r.closeAt = r.startedAt + STOP_READY + S * 1000 + STOP_GRACE;
    } else {
      const n = lv === 'easy' ? 3 : lv === 'hard' ? 5 : 4;
      const range = kind === 'colours' ? COLOURS : 10;
      r.params = { items: Array.from({ length: n }, () => rint(range)), show: MEM_SHOW, gap: MEM_GAP, ready: MEM_READY };
      r.closeAt = r.startedAt + MEM_READY + n * (MEM_SHOW + MEM_GAP) + MEM_ANSWER;
    }
    return r;
  }
  const roundMsg = (r, token) => ({ t: 'cdRound', id: r.id, kind: r.kind, level: r.level, practice: r.practice, params: r.params, left: Math.max(0, r.closeAt - Date.now()), done: !!(token && r.resp.has(token)) });

  function cdHost(ws, msg) {
    switch (msg.t) {
      case 'cdStart': {
        if (cdOpen()) return note(ws, 'A round is still running. Wait for it to finish, or tap "End round now".');
        const kind = ['stop', 'colours', 'digits'].includes(msg.kind) ? msg.kind : null;
        if (!kind) return;
        CD.round = makeRound(kind, level(msg.level), msg.practice);
        CD.timer = setTimeout(cdClose, Math.max(0, CD.round.closeAt - Date.now()));
        for (const c of wss.clients) if (c.token && c.readyState === 1) send(c, roundMsg(CD.round, c.token));
        markDirty();
        return;
      }
      case 'cdEnd': cdClose(); return;
      case 'cdReset': CD.scores.clear(); CD.round = cdOpen() ? CD.round : null; save(); markDirty(); return;
      default: return;
    }
  }

  function cdPlayer(ws, msg) {
    const r = CD.round, t = ws.token, now = Date.now();
    const ack = (o) => send(ws, { t: 'cdAck', rid: r ? r.id : 0, ...o });
    if (!players.has(t)) return;
    if (!r || r.closed || msg.rid !== r.id || now > r.closeAt) return ack({ ok: false, text: 'That round is over. The next one is coming!' });
    if (r.resp.has(t)) return ack({ ok: false, text: 'You have already played this round.' });
    let ms = toInt(msg.ms);
    if (!Number.isFinite(ms) || ms < 0) return;
    if (ms > now - r.startedAt + 1000) return ack({ ok: false, text: 'That time does not look right. Please try the next round.' }); // cannot have counted longer than the round has existed
    if (msg.t === 'cdStop' && r.kind === 'stop') {
      const { S, T, step } = r.params;
      ms = Math.min(ms, S * 1000);
      const h = Math.floor((S * 1000 - ms) / step);             // exactly what the phone showed
      const exact = h === (T * 1000) / step;
      const err = Math.abs(ms - ((S - T) * 1000 - (step - 1) / 2)); // distance from the middle of the exact moment (whole milliseconds E-step+1 ... E)
      const shown = fmt(S * 1000 - ms, step);
      r.resp.set(t, { ms, exact, err, shown, ok: exact, seq: r.seq++, off: Math.abs(h * step - T * 1000) / 1000 });
      ack({ ok: true, shown, exact, off: Math.abs(h * step - T * 1000) / 1000 });
    } else if (msg.t === 'cdAnswer' && r.kind !== 'stop') {
      const a = msg.ans, want = r.params.items;
      if (!Array.isArray(a) || a.length > want.length) return;
      const correct = a.length === want.length && a.every((v, i) => v === want[i]);
      r.resp.set(t, { ms, ok: correct, seq: r.seq++ });
      ack({ ok: true, correct });
    } else return;
    markDirty();
  }

  function leaderboard() { // everyone with points, best first, with shared ranks for ties
    const rows = [...CD.scores.entries()].filter(([t, s]) => s.pts > 0 && players.has(t)).map(([t, s]) => ({ token: t, name: nameOf(t), pts: s.pts, champs: s.champs }));
    rows.sort((a, b) => b.pts - a.pts || b.champs - a.champs || a.name.localeCompare(b.name));
    rows.forEach((x) => { x.rank = 1 + rows.filter((y) => y.pts > x.pts).length; });
    return rows;
  }
  const you = (token, board, roundPts) => {
    const mine = board.find((b) => b.token === token);
    return { total: mine ? mine.pts : 0, rank: mine ? mine.rank : 0, ranked: board.length, got: roundPts.get(token) || 0 };
  };

  function cdClose() {
    const r = CD.round;
    if (!r || r.closed) return;
    r.closed = true;
    clearTimeout(CD.timer);
    const rows = [...r.resp.entries()].map(([token, v]) => ({ token, ...v }));
    const ranked = r.kind === 'stop' ? rows.sort((a, b) => a.err - b.err || a.seq - b.seq) : rows.filter((x) => x.ok).sort((a, b) => a.ms - b.ms || a.seq - b.seq);
    const winners = r.kind === 'stop' ? ranked.filter((x) => x.exact) : ranked; // stopping exactly / answering correctly wins; with no exact stop, the closest still takes the round
    const champion = ranked[0] || null;
    const pts = new Map();
    if (!r.practice && champion) {
      pts.set(champion.token, 3);
      winners.forEach((w) => { if (w.token !== champion.token) pts.set(w.token, 1); });
      for (const [t, p] of pts) { const s = CD.scores.get(t) || { pts: 0, champs: 0 }; s.pts += p; if (t === champion.token) s.champs++; CD.scores.set(t, s); }
    }
    const detail = (x) => (r.kind === 'stop' ? (x.exact ? `${x.shown} · exact!` : `${x.shown} · ${x.off.toFixed(2)} s off`) : `${(x.ms / 1000).toFixed(1)} s`);
    const board = leaderboard();
    r.result = {
      t: 'cdResult', rid: r.id, kind: r.kind, level: r.level, practice: r.practice, params: r.params,
      champion: champion ? { name: nameOf(champion.token), detail: detail(champion), exact: r.kind === 'stop' ? champion.exact : true } : null,
      winners: winners.slice(0, 5).map((x) => ({ name: nameOf(x.token), detail: detail(x) })),
      winnerCount: winners.length, played: rows.length,
      board: board.slice(0, 10).map((b) => ({ name: b.name, pts: b.pts, rank: b.rank })),
    };
    r.places = new Map(ranked.map((x, i) => [x.token, i + 1]));
    r.points = pts;
    r.boardAll = board;
    for (const c of wss.clients) if (c.token && c.readyState === 1) send(c, resultFor(r, c.token));
    saveNow(); markDirty();
  }
  function resultFor(r, token) {
    const mine = r.resp.get(token);
    return { ...r.result, you: { ...you(token, r.boardAll, r.points), played: !!mine, ok: !!(mine && mine.ok), place: r.places.get(token) || 0, detail: mine && r.kind === 'stop' ? `${mine.shown}` : '' } };
  }

  // ============ hooks used by the server ============
  return {
    onWelcome(ws, p) {
      send(ws, kbFor(p.token, kbShared()));
      if (cdOpen()) send(ws, roundMsg(CD.round, p.token));
      else if (CD.round && CD.round.result) send(ws, resultFor(CD.round, p.token));
    },
    onMessage(ws, msg) {
      if (msg.t === 'kbReg') kbReg(ws, msg);
      else if (msg.t === 'cdStop' || msg.t === 'cdAnswer') cdPlayer(ws, msg);
    },
    onHostCommand(ws, msg) {
      if (msg.t.startsWith('kb')) kbHost(ws, msg);
      else if (msg.t.startsWith('cd')) cdHost(ws, msg);
    },
    hostInfo(live) {
      const r = CD.round;
      return {
        kb: {
          open: KB.open, size: KB.size, drawing: KB.drawing, batch: KB.batch, registered: KB.registered.size, waiting: pool().length,
          group: KB.chosen.map((t) => ({ id: (players.get(t) || {}).id, name: nameOf(t), online: live.has(t) })), history: KB.history.slice(-8),
        },
        cd: {
          running: cdOpen() ? { id: r.id, kind: r.kind, level: r.level, practice: r.practice, answered: r.resp.size, left: Math.max(0, r.closeAt - Date.now()), params: r.params } : null,
          last: r && r.result ? r.result : null,
          board: leaderboard().slice(0, 10).map((b) => ({ name: b.name, pts: b.pts, rank: b.rank })),
        },
      };
    },
    onKick(token) {
      KB.registered.delete(token); KB.played.delete(token); KB.chosen = KB.chosen.filter((t) => t !== token);
      CD.scores.delete(token);
      kbBroadcast();
    },
    onReset() {
      clearTimeout(kbTimer); kbTimer = null; clearTimeout(CD.timer);
      Object.assign(KB, { drawing: false, batch: 0, chosen: [], history: [], open: true }); KB.registered.clear(); KB.played.clear();
      CD.round = null; CD.scores.clear();
    },
    resync: kbBroadcast,
    snapshot() {
      return { kb: { open: KB.open, size: KB.size, registered: [...KB.registered], played: [...KB.played], chosen: KB.chosen, batch: KB.batch, history: KB.history }, cd: { rid: CD.rid, scores: [...CD.scores.entries()] } };
    },
    restore(d) {
      if (!d) return;
      if (d.kb) {
        Object.assign(KB, { open: d.kb.open !== false, size: d.kb.size || 10, chosen: d.kb.chosen || [], batch: d.kb.batch || 0, history: d.kb.history || [] });
        KB.registered = new Set((d.kb.registered || []).filter((t) => players.has(t)));
        KB.played = new Set((d.kb.played || []).filter((t) => players.has(t)));
        KB.chosen = KB.chosen.filter((t) => players.has(t));
      }
      if (d.cd) { CD.rid = d.cd.rid || 0; CD.scores = new Map((d.cd.scores || []).filter(([t]) => players.has(t))); }
    },
  };
}

module.exports = { createGames };
