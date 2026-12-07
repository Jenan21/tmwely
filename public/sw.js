/* Service Worker — جنان برو
   الواجهة: الشبكة أولاً ثم النسخة المخزنة (لتعمل الشاشة حتى مع ضعف الاتصال)
   واجهات API: لا تُخزَّن أبداً */
const CACHE = 'jenan-v15';
const SHELL = ['/', '/index.html', '/styles.css', '/logo.png', '/manifest.webmanifest',
  '/js/app.js', '/js/brand.js', '/js/core.js', '/js/home.js', '/js/deals.js', '/js/contacts.js', '/js/recommend.js', '/js/calculator.js', '/js/daily.js', '/js/more.js', '/js/admin.js',
  '/icons/icon-192.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  if (url.origin !== location.origin && !url.hostname.includes('fonts.g')) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('/') : undefined)))
  );
});
