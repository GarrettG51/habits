const test = require('node:test'), eq = require('node:assert').deepStrictEqual, { throws, equal } = require('node:assert'), L = require('../docs/logic.js');
const habit = () => ({ id: 'a', name: 'Read', color: 0, goals: [{ from: '2000-01-01', min: 30 }], plans: [{ from: '2000-01-01', rep: 'daily', days: [], every: 2 }], archived: false });
const s = (id, day, min) => ({ id, habit: 'a', day, secs: min * 60, at: null, src: 'manual' });
test('days cross DST, leap days and years', () => {
  equal(L.addDays('2026-03-07', 1), '2026-03-08'); equal(L.addDays('2026-03-08', 1), '2026-03-09'); equal(L.addDays('2026-10-31', 2), '2026-11-02');
  equal(L.addDays('2028-02-28', 1), '2028-02-29'); equal(L.addDays('2026-12-31', 1), '2027-01-01'); equal(L.isDay('2026-02-30'), false);
});
test('streak survives an unfinished today and breaks on a miss', () => {
  const h = habit(), d = L.index({ habits: [h], sessions: [s('1', '2026-01-01', 30), s('2', '2026-01-02', 30), s('3', '2026-01-03', 30), s('4', '2026-01-05', 20), s('5', '2026-01-05', 10)] }).by.a;
  const st = t => { const { current, best } = L.track(h, d, new Set(), t); return { current, best }; };
  eq(st('2026-01-06'), { current: 1, best: 3 }); eq(st('2026-01-07'), { current: 0, best: 3 });
});
test('a new goal leaves earlier days alone', () => {
  const h = habit(); L.setGoal(h, 60, '2026-05-01'); L.setGoal(h, 45, '2026-05-01');
  eq([L.goalOn(h, '2026-04-30'), L.goalOn(h, '2026-05-01'), h.goals.length], [30, 45, 2]);
});
test('an old save gains the new lists and keeps everything', () => {
  const { plans, ...bare } = habit(), old = { version: 1, habits: [bare], sessions: [s('1', '2026-01-01', 30)], timer: null, lastBackup: 5, settings: { focus: 20, break: 5, sound: true } };
  const up = L.upgrade(old); equal(up.habits[0].plans[0].rep, 'daily'); eq(L.upgrade({ ...old, tasks: [{ id: 't', due: '2026-01-05', rep: 'weekly' }] }).tasks[0].days, [1]); eq(up.projects, []); eq([up.version, up.checks, up.tasks, up.taskLog, up.habits[0].kind], [5, [], [], [], 'time']); eq([up.sessions, up.settings, up.lastBackup], [old.sessions, { ...old.settings, look: 'sage' }, 5]); equal(L.upgrade({ ...up, settings: { look: 'sand' } }).settings.look, 'sand');
  const c = L.clean(old); eq([c.sessions.length, c.habits[0].name, c.habits[0].kind, c.settings.focus], [1, 'Read', 'time', 20]);
});
test('check-offs make streaks, and mix with timed days', () => {
  const h = { ...habit(), kind: 'check' }, d = new Map([['2026-01-01', 1800], ['2026-01-02', 60]]), done = new Set(['2026-01-02', '2026-01-03']);
  eq([...L.metDays(h, d, done).keys()].sort(), ['2026-01-01', '2026-01-02', '2026-01-03']); const x = L.track(h, d, done, '2026-01-04'); eq([x.current, x.best], [3, 3]);
});
test('days off keep a streak, missed scheduled days end it', () => {
  // 2026-01-05 is a Monday
  const h = { ...habit(), kind: 'check', plans: [{ from: '2000-01-01', rep: 'weekly', days: [1, 2, 3, 4, 5], every: 2 }] }, week = [5, 6, 7, 8, 9].map(d => `2026-01-0${d}`), go = (days, t) => L.track(h, new Map(), new Set(days), t);
  let x = go(week, '2026-01-11'); eq([x.current, x.due, x.next, x.state.get('2026-01-10')], [5, false, '2026-01-12', 'off']);
  x = go([...week, '2026-01-12'], '2026-01-12'); eq([x.current, x.doneToday], [6, true]);
  x = go(week, '2026-01-13'); eq([x.current, x.best, x.due], [0, 5, true]); eq(L.recent(x, '2026-01-13', 30), { hit: 5, all: 6 });
  equal(go([...week, '2026-01-10'], '2026-01-12').current, 6);
});
test('every few days counts from the last time', () => {
  const h = { ...habit(), kind: 'check', plans: [{ from: '2000-01-01', rep: 'custom', days: [], every: 3 }] }, go = (days, t) => L.track(h, new Map(), new Set(days.map(d => `2026-01-${d}`)), `2026-01-${t}`);
  let x = go(['01', '04', '06'], '08'); eq([x.current, x.due, x.next], [3, false, '2026-01-09']); x = go(['01', '04', '06'], '09'); eq([x.current, x.due], [3, true]);
  x = go(['01', '04'], '14'); eq([x.current, x.best, x.due], [0, 2, true]); eq(L.recent(x, '2026-01-14', 30), { hit: 2, all: 5 }); equal(go([], '01').due, true);
});
test('a new schedule leaves earlier days alone', () => {
  const h = { ...habit(), kind: 'check' }, days = new Set(['2026-01-02', '2026-01-05']); L.setPlan(h, { rep: 'weekly', days: [1], every: 2 }, '2026-01-05'); L.setPlan(h, { rep: 'weekly', days: [1], every: 9 }, '2026-01-06');
  equal(h.plans.length, 2); const x = L.track(h, new Map(), days, '2026-01-10'); eq([x.state.get('2026-01-03'), x.state.get('2026-01-06'), x.current], ['missed', 'off', 1]);
});
test('task repeats', () => {
  const next = (rep, due, today, days = [1]) => L.nextDue({ rep, due, every: 3, days }, today);
  eq([next('weekly', '2026-01-09', '2026-01-09', [1, 2, 3, 4, 5]), next('weekly', '2026-01-05', '2026-01-05', [1, 4])], ['2026-01-12', '2026-01-08']);
  eq([next('daily', '2026-01-05', '2026-01-05'), next('daily', '2026-01-01', '2026-01-05'), next('weekly', '2026-01-05', '2026-01-07'), next('weekly', '2026-01-05', '2026-01-20'), next('weekly', '2026-01-12', '2026-01-10'), next('custom', '2026-01-01', '2026-01-30')],
    ['2026-01-06', '2026-01-06', '2026-01-12', '2026-01-26', '2026-01-19', '2026-02-02']);
});
test('finishing and undoing tasks', () => {
  const st = { ...L.fresh(), tasks: [{ id: 'x', rep: 'none', due: null, done: null }, { id: 'y', rep: 'daily', due: '2026-01-01', done: null }] }, [x, y] = st.tasks;
  L.completeTask(st, 'x', '2026-01-02', '1'); L.completeTask(st, 'x', '2026-01-02', '1b'); eq([x.done, st.taskLog.length], ['2026-01-02', 1]); L.undoTask(st, '1'); eq([x.done, st.taskLog.length], [null, 0]);
  L.completeTask(st, 'y', '2026-01-01', '2'); L.completeTask(st, 'y', '2026-01-02', '3'); L.undoTask(st, '2'); equal(y.due, '2026-01-03'); L.undoTask(st, '3'); equal(y.due, '2026-01-02');
});
test('levels', () => eq([0, 59, 60, 179, 180, 2700].map(m => L.level(m * 60).level), [1, 1, 2, 2, 3, 10]));
test('series buckets add up', () => {
  const d = new Map([['2026-12-31', 600], ['2026-12-01', 60], ['2026-01-01', 30]]);
  eq(['day', 'week', 'month'].map(u => L.series(d, u, '2026-12-31').length), [30, 12, 12]);
  eq(L.series(d, 'month', '2026-12-31').map(x => x.secs), [30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 660]);
});
test('themes in backups', () => { const f = { ...L.fresh(), settings: { look: 'lake' } }; equal(L.clean(f).settings.look, 'lake'); f.settings.look = '"x'; equal(L.clean(f).settings.look, 'sage'); });
test('tone curve starts anywhere and stretches', () => {
  const r = p => p.map(x => Math.round(x * 1000) / 1000); eq(r(L.toneFrom(0, 1500).map(p => p[0])), [0, 210, 360, 420, 660, 720, 960, 1020, 1380, 1500]); eq(r(L.toneFrom(.14, 1500)[0]), [0, 140, 150]);
  eq(r(L.toneFrom(.5, 3000)[1]), [420, 140, 150]); eq(L.toneFrom(1, 1500), [[0, 156.8, 170.2]]);
});
test('elapsed time ignores pauses', () => { equal(L.elapsedMs({ durMs: 1000, endsAt: 500, pausedLeft: null }, 200), 700); equal(L.elapsedMs({ durMs: 1000, endsAt: 0, pausedLeft: 400 }, 9999), 600); });
test('backup round trip, bad files refused, merge skips duplicates', () => {
  const st = { ...L.fresh(), habits: [{ ...habit(), kind: 'check' }], projects: [{ id: 'p', name: 'Site', color: 3, created: '2026-01-01', done: '2026-01-04' }], sessions: [s('1', '2026-01-01', 30), { ...s('2', '2026-01-02', 40), habit: 'p', note: 'Layout' }], checks: [{ habit: 'a', day: '2026-01-02' }],
    tasks: [{ id: 't', title: 'Call', quad: 'do', due: '2026-01-03', rep: 'custom', days: [6], every: 4, done: null }], taskLog: [{ id: 'l', task: 't', day: '2026-01-02', due: null }] };
  const { timer, ...data } = st; eq(L.clean(JSON.parse(JSON.stringify(data))), st);
  for (const bad of [null, [], {}, { ...data, version: 6 }, { ...data, projects: [{ id: 'a', name: 'same id as a habit' }] }, { ...data, checks: [{ habit: 'p', day: '2026-01-01' }], projects: [{ id: 'p', name: 'P' }] }, { ...data, checks: [{ habit: 'zz', day: '2026-01-01' }] }, { ...data, taskLog: [{ id: 'l', task: 'zz', day: '2026-01-01' }] }, { ...data, sessions: [{ ...s('1', '2026-01-01', 1), habit: 'zz' }] }, { ...data, habits: [{ id: '"><img>', name: 'x' }] }]) throws(() => L.clean(bad));
  equal(L.merge(st, { ...st, sessions: [s('1', '2026-01-01', 30), s('3', '2026-01-02', 5)] }).sessions.length, 3);
});
