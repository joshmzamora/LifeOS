const CACHE_NAME = "lifeos-shell-v4";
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
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/")
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (!response.ok) return response;
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match("/"))),
  );
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "LifeOS",
    body: "Your schedule needs attention.",
    tag: "lifeos-reminder",
    data: { url: "/" },
  };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch {
    // The fallback remains user-visible when an older sender has no JSON payload.
  }
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body,
    tag: payload.tag,
    data: payload.data,
    actions: Array.isArray(payload.actions) ? payload.actions : [],
    icon: "/icon-192.png",
    badge: "/icon-192.png",
  }));
});

const NOTIFICATION_ACTIONS = new Set(["start", "complete", "skip", "move_later", "replan"]);

function notificationHandoff(data, action) {
  if (
    !NOTIFICATION_ACTIONS.has(action) ||
    typeof data?.workSessionId !== "string" ||
    typeof data?.deliveryId !== "string"
  ) return undefined;
  return {
    schemaVersion: 1,
    action,
    workSessionId: data.workSessionId,
    deliveryId: data.deliveryId,
  };
}

function notificationHandoffTarget(handoff) {
  const target = new URL("/", self.location.origin);
  target.searchParams.set("notificationAction", handoff.action);
  target.searchParams.set("workSessionId", handoff.workSessionId);
  target.searchParams.set("notificationDeliveryId", handoff.deliveryId);
  return target.href;
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const handoff = notificationHandoff(data, event.action);
  const target = handoff
    ? notificationHandoffTarget(handoff)
    : new URL(data.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      const existing = clients.find((client) => client.url.startsWith(self.location.origin));
      if (existing) {
        if (handoff) {
          existing.postMessage({ type: "lifeos-notification-action", handoff });
        } else {
          await existing.navigate(target);
        }
        return existing.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
