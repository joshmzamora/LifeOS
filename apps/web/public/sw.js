/**
 * PWA offline/static shell cache only; legacy push delivery must stay disabled.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
const CACHE_PREFIX = "lifeos-shell-";
// Never change this name. Activation deletes caches with other names, including the files that
// pages already open still need. Old files are removed one by one in deleteUnused instead.
const CACHE_NAME = `${CACHE_PREFIX}v38`;
// Written on the saved home page, so the page and the release it belongs to are one write.
const BUILD_HEADER = "x-pod-build";
// Notes kept beside the files. Older workers ignore them.
const RELEASE_RECORD = "/__pod/release/"; // + build: every file that release needs
const PREVIOUS_RECORD = "/__pod/previous"; // the release saved before this one
const PAGE_RECORD = "/__pod/page/"; // + client ID: the release that page runs, null if unknown
// Browsers don't list a page until it has loaded, so a recent page counts as open.
const PAGE_LOADING_MS = 10 * 60_000;
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icon-192.png",
  "/apple-touch-icon.png",
];

const recordPath = (prefix, id) => prefix + encodeURIComponent(id);
const readRecord = async (cache, path) => (await cache.match(path))?.json();
const pathOf = (url) => new URL(url, self.location.origin).pathname;
const isStorageFull = (error) => error?.name === "QuotaExceededError";

/** One update or cleanup at a time, also when an old and a new worker overlap. */
function withShellLock(work) {
  const locks = self.navigator?.locks;
  return locks ? locks.request("pod-shell", work) : work();
}

async function readManifest() {
  const manifest = await fetch("/pod-assets.json", { cache: "no-store" });
  if (!manifest.ok || manifest.redirected) throw new Error("No asset list");
  const { build, files } = await manifest.json();
  if (typeof build !== "string" || !build || !Array.isArray(files) || !files.length) throw new Error("Invalid asset list");
  for (const file of files) {
    if (typeof file !== "string" || !/^\/_next\/static\/chunks\/[\w./~-]+\.(js|css)$/.test(file) || file.includes("..")) throw new Error("Invalid asset");
  }
  return { build, files };
}

/** On a normal reopen, a matching build and complete set of immutable files
 * need only a key scan. A partial record or evicted file takes the repair path. */
async function alreadySaved(cache, { build, files }) {
  if ((await cache.match("/"))?.headers.get(BUILD_HEADER) !== build) return false;
  const record = await readRecord(cache, recordPath(RELEASE_RECORD, build)).catch(() => undefined);
  if (!Array.isArray(record?.files)) return false;
  const expected = new Set(files);
  if (expected.size !== record.files.length || !record.files.every(file => expected.delete(file))) return false;
  const saved = new Set((await cache.keys()).map(request => request.url));
  return files.every(file => saved.has(new URL(file, self.location.origin).href));
}

/** The home page the server has now, with the list of files its release needs. */
async function readLatest(response, { build, files }) {
  const latest = response ?? await fetch("/", { cache: "no-store" });
  // A redirect is a sign-in or error page, not the app.
  if (!latest.ok || latest.redirected) return undefined;
  const html = await latest.text();
  if (!html.includes(build)) throw new Error("App and assets are from different releases");
  const assets = new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((match) => match[1].replaceAll("&amp;", "&")));
  for (const file of files) assets.add(file);
  const headers = new Headers(latest.headers);
  // The body is saved as plain text.
  headers.delete("content-encoding");
  headers.delete("content-length");
  headers.set(BUILD_HEADER, build);
  return { build, html, headers, files: [...assets] };
}

/**
 * The shell names its scripts and styles by release, so the saved home page is replaced last,
 * once every file it needs is there. Stopping after any single write leaves the old app working.
 */
async function saveRelease(cache, { build, html, headers, files }) {
  // Limit concurrent downloads on phones. Reuse unchanged files without loading their bodies.
  const pending = [...files];
  async function saveNext() {
    while (pending.length) {
      const asset = pending.pop();
      if (await cache.match(asset)) continue;
      const response = await caches.match(asset) ?? await fetch(asset);
      const type = response.headers.get("content-type") || "";
      if (response.status !== 200 || response.redirected || type.includes("text/html")) throw new Error(`Missing app file: ${asset}`);
      await cache.put(asset, response);
    }
  }
  // Wait for every download, even after an error, so none is still writing once the lock is free.
  const errors = (await Promise.allSettled(Array.from({ length: 5 }, saveNext)))
    .filter((result) => result.status === "rejected").map((result) => result.reason);
  if (errors.length) throw errors.find(isStorageFull) ?? errors[0];
  const saved = new Set((await cache.keys()).map((request) => pathOf(request.url)));
  if (!files.every((file) => saved.has(pathOf(file)))) throw new Error("App files went missing");

  await cache.put(recordPath(RELEASE_RECORD, build), Response.json({ files }));
  const replaced = (await cache.match("/"))?.headers.get(BUILD_HEADER);
  if (replaced && replaced !== build) await cache.put(PREVIOUS_RECORD, Response.json({ build: replaced }));
  await cache.put("/", new Response(html, { headers }));
}

/** Replace the saved shell only once everything it needs is saved too. Resolves to its build. */
let refreshing;
function refreshShell(response, { installing = false, reopening = false } = {}) {
  // Concurrent openings must not let a slower, older download win.
  refreshing ??= withShellLock(async () => {
    const manifest = await readManifest();
    const cache = await caches.open(CACHE_NAME);
    if (reopening && await alreadySaved(cache, manifest)) return manifest.build;
    const release = await readLatest(response, manifest);
    if (!release) return undefined;
    try {
      await saveRelease(cache, release);
    } catch (error) {
      if (installing || !isStorageFull(error)) throw error;
      await deleteUnused(cache, release);
      await saveRelease(cache, release);
    }
    return release.build;
  }).finally(() => { refreshing = undefined; });
  return refreshing;
}

/** Remember which release a page runs, so its files stay until it closes. Losing this is safe. */
const notes = new Map(); // The same notes in memory, for when storage is too full to save one.
async function notePage(id, build) {
  if (!id) return;
  const page = { build, time: Date.now() };
  notes.set(id, page);
  const cache = await caches.open(CACHE_NAME);
  await cache.put(recordPath(PAGE_RECORD, id), Response.json(page));
}

/** Remove files no longer used by the saved app, the release before it or an open page. */
async function cleanUp() {
  // Without locks another worker could be relying on a file while this one deletes it.
  if (!self.navigator?.locks) return;
  await withShellLock(async () => deleteUnused(await caches.open(CACHE_NAME)));
}

/**
 * Call with the lock held. Deletes nothing when any page or needed release is unknown.
 * `incoming` is a release that didn't fit: its files are kept and the previous release isn't.
 */
async function deleteUnused(cache, incoming) {
  // After a rollback, the installing worker may be an older version that doesn't use the lock.
  const replacing = () => !self.navigator?.locks || self.registration.installing || self.registration.waiting ||
    self.serviceWorker?.state === "redundant";
  if (replacing()) return;

  const unseen = new Set((await self.clients.matchAll({ type: "window", includeUncontrolled: true })).map((client) => client.id));
  const saved = (await cache.keys()).map((request) => ({ request, path: pathOf(request.url) }));
  const current = (await cache.match("/"))?.headers.get(BUILD_HEADER);
  if (!current) return;
  const builds = new Set([current]);
  const previous = await readRecord(cache, PREVIOUS_RECORD);
  if (previous && !incoming) builds.add(previous.build);

  const pages = new Map();
  for (const { path } of saved) {
    if (path.startsWith(PAGE_RECORD)) pages.set(decodeURIComponent(path.slice(PAGE_RECORD.length)), await readRecord(cache, path));
  }
  for (const [id, page] of notes) pages.set(id, page);
  const closed = new Set();
  for (const [id, page] of pages) {
    const listed = unseen.delete(id);
    if (!listed && Math.abs(Date.now() - page.time) >= PAGE_LOADING_MS) closed.add(recordPath(PAGE_RECORD, id));
    else if (!page.build) return;
    else builds.add(page.build);
  }
  if (unseen.size) return;

  const needed = new Set(incoming?.files.map(pathOf));
  for (const build of builds) {
    const release = await readRecord(cache, recordPath(RELEASE_RECORD, build));
    if (!release) return;
    for (const file of release.files) needed.add(pathOf(file));
  }
  if (incoming) builds.add(incoming.build);
  const releases = new Set([...builds].map((build) => recordPath(RELEASE_RECORD, build)));

  const files = saved.filter(({ path }) => /^\/_next\/static\/chunks\/.+\.(js|css)$/.test(path) && !needed.has(path));
  // Other saved pages, such as /get, may need those files. Offline they open the home page instead.
  const otherPages = files.length ? saved.filter(({ path }) => path !== "/" && !APP_SHELL.includes(path) && !path.startsWith("/_next/") && !path.startsWith("/__pod/")) : [];
  const pointer = saved.filter(({ path }) => path === PREVIOUS_RECORD && !builds.has(previous?.build));
  const records = saved.filter(({ path }) => closed.has(path) || (path.startsWith(RELEASE_RECORD) && !releases.has(path)));
  // In this order, stopping early never leaves a page or pointer whose release is gone.
  for (const { request } of [...pointer, ...otherPages, ...files, ...records]) {
    if (replacing()) return;
    await cache.delete(request, { ignoreVary: true });
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then(async (cache) => {
    // This cache may be serving the current version. Failing the install keeps that one, and
    // the browser tries again on a later launch.
    await cache.addAll(APP_SHELL.filter((path) => path !== "/"));
    await refreshShell(undefined, { installing: true });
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
  event.waitUntil((async () => {
    const build = await refreshShell().catch(() => undefined);
    event.ports[0]?.postMessage("done");
    if (build) await cleanUp().catch(() => undefined);
  })());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") || url.pathname.startsWith("/calendar/") ||
    // A sticker's page says what is done right now, so a saved copy would be wrong.
    url.pathname.startsWith("/t/")
  ) return;

  let noted;
  const answer = (async () => {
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
            if (await refreshShell(undefined, { reopening: true })) await cleanUp();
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
      if (response.ok && !response.redirected && url.pathname === "/" && event.request.mode === "navigate") {
        const page = response.clone();
        event.waitUntil((async () => {
          const build = await refreshShell(response.clone());
          await noted;
          // Another opening may have saved a different release than this page runs.
          if (build && (await page.text()).includes(build)) await notePage(event.resultingClientId, build);
          if (build) await cleanUp();
        })().catch(() => undefined));
      } else if (response.status === 200 && !response.redirected && url.pathname !== "/" &&
          (immutableAsset ? !response.headers.get("content-type")?.includes("text/html") :
            event.request.mode === "navigate" || APP_SHELL.includes(url.pathname))) {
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
  })();
  event.respondWith(answer);
  // Only the saved home page names its release. Any other page counts as unknown.
  if (event.request.mode === "navigate" && event.resultingClientId) {
    noted = answer.then((response) => notePage(event.resultingClientId, response.headers.get(BUILD_HEADER))).catch(() => undefined);
    event.waitUntil(noted);
  }
});
