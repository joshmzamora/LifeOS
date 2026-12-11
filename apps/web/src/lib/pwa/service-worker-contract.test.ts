import { readSource } from "@/test/read-source";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

function readServiceWorker(): string {
  return readSource(import.meta.url, "../../../public/sw.js");
}

async function simulateNavigationResponse(status: number, mode: "navigate" | "cors", hasCachedShell = true) {
  type FetchEvent = {
    request: Request;
    respondWith(response: Promise<Response>): void;
    waitUntil(work: Promise<unknown>): void;
  };
  let onFetch: ((event: FetchEvent) => void) | undefined;
  let responsePromise: Promise<Response> | undefined;
  const request = { url: "https://lifeos.example/calendar", method: "GET", mode } as Request;
  const lookups: Array<Request | string> = [];
  const originResponse = new Response("origin unavailable", { status });
  const cachedShell = new Response("cached LifeOS shell", { status: 200 });

  runInNewContext(readServiceWorker(), {
    self: {
      location: { origin: "https://lifeos.example" },
      addEventListener: (name: string, callback: (event: FetchEvent) => void) => {
        if (name === "fetch") onFetch = callback;
      },
    },
    URL,
    fetch: async () => originResponse,
    caches: {
      match: async (key: Request | string) => {
        lookups.push(key);
        return key === "/" && hasCachedShell ? cachedShell : undefined;
      },
      open: async () => ({ put: async () => undefined }),
    },
  });
  if (!onFetch) throw new Error("Service worker fetch handler not registered");
  onFetch({
    request,
    respondWith: (response) => { responsePromise = response; },
    waitUntil: () => undefined,
  });
  if (!responsePromise) throw new Error("Service worker did not handle request");
  return { response: await responsePromise, lookups, request };
}

describe("service worker offline fallback", () => {
  it("serves cached home immediately and updates it without blocking the launch", async () => {
    type FetchEvent = {
      request: Request;
      respondWith(response: Promise<Response>): void;
      waitUntil(work: Promise<unknown>): void;
    };
    let onFetch: ((event: FetchEvent) => void) | undefined;
    let responsePromise: Promise<Response> | undefined;
    let backgroundUpdate: Promise<unknown> | undefined;
    let resolveNetwork: (response: Response) => void = () => undefined;
    const network = new Promise<Response>((resolve) => { resolveNetwork = resolve; });
    const updates: string[] = [];

    runInNewContext(readServiceWorker(), {
      self: {
        location: { origin: "https://lifeos.example" },
        addEventListener: (name: string, callback: (event: FetchEvent) => void) => {
          if (name === "fetch") onFetch = callback;
        },
      },
      URL,
      fetch: () => network,
      caches: {
        match: async (key: Request | string) => key === "/" ? new Response("cached LifeOS shell") : undefined,
        open: async () => ({
          put: async (key: Request | string, response: Response) => {
            updates.push(`${String(key)}:${await response.text()}`);
          },
        }),
      },
    });

    if (!onFetch) throw new Error("Service worker fetch handler not registered");
    onFetch({
      request: { url: "https://lifeos.example/?view=todo", method: "GET", mode: "navigate" } as Request,
      respondWith: (response) => { responsePromise = response; },
      waitUntil: (work) => { backgroundUpdate = work; },
    });
    if (!responsePromise) throw new Error("Service worker did not handle navigation");
    const first = await responsePromise;
    expect(await first.text()).toBe("cached LifeOS shell");
    expect(updates).toEqual([]);
    resolveNetwork(new Response("fresh LifeOS shell"));
    await backgroundUpdate;
    expect(updates).toEqual(["/:fresh LifeOS shell"]);
  });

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
    // Read from sw.js so releasing a new shell version never breaks this test.
    const current = `lifeos-shell-${/CACHE_PREFIX\}(v\d+)/.exec(readServiceWorker())?.[1]}`;
    const cacheStorage = {
      keys: async () => ["unrelated-app-cache", "lifeos-shell-v30", "lifeos-shell-v31", current, "third-party-assets"],
      delete: async (name: string) => { deleted.push(name); return true; },
    };

    runInNewContext(readServiceWorker(), { self: worker, caches: cacheStorage });
    expect(onActivate).toBeDefined();
    onActivate?.({ waitUntil: (work) => { activation = work; } });
    await activation;

    expect(deleted).toEqual(["lifeos-shell-v30", "lifeos-shell-v31"]);
  });

  it.each([500, 502, 503, 504, 520, 521, 522, 523, 524])(
    "falls back to the cached shell for a temporary HTTP %i navigation failure",
    async (status) => {
      const { response, lookups, request } = await simulateNavigationResponse(status, "navigate");
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("cached LifeOS shell");
      expect(lookups).toEqual([request, "/"]);
    },
  );

  it("does not hide deliberate 4xx failures or non-navigation errors", async () => {
    const rejected = await simulateNavigationResponse(404, "navigate");
    expect(rejected.response.status).toBe(404);
    expect(rejected.lookups).toEqual([]);

    const asset = await simulateNavigationResponse(503, "cors");
    expect(asset.response.status).toBe(503);
    expect(asset.lookups).toEqual([]);
  });

  it("returns the actual server error when no cached shell is available", async () => {
    const { response, lookups, request } = await simulateNavigationResponse(503, "navigate", false);
    expect(response.status).toBe(503);
    expect(lookups).toEqual([request, "/"]);
  });

  it("uses the cached app shell only for navigation requests", () => {
    const source = readServiceWorker();

    expect(source).toContain('if (event.request.mode === "navigate")');
    expect(source).toContain('return (await caches.match("/")) || Response.error();');
    expect(source).toContain("return Response.error();");
    expect(source).not.toContain('return (await caches.match(event.request)) || (await caches.match("/"));');
  });
});
