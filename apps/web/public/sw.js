/**
 * PWA offline/static shell cache only; legacy push delivery must stay disabled.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
const CACHE_PREFIX = "lifeos-shell-";
const CACHE_NAME = `${CACHE_PREFIX}v35`;
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icon-192.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    await Promise.all([
      caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)))),
      (async () => {
        // Clear push from devices that installed an earlier LifeOS version.
        const subscription = await self.registration.pushManager?.getSubscription().catch(() => null);
        if (subscription) await subscription.unsubscribe().catch(() => false);
        const notifications = await (self.registration.getNotifications?.().catch(() => []) ?? []);
        for (const notification of notifications) notification.close();
      })(),
    ]);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/")
  ) return;

  event.respondWith((async () => {
    // Next's fingerprinted assets never change at the same URL.
    const immutableAsset = url.pathname.startsWith("/_next/static/");
    if (immutableAsset) {
      const cached = await caches.match(event.request);
      if (cached) return cached;
    }

    // The home screen is the installed PWA entrypoint. Serve its saved shell now,
    // while checking for a fresh copy without holding up the first paint.
    // Other paths remain network-first so unexpected routes preserve HTTP errors.
    if (event.request.mode === "navigate" && url.pathname === "/") {
      const cachedShell = await caches.match("/") || await caches.match(event.request);
      if (cachedShell) {
        event.waitUntil((async () => {
          try {
            const latest = await fetch(event.request);
            if (latest.ok) {
              await caches.open(CACHE_NAME).then((cache) => cache.put("/", latest.clone()));
            }
          } catch {
            // Offline launches keep the saved shell; retry on the next navigation.
          }
        })());
        return cachedShell;
      }
    }

    try {
      const response = await fetch(event.request);
      // A reachable origin can still be temporarily unavailable. Keep the installed
      // app usable from its cached shell, but never hide deliberate 4xx responses.
      if (event.request.mode === "navigate" && (
        response.status === 500 ||
        (response.status >= 502 && response.status <= 504) ||
        (response.status >= 520 && response.status <= 524)
      )) {
        const cached = await caches.match(event.request) || await caches.match("/");
        if (cached) return cached;
      }
      if (response.ok && (immutableAsset || event.request.mode === "navigate" || APP_SHELL.includes(url.pathname))) {
        const copy = response.clone();
        // Saving a response must not block its delivery to the page.
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => undefined));
      }
      return response;
    } catch {
      const cached = await caches.match(event.request);
      if (cached) return cached;
      if (event.request.mode === "navigate") {
        return (await caches.match("/")) || Response.error();
      }
      return Response.error();
    }
  })());
});
