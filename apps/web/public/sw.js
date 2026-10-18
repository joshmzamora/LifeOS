/**
 * PWA offline/static shell cache only; legacy push delivery must stay disabled.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
const CACHE_PREFIX = "lifeos-shell-";
const CACHE_NAME = `${CACHE_PREFIX}v30`;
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

    try {
      const response = await fetch(event.request);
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
