import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({ DurableObject: class { constructor(protected ctx: DurableObjectState, protected env: CloudflareEnv) {} } }));
vi.mock("./lifeos-user-with-calendar-feed", async () => {
  const { LifeOSUser } = await import("./lifeos-user");
  return { LifeOSUserWithCalendarFeed: LifeOSUser };
});
import { LifeOSUserWithSharedSuite } from "./lifeos-user-with-shared-suite";
import { choreStickerResponse } from "./chore-sticker-page";
import type { SuiteSnapshot } from "../lib/storage/shared-suite";
import type { StickerAnswer } from "../lib/suite/chore-stickers-client";

const TRASH = "rotation:trash-mon";
const POD = { "content-type": "application/json", "x-lifeos-workspace": "w".repeat(43), "x-lifeos-profile": "josh" };

/** The real routes and Durable Object, on a real SQLite. */
function pod() {
  const db = new DatabaseSync(":memory:");
  const storage = {
    sql: { exec(query: string, ...args: (string | number)[]) {
      if (!args.length && query.includes(";")) { db.exec(query); return []; }
      return db.prepare(query).all(...args);
    } },
    transactionSync: <T>(run: () => T) => run(),
  };
  const live: SuiteSnapshot[] = [];
  const object = new LifeOSUserWithSharedSuite({ storage, getWebSockets: () => [{ send: (text: string) => live.push(JSON.parse(text)) }] } as unknown as DurableObjectState, {} as CloudflareEnv);
  const suite = (init?: RequestInit) => object.fetch(new Request("https://test/shared-suite", init)).then((response) => response.json() as Promise<SuiteSnapshot>);
  const env = { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: (url: string, init?: RequestInit) => object.fetch(new Request(url, init)) }) } } as unknown as CloudflareEnv;
  const ask = async (path: string, init?: RequestInit) => (await choreStickerResponse(new Request(`https://pod.test${path}`, init), env))!;
  const stickers = async (change?: object, headers: Record<string, string> = POD) => ask("/api/chore-stickers", change ? { method: "POST", headers, body: JSON.stringify(change) } : { headers });
  return {
    live, suite, ask, stickers,
    send: (op: object) => suite({ method: "POST", body: JSON.stringify(op) }),
    make: async (chore: string) => (await (await stickers({ action: "make", chore })).json() as StickerAnswer).id!,
    open: async (id: string, who?: string) => (await ask(`/t/${id}`, who ? { headers: { cookie: `a=1; pod_who=${who}` } } : {})).text(),
    tap: async (id: string, change: object) => ask(`/t/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(change) }),
  };
}
const op = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const trash = (snapshot: SuiteSnapshot, week = "2026-12-07") => snapshot.instances.find(({ id }) => id === `weekly:${week}:trash-mon`)!;
const heading = (html: string) => /<h1[^>]*>(.*?)<\/h1>/.exec(html)![1];

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T18:00:30Z") }); });
afterEach(() => { vi.useRealTimers(); });

it("changes nothing when the address is only opened", async () => {
  const app = pod();
  const id = await app.make(TRASH);
  const before = await app.suite();
  const page = await app.ask(`/t/${id}`, { headers: { cookie: "pod_who=josh" } });
  expect(page.headers.get("cache-control")).toBe("no-store");
  expect(page.headers.get("x-robots-tag")).toContain("noindex");
  expect(heading(await page.text())).toBe("Trash &#38; recycling run");
  await app.ask(`/t/${id}`, { method: "HEAD" });
  expect(await app.suite()).toEqual(before);
});

it("finishes the chore once for everyone, however often the tap is sent", async () => {
  const app = pod();
  const id = await app.make(TRASH);
  expect(await app.open(id)).toContain("Who are you?");
  const tap = { do: "done", who: "joel", op: op(1) };
  const first = await app.tap(id, { ...tap, waited: 5 });
  expect(first.headers.get("set-cookie")).toMatch(/^pod_who=joel; Path=\/t\/; Max-Age=\d+; HttpOnly; SameSite=Lax; Secure$/);
  const html = await first.text();
  expect(heading(html)).toBe("Done");
  expect(html).toContain("by Joel.");
  expect(html).toContain("Tide got a fish.");
  await app.tap(id, { ...tap, waited: 9000 });
  const snapshot = await app.suite();
  expect(trash(snapshot)).toMatchObject({ completedBy: "joel" });
  expect(snapshot.xpEvents).toHaveLength(1);
  expect(trash(app.live.at(-1)!).completedBy).toBe("joel");
  // Someone else's scan says so, and a tap from a page opened earlier can't take the credit.
  const other = await app.open(id, "arav");
  expect(heading(other)).toBe("Already done");
  expect(other).toMatch(/Joel did it today at 12:00\sPM\. It comes back next week\./);
  expect(other).not.toContain("Undo");
  await app.tap(id, { do: "done", who: "arav", op: op(2) });
  expect(await app.suite()).toEqual(snapshot);
});

it("undoes only the completion it shows, for the person who made it", async () => {
  const app = pod();
  const id = await app.make(TRASH);
  const at = /data-at="(.*?)"/.exec(await (await app.tap(id, { do: "done", who: "josh", op: op(1) })).text())![1];
  await app.tap(id, { do: "undo", who: "arav", at, op: op(2) });
  await app.tap(id, { do: "undo", who: "josh", at: "2026-12-10T17:00:00.000Z", op: op(3) });
  expect(trash(await app.suite()).completedBy).toBe("josh");
  const undone = await (await app.tap(id, { do: "undo", who: "josh", at, op: op(4) })).text();
  expect(undone).toContain("Undone.");
  const snapshot = await app.suite();
  expect(trash(snapshot).completedBy).toBeNull();
  expect(snapshot.xpEvents.reduce((sum, event) => sum + event.xp, 0)).toBe(0);
  // A late copy of the first tap doesn't bring it back.
  await app.tap(id, { do: "done", who: "josh", op: op(1) });
  expect(trash(await app.suite()).completedBy).toBeNull();
});

it("counts a tap that waited for a connection for its own week, and undoes it there", async () => {
  const app = pod();
  const id = await app.make(TRASH);
  vi.setSystemTime(new Date("2026-12-14T00:05:00Z"));
  const html = await (await app.tap(id, { do: "done", who: "josh", op: op(1), waited: 10 * 60_000 })).text();
  expect(heading(html)).toBe("Done");
  let snapshot = await app.suite();
  expect(trash(snapshot)).toMatchObject({ completedBy: "josh", completedAt: "2026-12-13T23:55:00.000Z" });
  expect(trash(snapshot, "2026-12-14").completedBy).toBeNull();
  await app.tap(id, { do: "undo", who: "josh", at: "2026-12-13T23:55:00.000Z", op: op(2) });
  snapshot = await app.suite();
  expect(trash(snapshot).completedBy).toBeNull();
});

it("follows an added chore through a new name, its own schedule and its removal", async () => {
  const app = pod();
  const save = (title: string) => ({ id: `save-${title.length}`, kind: "save-chore", choreId: "chore:1", title, assignee: null, repeat: "daily" });
  expect((await app.stickers({ action: "make", chore: "added:chore:1" })).status).toBe(409);
  await app.send(save("Dishes"));
  const id = await app.make("added:chore:1");
  await app.send(save("Dishes <b>& pans"));
  expect(heading(await app.open(id, "josh"))).toBe("Dishes &#60;b&#62;&#38; pans");
  const html = await (await app.tap(id, { do: "done", who: "josh", op: op(1) })).text();
  expect(html).not.toContain("fish");
  const snapshot = await app.suite();
  expect(snapshot.chores![0]).toMatchObject({ completedBy: "josh" });
  expect(snapshot.xpEvents).toEqual([]);
  expect(await app.open(id, "joel")).toContain("It comes back tomorrow.");
  vi.setSystemTime(new Date("2026-12-11T18:00:00Z"));
  expect(await app.open(id, "joel")).toContain("Mark done");
  await app.send({ id: "gone", kind: "delete-chore", choreId: "chore:1" });
  expect(heading(await (await app.tap(id, { do: "done", who: "josh", op: op(2) })).text())).toBe("This chore is gone");
  expect(await (await app.stickers()).json()).toEqual({ stickers: [{ id, chore: "added:chore:1", title: "Dishes", removed: true }] });
});

it("gives a chore one sticker, and none of its old address works once it is off", async () => {
  const app = pod();
  const id = await app.make(TRASH);
  expect(id).toMatch(/^[\w-]{16}$/);
  expect(await app.make(TRASH)).toBe(id);
  expect(await (await app.stickers({ action: "off", id })).json()).toEqual({ stickers: [] });
  const before = await app.suite();
  expect(heading(await (await app.tap(id, { do: "done", who: "josh", op: op(1) })).text())).toBe("This sticker is off");
  expect(heading(await app.open("short"))).toBe("This sticker is off");
  expect(await app.suite()).toEqual(before);
  expect(await app.make(TRASH)).not.toBe(id);
});

it("checks who asks in one place and takes only its own kind of request", async () => {
  const app = pod();
  const id = await app.make(TRASH);
  for (const headers of [{}, { ...POD, "x-lifeos-profile": "none" }]) expect((await app.ask("/api/chore-stickers", { headers })).status).toBe(400);
  expect((await app.ask(`/t/${id}`, { method: "POST", body: "{}" })).status).toBe(415);
  expect((await app.ask(`/t/${id}`, { method: "DELETE" })).status).toBe(405);
  for (const change of [[], { do: "done" }, { do: "done", who: "none", op: op(1) }, { do: "done", who: "josh", op: "x" }]) await app.tap(id, change as object);
  expect((await app.tap(id, null as unknown as object)).status).toBe(400);
  expect(trash(await app.suite()).completedBy).toBeNull();
  expect(await choreStickerResponse(new Request("https://pod.test/today"), {} as CloudflareEnv)).toBeNull();
});

it("is one small page that needs nothing else", async () => {
  const app = pod();
  const html = await app.open(await app.make(TRASH));
  expect(new TextEncoder().encode(html).length).toBeLessThan(9000);
  expect(html).not.toMatch(/<script[^>]+src|<link[^>]+stylesheet|https?:\/\/(?!www\.w3)/);
});
