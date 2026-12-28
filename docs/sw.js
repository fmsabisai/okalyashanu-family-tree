// Network-first service worker: always fresh when online, works offline from cache.
const CACHE = 'ft-v35'
const SHELL = ['./', 'index.html', 'css/app.css', 'css/ui.css', 'js/app.js', 'js/ui.js', 'js/print.js', 'js/firebase-config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const cacheable = u.origin === location.origin || /cdn\.jsdelivr\.net|fonts\.(googleapis|gstatic)\.com|gstatic\.com\/firebasejs/.test(u.href);
  if (!cacheable) return;
  const fresh = u.origin === location.origin ? fetch(e.request, { cache: 'no-cache' }) : fetch(e.request);
  e.respondWith(fresh.then(r => {
    if (r.ok || r.type === 'opaque') { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});

// ---- push notifications (sent by the photo gateway through Firebase Cloud Messaging) ----
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { data: { title: 'Family tree', body: e.data && e.data.text() } }; }
  const m = Object.assign({}, d.notification || {}, d.data || {});
  const title = m.title || 'Family tree';
  e.waitUntil(self.registration.showNotification(title, {
    body: m.body || '', icon: 'icons/icon-192.png', badge: 'icons/favicon-32.png', tag: m.tag || undefined, renotify: !!m.tag,
    data: { link: m.link || (d.fcmOptions && d.fcmOptions.link) || './' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const link = new URL((e.notification.data && e.notification.data.link) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => c.url.startsWith(self.registration.scope));
    if (w) return w.focus().then(c => (c || w).navigate ? (c || w).navigate(link) : null).catch(() => self.clients.openWindow(link));
    return self.clients.openWindow(link);
  }));
});
