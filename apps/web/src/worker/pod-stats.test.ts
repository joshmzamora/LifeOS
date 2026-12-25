import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({ DurableObject: class { constructor(protected ctx: DurableObjectState, protected env: CloudflareEnv) {} } }));
vi.mock("./lifeos-user-with-calendar-feed", async () => {
  const { LifeOSUser } = await import("./lifeos-user");
  return { LifeOSUserWithCalendarFeed: LifeOSUser };
});
let pod: ReturnType<typeof open>;
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env: pod.env }) }));
import { GET, POST } from "../app/api/pod-stats/route";
import { choreStickerResponse } from "./chore-sticker-page";
import { LifeOSUserWithSharedSuite } from "./lifeos-user-with-shared-suite";
import { KEPT_DAYS, addDays, type PodStats } from "../lib/stats/pod-stats";

/** The real route and Durable Object, on a real SQLite. */
function open() {
  const db = new DatabaseSync(":memory:");
  const storage = {
    sql: { exec(query: string, ...args: (string | number)[]) {
      if (!args.length && query.includes(";")) { db.exec(query); return []; }
      return db.prepare(query).all(...args);
    } },
    transactionSync: <T>(run: () => T) => run(),
  };
  const object = new LifeOSUserWithSharedSuite({ storage, getWebSockets: () => [] } as unknown as DurableObjectState, {} as CloudflareEnv);
  const env = { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: (url: string, init?: RequestInit) => object.fetch(new Request(url, init)) }) } } as unknown as CloudflareEnv;
  return { db, env };
}
const headers = (profile?: string) => ({ "content-type": "application/json", "x-lifeos-workspace": "w".repeat(43), ...(profile ? { "x-lifeos-profile": profile } : {}) });
const post = (profile: string | undefined, body: unknown) => POST(new Request("https://pod.test/api/pod-stats", { method: "POST", headers: headers(profile), body: typeof body === "string" ? body : JSON.stringify(body) }));
const stats = async () => (await GET(new Request("https://pod.test/api/pod-stats", { headers: headers("arav") }))).json() as Promise<PodStats>;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const count = (n: number, days: object, round = 0) => ({ kind: "count", id: id(n), round, days });
const DAY = "2027-01-20";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${DAY}T18:00:00Z`) }); pod = open(); });
afterEach(() => { vi.useRealTimers(); });

it("counts nothing for someone who hasn't seen the note", async () => {
  expect(await (await post("josh", count(1, { [DAY]: { gym: 1 } }))).json()).toEqual({});
  expect(await stats()).toEqual({ people: {}, used: [] });
});

it("adds up batches, and a repeated one only once", async () => {
  expect(await (await post("josh", { kind: "told" })).json()).toEqual({ you: { counting: true, since: DAY, round: 0 } });
  await post("josh", count(1, { [DAY]: { gym: 2, "set-log": 9 } }));
  for (let retry = 0; retry < 3; retry += 1) expect((await post("josh", count(1, { [DAY]: { gym: 2, "set-log": 9 } }))).status).toBe(200);
  await post("josh", count(2, { [DAY]: { gym: 1 }, "2027-01-19": { tide: 1 } }));
  // The same id from someone else is another batch.
  await post("joel", { kind: "told" });
  await post("joel", count(1, { [DAY]: { dining: 1 } }));
  expect(await stats()).toEqual({
    people: {
      josh: { counting: true, since: DAY, round: 0, days: { "2027-01-19": { tide: 1 }, [DAY]: { gym: 3, "set-log": 9 } } },
      joel: { counting: true, since: DAY, round: 0, days: { [DAY]: { dining: 1 } } },
    },
    used: ["dining", "gym", "set-log", "tide"],
  });
});

it("refuses other profiles, other names and anything malformed, and saves none of it", async () => {
  for (const profile of [undefined, "none", "guest", "Josh"]) expect((await post(profile, { kind: "told" })).status).toBe(400);
  expect((await GET(new Request("https://pod.test/api/pod-stats", { headers: headers("none") }))).status).toBe(400);
  await post("josh", { kind: "told" });
  for (const body of ["", "not json", "[]", "null", { kind: "count" }, count(1, { [DAY]: { "call mom": 1 } }), count(1, { [DAY]: { gym: 1e9 } }), count(1, { "2020-01-01": { gym: 1 } })]) {
    expect((await post("josh", body)).status).toBe(400);
  }
  expect((await post("josh", `{"kind":"count","x":"${"a".repeat(20_001)}"}`)).status).toBe(413);
  // The same id is still free, and a newer app's unknown name doesn't cost the known ones.
  await post("josh", count(1, { [DAY]: { gym: 1, "added-next-year": 1 } }));
  expect((await stats()).people.josh?.days).toEqual({ [DAY]: { gym: 1 } });
  expect(pod.db.prepare("SELECT DISTINCT name FROM pod_stats_days").all()).toEqual([{ name: "gym" }]);
});

it("drops counts from before turning off or deleting, whenever they arrive", async () => {
  await post("josh", { kind: "told" });
  await post("josh", count(1, { [DAY]: { gym: 1 } }));
  expect(await (await post("josh", { kind: "off" })).json()).toEqual({ you: { counting: false, since: DAY, round: 1 } });
  await post("josh", count(2, { [DAY]: { gym: 1 } }));
  // Being told on another phone doesn't turn it on again.
  expect(await (await post("josh", { kind: "told" })).json()).toMatchObject({ you: { counting: false } });
  await post("josh", { kind: "on" });
  await post("josh", count(3, { [DAY]: { gym: 1 } }));
  expect((await stats()).people.josh).toMatchObject({ counting: true, round: 1, days: { [DAY]: { gym: 1 } } });

  await post("joel", { kind: "told" });
  await post("joel", count(4, { [DAY]: { tide: 1 } }));
  vi.setSystemTime(new Date("2027-01-25T18:00:00Z"));
  expect(await (await post("josh", { kind: "delete" })).json()).toEqual({ you: { counting: true, since: "2027-01-25", round: 2 } });
  await post("josh", count(5, { [DAY]: { gym: 7 } }, 1));
  expect(await stats()).toMatchObject({ people: { josh: { days: {} }, joel: { days: { [DAY]: { tide: 1 } } } }, used: ["tide"] });
  // Deleting doesn't start counting someone who was never told.
  await post("arav", { kind: "delete" });
  expect((await stats()).people.arav).toBeUndefined();
});

it("keeps about six months and a bounded number of batches", async () => {
  await post("josh", { kind: "told" });
  await post("josh", count(1, { [DAY]: { tide: 1 } }));
  vi.setSystemTime(new Date(`${addDays(DAY, KEPT_DAYS)}T18:00:00Z`));
  await post("josh", count(2, { [addDays(DAY, KEPT_DAYS)]: { gym: 1 } }));
  // Older than the page shows, but used within the kept days.
  expect(await stats()).toMatchObject({ people: { josh: { days: { [addDays(DAY, KEPT_DAYS)]: { gym: 1 } } } }, used: ["gym", "tide"] });
  vi.setSystemTime(new Date(`${addDays(DAY, KEPT_DAYS + 3)}T18:00:00Z`));
  // A retry of the first batch, after its id is gone, finds its day gone too.
  await post("josh", count(3, { [addDays(DAY, KEPT_DAYS + 3)]: { gym: 1 } }));
  expect(pod.db.prepare("SELECT id FROM pod_stats_batches").all()).toEqual([{ id: id(2) }, { id: id(3) }]);
  expect((await post("josh", count(1, { [DAY]: { tide: 1 } }))).status).toBe(400);
  expect((await stats()).used).toEqual(["gym"]);

  const today = addDays(DAY, KEPT_DAYS + 3);
  let status = 200;
  let sent = 3;
  while (status === 200 && sent < 1_000) status = (await post("josh", count(++sent, { [today]: { gym: 500 } }))).status;
  expect({ status, sent }).toEqual({ status: 429, sent: 303 });
  expect((await stats()).people.josh?.days[today]).toEqual({ gym: 500 });
});

it("counts a chore finished from its sticker once, for someone who is counted", async () => {
  const ask = async (path: string, init: RequestInit) => (await choreStickerResponse(new Request(`https://pod.test${path}`, init), pod.env))!;
  const { id: sticker } = await (await ask("/api/chore-stickers", { method: "POST", headers: headers("josh"), body: JSON.stringify({ action: "make", chore: "rotation:trash-mon" }) })).json() as { id: string };
  const tap = (body: object) => ask(`/t/${sticker}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  await post("joel", { kind: "told" });
  await tap({ do: "done", who: "joel", op: id(1) });
  await tap({ do: "done", who: "joel", op: id(1), waited: 9_000 });
  await tap({ do: "done", who: "arav", op: id(2) });
  expect(await stats()).toMatchObject({ people: { joel: { days: { [DAY]: { "sticker-scan": 1 } } } }, used: ["sticker-scan"] });
  expect((await stats()).people.arav).toBeUndefined();
});
