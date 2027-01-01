'use strict';
const L = Logic, $ = s => document.querySelector(s), view = $('#view'), sheet = $('#sheet'), timerEl = $('#timer');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
const today = () => L.dayKey(Date.now());

/* ---------- storage: one IndexedDB record, written on every change ---------- */
const store = {
  db: null, broken: false, queue: Promise.resolve(),
  open() {
    return new Promise((ok, no) => {
      const r = indexedDB.open('habits-app', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this.db = r.result; this.db.onclose = () => this.db = null; ok(); };
      r.onerror = () => no(r.error);
    });
  },
  async run(mode, fn) {
    for (let i = 0; ; i++) try {
      if (!this.db) await this.open();
      return await new Promise((ok, no) => {
        const t = this.db.transaction('kv', mode), q = fn(t.objectStore('kv'));
        t.oncomplete = () => ok(q.result); t.onabort = t.onerror = () => no(t.error);
      });
    } catch (e) { this.db = null; if (i) throw e; } // iOS can drop the connection in the background: reopen once
  },
  get(k) { return this.run('readonly', s => s.get(k)); },
  put(k, v) {
    const copy = JSON.parse(JSON.stringify(v));
    return this.queue = this.queue.then(() => this.run('readwrite', s => s.put(copy, k))).then(() => { this.broken = false; }, () => {
      if (!this.broken && !window.PREVIEW) toast('Couldn’t save on this device. Export a backup from Settings.');
      this.broken = true;
    });
  },
};
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('habits-app') : null;

let S = L.fresh(), ix = null;
let ui = { tab: 'today', habit: null, unit: 'week', project: null, range: 'last', bar: null, cell: null, timerOpen: false, tasks: 'list' };
const idx = () => ix || (ix = L.index(S));
function save() { ix = null; return store.put('state', S).then(() => channel?.postMessage('changed')); }
function commit() { const p = save(); render(); return p; }
if (channel) channel.onmessage = async () => { const s = await store.get('state').catch(() => null); if (s) { S = L.upgrade(s); ix = null; if (!sheet.open) render(); } };

/* ---------- words ---------- */
const dur = secs => { const m = Math.floor(secs / 60), h = Math.floor(m / 60); return h ? (m % 60 ? `${h}h ${m % 60}m` : `${h}h`) : `${m}m`; };
const clock = ms => { const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600); return h && ms > 108e5 || h && tracking(S.timer) ? `${h}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const fmt = (k, o) => L.toDate(k).toLocaleDateString(undefined, o);
const dayName = k => k === today() ? 'Today' : k === L.addDays(today(), -1) ? 'Yesterday' : fmt(k, { weekday: 'short', month: 'short', day: 'numeric', ...(k.slice(0, 4) !== today().slice(0, 4) && { year: 'numeric' }) });
const inline = k => dayName(k).replace(/^(Today|Yesterday)/, m => m.toLowerCase()); // inside a sentence
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const total = days => { let t = 0; for (const v of days.values()) t += v; return t; };
const habitOf = id => S.habits.find(h => h.id === id), projectOf = id => S.projects.find(p => p.id === id), itemOf = id => habitOf(id) || projectOf(id);
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 2.5v19a1 1 0 0 0 1.5.86l16-9.5a1 1 0 0 0 0-1.72l-16-9.5A1 1 0 0 0 5 2.5z"/></svg>';
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5.5 5.5L20 6.5"/></svg>';
const isCheck = h => h.kind === 'check';
// Cached until the data or the day changes.
const track = h => { const t = today(), c = idx().tracks ||= {}; return c[h.id + t] ||= L.track(h, idx().by[h.id], idx().done[h.id], t); };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const daysName = d => d.join() === '1,2,3,4,5' ? 'Mon to Fri' : d.join() === '0,6' ? 'weekends' : d.length === 7 ? 'every day' : `every ${d.map(i => WD[i]).join(', ')}`;
const planName = p => p.rep === 'daily' || p.rep === 'custom' && p.every === 1 ? 'every day' : p.rep === 'weekly' ? daysName(p.days) : p.rep === 'custom' ? `every ${p.every} days` : '';
const CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22zm1.5 11.6 4 3-1.8 2.4-5.2-3.9V5.5h3z"/></svg>';

let toastT;
function toast(msg, label, fn) {
  const t = $('#toast'); t.textContent = msg;
  if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { t.classList.remove('on'); fn(); }; t.append(b); }
  t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), label ? 9000 : 3500);
}

/* ---------- pictures ---------- */
// Across habits, a check-off shades a day like 15 minutes would.
const minLevel = secs => { const m = secs / 60; return !m ? 0 : m < 30 ? 1 : m < 60 ? 2 : m < 120 ? 3 : 4; };
const allLevel = k => minLevel((idx().all.get(k) || 0) + (idx().checks.get(k) || 0) * 900);
// How much of what was scheduled got done that day, 0 to 1. A half-finished minute goal counts as half.
function dayShare(k) {
  let got = 0, of = 0, done = 0; const t = today();
  for (const h of S.habits) {
    const tr = track(h), st = tr.state.get(k), part = Math.min(1, (idx().by[h.id].get(k) || 0) / 60 / L.goalOn(h, k));
    if (st === 'done') { got++; of++; done++; } else if (st === 'missed' || part || k === t && tr.due && !h.archived) { got += isCheck(h) ? 0 : part; of++; }
  }
  return { share: of ? got / of : 0, done, of };
}
const shareLevel = ({ share }) => !share ? 0 : share < .34 ? 1 : share < .67 ? 2 : share < .999 ? 3 : 4;
function heatmap(days, h, other) { // h: a habit; other: { } projects, { count } tasks, { share } all habits; neither: all time
  const t = today(), y = ui.range, last = y === 'last';
  const from = last ? L.addDays(L.weekStart(t), -52 * 7) : `${y}-01-01`, to = last ? t : `${y}-12-31`, start = L.weekStart(from);
  let r = '', months = '', prev = '', col = 0, i = 0, lastX = -99;
  for (let k = start; k <= to; k = L.addDays(k, 1), i++) {
    col = Math.floor(i / 7);
    if (k < from) continue;
    if (k.slice(0, 7) !== prev && (i % 7 === 0 || !last && k === from)) {
      prev = k.slice(0, 7);
      if (col * 24 - lastX > 36) { months += `<text x="${col * 24}" y="12">${fmt(k, { month: 'short' })}</text>`; lastX = col * 24; }
    }
    const s = days.get(k) || 0, off = h && !s && L.isOff(h, track(h), k);
    r += `<rect data-act="cell" data-k="${k}" class="l${other ? other.share ? shareLevel(dayShare(k)) : other.count ? Math.min(s, 4) : minLevel(s) : !h ? allLevel(k) : isCheck(h) ? s * 4 : Math.max(L.heatLevel(s, L.goalOn(h, k)), idx().done[h.id].has(k) ? 3 : 0)}${off ? ' off' : ''}${ui.cell === k ? ' sel' : ''}" x="${col * 24 + 1}" y="${20 + i % 7 * 24}" width="20" height="20" rx="5"/>`;
  }
  const years = new Set([t.slice(0, 4)]); for (const m of h || other && !other.share ? [days] : [days, idx().checks]) for (const k of m.keys()) years.add(k.slice(0, 4));
  let inRange = 0, active = 0; for (const [k, v] of days) if (k >= from && k <= to) { inRange += v; active++; }
  const shareRead = () => {
    if (ui.cell) { const d = dayShare(ui.cell), time = idx().all.get(ui.cell); return `${dayName(ui.cell)}: ${d.of ? `${d.done} of ${d.of} done` : 'nothing scheduled'}${time ? `, ${dur(time)}` : ''}`; }
    let full = 0; for (let k = from; k <= to && k <= t; k = L.addDays(k, 1)) if (shareLevel(dayShare(k)) === 4) full++; return plural(full, 'full day');
  };
  const c = ui.cell, s = c && (days.get(c) || 0);
  const n = c && !h && !other && idx().checks.get(c), read = other?.share ? shareRead() : other?.count ? c ? `${dayName(c)}: ${s ? plural(s, 'task') + ' done' : 'none done'}` : `${plural(inRange, 'task')} done in this period` : h && isCheck(h) ? c ? `${dayName(c)}: ${s ? 'done' : L.isOff(h, track(h), c) ? 'day off' : 'not done'}` : `Done on ${plural(active, 'day')}` : c ? `${dayName(c)}: ${!s && n ? '' : s ? dur(s) : 'nothing logged'}${h ? L.isOff(h, track(h), c) ? ', day off' : `, goal ${dur(L.goalOn(h, c) * 60)}` : ''}${n ? `${s ? ', ' : ''}${plural(n, 'check-off')}` : ''}` : `${dur(inRange)} over ${plural(active, 'day')}`;
  const key = other?.share ? ['A little', 'Half', 'Most', 'Full day'].map((n, i) => `<i class="l${i + 1}"></i><span>${n}</span>`).join('') : other?.count ? ['1 task', '2', '3', '4 or more'].map((n, i) => `<i class="l${i + 1}"></i><span>${n}</span>`).join('') : h && isCheck(h) ? '<i></i><span>Not done</span><i class="l4"></i><span>Done</span>' : h ? '<i class="l1"></i><i class="l2"></i><span>Under goal</span><i class="l3"></i><span>Goal met</span><i class="l4"></i><span>Double</span>' : '<i class="l1"></i><span>Under 30m</span><i class="l2"></i><span>30m</span><i class="l3"></i><span>1h</span><i class="l4"></i><span>2h or more</span>';
  return `<div class="cal"><div class="heat" id="heatscroll" tabindex="0" aria-label="Daily heatmap, ${esc(read)}"><svg width="${(col + 1) * 24}" height="188">${months}${r}</svg></div>
  <div class="under"><p class="read" id="read">${read}</p><select id="range" aria-label="Heatmap period"><option value="last">Last 12 months</option>${[...years].sort().reverse().map(v => `<option${v === y ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
  <div class="key">${key}${h && h.plans.some(p => p.rep !== 'daily') ? '<i class="off"></i><span>Day off</span>' : ''}</div></div>`;
}
// The top of every tab: title, heatmap, three figures, and chips that switch what the heatmap shows.
function panel({ title, button = '', sub = [], heat = '', stats = [], chips = [], color }) {
  return `<header class="field" style="--h:var(--h${color ?? 'ue'})"><div class="wrap"><div class="row">${button}<h1>${title}</h1></div>${sub.filter(Boolean).map(x => `<p>${x}</p>`).join('')}${heat}
  ${stats.length ? `<div class="tiles">${stats.map(x => tile(...x)).join('')}</div>` : ''}
  ${chips.length ? `<div class="chips" tabindex="0" role="group" aria-label="Show">${chips.map(([act, v, name, on]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${!!on}">${esc(name)}</button>`).join('')}</div>` : ''}</div></header>`;
}
const habitChips = id => [['back', '', 'All', !id], ...S.habits.filter(h => !h.archived || h.id === id).map(h => ['habit', h.id, h.name, h.id === id])];
const projectChips = id => [['back', '', 'All', !id], ...S.projects.filter(p => !p.done || p.id === id).map(p => ['project', p.id, p.name, p.id === id])];
const STEPS = [10, 20, 30, 60, 120, 240, 360, 480, 600, 960, 1200, 1800, 2400, 3600, 4800, 6000, 9600, 12000, 24000, 45000];
const UNIT = { day: 'Daily', week: 'Weekly', month: 'Monthly' };
function chart(days, count) { // count: days hold 1 per completed day instead of seconds
  const unit = count && ui.unit === 'day' ? 'week' : ui.unit, data = L.series(days, unit, today()), max = Math.max(...data.map(d => d.secs)), per = count ? 1 : 60;
  const top = (count ? [2, 4, 8, 16, 32] : STEPS).find(s => s * per >= max) || 45000, say = v => count ? plural(v, 'day') : dur(v), ax = v => count ? v : dur(v * 60);
  const sel = ui.bar ?? data.length - 1, d = data[sel];
  const name = b => unit === 'day' ? dayName(b.from) : unit === 'month' ? fmt(b.from, { month: 'long', year: 'numeric' }) : b.to >= today() ? 'This week' : `Week of ${fmt(b.from, { month: 'short', day: 'numeric' })}`;
  const x = b => fmt(b.from, unit === 'month' ? { month: 'short' } : { month: 'short', day: 'numeric' });
  return `<div class="head"><h2>Trend</h2><div class="seg">${Object.entries(UNIT).filter(([k]) => !count || k !== 'day').map(([k, v]) => `<button data-act="unit" data-v="${k}" aria-pressed="${unit === k}">${v}</button>`).join('')}</div></div>
  <p class="read">${name(d)}: ${say(d.secs)}</p>
  <div class="bars"><div class="plot"><div class="g" style="bottom:100%"></div><div class="g" style="bottom:50%"></div>${data.map((b, i) => `<button data-act="bar" data-v="${i}" aria-pressed="${i === sel}" aria-label="${name(b)}: ${say(b.secs)}"><i style="height:${b.secs ? Math.max(1.5, b.secs / per / top * 100) : 0}%"></i></button>`).join('')}</div>
  <div class="ax"><span style="bottom:100%">${ax(top)}</span><span style="bottom:50%">${ax(top / 2)}</span><span style="bottom:0">0</span></div></div>
  <div class="xl"><span>${x(data[0])}</span><span>${x(data[Math.floor(data.length / 2)])}</span><span>${x(data[data.length - 1])}</span></div>`;
}
const tile = (v, l) => `<div class="tile"><b>${v}</b><span>${l}</span></div>`;

/* ---------- screens ---------- */
const isPhoneBrowser = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone && !window.PREVIEW;
function todayView() {
  const t = today(), hs = S.habits.filter(h => !h.archived), done = hs.filter(h => track(h).doneToday).length, now = hs.filter(h => track(h).due || track(h).doneToday), later = hs.filter(h => !now.includes(h)), secs = idx().all.get(t) || 0;
  const due = S.tasks.filter(x => !x.done && x.due && x.due <= t).sort(byDue);
  const row = h => { const s = idx().by[h.id].get(t) || 0, g = L.goalOn(h, t), tr = track(h), st = tr.current, on = S.timer?.habit === h.id, ok = tr.doneToday, next = tr.next && `Next ${tr.next === L.addDays(t, 1) ? 'tomorrow' : dayName(tr.next)}`;
    if (isCheck(h)) return `<div class="habit" style="--c:var(--c${h.color})"><i class="bar"></i><button class="open" data-act="habit" data-v="${h.id}"><div class="name">${esc(h.name)}</div><div class="sub"><span>${ok ? 'Done today' : next || 'Not done yet'}</span><span>${st > 1 ? `${st} day streak` : ''}</span></div></button><button class="tick${ok ? ' on' : ''}" data-act="check" data-v="${h.id}" aria-pressed="${ok}" aria-label="${esc(h.name)} done today">${TICK}</button></div>`;
    return `<div class="habit" style="--c:var(--c${h.color})"><i class="bar"></i><button class="open" data-act="habit" data-v="${h.id}"><div class="name">${esc(h.name)}</div><div class="sub"><span>${next && !s ? next : `${dur(s)} of ${dur(g * 60)}`}</span><span>${ok ? 'Goal met' : ''}${ok && st > 1 ? ', ' : ''}${st > 1 ? `${st} day streak` : ''}</span></div></button>
    <button class="play${on ? ' on' : ''}${ok ? ' met' : ''}" data-act="start" data-v="${h.id}" aria-label="${on ? 'Open' : 'Start'} timer for ${esc(h.name)}">${on ? CLOCK : PLAY}</button></div>`; };
  const stale = S.sessions.length + S.checks.length + S.taskLog.length > 20 && (!S.lastBackup || Date.now() - S.lastBackup > 30 * 864e5);
  const streak = Math.max(0, ...hs.map(h => track(h).current));
  return `${panel({ title: 'All habits', button: '<button data-act="edit-habit">Add habit</button>', sub: [fmt(t, { weekday: 'long', month: 'long', day: 'numeric' })], heat: heatmap(idx().all, null, { share: true }),
    stats: [[dur(secs), 'focused today'], [now.length ? `${done} of ${now.length}` : 'None', now.length ? 'done today' : 'scheduled today'], [plural(streak, 'day'), 'longest streak now']], chips: hs.length ? habitChips() : [] })}
  <div class="wrap">${window.PREVIEW ? '<p class="note" style="margin-top:14px">Preview with sample data. Tap anything.</p>' : ''}${isPhoneBrowser ? '<div class="banner"><b>Add this to your Home Screen first</b>Tap Share, then Add to Home Screen, and use it from there. Habits you add in the browser may not carry over to the Home Screen app.</div>' : ''}
  ${stale && !window.PREVIEW ? `<div class="banner"><b>${S.lastBackup ? 'It’s been a while since your last backup' : 'You haven’t backed up yet'}</b>Your history lives only on this phone.<div class="btns"><button class="btn main" data-act="export">Export backup</button></div></div>` : ''}
  ${now.map(row).join('')}${later.length ? `<section class="block"><h2>Not today</h2>${later.map(row).join('')}</section>` : ''}${hs.length ? '' : 
    '<section class="block"><h2>Add your first habit</h2><p class="note" style="margin-top:6px">Time it with a daily minute goal, or just check it off each day.</p><div class="btns"><button class="btn main" data-act="edit-habit">Add habit</button></div></section>'}
  ${due.length ? `<section class="block"><h2>Tasks due</h2>${due.map(taskRow).join('')}</section>` : ''}</div>`;
}
function habitView(h) {
  const t = today(), chk = isCheck(h), days = idx().by[h.id], st = track(h), ok = st.ok, plan = L.planOn(h, t), last30 = L.recent(st, t, 30), all = total(days);
  const log = S.sessions.filter(s => s.habit === h.id).sort((a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : (b.at || 0) - (a.at || 0)), n = ui.more ? 200 : 8;
  return `${panel({ title: esc(h.name), color: h.color, button: `<button data-act="edit-habit" data-v="${h.id}">Edit</button>`, heat: heatmap(chk ? ok : days, h), chips: habitChips(h.id),
    sub: [(chk ? ok.has(t) ? 'Done today' : st.next ? 'Off today' : 'Not done yet today' : `${dur(days.get(t) || 0)} today, goal ${dur(L.goalOn(h, t) * 60)}`) + (h.archived ? ', archived' : ''), plan.rep !== 'daily' && `Repeats ${planName(plan)}${st.next ? `, next ${dayName(st.next)}` : ''}`],
    stats: [chk ? [plural(ok.size, 'day'), 'done in total'] : [dur(all), 'total focus'], [plural(st.current, 'day'), `current streak, best ${st.best}`], [last30.all ? `${last30.hit} of ${last30.all}` : 'None yet', 'scheduled, last 30 days']] })}
  <div class="wrap" style="--c:var(--c${h.color})">
  <div class="btns" style="grid-template-columns:1fr 1fr">${chk ? `<button class="btn main" data-act="check" data-v="${h.id}">${ok.has(t) ? 'Undo today' : 'Mark done'}</button><button class="btn" data-act="log" data-v="${h.id}">Another day</button>`
    : `<button class="btn main" data-act="start" data-v="${h.id}">${S.timer?.habit === h.id ? 'Open timer' : 'Start focus'}</button><button class="btn" data-act="log" data-v="${h.id}">Add time</button>`}</div>
  <section class="block">${chart(chk ? ok : days, chk)}</section>
  ${chk && !log.length ? '' : `<section class="block"><h2>${chk ? 'Timed sessions' : 'History'}</h2>${log.slice(0, n).map(s => `<div class="log"><span>${dur(s.secs)}<span>${dayName(s.day)}${s.src === 'timer' && s.at ? `, ${new Date(s.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ', added by hand'}</span></span><button data-act="edit-session" data-v="${s.id}" aria-label="Edit ${dur(s.secs)} on ${dayName(s.day)}">Edit</button></div>`).join('') || '<p class="note" style="margin-top:6px">Sessions show up here as you log them.</p>'}
  ${log.length > n && !ui.more ? '<div class="btns"><button class="btn" data-act="more">Show more</button></div>' : ''}</section>`}</div>`;
}
function trendsView() {
  const t = today(), all = idx().all, sum = total(all), lv = L.level(sum), w = L.series(all, 'week', t), now = w[11].secs;
  // Compare with the same number of days last week, so a Monday isn't measured against a full week.
  let before = 0; for (let i = 0; i <= L.toDate(t).getDay(); i++) before += all.get(L.addDays(w[10].from, i)) || 0;
  const diff = now - before, checks = S.habits.filter(h => isCheck(h) && !h.archived).map(h => ({ h, ...L.recent(track(h), t, 30) })).sort((a, b) => b.hit / (b.all || 1) - a.hit / (a.all || 1)), ranked = [...S.habits, ...S.projects].map(h => ({ h, s: total(idx().by[h.id]) })).filter(x => x.s).sort((a, b) => b.s - a.s);
  return `${panel({ title: `${dur(sum)} focused`, sub: [`${plural(S.sessions.length, 'session')} over ${plural(all.size, 'day')}, ${dur(all.size ? sum / all.size : 0)} on an average one`], heat: heatmap(all),
    stats: [[dur(now), 'this week'], [`${diff < 0 ? '−' : '+'}${dur(Math.abs(diff))}`, 'vs last week so far'], [dur(Math.max(0, ...all.values())), 'best day']] })}
  <div class="wrap" style="--c:var(--accent)">
  <section class="block"><div class="level"><div class="n">${lv.level}</div><div><b>Level ${lv.level}</b><div class="meter"><i style="width:${lv.into / lv.need * 100}%"></i></div><span class="note">${dur((lv.need - lv.into) * 60)} of focus to level ${lv.level + 1}</span></div></div></section>
  <section class="block">${chart(all)}</section>
  ${idx().checks.size ? '<p class="note" style="margin-top:14px">In the heatmap, a check-off shades a day like 15 minutes would.</p>' : ''}
  <section class="block"><h2>Where your time goes</h2>${ranked.map(x => `<button class="rank" data-act="${habitOf(x.h.id) ? 'habit' : 'project'}" data-v="${x.h.id}" style="--c:var(--c${x.h.color})"><div><span>${esc(x.h.name)}</span><span>${dur(x.s)}</span></div><div class="meter"><i style="width:${x.s / ranked[0].s * 100}%"></i></div></button>`).join('') || '<p class="note" style="margin-top:6px">Finish a session to see this fill in.</p>'}</section>
  ${checks.length ? `<section class="block"><h2>Check-offs in the last 30 days</h2>${checks.map(x => `<button class="rank" data-act="habit" data-v="${x.h.id}" style="--c:var(--c${x.h.color})"><div><span>${esc(x.h.name)}</span><span>${x.hit} of ${plural(x.all, 'day')}</span></div><div class="meter"><i style="width:${x.hit / (x.all || 1) * 100}%"></i></div></button>`).join('')}</section>` : ''}</div>`;
}
/* ---------- projects: time under a project's own id, no daily goal ---------- */
const lastWorked = id => [...idx().by[id].keys()].sort().pop();
function projectsView() {
  const t = today(), week = L.weekStart(t), open = S.projects.filter(p => !p.done), fin = S.projects.filter(p => p.done).sort((a, b) => a.done < b.done ? 1 : -1);
  const all = new Map(); for (const p of S.projects) for (const [k, v] of idx().by[p.id]) all.set(k, (all.get(k) || 0) + v);
  let w = 0; for (const [k, v] of all) if (k >= week) w += v;
  const row = p => { const days = idx().by[p.id], now = days.get(t) || 0, last = lastWorked(p.id), on = S.timer?.habit === p.id;
    return `<div class="habit" style="--c:var(--c${p.color})"><i class="bar"></i><button class="open" data-act="project" data-v="${p.id}"><div class="name">${esc(p.name)}</div><div class="sub"><span>${last ? `${dur(total(days))} total` : 'No time yet'}</span><span>${now ? `${dur(now)} today` : last ? `Last ${inline(last)}` : ''}</span></div></button><button class="play${on ? ' on' : ''}" data-act="track" data-v="${p.id}" aria-label="${on ? 'Open timer' : 'Track time'} for ${esc(p.name)}">${on ? CLOCK : PLAY}</button></div>`; };
  return `${panel({ title: 'All projects', button: '<button data-act="edit-project">Add project</button>', heat: heatmap(all, null, {}), stats: [[dur(w), 'this week'], [dur(total(all)), 'in total'], [String(open.length), 'active']], chips: S.projects.length ? projectChips() : [] })}
  <div class="wrap">${open.map(row).join('')}${S.projects.length ? '' : '<section class="block"><h2>Add your first project</h2><p class="note" style="margin-top:6px">Start the timer when you work on it and stop when you’re done. Every session goes in its log.</p><div class="btns"><button class="btn main" data-act="edit-project">Add project</button></div></section>'}
  ${fin.length ? `<section class="block"><h2>Completed</h2>${fin.map(p => `<button class="rank" data-act="project" data-v="${p.id}" style="border-bottom:1px solid var(--line);min-height:62px"><div><span>${esc(p.name)}</span><span>${dur(total(idx().by[p.id]))}</span></div><span class="note">Finished ${inline(p.done)}</span></button>`).join('')}</section>` : ''}</div>`;
}
function projectView(p) {
  const t = today(), days = idx().by[p.id], all = total(days), first = [...days.keys()].sort()[0] || p.created, week = L.weekStart(t); let w = 0, best = 0;
  for (const [k, v] of days) if (k >= week) w += v;
  const log = S.sessions.filter(s => s.habit === p.id).sort((a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : (b.at || 0) - (a.at || 0)), n = ui.more ? log.length : 10; for (const s of log) best = Math.max(best, s.secs);
  const on = S.timer?.habit === p.id;
  return `${panel({ title: esc(p.name), color: p.color, button: `<button data-act="edit-project" data-v="${p.id}">Edit</button>`, heat: heatmap(days, null, {}), chips: projectChips(p.id),
    sub: [`${dur(all)} in total`, `${first ? `Started ${inline(first)}` : ''}${p.done ? `${first ? ', ' : ''}finished ${inline(p.done)}` : ''}`, best && `Longest session ${dur(best)}`],
    stats: [p.done ? [dur(all), 'total time'] : [dur(w), 'this week'], [plural(days.size, 'day'), 'worked on'], [dur(days.size ? all / days.size : 0), 'on an average one']] })}
  <div class="wrap" style="--c:var(--c${p.color})">
  <div class="btns" style="grid-template-columns:1fr 1fr">${p.done ? `<button class="btn" data-act="log" data-v="${p.id}">Add time</button><button class="btn" data-act="finish-project" data-v="${p.id}">Reopen</button>`
    : `<button class="btn main" data-act="track" data-v="${p.id}">${on ? 'Open timer' : 'Track time'}</button><button class="btn" data-act="start" data-v="${p.id}">${S.settings.focus} min focus</button><button class="btn" data-act="log" data-v="${p.id}">Add time</button><button class="btn" data-act="finish-project" data-v="${p.id}">Mark complete</button>`}</div>
  <section class="block">${chart(days)}</section>
  <section class="block"><h2>Log</h2>${log.slice(0, n).map(s => `<div class="log"><span style="padding:8px 0">${dur(s.secs)}<span>${dayName(s.day)}${s.src === 'timer' && s.at ? `, ${new Date(s.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ', added by hand'}</span>${s.note ? `<span class="said">${esc(s.note)}</span>` : ''}</span><button data-act="edit-session" data-v="${s.id}" aria-label="Edit ${dur(s.secs)} on ${dayName(s.day)}">Edit</button></div>`).join('') || '<p class="note" style="margin-top:6px">Sessions show up here as you log them.</p>'}
  ${log.length > n ? `<div class="btns"><button class="btn" data-act="more">Show all ${log.length}</button></div>` : ''}</section></div>`;
}
function projectSheet(p) {
  const used = S.projects.filter(x => !x.done).map(x => x.color), free = [...Array(L.COLORS).keys()].find(c => !used.includes(c)) ?? S.projects.length % L.COLORS;
  openSheet(`<form id="project-form" data-id="${p?.id || ''}"><h2${p ? ' tabindex="-1" autofocus' : ''}>${p ? 'Edit project' : 'New project'}</h2><label class="stack">Name<input id="p-name" required maxlength="60" autocomplete="off" value="${esc(p?.name || '')}"></label>
  ${colorPick(p ? p.color : free)}
  <div class="btns"><button class="btn main">${p ? 'Save' : 'Add project'}</button>${p ? `<button type="button" class="btn danger" data-act="del-project" data-v="${p.id}">Delete project and log</button>` : ''}<button type="button" class="btn" data-act="close">Cancel</button></div></form>`);
  if (!p) $('#p-name').focus();
}
/* ---------- tasks ---------- */
const QUADS = { do: ['Do first', 'Urgent and important'], plan: ['Plan it', 'Important, not urgent'], quick: ['Do quickly', 'Urgent, not important'], drop: ['Maybe skip', 'Neither one'] };
const ORDER = { do: 0, plan: 1, quick: 2, drop: 4 };
const byDue = (a, b) => (a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : (ORDER[a.quad] ?? 3) - (ORDER[b.quad] ?? 3);
const repName = planName;
const dueName = k => k === L.addDays(today(), 1) ? 'Tomorrow' : k < today() ? `Overdue from ${inline(k)}` : dayName(k);
function taskRow(t, brief) {
  const bits = [t.due && (brief !== true || t.due !== today()) && dueName(t.due), repName(t), brief !== true && t.quad && QUADS[t.quad][0].toLowerCase()].filter(Boolean).join(', ');
  return `<div class="task"><button class="tick" data-act="task-done" data-v="${t.id}" aria-label="Finish ${esc(t.title)}"><i>${TICK}</i></button><button class="t" data-act="edit-task" data-v="${t.id}">${esc(t.title)}${bits ? `<span>${bits[0].toUpperCase() + bits.slice(1)}</span>` : ''}</button></div>`;
}
function tasksView() {
  const t = today(), open = S.tasks.filter(x => !x.done).sort(byDue), now = open.filter(x => x.due && x.due <= t), grid = ui.tasks === 'grid';
  const group = (title, l) => l.length ? `<section class="block"><h2>${title}</h2>${l.map(x => taskRow(x)).join('')}</section>` : '';
  const live = open.filter(x => x.rep === 'none' || x.due <= t), names = new Map(S.tasks.map(x => [x.id, x.title])), log = S.taskLog.slice(ui.more ? -200 : -8).reverse();
  const body = grid ? `<p class="note" style="margin:14px 0 12px">Ask two things about each task: does it matter, and is it pressing? Start at the top left. Tap a box to add a task to it.</p>
  <div class="grid4">${Object.entries(QUADS).map(([k, [n, d]]) => `<div class="quad q-${k}"><button class="top" data-act="edit-task" data-q="${k}" aria-label="Add a task to ${n}"><span>${n}<small>${d}</small></span><b aria-hidden="true">+</b></button>${live.filter(x => x.quad === k).map(x => taskRow(x, true)).join('')}</div>`).join('')}</div>
  ${group('Not sorted yet', live.filter(x => !x.quad))}`
    : (group('Due', now) + group('No date', open.filter(x => !x.due)) + group('Coming up', open.filter(x => x.due > t))
      || `<section class="block"><h2>${S.tasks.length ? 'All clear' : 'Add your first task'}</h2><p class="note" style="margin-top:6px">Tasks can be one-time or repeat every day, every week, or every few days.</p><div class="btns"><button class="btn main" data-act="edit-task">Add task</button></div></section>`);
  const byDay = new Map(), week = L.weekStart(t); let w = 0; for (const l of S.taskLog) { byDay.set(l.day, (byDay.get(l.day) || 0) + 1); if (l.day >= week) w++; }
  return `${panel({ title: now.length ? `${plural(now.length, 'task')} due` : 'Nothing due', button: '<button data-act="edit-task">Add task</button>', heat: heatmap(byDay, null, { count: true }),
    stats: [[String(w), 'done this week'], [String(open.length), 'still open'], [String(S.taskLog.length), 'done in total']], chips: [['task-view', 'list', 'List', !grid], ['task-view', 'grid', 'Priority grid', grid]] })}
  <div class="wrap">${body}
  ${!grid && log.length ? `<section class="block"><h2>Done</h2>${log.map(l => `<div class="task done"><button class="tick on" data-act="task-undo" data-v="${l.id}" aria-label="Mark ${esc(names.get(l.task))} as not done"><i>${TICK}</i></button><button class="t" data-act="edit-task" data-v="${l.task}">${esc(names.get(l.task))} <span>${dayName(l.day)}</span></button></div>`).join('')}${S.taskLog.length > log.length && !ui.more ? '<div class="btns"><button class="btn" data-act="more">Show more</button></div>' : ''}</section>` : ''}</div>`;
}
// Shared by habits and tasks. Picking Weekly shows the weekdays, Custom shows the number of days.
function repeatFields(p, never) {
  const opts = [...(never ? [['none', 'Never']] : []), ['daily', 'Daily'], ['weekly', 'Weekly'], ['custom', 'Custom']], on = p.days?.length ? p.days : [L.toDate(p.due || today()).getDay()];
  return `<label class="stack">Repeat</label><div class="pick ${never ? 'four' : 'three'}">${opts.map(([v, n]) => `<label><input type="radio" name="rep" value="${v}"${v === p.rep ? ' checked' : ''}>${n}</label>`).join('')}</div>
  <div id="k-weekly"${p.rep === 'weekly' ? '' : ' hidden'}><div class="pick seven">${WD.map((d, i) => `<label><input type="checkbox" name="wd" value="${i}" aria-label="${d}"${on.includes(i) ? ' checked' : ''}>${d.slice(0, 2)}</label>`).join('')}</div><div class="quick"><button type="button" data-act="mon-fri">Mon to Fri</button></div></div>
  <div id="k-custom"${p.rep === 'custom' ? '' : ' hidden'}><div class="f"><label for="k-every">Repeat every how many days?</label><input id="k-every" type="number" inputmode="numeric" min="1" max="365" required value="${p.every || 3}"${p.rep === 'custom' ? '' : ' disabled'}></div><p class="note" style="margin-top:8px">Counted from the day you finish it.</p></div>`;
}
const readRepeat = (f, old) => ({ rep: f.elements.rep.value, days: [...f.querySelectorAll('[name=wd]:checked')].map(i => +i.value), every: f.elements.rep.value === 'custom' ? Math.round(+$('#k-every').value) : old?.every || 3 });
function taskSheet(t, quad) {
  const q = t ? t.quad : quad || null, times = t ? S.taskLog.filter(l => l.task === t.id) : [];
  const radio = (name, v, on, label, cls = '') => `<label class="${cls}"><input type="radio" name="${name}" value="${v}"${on ? ' checked' : ''}>${label}</label>`;
  openSheet(`<form id="task-form" data-id="${t?.id || ''}"><h2${t ? ' tabindex="-1" autofocus' : ''}>${t ? 'Edit task' : 'New task'}</h2>${t && t.rep !== 'none' && times.length ? `<p class="note">Done ${plural(times.length, 'time')}, last ${inline(times[times.length - 1].day)}</p>` : ''}
  <label class="stack">Task<input id="k-title" required maxlength="200" autocomplete="off" value="${esc(t?.title || '')}"></label>
  <label class="stack">Due<input id="k-due" type="date" value="${t?.due || ''}"></label>
  <div class="quick">${[['Today', today()], ['Tomorrow', L.addDays(today(), 1)], ['No date', '']].map(([n, v]) => `<button type="button" data-act="quick" data-for="k-due" data-v="${v}">${n}</button>`).join('')}</div>
  ${repeatFields(t || { rep: 'none' }, true)}
  <label class="stack">Priority, if you want it</label><div class="pick">${Object.entries(QUADS).map(([k, [n, d]]) => radio('quad', k, q === k, `${n}<small>${d}</small>`)).join('')}${radio('quad', '', !q, 'Not sorted', 'all')}</div>
  <div class="btns"><button class="btn main">${t ? 'Save' : 'Add task'}</button>${t ? `<button type="button" class="btn danger" data-act="del-task" data-v="${t.id}">Delete task</button>` : ''}<button type="button" class="btn" data-act="close">Cancel</button></div></form>`);
  if (!t) $('#k-title').focus();
}
function settingsView() {
  const arch = S.habits.filter(h => h.archived), num = (id, l, v, max) => `<div class="f"><label for="${id}">${l}</label><input id="${id}" type="number" inputmode="numeric" min="1" max="${max}" value="${v}"></div>`;
  return `${panel({ title: 'Settings', sub: ['Theme, timer and backup'] })}<div class="wrap">
  <section class="block"><h2>Theme</h2><div class="looks">${Object.entries(LOOK).map(([k, n]) => `<label data-look="${k}"><input type="radio" name="look" value="${k}"${(S.settings.look || 'sage') === k ? ' checked' : ''}><b>${n}</b><span>${[1, 5, 2, '', 0, 6, '', 3, '', 0, 4, 7, 5, '', 2, 1].map(c => `<i${c === '' ? '' : ` style="background:var(--c${c})"`}></i>`).join('')}</span></label>`).join('')}</div></section>
  <section class="block"><h2>Timer</h2>${num('set-focus', 'Focus session minutes', S.settings.focus, 180)}${num('set-break', 'Break minutes', S.settings.break, 60)}
  <div class="f"><label for="set-sound">Sound when time is up</label><input id="set-sound" type="checkbox"${S.settings.sound ? ' checked' : ''}></div>
  <p class="note" style="margin-top:12px">Applies to the next session you start. Each habit’s daily goal is separate: tap the habit, then Edit. Keep the app open to hear the sound. If you lock the phone, the time still counts and is logged when you come back.</p></section>
  <section class="block"><h2>Focus tone</h2><p class="note" style="margin-top:6px">A low tone with a slightly different pitch in each ear, for headphones. It plays only during focus and follows a set curve across the session.</p>
  <div class="f"><label for="set-tone">Play during focus</label><input id="set-tone" type="checkbox"${S.settings.tone ? ' checked' : ''}></div>
  <div class="f"><label for="set-vol">Tone volume</label><input id="set-vol" type="range" min="0.05" max="1" step="0.05" value="${S.settings.toneVol ?? .5}"></div>
  <p class="note" style="margin-top:12px">Start quiet and turn it up slowly. The volume changes live if a session is running.</p></section>
  <section class="block"><h2>Backup</h2><p class="note" style="margin-top:6px">${S.lastBackup ? `Last backup: ${dayName(L.dayKey(S.lastBackup))}.` : 'No backup yet.'} Your data lives only on this device, so save a copy to Files or iCloud Drive now and then.</p>
  <div class="btns"><button class="btn main" data-act="export">Export backup</button><button class="btn" data-act="restore">Restore from backup</button><button class="btn" data-act="undo-restore" id="undo" hidden>Undo last restore</button></div></section>
  ${arch.length ? `<section class="block"><h2>Archived habits</h2>${arch.map(h => `<div class="log"><span>${esc(h.name)}</span><span style="white-space:nowrap"><button data-act="habit" data-v="${h.id}">View</button><button data-act="archive" data-v="${h.id}">Bring back</button></span></div>`).join('')}</section>` : ''}</div>`;
}
const LOOK = { sage: 'Sage', sand: 'Sand', rosewood: 'Rosewood', lake: 'Lake', forest: 'Night forest', classic: 'Tomato' };
function applyLook() {
  const root = document.documentElement, look = LOOK[S.settings.look] ? S.settings.look : 'sage';
  if (root.dataset.look !== look) root.dataset.look = look;
  try { localStorage.setItem('habits-look', look); } catch { } // read before the first paint, so the app opens in the right colors
  const m = $('meta[name=theme-color]'); if (m) m.content = getComputedStyle($('#statusbar')).backgroundColor;
}
function render() {
  applyLook();
  const h = ui.habit && habitOf(ui.habit); if (ui.habit && !h) ui.habit = null;
  const pr = ui.project && projectOf(ui.project); if (ui.project && !pr) ui.project = null;
  const old = $('#heatscroll')?.scrollLeft;
  view.innerHTML = h ? habitView(h) : pr ? projectView(pr) : { today: todayView, tasks: tasksView, projects: projectsView, trends: trendsView, settings: settingsView }[ui.tab]();
  document.querySelectorAll('#tabs button').forEach(b => b.dataset.v === ui.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const hs = $('#heatscroll'); if (hs) hs.scrollLeft = ui.keep && old != null ? old : ui.range === 'last' || ui.range === today().slice(0, 4) && L.toDate(today()).getMonth() > 5 ? 9999 : 0;
  ui.keep = false;
  const chip = $('.chips [aria-pressed=true]'); if (chip) chip.parentNode.scrollLeft = chip.offsetLeft - chip.parentNode.offsetLeft - 70;
  if ($('#undo')) store.get('before-restore').then(v => { if (v && $('#undo')) $('#undo').hidden = false; }, () => {});
  renderTimer();
}
function go(o) { Object.assign(ui, { bar: null, cell: null, range: 'last', more: false }, o); render(); scrollTo(0, 0); }

/* ---------- timer: runs on clock time, so a locked phone can't make it drift ---------- */
let audio, lock = null, lockFailed = false, drawn = '';
function chime() {
  if (!S.settings.sound || !audio) return;
  const play = () => [0, .22, .44, 1.1, 1.32, 1.54].forEach((t, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + t;
    o.frequency.value = [660, 880, 1100][i % 3]; g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.5, at + .02); g.gain.exponentialRampToValueAtTime(.0001, at + .5);
    o.connect(g).connect(audio.destination); o.start(at); o.stop(at + .55);
  });
  audio.state === 'running' ? play() : audio.resume().then(play, () => {});
}
function unlockAudio() { // iOS only allows sound that was first switched on by a tap
  try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state !== 'running') audio.resume().catch(() => {}); } catch { }
}
// Two sine waves, one per ear. Follows the clock, so it picks up the curve in the right place after a pause or a lock.
let tone = null;
function buildTone(ctx, frac, totalSecs) {
  const at = ctx.currentTime, gain = ctx.createGain(), ears = ctx.createChannelMerger(2), pts = L.toneFrom(frac, totalSecs);
  const oscs = [1, 2].map(ear => {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(pts[0][ear], at);
    for (const p of pts.slice(1)) o.frequency.linearRampToValueAtTime(p[ear], at + p[0]);
    o.connect(ears, 0, ear - 1); o.start(at); return o;
  });
  gain.gain.value = 0; ears.connect(gain).connect(ctx.destination);
  return { gain: gain.gain, oscs };
}
const toneGain = () => (S.settings.toneVol ?? .5) ** 2 * .6;
const tracking = t => t?.phase === 'track'; // counts up with no set end
const toneWanted = () => !!(running() && S.timer.phase === 'focus' && S.settings.tone);
function stopTone() {
  if (!tone) return; const { gain, oscs } = tone, now = audio.currentTime; tone = null;
  gain.setTargetAtTime(0, now, .12); oscs.forEach(o => o.stop(now + .8));
}
function syncTone() {
  const session = navigator.audioSession, type = S.timer && !tracking(S.timer) && S.settings.tone ? 'playback' : 'auto'; // 'playback' is heard in silent mode
  try { if (session && session.type !== type) session.type = type; } catch { }
  if (!toneWanted()) return stopTone();
  if (!audio || audio.state !== 'running') return;
  const t = S.timer, key = [t.id, t.durMs, t.endsAt].join(), now = Date.now();
  if (tone && (tone.key !== key || Math.abs((audio.currentTime - tone.at) - (now - tone.wall) / 1000) > 2)) stopTone();
  if (!tone && t.endsAt > now) {
    tone = { ...buildTone(audio, 1 - (t.endsAt - now) / t.durMs, t.durMs / 1000), key, at: audio.currentTime, wall: now };
    tone.gain.setTargetAtTime(toneGain(), audio.currentTime, .5);
  }
}
const running = () => S.timer && !S.timer.done && S.timer.pausedLeft == null;
async function syncLock() {
  if (running() && !tracking(S.timer) && document.visibilityState === 'visible') { // open-ended tracking needs no alert, so the phone may lock
    if (lock || !navigator.wakeLock) { lockFailed = !lock; return; }
    try {
      const l = await navigator.wakeLock.request('screen'); lock = l; lockFailed = false;
      l.addEventListener('release', () => { if (lock === l) lock = null; });
      if (!running() || tracking(S.timer)) syncLock();
    } catch { lockFailed = true; }
    renderTimer();
  } else if (lock) { const l = lock; lock = null; l.release().catch(() => {}); }
}
function begin(habit, phase) {
  unlockAudio();
  const durMs = phase === 'track' ? 864e5 : S.settings[phase] * 6e4, now = Date.now();
  S.timer = { id: uid(), habit, phase, startedAt: now, durMs, endsAt: now + durMs, pausedLeft: null, done: false };
  ui.timerOpen = true; commit(); syncLock();
}
function logTimer(secs, note) {
  const t = S.timer; if (S.sessions.some(s => s.id === t.id)) return;
  const was = L.level(total(idx().all)).level;
  S.sessions.push({ id: t.id, habit: t.habit, day: L.dayKey(t.startedAt), secs, at: t.startedAt, src: 'timer', ...(note && { note }) }); ix = null;
  const lv = L.level(total(idx().all)).level; if (lv > was) { t.level = lv; }
}
function tick() {
  if (lastDay !== today() && !sheet.open) { lastDay = today(); render(); }
  syncTone();
  if (running() && Date.now() >= S.timer.endsAt) {
    if (S.timer.phase !== 'break') logTimer(Math.round(S.timer.durMs / 1000));
    S.timer.done = true; ui.timerOpen = true; stopTone(); chime(); commit(); syncLock();
  } else if (S.timer) renderTimer();
}
function renderTimer() {
  const t = S.timer, h = t && itemOf(t.habit), mini = $('#mini');
  timerEl.hidden = !(h && ui.timerOpen); mini.hidden = !h || ui.timerOpen;
  document.body.style.overflow = timerEl.hidden ? '' : 'hidden';
  if (!h) { drawn = ''; return; }
  const left = t.done ? 0 : t.pausedLeft ?? Math.max(0, t.endsAt - Date.now()), focus = t.phase !== 'break', open = tracking(t), paused = t.pausedLeft != null;
  const gone = L.elapsedMs(t, Date.now()), shown = open ? clock(Math.floor(gone / 1000) * 1000) : clock(left);
  if (!mini.hidden) mini.innerHTML = `<span>${esc(h.name)}, ${t.done ? 'finished' : paused ? 'paused' : open ? 'tracking' : focus ? 'focus' : 'break'}</span><b>${shown}</b>`;
  const logged = S.sessions.find(s => s.id === t.id), key = [t.id, t.done, paused, lockFailed, t.level, t.durMs, logged?.secs, S.settings.tone, !!tone].join();
  if (key !== drawn) {
    drawn = key;
    const n = S.sessions.filter(s => s.src === 'timer' && s.day === today() && s.habit === h.id).length, d = idx().by[h.id].get(today()) || 0;
    timerEl.style.setProperty('--c', `var(--c${h.color})`);
    timerEl.innerHTML = `<div><h2>${esc(h.name)}</h2><p class="note">${t.done ? focus ? `${logged ? dur(logged.secs) : 'Nothing'} logged, ${dur(d)} today` : 'Break is over' : open ? `Started ${new Date(t.startedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}, ${dur(d)} logged today` : focus ? `Focus session ${n + 1} today` : 'Take a break'}</p></div>
    <div class="ring"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="94"/><circle class="arc" cx="100" cy="100" r="94" pathLength="100" stroke-dasharray="100"/></svg><div><b id="left"></b>${t.done || paused ? `<span class="note">${t.done ? 'Done' : 'Paused'}</span>` : ''}</div></div>
    <p class="note">${t.level ? `You reached level ${t.level}` : t.done || paused ? '' : open ? 'You can lock your phone. The time keeps counting.' : lockFailed ? 'Your phone may lock by itself. The time still counts.' : 'Screen stays on while this is open'}</p>
    ${!t.done && focus && !open ? `<button class="link" data-act="tone">${!S.settings.tone ? 'Focus tone off, turn on' : paused || tone ? 'Focus tone on, turn off' : 'Tap to resume the focus tone'}</button>` : ''}
    ${!t.done && !open ? `<button class="link" data-act="length">${dur(t.durMs / 1000)} ${focus ? 'session' : 'break'}, change</button>` : t.done && focus && logged ? `<button class="link" data-act="edit-session" data-v="${t.id}">Stopped sooner? Adjust time</button>` : ''}
    <div class="btns">${t.done
      ? focus ? `<button class="btn main" data-act="phase" data-v="break">Take a ${S.settings.break} min break</button><button class="btn" data-act="phase" data-v="focus">Focus again</button><button class="btn" data-act="clear-timer">Done for now</button>`
        : `<button class="btn main" data-act="phase" data-v="focus">Start ${S.settings.focus} min focus</button><button class="btn" data-act="clear-timer">Done for now</button>`
      : `<button class="btn main" data-act="pause">${paused ? 'Resume' : 'Pause'}</button><button class="btn" data-act="${focus ? 'stop' : 'clear-timer'}">${open ? 'Stop and log' : focus ? 'End early' : 'Skip break'}</button><button class="btn" data-act="hide-timer">Back to the app</button>`}</div>`;
  }
  const el = $('#left'); if (el) { el.textContent = shown; el.classList.toggle('long', shown.length > 6); timerEl.querySelector('.arc').style.strokeDashoffset = 100 - (open ? gone % 36e5 / 36e5 : left / t.durMs) * 100; }
}

/* ---------- sheets ---------- */
function openSheet(html) { sheet.innerHTML = html; if (!sheet.open) sheet.showModal(); }
const closeSheet = () => sheet.close();
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
function ask(title, body, buttons) {
  openSheet(`<h2>${esc(title)}</h2><p class="note" style="margin-top:8px">${esc(body)}</p><div class="btns">${buttons.map((b, i) => `<button class="btn ${b[2] || ''}" data-i="${i}">${esc(b[0])}</button>`).join('')}</div>`);
  sheet.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { closeSheet(); buttons[b.dataset.i][1]?.(); });
}
const colorPick = on => `<label class="stack">Color</label><div class="sw">${[...Array(L.COLORS).keys()].map(c => `<label style="--c:var(--c${c})"><input type="radio" name="color" value="${c}" aria-label="${['Blue', 'Orange', 'Teal', 'Yellow', 'Pink', 'Green', 'Violet', 'Red'][c]}"${c === on ? ' checked' : ''}></label>`).join('')}</div>`;
function habitSheet(h) {
  const used = S.habits.filter(x => !x.archived).map(x => x.color), free = [...Array(L.COLORS).keys()].find(c => !used.includes(c)) ?? S.habits.length % L.COLORS;
  openSheet(`<form id="habit-form" data-id="${h?.id || ''}"><h2${h ? ' tabindex="-1" autofocus' : ''}>${h ? 'Edit habit' : 'New habit'}</h2>
  <label class="stack">Name<input id="h-name" required maxlength="60" autocomplete="off" value="${esc(h?.name || '')}"></label>
  <label class="stack">How do you track it?</label><div class="pick">${[['time', 'Minutes', 'Daily goal and timer'], ['check', 'Check off', 'Done or not done']].map(([v, n, d]) => `<label><input type="radio" name="kind" value="${v}"${v === (h?.kind || 'time') ? ' checked' : ''}>${n}<small>${d}</small></label>`).join('')}</div>
  <div id="h-time"${h && isCheck(h) ? ' hidden' : ''}><label class="stack">Daily goal in minutes<input id="h-goal" type="number" inputmode="numeric" min="1" max="1440" required value="${h ? L.goalOn(h, today()) : 25}"${h && isCheck(h) ? ' disabled' : ''}></label>
  <div class="quick">${[10, 25, 50, 60, 90].map(m => `<button type="button" data-act="quick" data-for="h-goal" data-v="${m}">${m}</button>`).join('')}</div>
  <p class="note" style="margin-top:8px">The total you want to reach each day. It doesn’t change the timer, which runs ${S.settings.focus} min at a time. You can change that on the timer screen or in Settings.</p></div>
  ${repeatFields(h ? L.planOn(h, today()) : { rep: 'daily' })}${h ? '<p class="note" style="margin-top:8px">A new schedule counts from today. Earlier days stay as they were.</p>' : ''}
  ${colorPick(h ? h.color : free)}
  <div class="btns"><button class="btn main">${h ? 'Save' : 'Add habit'}</button>${h ? `${h.archived ? '' : `<button type="button" class="btn" data-act="move-up" data-v="${h.id}">Move up in list</button>`}<button type="button" class="btn" data-act="archive" data-v="${h.id}">${h.archived ? 'Bring back' : 'Archive and keep history'}</button><button type="button" class="btn danger" data-act="del-habit" data-v="${h.id}">Delete habit and history</button>` : ''}<button type="button" class="btn" data-act="close">Cancel</button></div></form>`);
  if (!h) $('#h-name').focus();
}
function logSheet(h) {
  const day = ui.cell && ui.cell <= today() ? ui.cell : L.addDays(today(), isCheck(h) ? -1 : 0);
  if (isCheck(h)) return openSheet(`<form id="check-form" data-id="${h.id}"><h2 tabindex="-1" autofocus>${esc(h.name)}</h2><label class="stack">Day<input id="c-day" type="date" required max="${today()}" value="${day}"></label>
  <div class="btns"><button class="btn main" value="1">Mark done</button><button class="btn" value="">Mark not done</button><button type="button" class="btn" data-act="close">Cancel</button></div></form>`);
  openSheet(`<form id="log-form" data-id="${h.id}"><h2>Add time to ${esc(h.name)}</h2>
  <label class="stack">Minutes<input id="l-min" type="number" inputmode="numeric" min="1" max="1440" required value="25"></label><div class="quick">${[10, 15, 25, 45, 60].map(m => `<button type="button" data-act="quick" data-for="l-min" data-v="${m}">${m}</button>`).join('')}</div>
  <label class="stack">Day<input id="l-day" type="date" required max="${today()}" value="${day}"></label>${noteField(h.id)}
  <div class="btns"><button class="btn main">Add time</button><button type="button" class="btn" data-act="close">Cancel</button></div></form>`);
}
const mins = secs => Math.max(1, Math.floor(secs / 60));
const minField = (id, label, v, quick, max = 1440) => `<label class="stack">${label}<input id="${id}" type="number" inputmode="numeric" min="1" max="${max}" required value="${v}"></label><div class="quick">${quick.filter(m => m <= max).map(m => `<button type="button" data-act="quick" data-for="${id}" data-v="${m}">${m}</button>`).join('')}</div>`;
function editSheet(s) {
  openSheet(`<form id="edit-form" data-id="${s.id}"><h2 tabindex="-1" autofocus>Edit session</h2>${minField('e-min', 'Minutes you really did', mins(s.secs), [5, 10, 15, 20, 25])}
  <label class="stack">Day<input id="e-day" type="date" required max="${today()}" value="${s.day}"></label>${noteField(s.habit, s.note)}
  <div class="btns"><button class="btn main">Save</button><button type="button" class="btn danger" data-act="del-session" data-v="${s.id}">Delete session</button><button type="button" class="btn" data-act="close">Cancel</button></div></form>`);
}
const noteField = (item, v = '') => projectOf(item) ? `<label class="stack">What did you work on? (optional)<input id="n-note" maxlength="200" autocomplete="off" value="${esc(v)}"></label>` : '';
const noteOf = () => $('#n-note')?.value.trim() || '';
function stopSheet(secs) {
  const m = mins(secs);
  openSheet(`<form id="stop-form" data-id="${S.timer.id}" data-secs="${secs}"><h2 tabindex="-1" autofocus>End this session?</h2><p class="note" style="margin-top:8px">The timer has run for ${dur(secs)}. If you stopped sooner, change the minutes to what you really did.</p>
  ${minField('s-min', 'Minutes to log', m, [5, 10, 15, 20, 30, 45].filter(x => x < m), m)}${noteField(S.timer.habit)}
  <div class="btns"><button class="btn main">Log time and end</button><button type="button" class="btn" data-act="close">Keep going</button><button type="button" class="btn danger" data-act="discard">End without logging</button></div></form>`);
}
function lengthSheet() {
  const t = S.timer, k = t.phase;
  openSheet(`<form id="length-form" data-id="${t.id}"><h2 tabindex="-1" autofocus>${k === 'focus' ? 'Session' : 'Break'} length</h2>${minField('t-min', 'Minutes', Math.round(t.durMs / 6e4), k === 'focus' ? [15, 25, 45, 50, 60] : [5, 10, 15, 20], MAX[k])}
  <label class="check"><input id="t-keep" type="checkbox">Use this length from now on</label>
  <div class="btns"><button class="btn main">Change length</button><button type="button" class="btn" data-act="close">Cancel</button></div></form>`);
}
// secs 0 ends without logging. The timer may have finished by itself while the sheet was open, so the log is corrected either way.
function endTimer(secs, note) {
  const t = S.timer; if (!t) return;
  S.sessions = S.sessions.filter(s => s.id !== t.id); ix = null;
  if (secs) logTimer(secs, note);
  S.timer = null; syncLock(); commit(); if (secs) toast(`${dur(secs)} logged`);
}
sheet.addEventListener('change', e => { // show only the fields that apply
  const { name, value } = e.target, show = (box, input, on) => { $(box).hidden = !on; $(input).disabled = !on; };
  if (name === 'kind') show('#h-time', '#h-goal', value === 'time');
  if (name === 'rep') { show('#k-custom', '#k-every', value === 'custom'); $('#k-weekly').hidden = value !== 'weekly'; }
  const wd = [...sheet.querySelectorAll('[name=wd]')];
  if (name === 'wd' && !wd.some(i => i.checked)) e.target.checked = true; // a weekly repeat needs a day
  if (e.target.id === 'k-due' && value && wd.filter(i => i.checked).length === 1) wd.forEach((i, n) => i.checked = n === L.toDate(value).getDay());
});
function setCheck(h, day, on) {
  S.checks = S.checks.filter(c => c.habit !== h.id || c.day !== day); if (on) S.checks.push({ habit: h.id, day }); ix = null;
  if (!on && L.met(h, idx().by[h.id], day)) toast('Still counts from the time you logged that day');
}
sheet.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target, h = itemOf(f.dataset.id), id = f.dataset.id;
  if (f.id === 'stop-form') { const m = Math.round(+$('#s-min').value), secs = +f.dataset.secs, note = noteOf(); closeSheet(); if (S.timer?.id === id) endTimer(m === mins(secs) ? secs : m * 60, note); return; }
  if (f.id === 'check-form') { setCheck(h, $('#c-day').value, !!e.submitter?.value); ui.keep = true; closeSheet(); commit(); return; }
  if (f.id === 'task-form') {
    const title = $('#k-title').value.trim(); if (!title) { $('#k-title').value = ''; $('#k-title').reportValidity(); return; }
    const rep = f.elements.rep.value, old = S.tasks.find(x => x.id === id), again = readRepeat(f, old); let due = $('#k-due').value || (rep === 'none' ? null : today());
    while (due && L.offWeekday(again, due)) due = L.addDays(due, 1);
    const next = { title, ...again, due, quad: f.elements.quad.value || null };
    if (old) { if (old.done && (rep !== 'none' || due !== old.due)) old.done = null; Object.assign(old, next); } else { S.tasks.push({ id: uid(), ...next, done: null }); if (ui.tasks === 'grid' && rep !== 'none' && due > today()) toast(`Added. It joins the grid ${dayName(due)}.`); }
    navigator.storage?.persist?.().catch(() => {}); closeSheet(); commit(); return;
  }
  if (f.id === 'edit-form') {
    const s = S.sessions.find(x => x.id === id), m = Math.round(+$('#e-min').value);
    if (s) { if (m !== mins(s.secs)) s.secs = m * 60; s.day = $('#e-day').value; if ($('#n-note')) { if (noteOf()) s.note = noteOf(); else delete s.note; } if (S.timer?.id === id) delete S.timer.level; ui.keep = true; toast('Session updated'); }
    closeSheet(); commit(); return;
  }
  if (f.id === 'length-form') {
    const t = S.timer, m = Math.round(+$('#t-min').value), keep = $('#t-keep').checked; closeSheet();
    if (keep) setLength(t?.phase || 'focus', m);
    if (t?.id === id && !t.done) { const gone = L.elapsedMs(t, Date.now()); t.durMs = Math.max(m * 6e4, Math.min(gone, t.durMs)); if (t.pausedLeft != null) t.pausedLeft = Math.max(1, t.durMs - gone); else t.endsAt = Date.now() + t.durMs - gone; }
    commit(); tick(); return;
  }
  if (f.id === 'project-form') {
    const name = $('#p-name').value.trim(), color = +f.elements.color.value; if (!name) { $('#p-name').value = ''; $('#p-name').reportValidity(); return; }
    if (h) Object.assign(h, { name, color }); else { S.projects.push({ id: uid(), name, color, created: today(), done: null }); navigator.storage?.persist?.().catch(() => {}); }
    drawn = ''; closeSheet(); commit(); return;
  }
  if (f.id === 'habit-form') {
    const name = $('#h-name').value.trim(), kind = f.elements.kind.value, plan = readRepeat(f, h && L.planOn(h, today())), min = Math.round(+$('#h-goal').value) || 25, color = +f.elements.color.value;
    if (!name) { $('#h-name').value = ''; $('#h-name').reportValidity(); return; }
    if (h) { h.name = name; h.color = color; h.kind = kind; if (kind === 'time') L.setGoal(h, min, today()); L.setPlan(h, plan, today()); drawn = ''; }
    else { S.habits.push({ id: uid(), name, color, kind, goals: [{ from: '2000-01-01', min }], plans: [{ from: '2000-01-01', ...plan }], archived: false }); navigator.storage?.persist?.().catch(() => {}); }
  } else {
    S.sessions.push({ id: uid(), habit: h.id, day: $('#l-day').value, secs: Math.round(+$('#l-min').value) * 60, at: Date.now(), src: 'manual', ...(noteOf() && { note: noteOf() }) });
    toast('Time added');
  }
  closeSheet(); commit();
});

/* ---------- backup ---------- */
async function exportBackup() {
  const { timer, ...data } = S, text = JSON.stringify({ app: 'habits', exportedAt: new Date().toISOString(), ...data });
  const name = `habits-backup-${today()}.json`, file = new File([text], name, { type: 'application/json' });
  const ok = () => { S.lastBackup = Date.now(); commit(); toast('Backup exported'); };
  if (window.PREVIEW) return ask('Backup works in the real app', 'This preview can’t save files. In the installed app, this opens the share sheet so you can save the backup to Files.', [['OK', null, 'main']]);
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return ok(); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); ok();
}
$('#restore-file').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return; let inc, when = '';
  try { const raw = JSON.parse(await f.text()); inc = L.clean(raw); if (!isNaN(Date.parse(raw.exportedAt))) when = ` from ${dayName(L.dayKey(raw.exportedAt))}`; }
  catch (err) { ask('Couldn’t restore', err instanceof SyntaxError ? 'This file is not a backup from this app.' : err.message, [['OK', null, 'main']]); return; }
  finally { e.target.value = ''; }
  const apply = async next => { await store.put('before-restore', S); S = next; await save(); syncLock(); go({ tab: 'today', habit: null, project: null }); toast('Backup restored'); };
  const sum = s => `${plural(s.habits.length, 'habit')}, ${plural(s.sessions.length, 'session')}, ${plural(s.checks.length, 'check-off')} and ${plural(s.tasks.length, 'task')}, plus ${plural(s.projects.length, 'project')}`;
  const text = `The backup${when} has ${sum(inc)}. You have ${sum(S)} here now. You can undo this in Settings.`;
  ask('Restore this backup?', text, S.habits.length || S.tasks.length || S.projects.length ? [['Replace what’s here', () => apply(inc), 'main'], ['Combine both', () => apply(L.merge(S, inc))], ['Cancel']] : [['Restore', () => apply(inc), 'main'], ['Cancel']]);
});

/* ---------- taps ---------- */
const acts = {
  tab: v => go({ tab: v, habit: null, project: null }), habit: v => go({ tab: 'today', habit: v, project: null }), back: () => go({ habit: null, project: null }),
  // A project finished long ago opens on its last active year, not an empty calendar.
  project: v => { const last = [...idx().by[v].keys()].sort().pop(); go({ tab: 'projects', habit: null, project: v, range: last && last < L.addDays(today(), -364) ? last.slice(0, 4) : 'last' }); },
  more: () => { ui.more = ui.keep = true; render(); },
  unit: v => { ui.unit = v; ui.bar = null; ui.keep = true; render(); }, bar: v => { ui.bar = +v; ui.keep = true; render(); },
  cell: (v, el) => { ui.cell = ui.cell === el.dataset.k ? null : el.dataset.k; ui.keep = true; render(); },
  check: v => { const h = habitOf(v), t = today(); setCheck(h, t, !L.met(h, idx().by[v], t, idx().done[v])); ui.keep = true; commit(); },
  'task-view': v => { ui.tasks = v; ui.keep = true; render(); },
  'edit-task': (v, el) => taskSheet(S.tasks.find(t => t.id === v), el.dataset.q),
  'task-done': v => { const t = S.tasks.find(x => x.id === v), id = uid(); L.completeTask(S, v, today(), id); commit(); toast(t.rep === 'none' ? 'Task done' : `Done. Next: ${dueName(t.due).toLowerCase() === 'tomorrow' ? 'tomorrow' : dueName(t.due)}`, 'Undo', () => { L.undoTask(S, id); commit(); }); },
  'task-undo': v => { L.undoTask(S, v); commit(); toast('Back on your list'); },
  'del-task': v => { const t = S.tasks.find(x => x.id === v), log = S.taskLog.filter(l => l.task === v); closeSheet(); S.tasks = S.tasks.filter(x => x !== t); S.taskLog = S.taskLog.filter(l => l.task !== v); commit(); toast('Task deleted', 'Undo', () => { S.tasks.push(t); S.taskLog.push(...log); S.taskLog.sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0); commit(); }); },
  'edit-habit': v => habitSheet(habitOf(v)), log: v => logSheet(itemOf(v)), close: closeSheet,
  quick: (v, el) => { const i = $('#' + el.dataset.for); i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); },
  'mon-fri': () => sheet.querySelectorAll('[name=wd]').forEach((i, n) => i.checked = n > 0 && n < 6),
  'move-up': v => { const i = S.habits.findIndex(h => h.id === v); let j = i - 1; while (j >= 0 && S.habits[j].archived) j--; if (j >= 0) S.habits.splice(j, 0, S.habits.splice(i, 1)[0]); closeSheet(); commit(); toast(j >= 0 ? 'Moved up' : 'Already at the top'); },
  archive: v => { const h = habitOf(v); if (!h.archived && S.timer?.habit === v) { closeSheet(); return toast('End its timer first'); } h.archived = !h.archived; if (sheet.open) closeSheet(); if (h.archived) ui.habit = null; commit(); toast(h.archived ? 'Archived. Find it in Settings.' : 'Back on your list'); },
  'del-habit': v => { const h = habitOf(v), n = S.sessions.filter(s => s.habit === v).length, c = S.checks.filter(k => k.habit === v).length; ask(`Delete ${h.name}?`, `This removes the habit with ${plural(n, 'session')} and ${plural(c, 'check-off')} for good. Archive keeps them.`, [['Delete', () => { S.habits = S.habits.filter(x => x.id !== v); S.sessions = S.sessions.filter(s => s.habit !== v); S.checks = S.checks.filter(k => k.habit !== v); if (S.timer?.habit === v) S.timer = null; syncLock(); commit(); }, 'danger'], ['Cancel']]); },
  'edit-session': v => editSheet(S.sessions.find(s => s.id === v)),
  length: () => lengthSheet(),
  tone: () => { if (!(S.settings.tone && running() && !tone)) S.settings.tone = !S.settings.tone; save(); },
  discard: () => { closeSheet(); endTimer(0); },
  'del-session': v => { if (sheet.open) closeSheet(); const i = S.sessions.findIndex(s => s.id === v), s = S.sessions[i]; if (!s) return; drawn = ''; S.sessions.splice(i, 1); ui.keep = true; commit(); toast('Session deleted', 'Undo', () => { if (itemOf(s.habit)) { S.sessions.push(s); commit(); } }); },
  start: v => { const t = S.timer; if (t && !t.done) { ui.timerOpen = true; if (t.habit !== v) toast('End this session first'); return render(); } begin(v, 'focus'); },
  phase: v => begin(S.timer.habit, v),
  track: v => { const t = S.timer; if (t && !t.done) { ui.timerOpen = true; if (t.habit !== v) toast('End this session first'); return render(); } begin(v, 'track'); },
  'edit-project': v => projectSheet(projectOf(v)),
  'finish-project': v => {
    const p = projectOf(v), before = p.done; if (S.timer?.habit === v) { if (!S.timer.done) { ui.timerOpen = true; render(); return toast('Stop its timer first'); } S.timer = null; }
    p.done = before ? null : today(); commit(); scrollTo(0, 0); toast(before ? 'Project reopened' : 'Project complete. Its log is kept.', 'Undo', () => { p.done = before; commit(); });
  },
  'del-project': v => { const p = projectOf(v), n = S.sessions.filter(s => s.habit === v).length; ask(`Delete ${p.name}?`, `This removes the project and its ${plural(n, 'session')} for good. Marking it complete keeps them.`, [['Delete', () => { S.projects = S.projects.filter(x => x.id !== v); S.sessions = S.sessions.filter(s => s.habit !== v); if (S.timer?.habit === v) S.timer = null; syncLock(); commit(); }, 'danger'], ['Cancel']]); },
  pause: () => { const t = S.timer, now = Date.now(); if (t.pausedLeft == null) t.pausedLeft = Math.max(1, t.endsAt - now); else { unlockAudio(); t.endsAt = now + t.pausedLeft; t.pausedLeft = null; } commit(); syncLock(); },
  stop: () => { const secs = Math.floor(L.elapsedMs(S.timer, Date.now()) / 1000);
    if (secs >= 60) stopSheet(secs); else ask('End this session?', 'Less than a minute has passed, so there is nothing to log yet.', [['Keep going', null, 'main'], ['End session', () => endTimer(0), 'danger']]); },
  'clear-timer': () => { S.timer = null; syncLock(); commit(); },
  'hide-timer': () => { ui.timerOpen = false; render(); }, 'open-timer': () => { ui.timerOpen = true; renderTimer(); },
  export: exportBackup, restore: () => $('#restore-file').click(),
  'undo-restore': async () => { const old = await store.get('before-restore'); if (!old) return; await store.put('before-restore', S); S = L.upgrade(old); await save(); syncLock(); go({ tab: 'today', habit: null, project: null }); toast('Restore undone'); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) acts[b.dataset.act](b.dataset.v, b); if (toneWanted()) unlockAudio(); syncTone(); renderTimer(); });
// Saved on every keystroke: on iPhone, tapping a button doesn't end editing, so 'change' may never fire.
const MAX = { focus: 180, break: 60 };
function setLength(k, value) {
  const n = Math.round(+value); if (!(n >= 1 && n <= MAX[k])) return false;
  if (S.settings[k] !== n) { S.settings[k] = n; drawn = ''; save(); }
  return true;
}
document.addEventListener('input', e => { if (e.target.id === 'set-focus' || e.target.id === 'set-break') setLength(e.target.id.slice(4), e.target.value); });
document.addEventListener('input', e => { if (e.target.id === 'set-vol') { S.settings.toneVol = +e.target.value; tone?.gain.setTargetAtTime(toneGain(), audio.currentTime, .05); save(); } });
document.addEventListener('change', e => {
  const { id, value, checked } = e.target;
  if (id === 'range') { ui.range = value; ui.cell = null; render(); }
  if (id === 'set-focus' || id === 'set-break') { if (!setLength(id.slice(4), value)) toast(`Pick 1 to ${MAX[id.slice(4)]} minutes`); e.target.value = S.settings[id.slice(4)]; }
  if (e.target.name === 'look') { S.settings.look = value; save(); applyLook(); }
  if (id === 'set-tone') { S.settings.tone = checked; save(); if (toneWanted()) unlockAudio(); syncTone(); }
  if (id === 'set-sound') { S.settings.sound = checked; save(); }
});

/* ---------- start ---------- */
let lastDay = today();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { tick(); syncLock(); } });
(async () => {
  let failed = false;
  try { S = L.upgrade(await store.get('state') || (window.PREVIEW ? window.PREVIEW() : S)); }
  catch { failed = true; if (window.PREVIEW) S = L.upgrade(window.PREVIEW()); }
  ui.timerOpen = !!S.timer; render(); tick(); syncLock();
  if (failed && !window.PREVIEW) toast('This browser is blocking storage, so nothing will be saved. Private browsing can cause this.');
  setInterval(tick, 250);
  if ('serviceWorker' in navigator && !window.PREVIEW) try {
    const had = !!navigator.serviceWorker.controller, r = await navigator.serviceWorker.register('sw.js');
    const offer = w => toast('A new version is ready.', 'Update', () => w.postMessage('update'));
    if (r.waiting && had) offer(r.waiting);
    r.addEventListener('updatefound', () => { const w = r.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); });
  } catch { }
})();
