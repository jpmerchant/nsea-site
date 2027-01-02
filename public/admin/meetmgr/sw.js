// Meet Manager service worker: the app files are cached so the screen opens with no internet. Network first.
const SHELL = 'meetmgr-shell-v6';
const FILES = ['./', 'index.html', 'app.mjs', 'app.css', 'lib/shadow.mjs', 'lib/timing.mjs', 'lib/scoring.mjs', 'seed.html', 'seed.mjs', 'lib/entries.mjs', 'lib/seeding.mjs', '../meet/lib/dqcodes.mjs'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('meetmgr-shell-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // A redirect means the sign-in page stepped in: use the cached copy rather than cache or show that.
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && !r.redirected) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); return r; }
    return caches.match(e.request, { ignoreSearch: true }).then((m) => m || r);
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
