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

/** Page numbers in `down` fail; the clubs and the Comets answer unless `closed`. */
async function events(total: number | undefined, down: number[], closed = "") {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith("/api/2/events")) {
      const answers = /utdcomets\.com|trpc|clubs/i.test(url.href) && !(closed && url.href.includes(closed));
      return answers ? url.host === "utdcomets.com" ? new Response("<html></html>") : Response.json([]) : new Response("down", { status: 503 });
    }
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

it("marks it incomplete when the Comets or the clubs are missing, so a phone keeps its fuller list", async () => {
  for (const source of ["utdcomets.com", "clubs.utdnebula.com"]) expect((await events(1, [], source)).body.incomplete, source).toBe(true);
});

it("doesn't expect pages the calendar doesn't have", async () => {
  expect((await events(1, [2, 3])).body.incomplete).toBeUndefined();
  expect((await events(undefined, [2, 3])).body.incomplete).toBeUndefined();
});
