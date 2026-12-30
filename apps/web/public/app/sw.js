const CACHE_NAME = 'aisology-win-2027-v43';
const SHELL_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/supro-2027.css',
  './assets/supro-studio.css',
  './assets/supro-2027-shell.js',
  './assets/supro-os.js',
  './assets/sia-toolbox.js',
  './assets/admito-center.js',
  './assets/visuals/vis_ecosystem_journey.jpg',
  './assets/visuals/vis_tuto_study.jpg',
  './assets/visuals/vis_testo_exam.jpg',
  './assets/visuals/vis_sia_helper.jpg',
  './assets/visuals/vis_admito_pathways.jpg',
  './assets/visuals/vis_wa_tg_connect.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_URLS).catch(() => {}))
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
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/rest/')) {
    if (
      url.pathname === '/api/edu/test-series' ||
      url.pathname === '/api/edu/current-affairs' ||
      url.pathname === '/api/student/scholarships'
    ) {
      event.respondWith(
        fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => caches.match(req))
      );
    }
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'AISOLOGY · aisology.win',
    body: 'Daily study mission & exam update',
    url: '/',
  };
  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: './icon.png',
      badge: './icon.png',
      data: { url: payload.url || '/' },
      tag: payload.tag || 'aisology-study-alert',
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
