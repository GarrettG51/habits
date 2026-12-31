const test = require('node:test'), eq = require('node:assert').deepStrictEqual, { throws, equal } = require('node:assert'), L = require('../docs/logic.js');
const habit = () => ({ id: 'a', name: 'Read', color: 0, goals: [{ from: '2000-01-01', min: 30 }], archived: false });
const s = (id, day, min) => ({ id, habit: 'a', day, secs: min * 60, at: null, src: 'manual' });
test('days cross DST, leap days and years', () => {
  equal(L.addDays('2026-03-07', 1), '2026-03-08'); equal(L.addDays('2026-03-08', 1), '2026-03-09'); equal(L.addDays('2026-10-31', 2), '2026-11-02');
  equal(L.addDays('2028-02-28', 1), '2028-02-29'); equal(L.addDays('2026-12-31', 1), '2027-01-01'); equal(L.isDay('2026-02-30'), false);
});
test('streak survives an unfinished today and breaks on a miss', () => {
  const h = habit(), d = L.index({ habits: [h], sessions: [s('1', '2026-01-01', 30), s('2', '2026-01-02', 30), s('3', '2026-01-03', 30), s('4', '2026-01-05', 20), s('5', '2026-01-05', 10)] }).by.a;
  eq(L.streaks(h, d, '2026-01-06'), { current: 1, best: 3 }); eq(L.streaks(h, d, '2026-01-07'), { current: 0, best: 3 });
});
test('a new goal leaves earlier days alone', () => {
  const h = habit(); L.setGoal(h, 60, '2026-05-01'); L.setGoal(h, 45, '2026-05-01');
  eq([L.goalOn(h, '2026-04-30'), L.goalOn(h, '2026-05-01'), h.goals.length], [30, 45, 2]);
});
test('levels', () => eq([0, 59, 60, 179, 180, 2700].map(m => L.level(m * 60).level), [1, 1, 2, 2, 3, 10]));
test('series buckets add up', () => {
  const d = new Map([['2026-12-31', 600], ['2026-12-01', 60], ['2026-01-01', 30]]);
  eq(['day', 'week', 'month'].map(u => L.series(d, u, '2026-12-31').length), [30, 12, 12]);
  eq(L.series(d, 'month', '2026-12-31').map(x => x.secs), [30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 660]);
});
test('tone curve starts anywhere and stretches', () => {
  const r = p => p.map(x => Math.round(x * 1000) / 1000); eq(r(L.toneFrom(0, 1500).map(p => p[0])), [0, 210, 360, 420, 660, 720, 960, 1020, 1380, 1500]); eq(r(L.toneFrom(.14, 1500)[0]), [0, 140, 150]);
  eq(r(L.toneFrom(.5, 3000)[1]), [420, 140, 150]); eq(L.toneFrom(1, 1500), [[0, 156.8, 170.2]]);
});
test('elapsed time ignores pauses', () => { equal(L.elapsedMs({ durMs: 1000, endsAt: 500, pausedLeft: null }, 200), 700); equal(L.elapsedMs({ durMs: 1000, endsAt: 0, pausedLeft: 400 }, 9999), 600); });
test('backup round trip, bad files refused, merge skips duplicates', () => {
  const st = { ...L.fresh(), habits: [habit()], sessions: [s('1', '2026-01-01', 30)] };
  const { timer, ...data } = st; eq(L.clean(JSON.parse(JSON.stringify(data))), st);
  for (const bad of [null, [], {}, { ...data, version: 2 }, { ...data, sessions: [{ ...s('1', '2026-01-01', 1), habit: 'zz' }] }, { ...data, habits: [{ id: '"><img>', name: 'x' }] }]) throws(() => L.clean(bad));
  equal(L.merge(st, { ...st, sessions: [s('1', '2026-01-01', 30), s('2', '2026-01-02', 5)] }).sessions.length, 2);
});
