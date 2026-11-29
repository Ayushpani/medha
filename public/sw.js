// Service worker: makes the app installable, opens offline, and shows push reminders.

const VERSION = 'medha-v6';
const SHELL = [
  '/', '/index.html', '/styles.css', '/manifest.webmanifest', '/icon.svg',
  '/js/app.js', '/js/ui.js', '/js/brain.js', '/js/parser.js', '/js/store.js', '/js/voice.js', '/js/i18n.js',
  '/js/lock.js', '/js/actions.js', '/js/push.js', '/js/agent.js', '/js/device.js', '/js/config.js', '/js/qr.js',
  '/js/lang/hi.js', '/js/lang/hinglish.js', '/js/lang/en.js', '/js/lang/mr.js', '/js/lang/bn.js', '/js/lang/ta.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Network first so updates arrive; the cache keeps the app opening without internet.
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(event.request, copy)); }
        return res;
      })
      .catch(() => caches.match(event.request).then((hit) => hit || caches.match('/index.html'))),
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'Medha', body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Medha', {
    body: data.body || '',
    tag: data.tag || 'yaad',
    icon: '/icon.svg',
    badge: '/icon.svg',
    vibrate: [300, 150, 300, 150, 300],
    requireInteraction: true,
    renotify: true,
    data: { url: data.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      // A family alert opens the family page; a reminder goes to the elder's app, never the other way round.
      const wantFamily = target.startsWith('/family');
      for (const client of list) {
        const isFamily = new URL(client.url).pathname.startsWith('/family');
        if (isFamily !== wantFamily || !('focus' in client)) continue;
        if (!wantFamily) client.postMessage({ type: 'remind', url: target });
        return client.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
