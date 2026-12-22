/**
 * PWA offline/static shell cache only; legacy push delivery must stay disabled.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
const CACHE_PREFIX = "lifeos-shell-";
const CACHE_NAME = `${CACHE_PREFIX}v37`;
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icon-192.png",
  "/apple-touch-icon.png",
];

// The shell names its scripts and styles by release. Saved alone, a new shell
// cannot start offline because its files were never downloaded.
async function saveShellAssets(cache, shell) {
  const html = await shell.text();
  const assets = new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((match) => match[1].replaceAll("&amp;", "&")));
  await Promise.all([...assets].map(async (asset) => {
    if (await cache.match(asset)) return;
    // The version before this one may have it, but its cache is about to be deleted.
    const response = await caches.match(asset) ?? await fetch(asset);
    if (!response.ok) throw new Error(`Missing app file: ${asset}`);
    await cache.put(asset, response);
  }));
}

/** Replace the saved shell only once everything it needs is saved too. */
async function refreshShell(request) {
  const latest = await fetch(request);
  // A redirect is a sign-in or error page, not the app.
  if (!latest.ok || latest.redirected) return;
  const cache = await caches.open(CACHE_NAME);
  await saveShellAssets(cache, latest.clone());
  await cache.put("/", latest);
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then(async (cache) => {
    // This cache may be serving the current version. Failing the install keeps that one, and
    // the browser tries again on a later launch.
    await cache.addAll(APP_SHELL.filter((path) => path !== "/"));
    await refreshShell("/");
    if (!await cache.match("/")) throw new Error("App shell unavailable");
  }));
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

// Reload on the "This screen didn't load" page (src/lib/pwa/reload-app.ts) waits for the answer.
self.addEventListener("message", (event) => {
  if (event.data !== "lifeos-refresh-shell") return;
  event.waitUntil(refreshShell("/").catch(() => undefined).then(() => event.ports[0]?.postMessage("done")));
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
            await refreshShell(event.request);
          } catch {
            // Keep the saved shell when offline or only partly updated; retry on the next navigation.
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
      if (response.ok && (immutableAsset || event.request.mode === "navigate" || (url.pathname !== "/" && APP_SHELL.includes(url.pathname)))) {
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
