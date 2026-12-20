const CACHE_NAME = 'notey-cache-v5';
const ASSETS = [
  './',
  './index.html',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || !data.type) return;

  if (data.type === 'SHOW_STATIC_SUMMARY') {
    event.waitUntil(
      self.registration.showNotification(data.title || 'Notey', {
        body: data.body || 'Žiadne nadchádzajúce úlohy ani udalosti.',
        tag: 'notey-static-summary',
        renotify: false,
        silent: true,
        requireInteraction: true,
        icon: './icon-192.png',
        badge: './icon-192.png',
        actions: [
          { action: 'open', title: 'Otvoriť' },
          { action: 'refresh', title: 'Obnoviť' }
        ],
        data: { url: './index.html' }
      })
    );
  }

  if (data.type === 'CLEAR_STATIC_SUMMARY') {
    event.waitUntil(
      self.registration.getNotifications({ tag: 'notey-static-summary' }).then((notifs) => {
        notifs.forEach((n) => n.close());
      })
    );
  }

  if (data.type === 'SHOW_REMINDER') {
    event.waitUntil(
      self.registration.showNotification(data.title || 'Notey Reminder', {
        body: data.body || '',
        tag: data.tag || 'notey-reminder-' + Date.now(),
        renotify: true,
        requireInteraction: false,
        vibrate: [150, 80, 150],
        icon: './icon-192.png',
        badge: './icon-192.png',
        data: { url: './index.html' }
      })
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  if (event.action === 'refresh') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        if (clients.length) {
          clients[0].postMessage({ type: 'REFRESH_STATIC_REQUEST' });
        } else {
          return self.clients.openWindow('./index.html');
        }
      })
    );
    return;
  }

  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './index.html';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes('index.html') || client.url.endsWith('/')) {
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
