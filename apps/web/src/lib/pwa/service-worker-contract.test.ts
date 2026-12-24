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
      URL, Headers, Response,
      fetch: (key: string) => key === "/pod-assets.json"
        ? Response.json({ build: "fresh", files: ["/_next/static/chunks/gym.js"] }) : network,
      caches: {
        match: async (key: Request | string) => key === "/" ? new Response("cached LifeOS shell") : undefined,
        open: async () => ({
          match: async () => new Response("saved"),
          keys: async () => [{ url: "https://lifeos.example/_next/static/chunks/gym.js" }],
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
    // The page is saved last, after the note of the files it needs.
    expect(updates.map((update) => update.split(":")[0])).toEqual(["/__pod/release/fresh", "/"]);
    expect(updates.at(-1)).toBe("/:fresh LifeOS shell");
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
    // Fixed on purpose: a new name would delete the files that open pages still need.
    const current = "lifeos-shell-v38";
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

  it("leaves calendar subscriptions to the network even if opened as a page", () => {
    let fetchListener: ((event: { request: Request }) => void) | undefined;
    runInNewContext(readServiceWorker(), {
      URL, self: {
        location: { origin: "https://lifeos.example" },
        addEventListener: (name: string, fn: typeof fetchListener) => { if (name === "fetch") fetchListener = fn; },
      },
    });
    expect(fetchListener).toBeDefined();
    // No respondWith or waitUntil available. A handled request would fail.
    fetchListener!({ request: { url: "https://lifeos.example/calendar/feed.ics", method: "GET", mode: "navigate" } as Request });
  });

  it("uses the cached app shell only for navigation requests", () => {
    const source = readServiceWorker();

    expect(source).toContain('if (event.request.mode === "navigate")');
    expect(source).toContain('return (await caches.match("/")) || Response.error();');
    expect(source).toContain("return Response.error();");
    expect(source).not.toContain('return (await caches.match(event.request)) || (await caches.match("/"));');
  });
});

describe("offline launch after an update", () => {
  const html = (release: string) => `<link rel="stylesheet" href="/_next/static/${release}.css"/><script src="/_next/static/${release}.js" async=""></script>`;
  type WorkerEvent = { waitUntil(work: Promise<unknown>): void; request?: Request; respondWith?(response: Promise<Response>): void };

  /** A worker with a real in-memory cache and a network that can drop individual files. */
  function startWorker(offline: string[] = [], missing: string[] = [], older = new Map<string, Response>(), build = "new") {
    const saved = new Map<string, Response>();
    const listeners = new Map<string, (event: WorkerEvent) => void>();
    const path = (key: Request | string) => new URL(typeof key === "string" ? key : key.url, "https://lifeos.example").pathname;
    const network = async (key: Request | string) => {
      if (offline.includes(path(key))) throw new TypeError("Load failed");
      if (missing.includes(path(key))) return new Response("", { status: 404 });
      if (path(key) === "/pod-assets.json") return Response.json({ build, files: ["/_next/static/chunks/gym.js"] });
      return new Response(path(key) === "/" ? html("new") : path(key));
    };
    const cache = {
      match: async (key: Request | string) => saved.get(path(key))?.clone(),
      put: async (key: Request | string, response: Response) => { saved.set(path(key), response); },
      keys: async () => [...saved.keys()].map((key) => ({ url: "https://lifeos.example" + key })),
      addAll: async (keys: string[]) => { for (const key of keys) saved.set(path(key), await network(key)); },
    };
    runInNewContext(readServiceWorker(), {
      self: {
        location: { origin: "https://lifeos.example" },
        addEventListener: (name: string, callback: (event: WorkerEvent) => void) => listeners.set(name, callback),
        skipWaiting: () => undefined,
      },
      URL, Headers, Response,
      fetch: network,
      caches: { open: async () => cache, match: async (key: Request | string) => await cache.match(key) ?? older.get(path(key))?.clone() },
    });
    const dispatch = async (name: string, event: Partial<WorkerEvent> = {}) => {
      const work: Promise<unknown>[] = [];
      let answer: Promise<Response> | undefined;
      listeners.get(name)!({ ...event, waitUntil: (pending) => { work.push(pending); }, respondWith: (response) => { answer = response; } });
      await answer;
      await Promise.all(work);
    };
    const fetchPage = () => dispatch("fetch", { request: { url: "https://lifeos.example/", method: "GET", mode: "cors" } as Request });
    /** What Reload on the "This screen didn't load" page sends; resolves to the worker's answer. */
    const refresh = async () => {
      let answer: unknown;
      await dispatch("message", { data: "lifeos-refresh-shell", ports: [{ postMessage: (value: unknown) => { answer = value; } }] } as Partial<WorkerEvent>);
      return answer;
    };
    const open = () => dispatch("fetch", { request: { url: "https://lifeos.example/", method: "GET", mode: "navigate" } as Request });
    return { saved, dispatch, open, fetchPage, refresh };
  }

  it("saves the new shell together with the files it needs", async () => {
    const { saved, open } = startWorker();
    saved.set("/", new Response(html("old")));
    await open();
    expect(await saved.get("/")!.text()).toContain("new.js");
    expect([...saved.keys()]).toEqual(expect.arrayContaining(["/_next/static/new.js", "/_next/static/new.css"]));
  });

  it("includes Gym before a first visit and rejects a partial or mismatched release", async () => {
    const gym = "/_next/static/chunks/gym.js";
    const complete = startWorker();
    await complete.dispatch("install");
    expect(complete.saved.has(gym)).toBe(true);
    for (const worker of [startWorker([], [gym]), startWorker(["/pod-assets.json"]), startWorker([], [], new Map(), "different-build")]) {
      worker.saved.set("/", new Response(html("old")));
      await worker.open();
      expect(await worker.saved.get("/")!.text()).toContain("old.js");
    }
  });

  it("never saves a bare shell on a cache miss", async () => {
    const worker = startWorker([], ["/_next/static/chunks/gym.js"]);
    await worker.open();
    expect(worker.saved.has("/")).toBe(false);
  });

  it("copies files the version before had already saved, because its cache is deleted next", async () => {
    const { saved, open } = startWorker(["/_next/static/new.js"], [], new Map([["/_next/static/new.js", new Response("kept")]]));
    saved.set("/", new Response(html("old")));
    await open();
    expect(await saved.get("/_next/static/new.js")?.text()).toBe("kept");
    expect(await saved.get("/")!.text()).toContain("new.js");
  });

  it("keeps the working shell when the new one cannot be downloaded completely", async () => {
    const { saved, open } = startWorker(["/_next/static/new.js"]);
    saved.set("/", new Response(html("old")));
    await open();
    expect(await saved.get("/")!.text()).toContain("old.js");
  });

  it("keeps the working shell when a new worker cannot install every file", async () => {
    const { saved, dispatch } = startWorker(["/_next/static/new.js"]);
    saved.set("/", new Response(html("old")));
    await expect(dispatch("install")).rejects.toThrow();
    expect(await saved.get("/")!.text()).toContain("old.js");
  });

  it("saves the current version completely before telling Reload to go ahead", async () => {
    const { saved, refresh } = startWorker();
    saved.set("/", new Response(html("old")));
    expect(await refresh()).toBe("done");
    expect(await saved.get("/")!.text()).toContain("new.js");
    expect(saved.has("/_next/static/new.js")).toBe(true);
  });

  it("keeps the working shell, and still answers Reload, when a file is unreachable or gone", async () => {
    for (const [offline, missing] of [[["/_next/static/new.js"], []], [[], ["/_next/static/new.css"]], [["/"], []]]) {
      const { saved, refresh } = startWorker(offline, missing);
      saved.set("/", new Response(html("old")));
      expect(await refresh()).toBe("done");
      expect(await saved.get("/")!.text()).toContain("old.js");
    }
  });

  it("doesn't let a page's own request replace the shell without its files", async () => {
    const { saved, fetchPage } = startWorker();
    saved.set("/", new Response(html("old")));
    await fetchPage();
    expect(await saved.get("/")!.text()).toContain("old.js");
  });

  it("installs with the files the shell needs", async () => {
    const { saved, dispatch } = startWorker();
    await dispatch("install");
    expect([...saved.keys()]).toEqual(expect.arrayContaining(["/", "/_next/static/new.js", "/_next/static/new.css"]));
  });
});
