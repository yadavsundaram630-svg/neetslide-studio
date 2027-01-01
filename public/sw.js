const CACHE_NAME = 'neetslide-studio-shell-v3';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache
          .addAll([
            './manifest.webmanifest',
            './icons/icon-192.png',
            './icons/icon-512.png',
            './icons/icon-maskable-512.png',
          ])
          .catch(() => {}),
      ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

function shouldBypassCache(url) {
  const host = url.hostname.toLowerCase();
  if (url.pathname.includes('/api/')) return true;
  if (
    host.includes('firebaseapp.com') ||
    host.includes('firebaseio.com') ||
    host.includes('identitytoolkit.googleapis.com') ||
    host.includes('securetoken.googleapis.com') ||
    host.includes('firestore.googleapis.com') ||
    host.includes('generativelanguage.googleapis.com') ||
    host.includes('api.groq.com') ||
    host.includes('openrouter.ai') ||
    url.pathname.includes('/__/auth/')
  ) {
    return true;
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (shouldBypassCache(url)) return;
  if (url.origin !== self.location.origin) return;

  // Lightweight network-first with cache fallback
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((cached) => {
          if (cached) return cached;
          if (req.mode === 'navigate') return caches.match('./');
          return Response.error();
        }),
      ),
  );
});
