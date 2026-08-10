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

  it("posts a non-secret action handoff to an open LifeOS app", async () => {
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
        data: { workSessionId: "session-1", deliveryId: "delivery-1", url: "/" },
      },
      waitUntil: (promise: Promise<unknown>) => { work = promise; },
    });
    await work;
    expect(client.postMessage).toHaveBeenCalledWith({
      type: "lifeos-notification-action",
      handoff: { schemaVersion: 1, action: "start", workSessionId: "session-1", deliveryId: "delivery-1" },
    });
    expect(client.navigate).not.toHaveBeenCalled();
    expect(client.focus).toHaveBeenCalled();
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
});
