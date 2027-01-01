// Drives the app in a phone-sized browser. Run: node test/e2e.js (needs playwright). Add "flow", "tasks", "projects", "themes", "tones" or "looks" to run one part.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '../docs'), out = path.join(__dirname, '../shots'); fs.mkdirSync(out, { recursive: true });
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };
const srv = http.createServer((q, r) => { let f = path.join(root, q.url.split('?')[0].replace('/app/', '/')); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': types[f.split('.').pop()] || 'text/plain' }); r.end(b); }); });
const opts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, acceptDownloads: true }, step = m => console.log('ok', m);
async function flow() {
  await new Promise(r => srv.listen(8123, r));
  const b = await chromium.launch();
  const c = await b.newContext(opts), p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  const act = (a, v) => p.locator(`[data-act="${a}"]${v ? `[data-v="${v}"]` : ''}:visible`).first().click(), text = s => p.locator(s).innerText();
  const url = 'http://localhost:8123/app/';
  await p.clock.install({ time: new Date('2026-06-10T10:00:00') }); await p.goto(url); await p.waitForFunction(() => navigator.serviceWorker.ready);
  await p.screenshot({ path: out + '/empty.png' });
  for (const [n, g] of [['<b>Read</b>', 30], ...[...Array(11)].map((_, i) => [`Habit ${i + 2}`, 20])]) { await act('edit-habit'); await p.fill('#h-name', n); await p.fill('#h-goal', String(g)); await p.click('#habit-form .main'); }
  assert.equal(await p.locator('.habit').count(), 12); assert.equal(await p.locator('.name b').count(), 0); step('12 habits, names escaped');
  const start = () => p.locator('.play').first().click();
  await start(); assert.match(await text('#left'), /^(25:00|24:59)$/); await p.clock.fastForward(600e3); await act('pause'); await p.clock.fastForward(300e3);
  assert.match(await text('#left'), /^(15:00|14:59)$/); step('pause holds the time'); await p.screenshot({ path: out + '/timer.png' });
  await act('pause'); await p.clock.fastForward(60e3); await act('stop'); await p.locator('#sheet .main').click(); assert.match(await text('.habit >> nth=0'), /11m of 30m/); step('ending early logs 11m');
  // iPhone keeps the field focused when a button is tapped, so no change event arrives
  await act('tab', 'settings'); await p.evaluate(() => { const i = document.querySelector('#set-focus'); i.focus(); i.value = '1'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-v=today]').click(); });
  await p.locator('.play').nth(1).click(); assert.match(await text('#left'), /^(01:00|00:59)$/); step('focus length setting takes effect');
  await p.clock.fastForward(61e3); assert.match(await text('#timer'), /1m logged/); await act('phase', 'focus'); await act('length'); await p.fill('#t-min', '25'); await p.check('#t-keep'); await p.locator('#sheet .main').click(); assert.match(await text('#left'), /^(25:00|24:59)$/); step('length changed on the running timer');
  await p.clock.fastForward(20 * 60e3); await act('stop'); await p.fill('#s-min', '8'); await p.locator('#sheet .main').click(); assert.match(await text('.habit >> nth=1'), /9m of 20m/); step('forgot to stop: logs 8m instead of 20m');
  await p.locator('.play').nth(2).click(); await p.clock.fastForward(24 * 60e3); await act('stop'); await p.clock.fastForward(3 * 60e3); await p.screenshot({ path: out + '/stop.png' }); await p.fill('#s-min', '6'); await p.locator('#sheet .main').click(); assert.match(await text('.habit >> nth=2'), /6m of 20m/); step('finishing while the end sheet is open still logs the chosen time');
  await p.locator('.play').nth(2).click(); await p.clock.fastForward(26 * 60e3); await p.screenshot({ path: out + '/done.png' }); await act('edit-session'); await p.fill('#e-min', '10'); await p.locator('#sheet .main').click(); assert.match(await text('#timer'), /10m logged, 16m today/); await act('clear-timer'); step('finished session adjusted');
  await p.locator('.habit .open').nth(2).click(); await p.locator('#view [data-act=edit-session]').first().click(); await p.locator('#sheet [data-act=del-session]').click(); assert.equal(await p.locator('#view [data-act=edit-session]').count(), 1); await act('back'); step('session deleted from history');
  await start(); await p.clock.fastForward(2 * 60e3); await p.screenshot({ path: out + '/running.png' }); await p.clock.fastForward(3 * 60e3); await p.close({ runBeforeUnload: false });
  // app killed mid-session, reopened two hours later with no connection
  await c.setOffline(true); srv.closeAllConnections(); await new Promise(r => srv.close(r));
  const p2 = await c.newPage(); p2.on('pageerror', e => errs.push(e.message)); await p2.clock.install({ time: new Date('2026-06-10T13:00:00') }); await p2.goto(url);
  await p2.waitForSelector('#timer:visible'); assert.match(await p2.locator('#timer').innerText(), /25m logged, 36m today/); step('killed app reopened offline logs the full 25m once');
  await p2.locator("[data-act=clear-timer]").click(); await p2.evaluate(() => store.queue); await p2.reload(); assert.match(await p2.locator('.habit').first().innerText(), /36m of 30m[\s\S]*Goal met/); step('data survives reload offline');
  await p2.locator('[data-act=habit]').first().click(); await p2.locator('[data-act=log]').click(); await p2.fill('#l-min', '40'); await p2.fill('#l-day', '2026-06-09'); await p2.click('#log-form .main');
  assert.match(await p2.locator('.tiles').innerText(), /2 days\s+current streak/); step('manual time builds a 2 day streak');
  await p2.locator('rect[data-k="2026-06-09"]').click(); assert.match(await p2.locator('#read').innerText(), /40m, goal 30m/); step('heatmap day tap');
  await p2.locator('[data-v=settings]').click(); const [dl] = await Promise.all([p2.waitForEvent('download'), p2.locator('[data-act=export]').click()]); const f = out + '/backup.json'; await dl.saveAs(f); step('backup exported');
  const before = JSON.parse(fs.readFileSync(f)); assert.equal(before.sessions.length, 6);
  fs.writeFileSync(out + '/bad.json', '{"habits":[1],"sessions":[]}');
  await p2.setInputFiles('#restore-file', out + '/bad.json'); await p2.locator('#sheet', { hasText: 'damaged' }).waitFor(); await p2.locator('#sheet button').click(); step('damaged backup refused');
  await p2.locator('[data-v=today]').click(); await p2.locator('[data-act=habit]').first().click(); await p2.locator('[data-act=edit-habit]').click(); await p2.locator('[data-act=del-habit]').click(); await p2.locator('#sheet .danger').click(); assert.equal(await p2.locator('.habit').count(), 11);
  await p2.setInputFiles('#restore-file', f); await p2.locator('#sheet', { hasText: 'Restore this backup' }).waitFor(); await p2.locator('#sheet .main').click(); await p2.waitForFunction(() => document.querySelectorAll('.habit').length === 12); assert.match(await p2.locator('.habit').first().innerText(), /36m of 30m/); step('restore brings the deleted habit and its time back');
  await p2.locator('[data-v=settings]').click(); await p2.locator('#undo').click(); await p2.waitForFunction(() => document.querySelectorAll('.habit').length === 11); step('restore can be undone');
  assert.deepEqual(errs, []); await b.close();
}
async function tasks() {
  const b = await chromium.launch(), c = await b.newContext(opts), p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  const act = (a, v) => p.locator(`[data-act="${a}"]${v ? `[data-v="${v}"]` : ''}:visible`).first().click(), view = () => p.innerText('#view'), save = () => p.locator('#sheet .main').click();
  const s2 = http.createServer(srv.listeners('request')[0]); await new Promise(r => s2.listen(8124, r));
  await p.clock.install({ time: new Date('2026-06-10T10:00:00') }); await p.goto('http://localhost:8124/app/'); await p.waitForSelector('.habit, .btn');
  // Put a save from the version before check-offs and tasks on the phone, then open the app.
  await p.evaluate(() => store.put('state', { version: 1, habits: [{ id: 'old', name: 'Read', color: 0, goals: [{ from: '2000-01-01', min: 30 }], archived: false }], sessions: [{ id: 's', habit: 'old', day: '2026-06-09', secs: 2400, at: null, src: 'manual' }], timer: null, lastBackup: null, settings: { focus: 20, break: 5, sound: true } }));
  await p.reload(); await p.waitForSelector('.habit'); await act('habit'); assert.match(await view(), /40m\s+total focus/); await act('back'); step('save from the previous version opens with its history');
  await act('edit-habit'); await p.fill('#h-name', 'Vitamins'); await p.fill('#h-goal', ''); await p.click('text=Check off'); assert.equal(await p.isVisible('#h-goal'), false); await save();
  await act('check'); assert.match(await view(), /Done today/); await act('check'); assert.match(await view(), /Not done yet/); await act('check');
  await p.locator('.habit .open').nth(1).click(); await act('log'); await p.fill('#c-day', '2026-06-09'); await save(); assert.match(await view(), /2 days\s+current streak/); assert.match(await view(), /This week: 2 days/); await p.screenshot({ path: out + '/check.png', fullPage: true }); step('check-off habit: today, another day, streak');
  await act('back'); await p.locator('.habit .open').first().click(); await act('edit-habit'); await p.click('text=Check off'); await save(); assert.match(await view(), /1 day\s+done in total/); await act('edit-habit'); await p.click('text=Minutes'); await save(); assert.match(await view(), /40m\s+total focus/); step('switching kind both ways keeps history');
  // Exercise Monday to Friday: 2026-06-10 is a Wednesday
  await act('back'); const cell = d => p.locator(`rect[data-k="${d}"]`), lv = async d => (await cell(d).getAttribute('class')).match(/l\d/)[0]; assert.deepEqual([await lv('2026-06-09'), await lv('2026-06-10'), await lv('2026-06-01')], ['l4', 'l2', 'l0']); await cell('2026-06-10').click(); assert.equal(await p.innerText('#read'), 'Today: 1 of 2 done'); step('all-habits heatmap shows how full each day was');
  await act('edit-habit'); await p.fill('#h-name', 'Exercise'); await p.click('text=Check off'); await p.locator('.pick.three').getByText('Weekly').click(); await act('mon-fri'); await save(); assert.match(await view(), /Exercise\s+Not done yet/);
  await act('edit-habit'); await p.fill('#h-name', 'Laundry'); await p.click('text=Check off'); await p.locator('.pick.three').getByText('Weekly').click(); await p.locator('.pick.seven').getByText('Sa').click(); await p.locator('.pick.seven').getByText('We').click(); await save();
  assert.match(await view(), /of 3\s+done today[\s\S]*Not today\s+Laundry\s+Next Sat, Jun 13/); await p.screenshot({ path: out + '/off.png' });
  await p.locator('.habit', { hasText: 'Exercise' }).locator('.open').click(); assert.match(await view(), /Repeats Mon to Fri/); await p.locator('rect[data-k="2026-06-07"]').click(); assert.match(await p.innerText('#read'), /day off/); step('weekday schedules, days off shown apart');
  await act('edit-habit'); await p.locator('.pick.three').getByText('Custom').click(); await p.fill('#k-every', '2'); await save(); await act('check'); assert.match(await view(), /Repeats every 2 days/); await act('back'); await p.evaluate(() => { S.habits = S.habits.filter(h => !['Exercise', 'Laundry'].includes(h.name)); S.checks = S.checks.filter(c => habitOf(c.habit)); commit(); }); step('every few days schedule');
  await act('tab', 'tasks'); const add = async (t, rep, o = {}) => { await act('edit-task'); await p.fill('#k-title', t); if (o.due) await p.fill('#k-due', o.due); await p.locator('.pick.four').getByText(rep).click(); if (o.every) await p.fill('#k-every', o.every); if (o.wd) await act('mon-fri'); if (o.quad) await p.locator('#sheet .pick').getByText(o.quad).click(); await save(); };
  await add('<i>Bill</i>', 'Never', { due: '2026-06-08', quad: 'Do first' }); await add('Plants', 'Custom', { every: '3' }); await add('Review', 'Weekly', { due: '2026-06-10' }); await add('Someday', 'Never');
  assert.match(await view(), /3 tasks due[\s\S]*<i>Bill<\/i>\s+Overdue from Mon, Jun 8, do first[\s\S]*No date\s+Someday/); step('tasks added, titles escaped');
  const tick = n => p.locator('.task', { hasText: n }).locator('[data-act=task-done]').click(), due = n => p.evaluate(n => S.tasks.find(t => t.title === n).due, n);
  await tick('Plants'); assert.equal(await due('Plants'), '2026-06-13'); await tick('Review'); assert.equal(await due('Review'), '2026-06-17'); await p.locator('#toast button').click(); assert.equal(await due('Review'), '2026-06-10'); await tick('Someday'); assert.match(await view(), /Done[\s\S]*Someday/); step('repeats move on, undo works');
  await act('task-undo'); assert.match(await view(), /No date\s+Someday/); await act('task-view', 'grid'); assert.match(await p.innerText('.quad.q-do'), /Bill/); assert.doesNotMatch(await view(), /Plants/); assert.match(await view(), /Not sorted yet[\s\S]*Someday/); step('grid sorts open tasks');
  await act('tab', 'today'); assert.match(await view(), /Tasks due[\s\S]*Bill/); await p.clock.fastForward(3 * 864e5); await p.clock.runFor(500); assert.match(await view(), /Tasks due[\s\S]*Plants/); step('repeating task comes back on its day, app left open'); await p.evaluate(() => store.queue);
  await act('tab', 'tasks'); await act('task-view', 'list'); await add('Standup', 'Weekly', { due: '2026-06-13', wd: 1 }); assert.equal(await due('Standup'), '2026-06-15'); await tick('Standup'); assert.equal(await due('Standup'), '2026-06-16'); step('task on weekdays skips the weekend'); await p.evaluate(() => { S.tasks = S.tasks.filter(t => t.title !== 'Standup'); S.taskLog = S.taskLog.filter(l => S.tasks.some(t => t.id === l.task)); return commit(); });
  await p.reload(); await p.waitForSelector('.habit'); await act('tab', 'settings'); const [dl] = await Promise.all([p.waitForEvent('download'), act('export')]), f = out + '/backup2.json'; await dl.saveAs(f);
  await p.evaluate(async () => { S = L.fresh(); await save(); }); await p.setInputFiles('#restore-file', f); await p.locator('#sheet', { hasText: '2 habits, 1 session, 2 check-offs and 4 tasks, plus 0 projects' }).waitFor(); await save(); await p.waitForSelector('.habit'); assert.match(await view(), /Tasks due[\s\S]*Bill/); step('backup and restore carry check-offs and tasks');
  assert.deepEqual(errs, []); await b.close(); s2.closeAllConnections(); s2.close();
}
async function projects() {
  const b = await chromium.launch(), c = await b.newContext(opts), p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  const act = (a, v) => p.locator(`[data-act="${a}"]${v ? `[data-v="${v}"]` : ''}:visible`).first().click(), view = () => p.innerText('#view'), save = () => p.locator('#sheet .main').click();
  const s3 = http.createServer(srv.listeners('request')[0]); await new Promise(r => s3.listen(8125, r));
  await p.clock.install({ time: new Date('2026-06-10T10:00:00') }); await p.goto('http://localhost:8125/app/'); await p.waitForSelector('.btn');
  // A save from the version before projects
  await p.evaluate(() => store.put('state', { version: 3, habits: [{ id: 'old', name: 'Read', color: 0, kind: 'time', goals: [{ from: '2000-01-01', min: 30 }], plans: [{ from: '2000-01-01', rep: 'weekly', days: [1, 2, 3], every: 2 }], archived: false }], sessions: [{ id: 's', habit: 'old', day: '2026-06-09', secs: 2400, at: null, src: 'manual' }], checks: [], tasks: [{ id: 't', title: 'Bill', quad: null, due: '2026-06-10', rep: 'none', days: [3], every: 3, done: null }], taskLog: [], timer: null, lastBackup: null, settings: { focus: 20, break: 5, sound: true, tone: false, toneVol: .5 } }));
  await p.reload(); await p.waitForSelector('.habit'); assert.match(await view(), /Read[\s\S]*Bill/); step('save from the previous version opens');
  await act('tab', 'projects'); await act('edit-project'); await p.fill('#p-name', '<u>Site</u>'); await save(); await act('track'); assert.match(await p.innerText('#left'), /^00:0/);
  await p.clock.fastForward(65 * 60e3); assert.match(await p.innerText('#left'), /^1:05:0/); await p.screenshot({ path: out + '/track.png' }); await act('pause'); await p.clock.fastForward(30 * 60e3); await act('pause'); await p.clock.fastForward(5 * 60e3);
  await act('stop'); await p.fill('#n-note', 'First <layout>'); await save(); await act('project'); assert.match(await view(), /<u>Site<\/u>\s+1h 10m in total[\s\S]*First <layout>/); step('open-ended tracking counts up past an hour, skips the pause, logs with a note');
  await act('start'); assert.match(await p.innerText('#left'), /^(20:00|19:59)$/); await p.clock.fastForward(21 * 60e3); assert.match(await p.innerText('#timer'), /20m logged, 1h 30m today/); await act('clear-timer');
  await act('log'); await p.fill('#l-min', '30'); await p.fill('#l-day', '2026-06-08'); await p.fill('#n-note', 'Sketches'); await save(); assert.match(await view(), /2h in total\s+Started Mon, Jun 8/); await p.locator('rect[data-k="2026-06-08"]').click(); assert.equal(await p.innerText('#read'), 'Mon, Jun 8: 30m'); step('focus timer, time by hand and heatmap');
  await act('track'); await p.clock.fastForward(3 * 60e3); await p.evaluate(() => store.queue); await p.reload(); await p.waitForSelector('#timer:visible'); assert.match(await p.innerText('#left'), /^03:0/); await act('hide-timer'); await act('tab', 'projects'); await act('project'); await act('finish-project'); assert.match(await p.innerText('#timer'), /Stop and log/); await act('stop'); await save(); step('tracking survives the app closing');
  await act('finish-project'); assert.match(await view(), /finished today[\s\S]*Reopen[\s\S]*Sketches/); await act('back'); assert.match(await view(), /Completed\s+<u>Site<\/u>\s+2h 3m\s+Finished today/); await act('project'); await act('finish-project'); assert.match(await view(), /Mark complete/); await act('finish-project'); step('complete, view the log, reopen');
  await act('tab', 'trends'); assert.match(await view(), /Where your time goes\s+<u>Site<\/u>\s+2h 3m\s+Read\s+40m/); await act('project'); assert.match(await view(), /Sketches/); await act('back');
  await act('tab', 'settings'); const [dl] = await Promise.all([p.waitForEvent('download'), act('export')]), f = out + '/backup3.json'; await dl.saveAs(f); await p.evaluate(async () => { S = L.fresh(); await save(); });
  await p.setInputFiles('#restore-file', f); await p.locator('#sheet', { hasText: 'plus 1 project' }).waitFor(); await save(); await p.waitForSelector('.habit'); await act('tab', 'projects'); await act('project'); assert.match(await view(), /2h 3m in total[\s\S]*First <layout>/); step('backup and restore carry projects and notes');
  await act('edit-project'); await act('del-project'); await p.locator('#sheet .danger').click(); assert.match(await view(), /Add your first project/); assert.equal(await p.evaluate(() => S.sessions.length), 1); step('deleting a project leaves habits alone');
  assert.deepEqual(errs, []); await b.close(); s3.closeAllConnections(); s3.close();
}
async function themes() {
  const b = await chromium.launch(), errs = [], bad = [];
  await Promise.all(['light', 'dark'].map(async scheme => {
    const q = await (await b.newContext({ ...opts, colorScheme: scheme })).newPage(); q.on('pageerror', e => errs.push(e.message)); q.setDefaultTimeout(8000);
    await q.goto('file://' + path.join(__dirname, '../preview/index.html')); await q.waitForSelector('.habit'); await q.locator('[data-v=settings]').click(); await q.screenshot({ path: `${out}/${scheme}-picker.png` });
    for (const look of ['classic', 'sand', 'rosewood', 'sage', 'lake', 'forest']) {
      await q.locator('[data-v=settings]').click(); await q.locator(`.looks [data-look=${look}]`).click(); assert.equal(await q.evaluate(() => document.documentElement.dataset.look), look);
      bad.push(...(await q.evaluate(() => {
        const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), probe = document.createElement('i');
        const rgb = (v, host) => { host.append(probe); probe.style.color = `var(--${v})`; cv.fillStyle = v[0] === '#' ? v : getComputedStyle(probe).color; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
        const lum = c => c.map(x => (x /= 255) <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((s, x, i) => s + x * [.2126, .7152, .0722][i], 0);
        const night = document.querySelector('#timer'), out = [], need = (a, c, min, host = document.body) => { const [x, y] = [lum(rgb(a, host)), lum(rgb(c, host))].sort((m, n) => n - m), r = (x + .05) / (y + .05); if (r < min) out.push(`${a} on ${c} ${r.toFixed(2)} < ${min}`); };
        for (const g of ['bg', 'card']) { need('ink', g, 7); need('dim', g, 4.5); need('danger', g, 4.5); }
        need('#ffffff', 'field', 4.5); need('onfield', 'field', 4.5); need('onpress', 'press', 7); need('press', 'bg', 7); need('accent', 'bg', 3);
        need('nightink', 'night', 7, night); need('nightdim', 'night', 4.5, night); need('nightink', 'night2', 4.5, night);
                for (let i = 0; i < 8; i++) { need('c' + i, 'night', 3, night); need('c' + i, 'bg', 3); }
        // Heatmap: every level must differ clearly from the one before it and from the page.
        const key = document.createElement('div'); key.innerHTML = [1, 2, 3, 4].map(n => `<i class="l${n}"></i>`).join(''); let top = document.createElement('div'); top.className = 'cal'; document.querySelector('header.field').append(top); top.append(key); need('onfield', 'field', 7);
        const px = c => { cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); }, page = px(getComputedStyle(document.querySelector('header.field')).backgroundColor);
        const lab = c => { const [r, g, b] = c.map(x => (x /= 255) <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4), [l, m, s] = [.4122 * r + .5363 * g + .0815 * b, .2119 * r + .6807 * g + .1074 * b, .0883 * r + .2817 * g + .63 * b].map(Math.cbrt); return [.2105 * l + .7936 * m - .0041 * s, 1.978 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s]; };
        const gap = (x, y) => { const q = lab(y); return 100 * Math.hypot(...lab(x).map((v, i) => v - q[i])); };
        for (const c of ['hue', 'h0', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7']) { key.style.setProperty('--h', `var(--${c})`); const l = [...key.children].map(e => px(getComputedStyle(e).backgroundColor)), min = (what, got, n) => { if (!(got >= n)) out.push(`heatmap ${c}: ${what} ${got.toFixed(1)} < ${n}`); };
          for (let n = 1; n < 4; n++) min(`level ${n + 1} from ${n}`, gap(l[n], l[n - 1]), 7);
          min('full from light', gap(l[3], l[0]), 26); min('full from the background', gap(l[3], page), 20); min('full against the background, contrast', (lum(l[3]) + .05) / (lum(page) + .05), 2.2); }
        top.remove();
        probe.remove(); return out;
      })).map(x => `${look} ${scheme}: ${x}`));
      if (scheme === 'light') { await q.locator('[data-act=tab][data-v=today]').click(); await q.screenshot({ path: `${out}/look-${look}.png` }); await q.locator('[data-act=habit]').first().click(); await q.screenshot({ path: `${out}/look-${look}-habit.png` }); }
    }
  }));
  assert.deepEqual(bad, []); step('every theme readable: text, charts, buttons and timer');
  const s4 = http.createServer(srv.listeners('request')[0]); await new Promise(r => s4.listen(8126, r));
  const p = await (await b.newContext(opts)).newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto('http://localhost:8126/app/'); await p.waitForSelector('.btn'); assert.equal(await p.evaluate(() => document.documentElement.dataset.look), 'sage');
  await p.locator('[data-v=settings]').click(); await p.locator('.looks [data-look=rosewood]').click(); await p.evaluate(() => store.queue); await p.reload(); await p.waitForSelector('.btn'); assert.equal(await p.evaluate(() => S.settings.look + getComputedStyle(document.body).backgroundColor), 'rosewoodrgb(236, 211, 209)'); step('theme is remembered');
  assert.deepEqual(errs, []); await b.close(); s4.closeAllConnections(); s4.close();
}
async function tones() {
  const b = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] }), p = await (await b.newContext(opts)).newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.join(__dirname, '../preview/index.html')); await p.waitForSelector('.habit');
  // Render a 100 second session and count zero crossings per ear, so 1 second is 1% of the curve.
  const hz = await p.evaluate(async () => {
    const rate = 8000, c = new OfflineAudioContext(2, 100 * rate, rate), t = buildTone(c, 0, 100); t.gain.value = 1; const r = await c.startRendering();
    const f = (ch, at) => { const d = r.getChannelData(ch); let first = 0, last = 0, n = 0; for (let i = Math.max(1, (at - .5) * rate | 0); i < Math.min(d.length, (at + .5) * rate); i++) if (d[i - 1] < 0 && d[i] >= 0) { const x = i - d[i] / (d[i] - d[i - 1]); if (!first) first = x; else n++; last = x; } return n * rate / (last - first); };
    return [.5, 15, 23, 26, 29, 43, 46, 49, 63, 69, 91, 99.5].map(s => [f(0, s), f(1, s)]);
  });
  const want = [[156.2, 169.5], [140, 150], [140, 150], [145, 155.5], [150, 161], [150, 161], [145, 155.5], [140, 150], [140, 150], [150, 161], [150, 161], [156.4, 169.6]];
  want.forEach((w, i) => w.forEach((x, e) => assert.ok(Math.abs(hz[i][e] - x) < .6, `point ${i} ear ${e}: ${hz[i][e]} wanted ${x}`))); step('tone frequencies measured per ear: ' + hz.map(x => x.map(v => v.toFixed(1)).join('/')).join(' '));
  const on = () => p.evaluate(() => !!tone), wait = v => p.waitForFunction(v => !!tone === v, v), tap = a => p.locator(`[data-act="${a}"]:visible`).first().click();
  await p.locator('.play').first().click(); assert.equal(await on(), false); await tap('tone'); await wait(true); await p.screenshot({ path: out + '/tone.png' });
  await tap('pause'); await wait(false); await tap('pause'); await wait(true); await p.evaluate(() => audio.suspend()); await p.waitForTimeout(2300); await p.evaluate(() => { window.old = tone; return audio.resume(); }); await p.waitForFunction(() => tone && tone !== old); step('tone pauses, resumes and catches up after an interruption');
  await p.evaluate(() => { S.timer.endsAt = Date.now() + 300; }); await p.waitForFunction(() => S.timer.done && !tone); step('tone stops when the session ends');
  await tap('phase'); await p.waitForTimeout(400); assert.equal(await on(), false); step('no tone in breaks'); assert.deepEqual(errs, []); await b.close();
}
async function looks() {
  const b = await chromium.launch(), errs = [];
  await Promise.all([['light', 390], ['dark', 360]].map(async ([scheme, w]) => {
    const q = await (await b.newContext({ ...opts, viewport: { width: w, height: 844 }, colorScheme: scheme })).newPage(); q.on('pageerror', e => errs.push(e.message)); await q.goto('file://' + path.join(__dirname, '../preview/index.html')); await q.waitForSelector('.habit');
    const shot = async n => { assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow ' + n); await q.screenshot({ path: `${out}/${scheme}-${n}.png`, fullPage: n !== 'today' && n !== 'edit' }); };
    await shot('today'); await q.locator('[data-act=habit]').first().click(); await shot('habit'); await q.locator('[data-act=back]').click(); await q.locator('.habit', { hasText: 'Exercise' }).locator('.open').click(); await shot('exercise'); await q.locator('[data-act=edit-habit]').click(); await shot('edit'); await q.locator('[data-act=close]').click(); await q.locator('[data-v=trends]').click(); await shot('trends'); await q.locator('[data-act=tab][data-v=projects]').click(); await shot('projects'); await q.locator('[data-act=project]').first().click(); await shot('project'); await q.locator('[data-v=tasks]').click(); await shot('tasks'); await q.locator('[data-act=edit-task]').first().click(); await shot('task-form'); await q.locator('[data-act=close]').click(); await q.locator('[data-v=grid]').click(); await shot('grid'); await q.locator('[data-v=settings]').click(); await shot('settings');
  }));
  assert.deepEqual(errs, []); step('no script errors, no sideways overflow'); await b.close();
}
const only = process.argv[2];
Promise.all(Object.entries({ flow, tasks, projects, themes, tones, looks }).map(([k, f]) => (!only || only === k) && f())).catch(e => { console.error(e); process.exit(1); });
