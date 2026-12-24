// @vitest-environment jsdom
/** The orders of events in which a phone could once replace Gym history it had not read. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { completedSetCount, defaultGymStateForProfile, type ActiveGymWorkout, type GymState } from "@/lib/gym/gym-model";

const stores = vi.hoisted(() => new Map<string, Map<string, Record<string, unknown>>>());
vi.mock("idb", () => {
  const store = (name: string) => stores.get(name) ?? stores.set(name, new Map()).get(name)!;
  const get = async (name: string, id: string) => structuredClone(store(name).get(id));
  const put = async (name: string, value: Record<string, unknown>) => { store(name).set(value.id as string, structuredClone(value)); };
  return { openDB: async () => ({
    get, put,
    getAllFromIndex: async (name: string) => [...store(name).values()].map((value) => structuredClone(value)),
    transaction: (name: string) => ({ store: { get: (id: string) => get(name, id), put: (value: Record<string, unknown>) => put(name, value) }, done: Promise.resolve() }),
  }) };
});
vi.mock("@/lib/storage/workspace", () => ({ getWorkspaceId: () => "ws", WORKSPACE_HEADER: "x-lifeos-workspace" }));

const GYM = "lifeos.profile-state.josh.v1:lifeos.gym.v1";
const workout = (sets: number, id = "w1"): ActiveGymWorkout => ({
  id, name: "Push", startedAt: "2026-12-20T10:00:00Z", notes: "", restSeconds: 90,
  exercises: [{ id: "e", exerciseId: "bench-press", name: "Bench", notes: "", sets: [0, 1, 2].map((index) => ({ id: `${id}-${index}`, weight: 100, reps: 5, rpe: null, completed: index < sets, type: "working" as const })) }],
});
const gym = (history: number, sets: number | null = null, id?: string): GymState => ({
  ...defaultGymStateForProfile("josh"), activeWorkout: sets === null ? null : workout(sets, id),
  history: Array.from({ length: history }, (_, index) => ({ ...workout(1, `h${index}`), endedAt: "2026-12-01T11:00:00Z" })),
});
const has = (state: GymState | null) => [state?.history.length, state?.activeWorkout ? completedSetCount(state.activeWorkout) : null];

const server = { payload: null as GymState | null, revision: 0, loseReply: false, offline: false, puts: 0 };
const record = () => stores.get("workspaceStates")?.get("ws:gym") as { payload: GymState; revision: number; dirty: boolean } | undefined;
/** A record as the version before save marks wrote it. */
const oldRecord = (payload: GymState, revision: number, dirty = false) => stores.set("workspaceStates", new Map([["ws:gym", {
  id: "ws:gym", workspaceId: "ws", namespace: "gym", payload, fingerprint: JSON.stringify(payload), revision, dirty }]]));
const saved = () => JSON.parse(localStorage.getItem(GYM)!) as GymState;
/** Start the app again: nothing in memory survives. */
async function launch() {
  vi.resetModules();
  const [client, model] = [await import("./personal-state-client"), await import("@/lib/gym/gym-model")];
  /** What the sync hook does on launch and on every return to the app. */
  const sync = async () => {
    await client.restoreGym();
    const raw = localStorage.getItem(GYM);
    const result = await client.hydratePersonalState("gym", model.loadGymState(), raw !== null);
    if (result.changed && model.saveGymState(result.payload)) await result.accept?.();
  };
  const save = async (state: GymState) => { model.saveGymState(state); await client.queuePersonalStateSync("gym", model.loadGymState()); };
  return { ...client, ...model, sync, save };
}

beforeEach(() => {
  stores.clear();
  localStorage.clear();
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  Object.assign(server, { payload: null, revision: 0, loseReply: false, offline: false, puts: 0 });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("fetch", async (_url: string, options?: RequestInit) => {
    if (server.offline) throw new TypeError("offline");
    const envelope = () => ({ namespace: "gym", payload: server.payload, revision: server.revision, updatedAt: "2026-12-20T10:00:00Z" });
    if (options?.method !== "PUT") return server.revision ? Response.json(envelope()) : new Response(null, { status: 404 });
    const write = JSON.parse(options.body as string) as { baseRevision: number; payload: GymState };
    if (write.baseRevision !== server.revision) return Response.json({ current: envelope() }, { status: 409 });
    Object.assign(server, { payload: write.payload, revision: server.revision + 1, puts: server.puts + 1 });
    if (server.loseReply) { server.loseReply = false; throw new TypeError("reply lost"); }
    return Response.json(envelope());
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("an upload whose reply was lost", () => {
  async function upload(first: GymState, later: GymState) {
    let app = await launch();
    await app.save(gym(2, 0));
    await app.flushPersonalState("gym");
    await app.save(first);
    server.loseReply = true;
    expect(await app.flushPersonalState("gym")).toBe("offline");
    await app.save(later);
    app = await launch();
    return app;
  }

  it("is still this phone's own after the app was closed", async () => {
    const app = await upload(gym(2, 1), gym(2, 3));
    await app.sync();
    expect(await app.gymPendingSync()).toBe(false);
    expect(has(server.payload)).toEqual([2, 3]);
  });

  it("does not bring back a workout deleted afterwards", async () => {
    const app = await upload(gym(3), gym(1));
    await app.sync();
    expect(await app.gymPendingSync()).toBe(false);
    expect(server.payload!.history.map(({ id }) => id)).toEqual(["h0"]);
  });

  it("still asks when another device wrote after it", async () => {
    const app = await upload(gym(2, 1), gym(2, 3));
    Object.assign(server, { payload: gym(4, 1), revision: server.revision + 1 });
    await app.sync();
    expect(await app.gymPendingSync()).toBe(true);
    expect((await app.resolveGymSyncConflict()).applied).toBe(true);
    expect(has(server.payload)).toEqual([4, 3]);
    expect(server.payload!.recoveredActiveWorkouts ?? []).toEqual([]);
  });

  it("that was a merge keeps the other device's workouts", async () => {
    let app = await upload(gym(2, 1), gym(2, 3));
    Object.assign(server, { payload: gym(4, 1), revision: server.revision + 1 });
    await app.sync();
    server.loseReply = true;
    await expect(app.resolveGymSyncConflict()).rejects.toThrow();
    app = await launch();
    await app.sync();
    expect(has(server.payload)).toEqual([4, 3]);
    await app.resolveGymSyncConflict();
    expect(has(server.payload)).toEqual([4, 3]);
    expect(has(saved())).toEqual([4, 3]);
  });
});

it("asks again when the app closes before a finished merge is saved in the browser", async () => {
  let app = await launch();
  await app.save(gym(1, 1));
  Object.assign(server, { payload: gym(5), revision: 3 });
  await app.flushPersonalState("gym");
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("closed", "QuotaExceededError"); });
  expect((await app.resolveGymSyncConflict()).applied).toBe(false);
  write.mockRestore();
  app = await launch();
  await app.sync();
  expect(has(server.payload)).toEqual([5, 1]);
  await app.resolveGymSyncConflict();
  expect(has(server.payload)).toEqual([5, 1]);
  expect(has(saved())).toEqual([5, 1]);
});

describe.each([["missing", null], ["unreadable", "{\"version\":1,"]])("a Gym that is %s in the browser", (_name, raw) => {
  const lose = () => { if (raw === null) localStorage.removeItem(GYM); else localStorage.setItem(GYM, raw); };
  async function phone(history: number, unsent = false) {
    const app = await launch();
    await app.save(gym(30));
    await app.flushPersonalState("gym");
    if (unsent) { server.offline = true; await app.save(gym(history)); await app.flushPersonalState("gym"); }
    lose();
  }

  it("comes back before the network answers, and nothing is uploaded over it", async () => {
    await phone(30);
    server.offline = true;
    const app = await launch();
    await app.restoreGym();
    expect(has(app.loadGymState())).toEqual([30, null]);
    server.offline = false;
    await app.sync();
    expect([has(server.payload), server.puts]).toEqual([[30, null], 1]);
  });

  it("keeps the cloud history and a workout started before it was back", async () => {
    await phone(30);
    let app = await launch();
    app.saveGymState(gym(0, 1)); // Closed before anything was read.
    app = await launch();
    await app.sync();
    expect(await app.gymPendingSync()).toBe(false);
    expect(has(server.payload)).toEqual([30, 1]);
    expect(has(saved())).toEqual([30, 1]);
  });

  it("keeps edits that were never sent", async () => {
    await phone(31, true);
    const app = await launch();
    await app.save(gym(0, 1));
    server.offline = false;
    await app.sync();
    expect(has(server.payload)).toEqual([31, 1]);
  });

  it("takes a newer cloud copy without asking", async () => {
    await phone(30);
    Object.assign(server, { payload: gym(32), revision: 2 });
    const app = await launch();
    await app.sync();
    expect(await app.gymPendingSync()).toBe(false);
    expect([has(saved()), server.puts]).toEqual([[32, null], 1]);
  });

  it("is protected with a record from before this version", async () => {
    Object.assign(server, { payload: gym(30), revision: 5 });
    oldRecord(gym(30), 5);
    lose();
    const app = await launch();
    app.saveGymState(gym(0, 1));
    await app.sync();
    expect(has(server.payload)).toEqual([30, 1]);
  });
});

it("brings back sets the browser forgot when the app was killed", async () => {
  let app = await launch();
  await app.save(gym(1, 1));
  const before = new Map(Object.entries(localStorage));
  await app.save(gym(1, 3));
  await app.flushPersonalState("gym");
  for (const [key, value] of before) localStorage.setItem(key, value);
  app = await launch();
  app.saveGymState({ ...app.loadGymState(), bodyweight: [{ id: "b", date: "2026-12-20", weight: 180 }] });
  await app.sync();
  expect(has(server.payload)).toEqual([1, 3]);
  expect(server.payload!.bodyweight).toHaveLength(1);
});

describe("a phone that never read the cloud", () => {
  it("asks before anything replaces its first workout, and the merge keeps both", async () => {
    Object.assign(server, { payload: gym(3), revision: 4 });
    let app = await launch();
    app.saveGymState(gym(0, 2));
    app = await launch();
    await app.sync();
    expect(await app.gymPendingSync()).toBe(true);
    expect(has(saved())).toEqual([0, 2]);
    await app.resolveGymSyncConflict();
    expect(has(server.payload)).toEqual([3, 2]);
    expect(has(saved())).toEqual([3, 2]);
    expect(await app.gymPendingSync()).toBe(false);
  });

  it("takes the cloud copy without asking when it only has defaults", async () => {
    Object.assign(server, { payload: { ...gym(3), routines: [] }, revision: 4 });
    const app = await launch();
    app.saveGymState(app.selectGymSplit(app.loadGymState(), "ppl"));
    await app.sync();
    expect(await app.gymPendingSync()).toBe(false);
    expect([has(saved()), server.puts]).toEqual([[3, null], 0]);
  });

  it("uploads a new person's first workout without asking", async () => {
    const app = await launch();
    app.saveGymState(gym(0, 1));
    await app.sync();
    expect(has(server.payload)).toEqual([0, 1]);
    expect(await app.gymPendingSync()).toBe(false);
  });
});

it("does not upload a Gym just because a damaged entry was repaired, and still takes newer copies", async () => {
  const damaged = { ...gym(2), history: [null, ...gym(2).history] } as unknown as GymState;
  Object.assign(server, { payload: damaged, revision: 4 });
  const app = await launch();
  await app.sync();
  await app.sync();
  await app.queuePersonalStateSync("gym", app.loadGymState());
  await app.flushPersonalState("gym");
  expect([has(app.loadGymState()), server.puts, record()?.dirty]).toEqual([[2, null], 0, false]);
  Object.assign(server, { payload: gym(3), revision: 5 });
  await app.sync();
  expect([has(app.loadGymState()), server.puts]).toEqual([[3, null], 0]);
});

it("lets a deletion on another device win over this phone's unchanged copy", async () => {
  const app = await launch();
  await app.save(gym(3, 2));
  await app.flushPersonalState("gym");
  Object.assign(server, { payload: gym(1), revision: 2 });
  await app.sync();
  expect([has(saved()), has(server.payload), server.puts]).toEqual([[1, null], [1, null], 1]);
  expect(record()).toMatchObject({ dirty: false, revision: 2 });
});
