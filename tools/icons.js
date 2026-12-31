// Draws the app icons. Run: node tools/icons.js (needs playwright)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), o = [.25,.55,.3,.8, .4,1,.7,1, .9,.6,1,.45, 1,.85,1,1];
  for (const s of [180, 192, 512]) {
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<body style="margin:0"><svg width="${s}" height="${s}" viewBox="0 0 100 100" style="display:block"><rect width="100" height="100" fill="#c8321f"/>${o.map((a, i) => `<rect x="${19 + i % 4 * 16}" y="${19 + (i >> 2) * 16}" width="14" height="14" rx="4" fill="#fff" fill-opacity="${a}"/>`).join('')}</svg>`);
    await p.screenshot({ path: `${__dirname}/../docs/icon-${s}.png` });
  }
  await b.close();
})();
