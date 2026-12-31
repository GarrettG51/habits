// Pure data logic: no DOM, no storage. Used by app.js and by test/logic.test.js.
(function (root) {
  const COLORS = 8;
  const p2 = n => String(n).padStart(2, '0');
  // Days are local-calendar strings (YYYY-MM-DD), so travel or DST never moves old entries.
  const dayKey = d => { d = new Date(d); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const toDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const addDays = (k, n) => { const d = toDate(k); d.setDate(d.getDate() + n); return dayKey(d); };
  const weekStart = k => addDays(k, -toDate(k).getDay());
  const isDay = k => typeof k === 'string' && /^\d{4}-\d\d-\d\d$/.test(k) && dayKey(toDate(k)) === k;

  const fresh = () => ({
    version: 1, habits: [], sessions: [], timer: null, lastBackup: null,
    settings: { focus: 25, break: 5, sound: true, tone: false, toneVol: .5 },
  });

  // The goal is stored with the day it took effect, so changing it doesn't rewrite history.
  function goalOn(h, day) {
    let g = h.goals[0].min;
    for (const x of h.goals) if (x.from <= day) g = x.min;
    return g;
  }
  function setGoal(h, min, today) {
    if (goalOn(h, today) === min) return;
    h.goals = h.goals.filter(g => g.from < today);
    h.goals.push({ from: today, min });
  }

  // { all: Map(day -> secs), by: { habitId: Map(day -> secs) } }
  function index(state) {
    const all = new Map(), by = {};
    for (const h of state.habits) by[h.id] = new Map();
    for (const s of state.sessions) {
      all.set(s.day, (all.get(s.day) || 0) + s.secs);
      const m = by[s.habit]; if (m) m.set(s.day, (m.get(s.day) || 0) + s.secs);
    }
    return { all, by };
  }

  const met = (h, days, k) => (days.get(k) || 0) >= goalOn(h, k) * 60;

  function streaks(h, days, today) {
    let current = 0, k = met(h, days, today) ? today : addDays(today, -1);
    while (met(h, days, k)) { current++; k = addDays(k, -1); }
    let best = 0, run = 0, prev = null;
    for (const d of [...days.keys()].sort()) {
      if (!met(h, days, d)) continue;
      run = prev && addDays(prev, 1) === d ? run + 1 : 1;
      prev = d; best = Math.max(best, run);
    }
    return { current, best };
  }

  // 0 none, 1 under half, 2 under goal, 3 goal met, 4 double the goal
  function heatLevel(secs, goalMin) {
    if (!secs) return 0;
    const r = secs / (goalMin * 60);
    return r >= 2 ? 4 : r >= 1 ? 3 : r >= .5 ? 2 : 1;
  }

  // Buckets for the trend chart, oldest first.
  function series(days, unit, today) {
    const out = [], sum = (a, b) => { let t = 0; for (let k = a; k <= b; k = addDays(k, 1)) t += days.get(k) || 0; return t; };
    if (unit === 'day') for (let i = 29; i >= 0; i--) { const k = addDays(today, -i); out.push({ from: k, to: k, secs: days.get(k) || 0 }); }
    if (unit === 'week') for (let i = 11; i >= 0; i--) { const a = addDays(weekStart(today), -7 * i), b = addDays(a, 6); out.push({ from: a, to: b, secs: sum(a, b) }); }
    if (unit === 'month') { const t = toDate(today); for (let i = 11; i >= 0; i--) {
      const a = dayKey(new Date(t.getFullYear(), t.getMonth() - i, 1, 12)), b = dayKey(new Date(t.getFullYear(), t.getMonth() - i + 1, 0, 12));
      out.push({ from: a, to: b, secs: sum(a, b) }); } }
    return out;
  }

  // 1 XP per focused minute. Level 2 at 1 h, 3 at 3 h, 4 at 6 h, 10 at 45 h.
  const levelFloor = l => 30 * l * (l - 1);
  function level(totalSecs) {
    const xp = Math.floor(totalSecs / 60), l = Math.floor((1 + Math.sqrt(1 + 4 * xp / 30)) / 2);
    return { level: l, xp, into: xp - levelFloor(l), need: levelFloor(l + 1) - levelFloor(l) };
  }

  const elapsedMs = (t, now) => t.durMs - (t.pausedLeft != null ? t.pausedLeft : Math.max(0, t.endsAt - now));

  // Focus tone: [minute, left Hz, right Hz] over a 25 minute session, straight lines in between.
  // The beat you hear is right minus left. Other session lengths stretch or squeeze the same curve.
  const TONE = [
    [0, 156.8, 170.2],   // 13.4 Hz beat
    [3.5, 140, 150],     // 10 Hz, the baseline
    [6, 140, 150],
    [7, 150, 161],       // 11 Hz, reached over one minute
    [11, 150, 161],
    [12, 140, 150],      // back to baseline
    [16, 140, 150],
    [17, 150, 161],      // 11 Hz again
    [23, 150, 161],      // then slowly back to the start
    [25, 156.8, 170.2],
  ];
  // The rest of the curve from a point in the session (0 to 1): [seconds from now, left, right]
  function toneFrom(frac, totalSecs) {
    const m = Math.min(1, Math.max(0, frac)) * 25, i = Math.max(1, TONE.findIndex(p => p[0] >= m)), a = TONE[i - 1], b = TONE[i], r = (m - a[0]) / (b[0] - a[0]);
    return [[0, a[1] + (b[1] - a[1]) * r, a[2] + (b[2] - a[2]) * r], ...TONE.slice(i).filter(p => p[0] > m).map(p => [(p[0] - m) / 25 * totalSecs, p[1], p[2]])];
  }

  const num = (v, lo, hi, dflt) => Number.isFinite(v) && v >= lo && v <= hi ? v : dflt;
  // Turns any parsed JSON into a safe state, or throws with a message for the person.
  function clean(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.habits) || !Array.isArray(raw.sessions))
      throw new Error('This file is not a backup from this app.');
    if (raw.version > 1) throw new Error('This backup comes from a newer version of the app. Update the app first.');
    const out = fresh(), ids = new Set(), sids = new Set(), okId = v => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
    for (const h of raw.habits) {
      if (!h || !okId(h.id) || ids.has(h.id) || typeof h.name !== 'string') throw new Error('This backup has a damaged habit in it, so nothing was changed.');
      const goals = (Array.isArray(h.goals) ? h.goals : []).filter(g => g && isDay(g.from) && num(g.min, 1, 1440, 0))
        .map(g => ({ from: g.from, min: g.min })).sort((a, b) => a.from < b.from ? -1 : 1);
      ids.add(h.id);
      out.habits.push({ id: h.id, name: h.name.slice(0, 60), color: Number.isInteger(h.color) ? num(h.color, 0, COLORS - 1, 0) : 0,
        goals: goals.length ? goals : [{ from: '2000-01-01', min: 30 }], archived: !!h.archived });
    }
    for (const s of raw.sessions) {
      if (!s || !okId(s.id) || !ids.has(s.habit) || !isDay(s.day) || !num(s.secs, 1, 86400, 0)) throw new Error('This backup has a damaged session in it, so nothing was changed.');
      if (sids.has(s.id)) continue;
      sids.add(s.id);
      out.sessions.push({ id: s.id, habit: s.habit, day: s.day, secs: Math.round(s.secs), at: num(s.at, 0, 1e14, null), src: s.src === 'timer' ? 'timer' : 'manual' });
    }
    const c = raw.settings || {};
    out.settings = { focus: num(c.focus, 1, 180, 25), break: num(c.break, 1, 60, 5), sound: c.sound !== false, tone: c.tone === true, toneVol: num(c.toneVol, 0, 1, .5) };
    out.lastBackup = num(raw.lastBackup, 0, 1e14, null);
    return out;
  }
  function merge(cur, inc) {
    const h = new Set(cur.habits.map(x => x.id)), s = new Set(cur.sessions.map(x => x.id));
    return { ...cur, habits: [...cur.habits, ...inc.habits.filter(x => !h.has(x.id))], sessions: [...cur.sessions, ...inc.sessions.filter(x => !s.has(x.id))] };
  }

  const api = { COLORS, dayKey, toDate, addDays, weekStart, isDay, fresh, goalOn, setGoal, index, met, streaks, heatLevel, series, level, toneFrom, elapsedMs, clean, merge };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(this);
