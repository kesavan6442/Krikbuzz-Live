// Krikbuzz Live Service Worker (Bonus: Offline PWA for the scorecard)
// Uses network-first for HTML & APIs so users always get the latest version when online.
const CACHE_NAME = "krikbuzz-live-v2";
const APP_SHELL = ["/", "/index.html", "/manifest.json", "/krikbuzz-logo.jpg", "/hero-stadium-light.jpg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Never intercept Socket.IO or non-match API calls
  if (url.pathname.startsWith("/socket.io/")) return;

  // Never cache local dev server assets so Vite HMR always stays fresh
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    if (!url.pathname.startsWith("/api/matches")) return;
  }

  // Network-first cache for match scorecard APIs (offline fallback)
  if (url.pathname.startsWith("/api/matches")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  if (url.pathname.startsWith("/api/")) return;

  // Network-first for HTML navigation so deployments always load fresh JS bundles
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("/index.html", clone));
          return response;
        })
        .catch(() => caches.match("/index.html"))
    );
    return;
  }

  // Stale-while-revalidate for static assets
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
