import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

type Listener = (event: Record<string, unknown>) => void;

function serviceWorkerHarness() {
  const listeners = new Map<string, Listener>();
  const showNotification = vi.fn(async () => undefined);
  const openWindow = vi.fn(async () => undefined);
  const clients: Array<Record<string, unknown>> = [];
  const scope = {
    location: { origin: "https://lifeos.test" },
    registration: { showNotification },
    clients: {
      claim: vi.fn(),
      matchAll: vi.fn(async () => clients),
      openWindow,
    },
    skipWaiting: vi.fn(),
    addEventListener: (kind: string, listener: Listener) => listeners.set(kind, listener),
  };
  runInNewContext(readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8"), {
    self: scope,
    URL,
    Set,
    caches: {},
  });
  return { listeners, showNotification, openWindow, clients };
}

describe("LifeOS service-worker notification actions", () => {
  it("serializes action buttons into the displayed PWA notification", async () => {
    const harness = serviceWorkerHarness();
    let work: Promise<unknown> | undefined;
    harness.listeners.get("push")?.({
      data: { json: () => ({ title: "Physics starts soon", body: "Start or move it.", actions: [{ action: "start", title: "Start" }] }) },
      waitUntil: (promise: Promise<unknown>) => { work = promise; },
    });
    await work;
    expect(harness.showNotification).toHaveBeenCalledWith("Physics starts soon", expect.objectContaining({
      actions: [{ action: "start", title: "Start" }],
    }));
  });

  it("posts a non-secret action handoff to an open LifeOS app without reloading it", async () => {
    const harness = serviceWorkerHarness();
    const client = {
      url: "https://lifeos.test/",
      postMessage: vi.fn(),
      navigate: vi.fn(),
      focus: vi.fn(async () => undefined),
    };
    harness.clients.push(client);
    let work: Promise<unknown> | undefined;
    harness.listeners.get("notificationclick")?.({
      action: "start",
      notification: {
        close: vi.fn(),
        data: {
          kind: "session_upcoming",
          workSessionId: "session-1",
          deliveryId: "delivery-1",
          workSessionVersion: "version-1",
          notificationIssuedAt: "2026-08-10T13:50:00.000Z",
          validUntil: "2099-08-10T14:00:00.000Z",
          url: "/",
        },
      },
      waitUntil: (promise: Promise<unknown>) => { work = promise; },
    });
    await work;
    expect(client.postMessage).toHaveBeenCalledWith({
      type: "lifeos-notification-action",
      handoff: {
        schemaVersion: 1,
        action: "start",
        workSessionId: "session-1",
        deliveryId: "delivery-1",
        workSessionVersion: "version-1",
        notificationKind: "session_upcoming",
        notificationIssuedAt: "2026-08-10T13:50:00.000Z",
        validUntil: "2099-08-10T14:00:00.000Z",
      },
    });
    expect(client.navigate).not.toHaveBeenCalled();
    expect(client.focus).toHaveBeenCalled();
  });

  it("opens a URL handoff when no LifeOS app is already running", async () => {
    const harness = serviceWorkerHarness();
    let work: Promise<unknown> | undefined;
    harness.listeners.get("notificationclick")?.({
      action: "start",
      notification: {
        close: vi.fn(),
        data: {
          kind: "session_upcoming",
          workSessionId: "session-1",
          deliveryId: "delivery-1",
          workSessionVersion: "version-1",
          notificationIssuedAt: "2026-08-10T13:50:00.000Z",
          validUntil: "2099-08-10T14:00:00.000Z",
          url: "/",
        },
      },
      waitUntil: (promise: Promise<unknown>) => { work = promise; },
    });
    await work;
    expect(harness.openWindow).toHaveBeenCalledOnce();
    expect(harness.openWindow).toHaveBeenCalledWith(expect.stringContaining("notificationAction=start"));
    expect(harness.openWindow).toHaveBeenCalledWith(expect.stringContaining("notificationValidUntil=2099-08-10T14%3A00%3A00.000Z"));
  });

  it("opens current context instead of acting on an already displayed expired notification", async () => {
    const harness = serviceWorkerHarness();
    const client = {
      url: "https://lifeos.test/",
      postMessage: vi.fn(),
      navigate: vi.fn(),
      focus: vi.fn(async () => undefined),
    };
    harness.clients.push(client);
    let work: Promise<unknown> | undefined;
    harness.listeners.get("notificationclick")?.({
      action: "start",
      notification: {
        close: vi.fn(),
        data: {
          kind: "session_upcoming",
          workSessionId: "session-1",
          deliveryId: "delivery-1",
          workSessionVersion: "version-1",
          notificationIssuedAt: "2000-01-01T00:00:00.000Z",
          validUntil: "2000-01-01T00:05:00.000Z",
          url: "/?session=session-1",
        },
      },
      waitUntil: (promise: Promise<unknown>) => { work = promise; },
    });
    await work;

    expect(client.postMessage).not.toHaveBeenCalled();
    expect(client.navigate).toHaveBeenCalledWith("https://lifeos.test/?session=session-1");
  });

  it("keeps default and unsupported clicks as safe app-opening fallbacks", async () => {
    for (const action of ["", "unsupported"]) {
      const harness = serviceWorkerHarness();
      let work: Promise<unknown> | undefined;
      harness.listeners.get("notificationclick")?.({
        action,
        notification: { close: vi.fn(), data: { url: "/?notificationAction=open&workSessionId=session-1&notificationDeliveryId=delivery-1" } },
        waitUntil: (promise: Promise<unknown>) => { work = promise; },
      });
      await work;
      expect(harness.openWindow).toHaveBeenCalledWith("https://lifeos.test/?notificationAction=open&workSessionId=session-1&notificationDeliveryId=delivery-1");
    }
  });

  it("asks an open app to repair a replaced push subscription without exposing workspace state", async () => {
    const harness = serviceWorkerHarness();
    const client = { postMessage: vi.fn() };
    harness.clients.push(client);
    let work: Promise<unknown> | undefined;
    harness.listeners.get("pushsubscriptionchange")?.({
      waitUntil: (promise: Promise<unknown>) => { work = promise; },
    });
    await work;
    expect(client.postMessage).toHaveBeenCalledWith({ type: "lifeos-push-subscription-changed" });
    expect(harness.showNotification).not.toHaveBeenCalled();
  });

  it("suppresses a push payload that expired while queued by the push service", async () => {
    const harness = serviceWorkerHarness();
    let work: Promise<unknown> | undefined;
    harness.listeners.get("push")?.({
      data: { json: () => ({
        title: "Physics starts soon",
        data: { validUntil: "2000-01-01T00:00:00.000Z" },
      }) },
      waitUntil: (promise: Promise<unknown>) => { work = promise; },
    });
    await work;
    expect(harness.showNotification).not.toHaveBeenCalled();
  });

  it("uses a safe app-opening recovery notification when a subscription expires while closed", async () => {
    const harness = serviceWorkerHarness();
    let work: Promise<unknown> | undefined;
    harness.listeners.get("pushsubscriptionchange")?.({
      waitUntil: (promise: Promise<unknown>) => { work = promise; },
    });
    await work;
    expect(harness.showNotification).toHaveBeenCalledWith(
      "LifeOS notifications need reconnecting",
      expect.objectContaining({ data: { url: "/?notificationRepair=1" } }),
    );
  });
});
