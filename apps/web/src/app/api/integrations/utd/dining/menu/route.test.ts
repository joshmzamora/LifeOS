import { afterEach, expect, it, vi } from "vitest";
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

async function load(failing: string[], listing: unknown = LISTING, failure = () => new Response("busy", { status: 429 })) {
  vi.stubGlobal("fetch", vi.fn(async (input: URL) => {
    const id = /\/periods\/([^/]+)$/.exec(input.pathname)?.[1];
    if (!id) return Response.json(listing);
    if (failing.includes(id)) return failure();
    return Response.json({ menu: { periods: meal(id, id[0].toUpperCase() + id.slice(1)) } });
  }));
  const response = await GET(new Request(`https://lifeos.example/api/integrations/utd/dining/menu?locationId=dhw&date=${DATE}`));
  return { response, body: await response.json() as { periods: Array<{ id: string }>; unavailable: boolean; incomplete?: boolean } };
}

afterEach(() => vi.unstubAllGlobals());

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

it.each([{ status: "failure", msg: "busy" }, { status: "success" }, null])("treats a meal answered with %j as failed", async (answer) => {
  const { body } = await load(["dinner"], LISTING, () => Response.json(answer));
  expect(body.periods.map((period) => period.id)).toEqual(["breakfast", "lunch"]);
  expect(body.incomplete).toBe(true);
});

it.each([{ status: "failure", msg: "busy" }, { status: "failure", periods: [] }, { status: "success" }])("reports an outage when the meal list is %j", async (listing) => {
  expect((await load([], listing)).body).toMatchObject({ unavailable: true, periods: [] });
});

it.each([{ status: "success", periods: [] }, { periods: [], menu: null }, { menu: { periods: [] } }])("keeps an unposted day (%j) apart from an outage", async (listing) => {
  const { body } = await load([], listing);
  expect(body).toMatchObject({ unavailable: false, periods: [] });
  expect(body.incomplete).toBeUndefined();
});

it("accepts a meal that has no dishes yet", async () => {
  const { body } = await load(["dinner"], LISTING, () => Response.json({ status: "success", menu: { periods: { id: "dinner", name: "Dinner", categories: [] } } }));
  expect(body.incomplete).toBeUndefined();
});
