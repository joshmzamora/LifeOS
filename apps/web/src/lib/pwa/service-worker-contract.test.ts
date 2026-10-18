import { readSource } from "@/test/read-source";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

function readServiceWorker(): string {
  return readSource(import.meta.url, "../../../public/sw.js");
}

describe("service worker offline fallback", () => {
  it("retires only LifeOS shell caches, preserving unrelated origin caches", async () => {
    let onActivate: ((event: { waitUntil(work: Promise<unknown>): void }) => void) | undefined;
    let activation: Promise<unknown> | undefined;
    const deleted: string[] = [];
    const worker = {
      addEventListener: (name: string, callback: (event: { waitUntil(work: Promise<unknown>): void }) => void) => {
        if (name === "activate") onActivate = callback;
      },
      skipWaiting: () => undefined,
      clients: { claim: async () => undefined },
      registration: {
        pushManager: { getSubscription: async () => null },
        getNotifications: async () => [],
      },
    };
    const cacheStorage = {
      keys: async () => ["unrelated-app-cache", "lifeos-shell-v29", "lifeos-shell-v30", "third-party-assets"],
      delete: async (name: string) => { deleted.push(name); return true; },
    };

    runInNewContext(readServiceWorker(), { self: worker, caches: cacheStorage });
    expect(onActivate).toBeDefined();
    onActivate?.({ waitUntil: (work) => { activation = work; } });
    await activation;

    expect(deleted).toEqual(["lifeos-shell-v29"]);
  });

  it("uses the cached app shell only for navigation requests", () => {
    const source = readServiceWorker();

    expect(source).toContain('if (event.request.mode === "navigate")');
    expect(source).toContain('return (await caches.match("/")) || Response.error();');
    expect(source).toContain("return Response.error();");
    expect(source).not.toContain('return (await caches.match(event.request)) || (await caches.match("/"));');
  });
});
