import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

describe("LifeOS service-worker notification retirement", () => {
  it("registers no push or notification listeners and disconnects old subscriptions on activation", async () => {
    const listeners = new Map<string, (event: {waitUntil(p: Promise<unknown>): void}) => void>();
    const unsubscribe = vi.fn(async () => true);
    const close = vi.fn();
    const caches = { keys: vi.fn(async () => []), delete: vi.fn(async () => true) };
    const registration = {
      pushManager: { getSubscription: vi.fn(async () => ({ unsubscribe })) },
      getNotifications: vi.fn(async () => [{ close }]),
    };
    const scope = {
      registration,
      clients: { claim: vi.fn(async () => undefined) },
      skipWaiting: vi.fn(),
      addEventListener: (name: string, listener: (event: {waitUntil(p: Promise<unknown>): void}) => void) => listeners.set(name, listener),
    };
    runInNewContext(readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8"), { self: scope, URL, caches });
    expect(listeners.has("push")).toBe(false);
    expect(listeners.has("pushsubscriptionchange")).toBe(false);
    expect(listeners.has("notificationclick")).toBe(false);
    let pending: Promise<unknown> | undefined;
    listeners.get("activate")?.({ waitUntil: (promise) => { pending = promise; } });
    await pending;
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });
});
