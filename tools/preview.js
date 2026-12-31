// Builds one self-contained page with sample data, for looking at the app before it is hosted.
const fs = require('fs'), d = __dirname + '/../docs/', r = f => fs.readFileSync(d + f, 'utf8');
function PREVIEW() {
  const L = Logic, S = L.fresh(), t = L.dayKey(Date.now()); let x = 7; const rnd = () => (x = x * 16807 % 2147483647) / 2147483647;
  [['Reading', 30, 0, .8], ['Guitar', 25, 1, .55], ['Spanish', 20, 2, .7], ['Side project', 60, 6, .5], ['Exercise', 45, 4, .75], ['Drawing', 25, 3, .3]].forEach(([name, min, color, p], i) => {
    S.habits.push({ id: 'h' + i, name, color, goals: [{ from: '2000-01-01', min }], ...(name === 'Exercise' && { plans: [{ from: '2000-01-01', rep: 'weekly', days: [1, 2, 3, 4, 5], every: 2 }] }), archived: false });
    for (let n = 420 - i * 50; n >= 0; n--) if (!(name === 'Exercise' && [0, 6].includes(L.toDate(L.addDays(t, -n)).getDay())) && rnd() < p + .15 * Math.sin(n / 25 + i) && (n || i % 2 === 0))
      S.sessions.push({ id: `s${i}-${n}`, habit: 'h' + i, day: L.addDays(t, -n), secs: Math.max(5, Math.round(min * (.4 + rnd() * 1.3) * (n < 90 ? 1.2 : 1) / 5) * 5) * 60, at: +L.toDate(L.addDays(t, -n)) + Math.round(rnd() * 480 - 180) * 6e4, src: 'timer' });
  });
  ['Take vitamins', 'No phone in bed'].forEach((name, i) => {
    S.habits.push({ id: 'c' + i, name, color: 5 + i * 2, kind: 'check', goals: [{ from: '2000-01-01', min: 25 }], archived: false });
    for (let n = 200; n >= i; n--) if (rnd() < .82 - i * .3) S.checks.push({ habit: 'c' + i, day: L.addDays(t, -n) });
  });
  [['Renew passport', 'do', 0, 'none', 3], ['Water the plants', 'quick', 0, 'custom', 3], ['Plan spring trip', 'plan', null, 'none', 3], ['Weekly review', 'plan', 2, 'weekly', 3], ['Pay electricity bill', 'do', -1, 'none', 3], ['Sort old photos', 'drop', null, 'none', 3], ['Return library books', null, 1, 'none', 3], ['Call the dentist', null, null, 'none', 3]].forEach(([title, quad, d, rep, every], i) =>
    S.tasks.push({ id: 't' + i, title, quad, due: d == null ? null : L.addDays(t, d), rep, every, done: null }));
  [['Website redesign', 0, .5, null], ['Garden shed', 5, .35, null], ['Photo book', 4, .3, 40]].forEach(([name, color, p, end], i) => {
    S.projects.push({ id: 'p' + i, name, color, created: L.addDays(t, -150), done: end ? L.addDays(t, -end) : null });
    for (let n = 150 - i * 20; n >= (end || i); n--) if (rnd() < p) S.sessions.push({ id: `p${i}-${n}`, habit: 'p' + i, day: L.addDays(t, -n), secs: Math.round(1200 + rnd() * 8000), at: +L.toDate(L.addDays(t, -n)) + 36e5, src: 'timer', ...(n % 3 === 0 && { note: ['First layout', 'Fixed the menu', 'Sorted photos'][n / 3 % 3] }) });
  });
  S.taskLog.push({ id: 'l1', task: 't1', day: L.addDays(t, -3), due: L.addDays(t, -3) });
  return S;
}
let h = r('index.html')
  .replace(/<title>.*<\/title>/, '<title>Habits app preview</title>\n<meta name="claude:search" content="A working preview of a phone habit tracker and Pomodoro focus timer, filled with sample data. Start timers, tap days on GitHub-style heatmaps, and browse weekly trends, streaks and levels. Red header with a white heatmap.">')
  .replace(/<link rel=.*>\n/g, '').replace(/<script>try .*<\/script>\n/, '').replace(/<meta name="(apple|mobile|description).*>\n/g, '')
  .replace('</head>', () => `<style>${r('style.css')}</style>\n</head>`)
  .replace('<script src="logic.js"></script>', () => `<script>${r('logic.js')}</script>\n<script>window.PREVIEW = ${PREVIEW};</script>`)
  .replace('<script src="app.js"></script>', () => `<script>${r('app.js')}</script>`);
fs.mkdirSync(__dirname + '/../preview', { recursive: true }); fs.writeFileSync(__dirname + '/../preview/index.html', h);
