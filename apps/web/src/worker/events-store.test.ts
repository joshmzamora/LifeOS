import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DallasFeed } from "../lib/events/dallas-feed";
import type { DallasSource } from "../lib/events/dallas-sources";
import type { UtdEventCandidate } from "../lib/integrations/utd/localist";
import { EventsStore } from "./events-store";

const HOUR = 3_600_000;
const event = (id: string): UtdEventCandidate => ({ externalId: id, title: id, start: "2026-12-24T01:00:00.000Z", end: "2026-12-24T03:00:00.000Z", allDay: false, url: "https://a.b/c", sourceIds: [] });

function setup() {
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (query: string, ...args: (string | number | null)[]) => db.prepare(query).all(...args) };
  const background: Promise<unknown>[] = [];
  const load = vi.fn(async (source: DallasSource) => [event(`${source}:1`)]);
  const state = { storage: { sql }, waitUntil: (work: Promise<unknown>) => { background.push(work); } } as unknown as ConstructorParameters<typeof EventsStore>[0];
  let store = new EventsStore(state, load);
  return { load, restart: () => { store = new EventsStore(state, load); }, settle: () => Promise.all(background), get: async () => await (await store.serve()).json() as DallasFeed };
}
const ids = (feed: DallasFeed) => feed.events.map(({ externalId }) => externalId);

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-23T18:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });
const later = (hours: number) => vi.setSystemTime(Date.now() + hours * HOUR);

it("asks each source once for everyone, and answers from the saved copy after a restart", async () => {
  const { get, load, restart } = setup();
  const [first] = await Promise.all([get(), get(), get()]);
  expect(first.events).toHaveLength(5);
  expect(first).toMatchObject({ unavailable: false });
  expect(first.incomplete).toBeUndefined();
  restart();
  await get();
  expect(load).toHaveBeenCalledTimes(5);
});

it("shows the saved list at once and refreshes behind it, only what is old", async () => {
  const { get, load, settle } = setup();
  await get();
  later(1.5);
  load.mockClear();
  load.mockResolvedValueOnce([event("visit-plano:new")]);
  expect(ids(await get())).toContain("visit-plano:1");
  await settle();
  expect(load.mock.calls.map(([source]) => source)).toEqual(["visit-plano"]);
  expect(ids(await get())).toContain("visit-plano:new");
});

it("keeps a failing source's last good list, waits before asking again, and says so once it is too old", async () => {
  const { get, load, settle } = setup();
  await get();
  later(1.5);
  load.mockRejectedValue(new Error("down"));
  await get();
  await settle();
  load.mockClear();
  expect(ids(await get())).toContain("visit-plano:1");
  expect(load).not.toHaveBeenCalled();
  later(49);
  expect(await get()).toMatchObject({ unavailable: true, incomplete: true });
});

it("reports a source it has never reached", async () => {
  const { get, load } = setup();
  load.mockImplementation(async (source) => { if (source === "grandscape") throw new Error("down"); return [event(`${source}:1`)]; });
  expect(await get()).toMatchObject({ unavailable: false, incomplete: true, missing: ["Grandscape"] });
});

it("waits for today's list when the saved one is from another day, but not forever", async () => {
  const { get, load } = setup();
  await get();
  later(14);
  load.mockImplementation(async (source) => [event(`${source}:today`)]);
  expect(ids(await get())).toContain("visit-plano:today");
  later(24);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-25T08:00:00Z"));
  load.mockImplementation(() => new Promise(() => undefined));
  const slow = get();
  await vi.advanceTimersByTimeAsync(4_100);
  expect(ids(await slow)).toContain("visit-plano:today");
});

it("answers without a source that hangs on the very first load", async () => {
  vi.useFakeTimers();
  const { get, load } = setup();
  load.mockImplementation((source) => source === "stars" ? new Promise(() => undefined) : Promise.resolve([event(`${source}:1`)]));
  const first = get();
  await vi.advanceTimersByTimeAsync(10_100);
  expect(await first).toMatchObject({ incomplete: true, missing: ["Dallas Stars"] });
});
