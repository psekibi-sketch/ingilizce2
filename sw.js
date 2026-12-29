// Lingo Ders Arkadaşım - Service Worker (Hafif Kurulum & Talep Üzerine Çevrimdışı Önbellek)
const APP_VERSION = '4.20.0';
const SHELL_CACHE_NAME = `lingo-ders-arkadasim-shell-v${APP_VERSION}`;
const MEDIA_CACHE_NAME = 'lingo-ders-arkadasim-media-v1';

// Sadece hafif uygulama çekirdeği ilk kurulumda önbelleğe alınır (~2 MB).
// Görseller (WebP) görüntülendikçe otomatik olarak medya önbelleğine kaydedilir.
const CORE_SHELL_ASSETS = [
  './',
  'index.html',
  'manifest.json',
  'version.json',
  'favicon.ico',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png'
];

// 1. Kurulum: Çekirdek dosyaları önbelleğe al ve beklemeden devreye gir
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE_NAME).then((cache) => {
      return cache.addAll(CORE_SHELL_ASSETS).catch((err) => {
        console.warn('[SW] Bazı çekirdek dosyalar önbelleğe alınamadı:', err);
      });
    })
  );
});

// 2. Etkinleştirme: Eski sürüm önbelleklerini temizle (medya önbelleğini koru)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== SHELL_CACHE_NAME && name !== MEDIA_CACHE_NAME)
          .map((name) => {
            console.log('[SW] Eski önbellek silindi:', name);
            return caches.delete(name);
          })
      );
    }).then(() => {
      return self.clients.claim();
    }).then(() => {
      return self.clients.matchAll({ type: 'window' }).then((clients) => {
        clients.forEach((client) => {
          client.postMessage({ type: 'SW_ACTIVATED', cache: SHELL_CACHE_NAME, version: APP_VERSION });
        });
      });
    })
  );
});

// 3. İstek Yakalama
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Sadece aynı kaynak (origin) isteklerini önbellekle; üçüncü parti API/CDN isteklerine karışma
  if (url.origin !== self.location.origin) return;

  // HTML, ana dizin, manifest ve version.json -> Network-First (her zaman en güncel kod)
  const isHtmlOrConfig =
    request.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('index.html') ||
    url.pathname.endsWith('version.json') ||
    url.pathname.endsWith('manifest.json');

  if (isHtmlOrConfig) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(SHELL_CACHE_NAME).then((cache) => cache.put(request, responseClone));
          }
          return networkResponse;
        })
        .catch(() => {
          return caches.match(request).then((cachedResponse) => {
            return cachedResponse || caches.match('index.html') || caches.match('./');
          });
        })
    );
    return;
  }

  // Görseller (.webp, .png, .jpg, .ico, .svg) -> Talep üzerine (lazy) Stale-While-Revalidate
  const isImage = /\.(webp|png|jpg|jpeg|ico|svg)$/i.test(url.pathname);
  const targetCacheName = isImage ? MEDIA_CACHE_NAME : SHELL_CACHE_NAME;

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(targetCacheName).then((cache) => cache.put(request, responseClone));
          }
          return networkResponse;
        })
        .catch(() => null);

      return cachedResponse || fetchPromise;
    })
  );
});

// Manuel komut dinleyici (zorla güncelleme çağrısı)
self.addEventListener('message', (event) => {
  if (event.data && event.data.action === 'skipWaiting') {
    self.skipWaiting();
  }
});
