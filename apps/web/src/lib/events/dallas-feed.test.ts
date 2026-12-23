import { afterEach, expect, it, vi } from "vitest";
import { loadDallasSource } from "./dallas-feed";

afterEach(() => vi.unstubAllGlobals());
const tribe = (id: number) => ({ id, title: `Event ${id}`, url: "https://a.b/c", utc_start_date: "2026-12-24 01:00:00", utc_end_date: "2026-12-24 03:00:00" });
const answer = (reply: (url: URL) => Response) => { const fetch = vi.fn(async (url: string) => reply(new URL(url))); vi.stubGlobal("fetch", fetch); return fetch; };

it("reads every page a calendar says it has", async () => {
  const fetch = answer((url) => Response.json({ events: [tribe(Number(url.searchParams.get("page")))], total_pages: 3 }));
  expect((await loadDallasSource("downtown-dallas")).map(({ externalId }) => externalId)).toEqual(["downtown-dallas:1", "downtown-dallas:2", "downtown-dallas:3"]);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("fails as a whole when a page is missing or the answer is no list, but not over one odd entry", async () => {
  answer((url) => url.searchParams.get("page") === "2" ? new Response(null, { status: 500 }) : Response.json({ events: [tribe(1)], total_pages: 2 }));
  await expect(loadDallasSource("grandscape")).rejects.toThrow("500");
  answer(() => Response.json({ message: "maintenance" }));
  await expect(loadDallasSource("visit-plano")).rejects.toThrow("No list");
  answer(() => Response.json({ events: [{ renamed: 1 }], total_pages: 1 }));
  await expect(loadDallasSource("grandscape")).rejects.toThrow("could be read");
  answer(() => Response.json({ events: [], total_pages: 0 }));
  expect(await loadDallasSource("grandscape")).toEqual([]);
  answer(() => Response.json({ events: [{ ...tribe(1), categories: [null] }, tribe(2)], total_pages: 1 }));
  expect(await loadDallasSource("grandscape")).toHaveLength(1);
});
