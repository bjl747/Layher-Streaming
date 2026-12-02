// Layher Streaming service worker.
// Network-first for everything, falling back to cache when offline, so the
// family always sees fresh data but the app shell still opens with no signal.
const CACHE = 'layher-streaming-v3';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(['./', './index.html', './styles.css', './manifest.webmanifest'])
        .catch(() => {})
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;      // let Firebase/Google requests through untouched
  if (url.pathname.startsWith('/__/')) return;          // Firebase Hosting auth helpers

  // Always ask the server (it answers "unchanged" cheaply), so a phone never
  // mixes an old copy of one file with a new copy of another after an update.
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});
