# Habits

Habit tracker and Pomodoro timer for iPhone. Plain HTML, CSS and JavaScript, no build step and no server.

- `docs/` is the whole app. Host this folder as is (GitHub Pages: deploy from branch, folder `/docs`).
- Change `VERSION` in `docs/sw.js` with every release, or phones keep the old files.
- Data lives in IndexedDB on the device. Keep old saves and backups loading when you change its shape (`clean` in `docs/logic.js`).
- Tests: `node --test test/logic.test.js` and `node test/e2e.js` (needs Playwright).
- `node tools/preview.js` builds a one-page preview with sample data.
