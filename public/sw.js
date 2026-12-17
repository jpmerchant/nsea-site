// NSEA Swim app service worker (scope /): member alerts only. It caches no pages, so the site is never served stale.
// A push carries no data (worker/alerts.mjs): this fetches the device's recent alerts with its own key and shows the new
// ones. Meet Day keeps its own service worker under /meetday/.
const STORE = 'nsea-alerts';

async function kept(name) { const r = await (await caches.open(STORE)).match('/__' + name); return r ? r.text() : null; }
async function keep(name, v) { await (await caches.open(STORE)).put('/__' + name, new Response(v)); }

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    const key = await kept('key');
    let alerts = [];
    try {
      const r = await fetch('/api/alerts/inbox', { headers: { 'x-device-key': key || '' }, cache: 'no-store' });
      if (r.ok) alerts = (await r.json()).alerts || [];
    } catch { /* no signal: show the general note below */ }
    const seen = new Set(JSON.parse((await kept('seen')) || '[]'));
    const fresh = alerts.filter((a) => !seen.has(a.id)).reverse();
    // A push must always show something (iPhone stops pushes to apps that stay quiet).
    if (!fresh.length) fresh.push({ id: 'update', title: 'NSEA Swim', body: 'You have a new team alert.', url: '/account/#alerts' });
    for (const a of fresh.slice(-4)) {
      await self.registration.showNotification(a.title, { body: a.body || '', tag: 'nsea-' + a.id, icon: '/app/icon-192.png', badge: '/app/icon-192.png', data: { url: a.url || '/account/#alerts' } });
      seen.add(a.id);
    }
    await keep('seen', JSON.stringify([...seen].slice(-200)));
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/account/#alerts', self.location.origin).href;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = list.find((x) => new URL(x.url).origin === self.location.origin && !new URL(x.url).pathname.startsWith('/meetday/'));
    if (c) { await c.focus(); if ('navigate' in c) await c.navigate(url).catch(() => {}); return; }
    await self.clients.openWindow(url);
  })());
});
