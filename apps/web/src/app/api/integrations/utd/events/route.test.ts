import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(["acmutd.co", "urec.utdallas.edu", "page=3"])("serves the other sources when %s never answers", async (stuck) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T18:00:00Z"));
  vi.spyOn(AbortSignal, "timeout").mockImplementation((delay) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), delay);
    return controller.signal;
  });
  vi.stubGlobal("fetch", vi.fn((input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes(stuck)) {
      return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("timed out"))));
    }
    if (!url.includes("/api/2/events") || !url.includes("page=1")) return Promise.resolve(new Response("down", { status: 503 }));
    return Promise.resolve(Response.json({ events: [{ event: {
      id: 1, title: "Career Expo", event_instances: [{ event_instance: { id: 2, start: "2026-12-17T10:00:00-06:00" } }],
    } }] }));
  }));

  const response = Promise.race([
    GET(new Request("https://lifeos.test/api/integrations/utd/events?days=60")).then((result) => result.json()),
    new Promise((resolve) => setTimeout(() => resolve("still waiting after 15 seconds"), 15_000)),
  ]);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await response).toMatchObject({ unavailable: false, events: [{ title: "Career Expo" }] });
});

/** Page numbers in `down` fail, and so do other sources with an address in it. */
async function events(total: number | undefined, down: Array<number | string>) {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    if (down.some((part) => typeof part === "string" && url.href.includes(part))) return new Response("down", { status: 503 });
    if (!url.pathname.endsWith("/api/2/events")) return url.pathname.includes("/api/") || url.host.includes("api") ? Response.json({}) : new Response("<html></html>");
    const page = Number(url.searchParams.get("page"));
    if (down.includes(page)) return new Response("down", { status: 503 });
    const start = new Date(Date.now() + 86_400_000).toISOString();
    return Response.json({ events: [{ event: { id: page, title: `Event ${page}`, event_instances: [{ event_instance: { id: page, start } }] } }], ...(total ? { page: { current: page, size: 100, total } } : {}) });
  }));
  const response = await GET(new Request("https://lifeos.test/api/integrations/utd/events?days=60"));
  return { body: await response.json() as { incomplete?: boolean; unavailable: boolean }, cache: response.headers.get("cache-control") };
}

it("marks the list incomplete, and caches it briefly, when a page of the main calendar is missing", async () => {
  const partial = await events(2, [1]);
  expect(partial.body).toMatchObject({ unavailable: false, incomplete: true });
  expect(partial.cache).toContain("max-age=30,");
  expect((await events(2, [])).body.incomplete).toBeUndefined();
});

it.each(["utdcomets.com", "nebula", "acmutd.co"])("marks the list incomplete when %s is down", async (source) => {
  const partial = await events(1, [source]);
  expect(partial.body).toMatchObject({ unavailable: false, incomplete: true });
  expect(partial.cache).toContain("max-age=30,");
});

it("doesn't wait for the scraped pages, which are often empty", async () => {
  expect((await events(1, ["urec.utdallas.edu", "sites.utdallas.edu"])).body.incomplete).toBeUndefined();
});

it("doesn't expect pages the calendar doesn't have", async () => {
  expect((await events(1, [2, 3])).body.incomplete).toBeUndefined();
  expect((await events(undefined, [2, 3])).body.incomplete).toBeUndefined();
});
