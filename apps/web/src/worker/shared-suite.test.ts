import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({ DurableObject: class { constructor(protected ctx: DurableObjectState, protected env: CloudflareEnv) {} } }));
vi.mock("./lifeos-user-with-calendar-feed", async () => {
  const { LifeOSUser } = await import("./lifeos-user");
  return { LifeOSUserWithCalendarFeed: LifeOSUser };
});
import { LifeOSUserWithSharedSuite } from "./lifeos-user-with-shared-suite";
import type { SuiteSnapshot } from "../lib/storage/shared-suite";

const NOW = "2026-12-10T12:00:00.000Z";
const WEEKLY = "weekly:2026-12-07:trash-mon";

function service() {
  const db = new DatabaseSync(":memory:");
  const storage = {
    sql: { exec(query: string, ...args: (string | number)[]) {
      if (!args.length && query.includes(";")) { db.exec(query); return []; }
      return db.prepare(query).all(...args);
    } },
    transactionSync: <T>(run: () => T) => run(),
  };
  const worker = new LifeOSUserWithSharedSuite({ storage, getWebSockets: () => [] } as unknown as DurableObjectState, {} as CloudflareEnv);
  const request = async (init?: RequestInit) => {
    const response = await worker.fetch(new Request("https://test/shared-suite", init));
    expect(response.status).toBe(200);
    return response.json() as Promise<SuiteSnapshot>;
  };
  return {
    read: () => request(),
    send: (op: object) => request({ method: "POST", body: JSON.stringify(op) }),
    save: (snapshot: SuiteSnapshot) => { db.prepare("INSERT OR REPLACE INTO shared_suite_snapshot (id, payload) VALUES (1, ?)").all(JSON.stringify(snapshot)); },
  };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) }); });
afterEach(() => { vi.useRealTimers(); });

it("accepts a change with any time in it and saves its own when that one can't be right", async () => {
  const suite = service();
  let index = 0;
  for (const at of [8.64e15, 8.64e15 + 1, 1e300, Date.parse(NOW) + 60_000, 1, undefined]) {
    index += 1;
    await suite.send({ id: `done-${index}`, kind: "complete-instance", instanceId: WEEKLY, actor: "josh", at });
    const done = (await suite.read()).instances.find(({ id }) => id === WEEKLY)!;
    expect(done).toMatchObject({ completedBy: "josh", completedAt: NOW });
    const undone = await suite.send({ id: `undo-${index}`, kind: "uncomplete-instance", instanceId: WEEKLY, actor: "josh", completedAt: done.claimedAt ?? done.completedAt, at });
    expect(undone.instances.find(({ id }) => id === WEEKLY)!.completedBy).toBeNull();
  }
});

it("serves a damaged snapshot repaired and keeps the rest through the next change", async () => {
  const suite = service();
  const before = await suite.send({ id: "a", kind: "complete-instance", instanceId: WEEKLY, actor: "josh", at: Date.parse(NOW) - 86_400_000 });
  suite.save({ ...before, xpEvents: [...before.xpEvents, { id: "x", actor: "joel", kind: "gym", refId: "w", xp: 5, at: "+275760-09-13T00:00:00.000Z" }] });
  expect(await suite.read()).toEqual(before);
  const after = await suite.send({ id: "b", kind: "rename-pet", name: "Splash" });
  expect(after).toEqual({ ...before, pet: { name: "Splash" }, revision: before.revision + 1 });
  expect(after.xpEvents[0].at).toBe("2026-12-09T12:00:00.000Z");
});

it("keeps concurrent replies separate and ignores replays after cancellation", async () => {
  const suite = service();
  const start = Date.parse(NOW);
  const plan = { id: "dinner", kind: "meet", actor: "josh", activity: "dinner", start, end: start + 3600000 };
  await suite.send(plan);
  const reply = { kind: "reply-meet", meetId: plan.id, actor: "joel", reply: "in" };
  await Promise.all([suite.send({ ...reply, id: "yes" }), suite.send({ ...reply, id: "later", actor: "arav", reply: "maybe" })]);
  await suite.send({ kind: "cancel-meet", actor: "joel", meetId: plan.id, id: "other" });
  expect((await suite.read()).meetups?.[0].replies).toEqual({ joel: "in", arav: "maybe" });
  await suite.send({ ...reply, id: "changed", reply: "pass" });
  expect((await suite.read()).meetups?.[0].replies).toEqual({ joel: "pass", arav: "maybe" });
  await suite.send({ kind: "cancel-meet", actor: "josh", meetId: plan.id, id: "cancel" });
  await suite.send(plan);
  await suite.send({ ...reply, id: "late" });
  expect((await suite.read()).meetups ?? []).toEqual([]);
});

it("adds availability to a legacy suite and drops expired windows even after offline retries", async () => {
  const suite = service();
  const start = Date.parse(NOW);
  const slot = { id: "share", kind: "meet", actor: "joel", activity: "free", start, end: start + 1800000 };
  const original = await suite.read();
  expect(original.meetups).toBeUndefined();
  await suite.send(slot);
  await suite.send({ ...slot, id: "duplicate" });
  await suite.send({ ...slot, id: "study", activity: "study", start: slot.end, end: slot.end + 1800000 });
  expect((await suite.read()).meetups).toHaveLength(2);
  vi.setSystemTime(slot.end);
  expect((await suite.read()).meetups?.map(item => item.id)).toEqual(["study"]);
  await suite.send({ ...slot, id: "offline" });
  vi.setSystemTime(slot.end + 1800000);
  const last = await suite.read();
  expect(last.meetups ?? []).toEqual([]);
  expect(last.xpEvents).toEqual(original.xpEvents);
  expect(last.instances).toEqual(original.instances);
});
