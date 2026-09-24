const CACHE_NAME = "lifeos-shell-v19";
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

  event.respondWith((async () => {
    try {
      const response = await fetch(event.request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(event.request, response.clone());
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
  event.waitUntil((async () => {
    const validUntil = Date.parse(payload.data?.validUntil || "");
    if (Number.isFinite(validUntil) && Date.now() >= validUntil) return;
    await self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      data: payload.data,
      actions: Array.isArray(payload.actions) ? payload.actions : [],
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      renotify: false,
    });
  })());
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (clients.length > 0) {
      for (const client of clients) client.postMessage({ type: "lifeos-push-subscription-changed" });
      return;
    }
    await self.registration.showNotification("LifeOS notifications need reconnecting", {
      body: "Open LifeOS once to restore background coordination on this device.",
      tag: "lifeos-notification-repair",
      data: { url: "/?notificationRepair=1" },
      icon: "/icon-192.png",
      badge: "/icon-192.png",
    });
  })());
});

const NOTIFICATION_ACTIONS = new Set(["start", "complete", "skip", "move_later", "replan"]);
const NOTIFICATION_ACTION_MESSAGE = "lifeos-notification-action";

function notificationHandoff(data, action) {
  if (
    !NOTIFICATION_ACTIONS.has(action) ||
    typeof data?.workSessionId !== "string" ||
    typeof data?.deliveryId !== "string" ||
    typeof data?.workSessionVersion !== "string" ||
    data.workSessionVersion.length > 64 ||
    typeof data?.kind !== "string" ||
    typeof data?.notificationIssuedAt !== "string" ||
    typeof data?.validUntil !== "string" ||
    !Number.isFinite(Date.parse(data.validUntil)) ||
    Date.now() >= Date.parse(data.validUntil)
  ) return undefined;
  return {
    schemaVersion: 1,
    action,
    workSessionId: data.workSessionId,
    deliveryId: data.deliveryId,
    workSessionVersion: data.workSessionVersion,
    notificationKind: data.kind,
    notificationIssuedAt: data.notificationIssuedAt,
    validUntil: data.validUntil,
    ...(typeof data.contextVersion === "string" ? { contextVersion: data.contextVersion } : {}),
  };
}

function notificationHandoffTarget(handoff) {
  const target = new URL("/", self.location.origin);
  target.searchParams.set("notificationAction", handoff.action);
  target.searchParams.set("workSessionId", handoff.workSessionId);
  target.searchParams.set("notificationDeliveryId", handoff.deliveryId);
  target.searchParams.set("workSessionVersion", handoff.workSessionVersion);
  target.searchParams.set("notificationKind", handoff.notificationKind);
  target.searchParams.set("notificationIssuedAt", handoff.notificationIssuedAt);
  target.searchParams.set("notificationValidUntil", handoff.validUntil);
  if (handoff.contextVersion) target.searchParams.set("notificationContextVersion", handoff.contextVersion);
  return target.href;
}

function notificationTarget(value) {
  try {
    const target = new URL(typeof value === "string" && value ? value : "/", self.location.origin);
    return target.origin === self.location.origin ? target.href : new URL("/", self.location.origin).href;
  } catch {
    return new URL("/", self.location.origin).href;
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const handoff = notificationHandoff(data, event.action);
  const target = handoff
    ? notificationHandoffTarget(handoff)
    : notificationTarget(data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      const existing = clients.find((client) => client.url.startsWith(self.location.origin));
      if (existing) {
        if (handoff) {
          existing.postMessage({ type: NOTIFICATION_ACTION_MESSAGE, handoff });
        } else if (existing.url !== target) {
          await existing.navigate(target);
        }
        return existing.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
