import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DHW_LOCATION_ID } from "../lib/integrations/utd/client-view-cache";
import { loadDiningMenu, unavailableMenu, type DiningMenuBody } from "../lib/integrations/utd/dining-menu";
import { DiningMenuStore } from "./dining-menu-store";

const TODAY = "2026-12-16";
const MINUTE = 60_000;
const menu = (name: string, extra: Partial<DiningMenuBody> = {}): DiningMenuBody => ({
  periods: [{ id: name, name, categories: [] }], unavailable: false, date: TODAY, source: "", sourceUrl: "", ...extra,
});

function setup() {
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (query: string, ...args: (string | number | null)[]) => db.prepare(query).all(...args) };
  const load = vi.fn<(location: string, date: string) => Promise<DiningMenuBody>>(async () => menu("Lunch"));
  const create = () => new DiningMenuStore({ sql } as unknown as DurableObjectStorage, load);
  let store = create();
  return {
    load, db,
    restart: () => { store = create(); },
    get: async (date = TODAY, locationId = DHW_LOCATION_ID) => {
      const response = await store.serve(new Request(`https://lifeos.internal/dining-menu?${new URLSearchParams({ locationId, date })}`));
      return response.ok ? await response.json() as DiningMenuBody : response.status;
    },
  };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-16T18:00:00Z")); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTE);

it("asks once for everyone, survives a restart and refreshes after two hours", async () => {
  const { get, load, restart } = setup();
  await Promise.all([get(), get(), get()]);
  later(119);
  restart();
  expect(await get()).toMatchObject({ periods: [{ id: "Lunch" }] });
  expect(load).toHaveBeenCalledTimes(1);
  later(2);
  load.mockResolvedValueOnce(menu("Dinner"));
  expect(await get()).toMatchObject({ periods: [{ id: "Dinner" }] });
  expect(load).toHaveBeenCalledTimes(2);
});

it("keeps the saved menu when refused, and waits longer each time", async () => {
  const { get, load } = setup();
  await get();
  later(121);
  load.mockResolvedValueOnce(unavailableMenu(403)).mockResolvedValueOnce(menu("Half", { incomplete: true })).mockRejectedValueOnce(new Error("offline"));
  for (const [wait, calls] of [[0, 2], [0.5, 2], [0.6, 3], [4, 3], [1.1, 4], [14, 4], [1.1, 5]] as const) {
    later(wait);
    expect(await get()).toMatchObject({ unavailable: false, periods: [{ id: "Lunch" }] });
    expect(load).toHaveBeenCalledTimes(calls);
  }
});

it("says unavailable without asking again when nothing was ever saved", async () => {
  const { get, load } = setup();
  load.mockResolvedValueOnce(unavailableMenu(403));
  expect(await get()).toMatchObject({ unavailable: true });
  expect(await get()).toMatchObject({ unavailable: true });
  expect(load).toHaveBeenCalledTimes(1);
  later(1.1);
  expect(await get()).toMatchObject({ unavailable: false });
});

it("stores only the known hall near today, and deletes past days", async () => {
  const { get, load, db } = setup();
  expect(await get(TODAY, "another-hall")).toBe(404);
  expect(await get("2027-03-01")).toBe(404);
  expect(await get("2026-12-01")).toBe(404);
  expect(await get("nonsense")).toBe(404);
  expect(load).not.toHaveBeenCalled();
  await get();
  later(4 * 24 * 60);
  await get("2026-12-20");
  expect(db.prepare("SELECT date FROM dining_menus").all()).toEqual([{ date: "2026-12-20" }]);
});

it.each(["list", "dinner"])("keeps the saved menu when the provider answers 200 with a failure for the %s", async (failing) => {
  const { get, load } = setup();
  load.mockImplementation(loadDiningMenu);
  let down = false;
  vi.stubGlobal("fetch", vi.fn(async (input: URL) => {
    const id = /\/periods\/([^/]+)$/.exec(input.pathname)?.[1] ?? "list";
    if (down && id === failing) return Response.json({ status: "failure" });
    return Response.json(id === "list" ? { status: "success", periods: [{ id: "lunch" }, { id: "dinner" }] }
      : { status: "success", menu: { periods: { id, name: id, categories: [{ id: "grill", name: "Grill", items: [{ id, name: id }] }] } } });
  }));
  const both = { unavailable: false, periods: [{ id: "lunch" }, { id: "dinner" }] };
  expect(await get()).toMatchObject(both);
  down = true;
  later(121);
  expect(await get()).toMatchObject(both);
});
