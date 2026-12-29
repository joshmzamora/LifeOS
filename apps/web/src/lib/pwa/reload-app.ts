/** Full reload for a screen that can't load. The service worker opens the app from its saved
 * shell, which can still name files an update removed. Ask it to save the current version first;
 * it replaces the saved one only after every file has arrived, so an offline launch still works. */
export const REFRESH_SHELL_MESSAGE = "lifeos-refresh-shell";
const REFRESH_TIMEOUT_MS = 8_000;

function refreshSavedShell(): Promise<void> {
  const worker = typeof navigator === "undefined" ? null : navigator.serviceWorker?.controller;
  if (!worker || navigator.onLine === false) return Promise.resolve();
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = () => { clearTimeout(timer); channel.port1.close(); resolve(); };
    // An older worker never answers, and a slow download keeps the version already saved.
    const timer = setTimeout(finish, REFRESH_TIMEOUT_MS);
    channel.port1.onmessage = finish;
    worker.postMessage(REFRESH_SHELL_MESSAGE, [channel.port2]);
  });
}

export async function reloadApp(): Promise<void> {
  await refreshSavedShell().catch(() => undefined);
  window.location.reload();
}

/** Settings only. Inspect the saved release, even when the open page is still
 * running an older one. Never clear a cache or reload an unfinished draft. */
async function savedAppBuild(): Promise<string | undefined> {
  const name = "lifeos-shell-v38";
  if (!await caches.has(name)) return;
  const cache = await caches.open(name);
  const build = (await cache.match("/"))?.headers.get("x-pod-build");
  if (!build) return;
  const record = await cache.match("/__pod/release/" + encodeURIComponent(build));
  const release = await record?.json().catch(() => null) as { files?: unknown } | null | undefined;
  const files = release?.files;
  if (!Array.isArray(files) || !files.length) return;
  const urls = new Set((await cache.keys()).map(request => request.url));
  if (files.every(file => typeof file === "string" && file.startsWith("/_next/static/") &&
    urls.has(new URL(file, location.origin).href))) return build;
}

async function latestBuild(): Promise<string | undefined> {
  if (navigator.onLine === false) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);
  try {
    const response = await fetch("/pod-assets.json", { cache: "no-store", signal: controller.signal });
    if (!response.ok || response.redirected) return;
    const manifest = await response.json() as { build?: unknown; files?: unknown } | null;
    if (typeof manifest?.build === "string" && manifest.build && Array.isArray(manifest.files) && manifest.files.length) return manifest.build;
  } catch {
    // A local check is useful even when the update server can't be reached.
  } finally {
    clearTimeout(timer);
  }
}

export async function checkOfflineApp(): Promise<string> {
  if (!navigator.serviceWorker?.controller || typeof caches === "undefined") {
    return "Offline access isn’t available yet. Reopen Pod while online and try again.";
  }
  const [saved, latest] = await Promise.all([savedAppBuild(), latestBuild()]);
  if (!latest) return saved
    ? "Pod can open offline. Connect to check for updates."
    : "Connect to save Pod for offline use.";
  if (saved === latest) return "Up to date and ready to open offline.";

  // Even an interrupted download answers the worker message. Check the files
  // again before telling someone that the new version is ready.
  await refreshSavedShell();
  const after = await savedAppBuild();
  if (after === latest) return saved
    ? "Update saved. Reopen Pod when you’re ready."
    : "Pod is ready to open offline.";
  return after
    ? "Pod can open offline. The update isn’t ready yet."
    : "Offline files are incomplete. Check again while connected.";
}
