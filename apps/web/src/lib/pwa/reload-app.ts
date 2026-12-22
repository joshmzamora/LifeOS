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
