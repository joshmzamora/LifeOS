import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DHW_LOCATION_ID } from "@/lib/integrations/utd/client-view-cache";
import { GET } from "./route";

const DATE = "2026-11-14";
const meal = (id: string, name: string) => ({
  id, name, categories: [{ id: `${id}-grill`, name: "Grill", items: [{ id: `${id}-dish`, name: `${name} dish`, filters: [] }] }],
});
/** The provider lists every meal but includes dishes only for the first one. */
const LISTING = {
  periods: [{ id: "breakfast", name: "Breakfast" }, { id: "lunch", name: "Lunch" }, { id: "dinner", name: "Dinner" }],
  menu: { periods: meal("breakfast", "Breakfast") },
};

async function load(failing: string[], listing: unknown = LISTING) {
  vi.stubGlobal("fetch", vi.fn(async (input: URL) => {
    const id = /\/periods\/([^/]+)$/.exec(input.pathname)?.[1];
    if (!id) return Response.json(listing);
    if (failing.includes(id)) return new Response("busy", { status: 429 });
    return Response.json({ menu: { periods: meal(id, id[0].toUpperCase() + id.slice(1)) } });
  }));
  const response = await GET(new Request(`https://lifeos.example/api/integrations/utd/dining/menu?locationId=${DHW_LOCATION_ID}&date=${DATE}`));
  return { response, body: await response.json() as { periods: Array<{ id: string }>; unavailable: boolean; incomplete?: boolean } };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(`${DATE}T15:00:00Z`)); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("returns every meal when the provider answers fully", async () => {
  const { body } = await load([]);
  expect(body.periods.map((period) => period.id)).toEqual(["breakfast", "lunch", "dinner"]);
  expect(body).toMatchObject({ unavailable: false });
  expect(body.incomplete).toBeUndefined();
});

it("marks the menu incomplete when one meal could not be loaded", async () => {
  const { response, body } = await load(["dinner"]);
  expect(body.periods.map((period) => period.id)).toEqual(["breakfast", "lunch"]);
  expect(body).toMatchObject({ unavailable: false, incomplete: true });
  expect(response.headers.get("cache-control")).toContain("max-age=20,");
});

it("reports an outage instead of an unposted menu when no meal could be loaded", async () => {
  const { body } = await load(["breakfast", "lunch", "dinner"], { periods: LISTING.periods });
  expect(body).toMatchObject({ unavailable: true, periods: [] });
});

it("never asks the provider for another hall or a day nobody posts", async () => {
  const provider = vi.fn();
  vi.stubGlobal("fetch", provider);
  const get = (query: string) => GET(new Request(`https://lifeos.example/api/integrations/utd/dining/menu?${query}`));
  expect((await get(`locationId=whatever123&date=${DATE}`)).status).toBe(400);
  expect(await (await get(`locationId=${DHW_LOCATION_ID}&date=1999-01-01`)).json()).toMatchObject({ periods: [], unavailable: false });
  expect(provider).not.toHaveBeenCalled();
});
