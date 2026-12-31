// Builds one self-contained page with sample data, for looking at the app before it is hosted.
const fs = require('fs'), d = __dirname + '/../docs/', r = f => fs.readFileSync(d + f, 'utf8');
function PREVIEW() {
  const L = Logic, S = L.fresh(), t = L.dayKey(Date.now()); let x = 7; const rnd = () => (x = x * 16807 % 2147483647) / 2147483647;
  [['Reading', 30, 0, .8], ['Guitar', 25, 1, .55], ['Spanish', 20, 2, .7], ['Side project', 60, 6, .5], ['Stretching', 10, 4, .75], ['Drawing', 25, 3, .3]].forEach(([name, min, color, p], i) => {
    S.habits.push({ id: 'h' + i, name, color, goals: [{ from: '2000-01-01', min }], archived: false });
    for (let n = 420 - i * 50; n >= 0; n--) if (rnd() < p + .15 * Math.sin(n / 25 + i) && (n || i % 2 === 0))
      S.sessions.push({ id: `s${i}-${n}`, habit: 'h' + i, day: L.addDays(t, -n), secs: Math.max(5, Math.round(min * (.4 + rnd() * 1.3) * (n < 90 ? 1.2 : 1) / 5) * 5) * 60, at: +L.toDate(L.addDays(t, -n)) + Math.round(rnd() * 480 - 180) * 6e4, src: 'timer' });
  });
  return S;
}
let h = r('index.html')
  .replace(/<title>.*<\/title>/, '<title>Habits app preview</title>\n<meta name="claude:search" content="A working preview of a phone habit tracker and Pomodoro focus timer, filled with sample data. Start timers, tap days on GitHub-style heatmaps, and browse weekly trends, streaks and levels. Red header with a white heatmap.">')
  .replace(/<link rel=.*>\n/g, '').replace(/<meta name="(apple|mobile|description).*>\n/g, '')
  .replace('</head>', () => `<style>${r('style.css')}</style>\n</head>`)
  .replace('<script src="logic.js"></script>', () => `<script>${r('logic.js')}</script>\n<script>window.PREVIEW = ${PREVIEW};</script>`)
  .replace('<script src="app.js"></script>', () => `<script>${r('app.js')}</script>`);
fs.mkdirSync(__dirname + '/../preview', { recursive: true }); fs.writeFileSync(__dirname + '/../preview/index.html', h);
