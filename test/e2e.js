// Drives the app in a phone-sized browser. Run: node test/e2e.js (needs playwright). Add "flow" or "looks" to run one half.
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
  await p2.locator('[data-act=clear-timer]').click(); await p2.reload(); assert.match(await p2.locator('.habit').first().innerText(), /36m of 30m[\s\S]*Goal met/); step('data survives reload offline');
  await p2.locator('[data-act=habit]').first().click(); await p2.locator('[data-act=log]').click(); await p2.fill('#l-min', '40'); await p2.fill('#l-day', '2026-06-09'); await p2.click('#log-form .main');
  assert.match(await p2.locator('.tiles').innerText(), /2 days\s+current streak/); step('manual time builds a 2 day streak');
  await p2.locator('rect[data-k="2026-06-09"]').click(); assert.match(await p2.locator('#read').innerText(), /40m, goal 30m/); step('heatmap day tap');
  await p2.locator('[data-v=settings]').click(); const [dl] = await Promise.all([p2.waitForEvent('download'), p2.locator('[data-act=export]').click()]); const f = out + '/backup.json'; await dl.saveAs(f); step('backup exported');
  const before = JSON.parse(fs.readFileSync(f)); assert.equal(before.sessions.length, 6);
  fs.writeFileSync(out + '/bad.json', '{"habits":[1],"sessions":[]}');
  await p2.setInputFiles('#restore-file', out + '/bad.json'); assert.match(await p2.locator('#sheet').innerText(), /damaged/); await p2.locator('#sheet button').click(); step('damaged backup refused');
  await p2.locator('[data-v=today]').click(); await p2.locator('[data-act=habit]').first().click(); await p2.locator('[data-act=edit-habit]').click(); await p2.locator('[data-act=del-habit]').click(); await p2.locator('#sheet .danger').click(); assert.equal(await p2.locator('.habit').count(), 11);
  await p2.setInputFiles('#restore-file', f); await p2.locator('#sheet .main').click(); await p2.waitForFunction(() => document.querySelectorAll('.habit').length === 12); assert.match(await p2.locator('.habit').first().innerText(), /36m of 30m/); step('restore brings the deleted habit and its time back');
  await p2.locator('[data-v=settings]').click(); await p2.locator('#undo').click(); await p2.waitForFunction(() => document.querySelectorAll('.habit').length === 11); step('restore can be undone');
  assert.deepEqual(errs, []); await b.close();
}
async function looks() {
  const b = await chromium.launch(), errs = [];
  await Promise.all([['light', 390], ['dark', 360]].map(async ([scheme, w]) => {
    const q = await (await b.newContext({ ...opts, viewport: { width: w, height: 844 }, colorScheme: scheme })).newPage(); q.on('pageerror', e => errs.push(e.message)); await q.goto('file://' + path.join(__dirname, '../preview/index.html')); await q.waitForSelector('.habit');
    const shot = async n => { assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow ' + n); await q.screenshot({ path: `${out}/${scheme}-${n}.png`, fullPage: n !== 'today' && n !== 'edit' }); };
    await shot('today'); await q.locator('[data-act=habit]').first().click(); await shot('habit'); await q.locator('[data-act=edit-habit]').click(); await shot('edit'); await q.locator('[data-act=close]').click(); await q.locator('[data-v=trends]').click(); await shot('trends'); await q.locator('[data-v=settings]').click(); await shot('settings');
  }));
  assert.deepEqual(errs, []); step('no script errors, no sideways overflow'); await b.close();
}
const only = process.argv[2];
Promise.all([only !== 'looks' && flow(), only !== 'flow' && looks()]).catch(e => { console.error(e); process.exit(1); });
