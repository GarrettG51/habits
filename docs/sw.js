// Keeps the whole app on the phone so it opens with no connection.
// Change VERSION with every release: that is what makes phones fetch the new files.
const VERSION = 'habits-v13';
const FILES = ['./', 'index.html', 'style.css', 'logic.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  // Other sites can share this origin on github.io, so only our own caches are removed.
  for (const k of await caches.keys()) if (k.startsWith('habits-') && k !== VERSION) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
