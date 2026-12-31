// Pure data logic: no DOM, no storage. Used by app.js and by test/logic.test.js.
(function (root) {
  const COLORS = 8, LOOKS = ['classic', 'sand', 'rosewood', 'sage', 'lake', 'forest'];
  const p2 = n => String(n).padStart(2, '0');
  // Days are local-calendar strings (YYYY-MM-DD), so travel or DST never moves old entries.
  const dayKey = d => { d = new Date(d); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const toDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const addDays = (k, n) => { const d = toDate(k); d.setDate(d.getDate() + n); return dayKey(d); };
  const weekStart = k => addDays(k, -toDate(k).getDay());
  const isDay = k => typeof k === 'string' && /^\d{4}-\d\d-\d\d$/.test(k) && dayKey(toDate(k)) === k;

  const fresh = () => ({
    version: 5, habits: [], projects: [], sessions: [], checks: [], tasks: [], taskLog: [], timer: null, lastBackup: null,
    settings: { focus: 25, break: 5, sound: true, tone: false, toneVol: .5, look: 'sage' },
  });

  // Saves from before check-offs and tasks (version 1) schedules (version 2) or projects (version 3) lack the newer fields.
  const upgrade = s => ({ ...s, version: 5, settings: { ...s.settings, look: s.version >= 5 ? s.settings.look : 'sage' }, projects: s.projects || [], checks: s.checks || [], tasks: (s.tasks || []).map(t => ({ ...t, days: t.days || (t.due ? [toDate(t.due).getDay()] : []) })), taskLog: s.taskLog || [], habits: s.habits.map(h => ({ ...h, kind: h.kind || 'time', plans: h.plans || [{ from: '2000-01-01', rep: 'daily', days: [], every: 2 }] })) });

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

  // all: day -> secs, by: habit -> (day -> secs), done: habit -> checked days (projects log time under their own id, like habits), checks: day -> number of check-offs
  function index(state) {
    const all = new Map(), by = {}, done = {}, checks = new Map();
    for (const h of state.habits) { by[h.id] = new Map(); done[h.id] = new Set(); }
    for (const p of state.projects || []) by[p.id] = new Map();
    for (const c of state.checks || []) { done[c.habit]?.add(c.day); checks.set(c.day, (checks.get(c.day) || 0) + 1); }
    for (const s of state.sessions) {
      all.set(s.day, (all.get(s.day) || 0) + s.secs);
      const m = by[s.habit]; if (m) m.set(s.day, (m.get(s.day) || 0) + s.secs);
    }
    return { all, by, done, checks };
  }

  // A day counts if it was checked off or its minutes were reached, so switching a habit's kind keeps its history.
  const NONE = new Set();
  const met = (h, days, k, done = NONE) => done.has(k) || (days.get(k) || 0) >= goalOn(h, k) * 60;
  const metDays = (h, days, done = NONE) => new Map([...new Set([...days.keys(), ...done])].filter(k => met(h, days, k, done)).map(k => [k, 1]));

  // Schedules are dated like goals: plans = [{ from, rep: daily | weekly | custom, days: [0-6, Sunday first], every }].
  const cleanDays = v => [...new Set(Array.isArray(v) ? v : [])].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  function planOn(h, day) {
    let p = h.plans[0];
    for (const x of h.plans) if (x.from <= day) p = x;
    return p;
  }
  function setPlan(h, { rep, days, every }, today) {
    const now = planOn(h, today), next = { from: today, rep, days, every };
    if (now.rep === rep && (rep !== 'weekly' || now.days.join() === days.join()) && (rep !== 'custom' || now.every === every)) return;
    h.plans = [...h.plans.filter(p => p.from < today), next];
  }
  const offWeekday = (p, k) => p.rep === 'weekly' && !p.days.includes(toDate(k).getDay());

  // Walks a habit from its first completed day to today. state: day -> done | missed | off.
  // Only a missed scheduled day ends a streak. An open today is neither missed nor done.
  function track(h, days, done, today) {
    const ok = metDays(h, days, done), state = new Map(), keys = [...ok.keys()].sort();
    let run = 0, best = 0, last = null, slot = null; // slot: last day the every-N-days count was used up, by doing or missing it
    const gap = (a, k, n) => a === null || addDays(a, n) <= k;
    for (let k = keys[0]; k && k <= today; k = addDays(k, 1)) {
      const p = planOn(h, k);
      if (ok.has(k)) { state.set(k, 'done'); run++; best = Math.max(best, run); last = slot = k; continue; }
      const off = p.rep === 'custom' ? !gap(slot, k, p.every) : offWeekday(p, k);
      if (off) state.set(k, 'off');
      else if (k < today) { state.set(k, 'missed'); run = 0; slot = k; }
    }
    const p = planOn(h, today), doneToday = ok.has(today);
    const due = !doneToday && (p.rep === 'custom' ? gap(last, today, p.every) : !offWeekday(p, today));
    let next = null;
    if (!due && !doneToday) { next = p.rep === 'custom' ? addDays(last, p.every) : addDays(today, 1); while (offWeekday(p, next)) next = addDays(next, 1); }
    return { ok, state, current: run, best, doneToday, due, next };
  }
  const isOff = (h, tr, k) => tr.state.has(k) ? tr.state.get(k) === 'off' : !tr.ok.has(k) && offWeekday(planOn(h, k), k);
  function recent(tr, today, n) { // completed and scheduled days among the last n
    let hit = 0, all = 0;
    for (let i = 0; i < n; i++) { const s = tr.state.get(addDays(today, -i)); if (s === 'done') hit++; if (s === 'done' || s === 'missed') all++; }
    return { hit, all };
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

  // rep: none, daily, weekly on chosen days (both keep their calendar rhythm) or custom (every N days, counted from when it was done).
  function nextDue(t, today) {
    if (t.rep === 'custom') return addDays(today, t.every);
    let d = addDays(t.due > today ? t.due : today, 1);
    while (offWeekday(t, d)) d = addDays(d, 1);
    return d;
  }
  function completeTask(state, id, today, logId) {
    const t = state.tasks.find(x => x.id === id); if (!t || t.done) return;
    state.taskLog.push({ id: logId, task: id, day: today, due: t.due });
    if (t.rep === 'none') t.done = today; else t.due = nextDue(t, today);
  }
  function undoTask(state, logId) {
    const i = state.taskLog.findIndex(x => x.id === logId); if (i < 0) return;
    const [log] = state.taskLog.splice(i, 1), t = state.tasks.find(x => x.id === log.task);
    if (t && !state.taskLog.slice(i).some(x => x.task === t.id)) { t.due = log.due; t.done = null; }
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
    if (raw.version > 5) throw new Error('This backup comes from a newer version of the app. Update the app first.');
    const out = fresh(), ids = new Set(), sids = new Set(), okId = v => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
    for (const h of raw.habits) {
      if (!h || !okId(h.id) || ids.has(h.id) || typeof h.name !== 'string') throw new Error('This backup has a damaged habit in it, so nothing was changed.');
      const goals = (Array.isArray(h.goals) ? h.goals : []).filter(g => g && isDay(g.from) && num(g.min, 1, 1440, 0))
        .map(g => ({ from: g.from, min: g.min })).sort((a, b) => a.from < b.from ? -1 : 1);
      const plans = (Array.isArray(h.plans) ? h.plans : []).filter(p => p && isDay(p.from) && ['daily', 'weekly', 'custom'].includes(p.rep) && (p.rep !== 'weekly' || cleanDays(p.days).length))
        .map(p => ({ from: p.from, rep: p.rep, days: cleanDays(p.days), every: Math.round(num(p.every, 1, 365, 2)) })).sort((a, b) => a.from < b.from ? -1 : 1);
      ids.add(h.id);
      out.habits.push({ id: h.id, name: h.name.slice(0, 60), color: Number.isInteger(h.color) ? num(h.color, 0, COLORS - 1, 0) : 0,
        kind: h.kind === 'check' ? 'check' : 'time', goals: goals.length ? goals : [{ from: '2000-01-01', min: 30 }], plans: plans.length ? plans : [{ from: '2000-01-01', rep: 'daily', days: [], every: 2 }], archived: !!h.archived });
    }
    const habitIds = new Set(ids);
    for (const p of Array.isArray(raw.projects) ? raw.projects : []) {
      if (!p || !okId(p.id) || ids.has(p.id) || typeof p.name !== 'string') throw new Error('This backup has a damaged project in it, so nothing was changed.');
      ids.add(p.id);
      out.projects.push({ id: p.id, name: p.name.slice(0, 60), color: Number.isInteger(p.color) ? num(p.color, 0, COLORS - 1, 0) : 0, created: isDay(p.created) ? p.created : null, done: isDay(p.done) ? p.done : null });
    }
    for (const s of raw.sessions) {
      if (!s || !okId(s.id) || !ids.has(s.habit) || !isDay(s.day) || !num(s.secs, 1, 86400, 0)) throw new Error('This backup has a damaged session in it, so nothing was changed.');
      if (sids.has(s.id)) continue;
      sids.add(s.id);
      out.sessions.push({ id: s.id, habit: s.habit, day: s.day, secs: Math.round(s.secs), at: num(s.at, 0, 1e14, null), src: s.src === 'timer' ? 'timer' : 'manual', ...(typeof s.note === 'string' && s.note && { note: s.note.slice(0, 200) }) });
    }
    const seen = new Set(), tids = new Set(), lids = new Set(), list = v => Array.isArray(v) ? v : [];
    for (const k of list(raw.checks)) {
      if (!k || !habitIds.has(k.habit) || !isDay(k.day)) throw new Error('This backup has a damaged check-off in it, so nothing was changed.');
      if (!seen.has(k.habit + k.day)) { seen.add(k.habit + k.day); out.checks.push({ habit: k.habit, day: k.day }); }
    }
    for (const t of list(raw.tasks)) {
      if (!t || !okId(t.id) || tids.has(t.id) || typeof t.title !== 'string') throw new Error('This backup has a damaged task in it, so nothing was changed.');
      const rep = ['daily', 'weekly', 'custom'].includes(t.rep) ? t.rep : 'none', day = v => isDay(v) ? v : null, days = cleanDays(t.days);
      if (!days.length && isDay(t.due)) days.push(toDate(t.due).getDay());
      tids.add(t.id);
      out.tasks.push({ id: t.id, title: t.title.slice(0, 200), quad: ['do', 'plan', 'quick', 'drop'].includes(t.quad) ? t.quad : null, due: day(t.due) || (rep === 'none' ? null : dayKey(Date.now())), rep: rep === 'weekly' && !days.length ? 'daily' : rep, days, every: Math.round(num(t.every, 1, 365, 3)), done: rep === 'none' ? day(t.done) : null });
    }
    for (const l of list(raw.taskLog)) {
      if (!l || !okId(l.id) || !tids.has(l.task) || !isDay(l.day)) throw new Error('This backup has a damaged task in it, so nothing was changed.');
      if (!lids.has(l.id)) { lids.add(l.id); out.taskLog.push({ id: l.id, task: l.task, day: l.day, due: isDay(l.due) ? l.due : null }); }
    }
    const c = raw.settings || {};
    out.settings = { focus: num(c.focus, 1, 180, 25), break: num(c.break, 1, 60, 5), sound: c.sound !== false, tone: c.tone === true, toneVol: num(c.toneVol, 0, 1, .5), look: LOOKS.includes(c.look) ? c.look : 'sage' };
    if (!(raw.version >= 5)) out.settings.look = 'sage'; // the calendar layout arrived in version 5 and opens in sage
    out.lastBackup = num(raw.lastBackup, 0, 1e14, null);
    return out;
  }
  function merge(cur, inc) {
    const out = { ...cur }, key = x => x.id || x.habit + x.day, own = new Set(cur.tasks.map(t => t.id));
    for (const k of ['habits', 'projects', 'sessions', 'checks', 'tasks']) { const have = new Set(cur[k].map(key)); out[k] = [...cur[k], ...inc[k].filter(x => !have.has(key(x)))]; }
    // A task kept from this phone keeps its own log too, so its next date and its history agree.
    out.taskLog = [...cur.taskLog, ...inc.taskLog.filter(l => !own.has(l.task))];
    return out;
  }

  const api = { COLORS, LOOKS, dayKey, toDate, addDays, weekStart, isDay, fresh, goalOn, setGoal, upgrade, index, met, metDays, nextDue, completeTask, undoTask, planOn, setPlan, offWeekday, track, isOff, recent, heatLevel, series, level, toneFrom, elapsedMs, clean, merge };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(this);
