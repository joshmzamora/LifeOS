// @vitest-environment jsdom
/**
 * Two phones on one workspace, with the real sync hook, client and Gym model. Everything around them
 * is unreliable: requests and replies get lost, the app is killed at any await or storage write, and
 * browser storage goes missing, breaks or falls back a few saves. No logged set or finished workout
 * may be lost unless someone removed it. A failure prints its seed; GYM_SEEDS=2000 runs more.
 */
import { createHash } from "node:crypto";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ActiveGymWorkout, GymState } from "@/lib/gym/gym-model";

type Client = typeof import("./personal-state-client");
type Model = typeof import("@/lib/gym/gym-model");
type Helpers = typeof import("@/lib/gym/gym-surface-helpers");
type Life = { dead: boolean; writesLeft: number; phone: Phone };
type App = { life: Life; root: Root; client: Client; model: Model; helpers: Helpers };
interface Phone { id: string; online: boolean; local: Map<string, string>; past: Array<Map<string, string>>; idb: Map<string, Map<string, unknown>>; app: App | null; removed: Set<string> }

const GYM = "lifeos.gym.v1";
const RECORD = "ws:gym";
const lives = new Map<string, Life>();
const never = () => new Promise<never>(() => undefined);
let random = () => 0;
const chance = (odds: number) => random() < odds;
const pick = <T,>(items: T[]): T => items[Math.floor(random() * items.length)];
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const server = { payload: null as GymState | null, revision: 0, faults: true };
/** What people logged or finished and did not take back: "set=reps" and "finished:workout". */
const required = new Set<string>();
const problems: string[] = [];
/** What happened, to read when a seed fails. */
const trace: string[] = [];

function facts(state: GymState | null | undefined): Set<string> {
  const found = new Set<string>();
  if (!state) return found;
  for (const workout of [state.activeWorkout, ...(state.recoveredActiveWorkouts ?? []), ...state.history]) {
    for (const set of workout?.exercises.flatMap((exercise) => exercise.sets) ?? []) if (set.completed) found.add(`${set.id}=${set.reps}`);
  }
  for (const log of state.history) found.add(`finished:${log.id}`);
  return found;
}
function localGym(phone: Phone): GymState | null {
  try { return JSON.parse(phone.local.get(GYM) ?? "null") as GymState | null; } catch { return null; }
}
const recorded = (phone: Phone) => (phone.idb.get("workspaceStates")?.get(RECORD) as { payload: GymState } | undefined)?.payload;
const missing = (state: GymState | null | undefined) => { const held = facts(state); return [...required].filter((fact) => !held.has(fact)); };

function storageOf(life: Life): Storage {
  const { local, past } = life.phone;
  return {
    get length() { return local.size; },
    key: (index: number) => [...local.keys()][index] ?? null,
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (life.dead) return;
      if (key === GYM && --life.writesLeft === 0) { life.dead = true; return; }
      past.push(new Map(local));
      if (past.length > 4) past.shift();
      local.set(key, value);
    },
    removeItem: (key: string) => { if (!life.dead) local.delete(key); },
    clear: () => undefined,
  };
}

/** IndexedDB with its ordering: one transaction at a time, each step taking a moment. */
function databaseOf(life: Life) {
  const store = (name: string) => {
    const { idb } = life.phone;
    if (!idb.has(name)) idb.set(name, new Map());
    return idb.get(name)!;
  };
  let queue = Promise.resolve();
  const begin = () => {
    const ready = queue;
    let end!: () => void;
    queue = new Promise((done) => { end = done; });
    const step = async <T,>(work: () => T): Promise<T> => {
      await ready;
      if (chance(.3)) await wait(1 + Math.floor(random() * 5));
      return life.dead ? never() : work();
    };
    return { step, end };
  };
  const once = async <T,>(work: () => T) => {
    const { step, end } = begin();
    try { return await step(work); } finally { end(); }
  };
  const key = (value: Record<string, unknown>) => (value.id ?? value.namespace) as string;
  return {
    get: (name: string, id: string) => once(() => structuredClone(store(name).get(id))),
    put: (name: string, value: Record<string, unknown>) => { const copy = structuredClone(value); return once(() => { store(name).set(key(value), copy); }); },
    getAllFromIndex: (name: string) => once(() => [...store(name).values()].map((value) => structuredClone(value))),
    transaction: (name: string) => {
      const { step, end } = begin();
      return {
        store: {
          get: (id: string) => step(() => structuredClone(store(name).get(id))),
          put: (value: Record<string, unknown>) => { const copy = structuredClone(value); return step(() => { store(name).set(key(value), copy); }); },
        },
        get done() { end(); return Promise.resolve(); },
      };
    },
  };
}

async function respond(url: string, options: RequestInit = {}): Promise<Response> {
  const life = lives.get(Object.entries(options.headers as Record<string, string>).find(([name]) => name.startsWith("x-life-"))![0])!;
  if (life.dead) return never();
  if (!url.endsWith("/gym")) throw new TypeError("offline");
  const latency = () => wait(Math.floor(random() * (server.faults && chance(.15) ? 20_000 : 900)));
  await latency();
  if (!life.phone.online || (server.faults && chance(.1))) throw new TypeError("request lost");
  const envelope = () => ({ namespace: "gym", payload: server.payload, revision: server.revision, updatedAt: "2026-12-20T10:00:00Z" });
  let reply: Response;
  if (options.method !== "PUT") reply = server.revision ? Response.json(envelope()) : new Response(null, { status: 404 });
  else {
    const write = JSON.parse(options.body as string) as { baseRevision: number; payload: GymState };
    if (write.baseRevision !== server.revision) reply = Response.json({ current: server.revision ? envelope() : null }, { status: 409 });
    else {
      const [held, kept] = [facts(server.payload), facts(write.payload)];
      const lost = [...held].filter((fact) => required.has(fact) && !kept.has(fact) && !life.phone.removed.has(fact));
      if (lost.length) problems.push(`${life.phone.id} uploaded over ${lost.join(", ")} at revision ${server.revision}`);
      trace.push(`  ${life.phone.id} uploaded revision ${server.revision + 1}: ${[...kept].join(" ")}`);
      server.payload = write.payload;
      server.revision += 1;
      reply = Response.json(envelope());
    }
  }
  await latency();
  if (life.dead) return never();
  if (options.method !== "PUT") trace.push(`  ${life.phone.id} read revision ${server.revision}`);
  if (server.faults && chance(.25)) throw new TypeError("reply lost");
  return reply;
}


let launches = 0;
async function launch(phone: Phone): Promise<void> {
  const header = `x-life-${++launches}`;
  const life: Life = { dead: false, writesLeft: server.faults && chance(.3) ? 1 + Math.floor(random() * 6) : 0, phone };
  lives.set(header, life);
  const local = storageOf(life);
  vi.resetModules();
  vi.doMock("idb", () => ({ openDB: async () => databaseOf(life) }));
  vi.doMock("@/lib/storage/workspace", () => ({ getWorkspaceId: () => "ws", WORKSPACE_HEADER: header }));
  vi.doMock("@/lib/storage/profile-storage", async (original) => ({
    ...await original<object>(), profileLocalStorage: () => local, mountedDeviceLink: () => null,
  }));
  
  const { useWorkspacePersonalStateSync } = await import("./use-workspace-personal-state-sync");
  const [client, model, helpers] = [await import("./personal-state-client"), await import("@/lib/gym/gym-model"), await import("@/lib/gym/gym-surface-helpers")];
  
  const root = createRoot(document.createElement("div"));
  function Sync() { useWorkspacePersonalStateSync(); return null; }
  phone.app = { life, root, client, model, helpers };
  await act(async () => { root.render(createElement(Sync)); });
}
function kill(phone: Phone) {
  if (!phone.app) return;
  phone.app.life.dead = true;
  act(() => phone.app!.root.unmount());
  phone.app = null;
}

let serial = 0;
/** One tap in Gym: read, change, save, as the screen does. Taking something back is not losing it. */
function tap(phone: Phone, change: (state: GymState, app: App) => GymState) {
  const { app } = phone;
  if (!app || app.life.dead) return;
  const before = facts(localGym(phone));
  const current = app.model.loadGymState();
  const next = change(current, app);
  if (next !== current) app.model.saveGymState(next);
  const after = facts(localGym(phone));
  for (const fact of before) if (!after.has(fact)) { required.delete(fact); phone.removed.add(fact); }
  for (const fact of after) if (!before.has(fact)) required.add(fact);
}
const editOpen = (change: (workout: ActiveGymWorkout) => void) => (state: GymState): GymState => {
  if (!state.activeWorkout) return state;
  const activeWorkout = structuredClone(state.activeWorkout);
  change(activeWorkout);
  return { ...state, activeWorkout };
};
const start = (state: GymState): GymState => state.activeWorkout ? state : {
  ...state, activeWorkout: { id: `w${++serial}`, name: "Push", startedAt: "2026-12-20T09:00:00.000Z", notes: "", restSeconds: 90,
    exercises: ["a", "b"].map((name) => ({ id: `e${serial}${name}`, exerciseId: "bench-press", name, notes: "",
      sets: [0, 1, 2].map((index) => ({ id: `s${serial}${name}${index}`, weight: 100, reps: 8, rpe: null, completed: false, type: "working" as const })) })) },
};
const log = editOpen((workout) => {
  const exercise = pick(workout.exercises);
  const set = exercise.sets.find((item) => !item.completed);
  if (set) Object.assign(set, { completed: true, reps: ++serial });
  else exercise.sets.push({ id: `x${++serial}`, weight: 100, reps: serial, rpe: null, completed: true, type: "working" });
});
const finish = (state: GymState, app: App): GymState => {
  if (!state.activeWorkout) return state;
  const log = app.model.withoutLoggedSets(app.helpers.finishLog(state.activeWorkout), state.history);
  return app.model.completedSetCount(log) ? app.helpers.recordFinishedWorkout(state, { ...log, endedAt: new Date(Date.UTC(2026, 11, 20, 10, 0, ++serial)).toISOString() }) : state;
};
const change = editOpen((workout) => {
  const exercise = pick(workout.exercises);
  const set = pick(exercise.sets);
  const kind = random();
  if (kind < .4) set.reps = ++serial;
  else if (kind < .6) set.completed = false;
  else if (exercise.sets.length > 1) exercise.sets = exercise.sets.filter((item) => item !== set);
});
const settled = (phone: Phone) => phone.app!.client.gymPendingSync();
/** Merge, as its button does: queue what is on screen, then resolve. */
async function merge(phone: Phone) {
  const { app } = phone;
  if (!app || !await app.client.gymPendingSync()) return;
  await app.client.queuePersonalStateSync("gym", app.model.loadGymState());
  await app.client.resolveGymSyncConflict().catch(() => undefined);
}

/** Storage was lost. What nothing else holds is gone for good, and only that. */
function forgetUnreachable(phones: Phone[]) {
  const held = new Set([server.payload, ...phones.flatMap((phone) => [localGym(phone), recorded(phone)])].flatMap((state) => [...facts(state)]));
  for (const fact of required) if (!held.has(fact)) required.delete(fact);
}
function damage(phone: Phone, phones: Phone[]) {
  kill(phone);
  const kind = random();
  if (kind < .3) phone.local.delete(GYM);
  else if (kind < .45) phone.local.set(GYM, "{\"version\":1,\"unit\"");
  else if (kind < .6) phone.local.clear();
  else if (kind < .85) { const past = phone.past.shift(); if (past) { phone.local.clear(); for (const [key, value] of past) phone.local.set(key, value); } }
  else phone.idb.clear();
  phone.past.length = 0;
  trace.push(`  ${phone.id} kept local ${phone.local.get(GYM)?.length ?? "nothing"} mark ${[...phone.local].find(([key]) => key.includes("save-mark"))?.[1]} and record ${JSON.stringify({ ...(phone.idb.get("workspaceStates")?.get(RECORD) as object), payload: 0, fingerprint: 0 })}`);
  forgetUnreachable(phones);
}

async function run(seed: number, edits: boolean, alone = false) {
  let value = seed * 7919 + 1;
  random = () => (value = (value * 48271) % 2147483647) / 2147483647;
  
  Object.assign(server, { payload: null, revision: 0, faults: true });
  // Requests of the last run's killed apps must not disturb this one.
  vi.clearAllTimers();
  serial = 0;
  required.clear();
  problems.length = 0;
  lives.clear();
  const phones: Phone[] = (alone ? ["one"] : ["one", "two"]).map((id) => ({ id, online: true, local: new Map(), past: [], idb: new Map(), app: null, removed: new Set() }));
  trace.length = 0;
  const step = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  for (let turn = 0; turn < 45; turn++) {
    const phone = pick(phones);
    if (!phone.app || phone.app.life.dead) { kill(phone); await launch(phone); trace.push(`${phone.id} opens`); if (chance(.5)) continue; }
    const kind = random();
    const does = (name: string, work: () => void) => { trace.push(`${phone.id} ${name}`); work(); };
    if (kind < .38) does("logs", () => { tap(phone, start); tap(phone, log); });
    else if (kind < .44) does("finishes", () => tap(phone, finish));
    else if (kind < .5 && edits) does("changes", () => tap(phone, change));
    else if (kind < .52 && edits) does("discards", () => tap(phone, (state) => state.activeWorkout ? { ...state, activeWorkout: null } : state));
    else if (kind < .54 && edits) does("deletes", () => tap(phone, (state) => state.history.length ? { ...state, history: state.history.slice(1) } : state));
    else if (kind < .57) does("resumes", () => tap(phone, (state, app) => app.model.resumeGymDraft(state, state.recoveredActiveWorkouts?.[0]?.id ?? "")));
    else if (kind < .59) does("switches units", () => tap(phone, (state, app) => app.model.gymStateInUnit(state, state.unit === "lb" ? "kg" : "lb")));
    else if (kind < .67) does("merges", () => { void merge(phone); });
    else if (kind < .75) does("changes signal", () => { phone.online = !phone.online; });
    else if (kind < .83) does("is killed", () => kill(phone));
    else if (kind < .87 && !alone) does("loses storage", () => damage(phone, phones));
    else does("comes back", () => { window.dispatchEvent(new Event("focus")); });
    if (alone && phone.app && !phone.app.life.dead) void settled(phone).then((pending) => { if (pending) problems.push(`asked to merge at turn ${turn}`); });
    await step(chance(.5) ? Math.floor(random() * 50) : Math.floor(random() * 9_000));
  }
  // Everything works again: open both, and merge until nobody is asked anymore.

  server.faults = false;
  for (const phone of phones) { phone.online = true; if (!phone.app || phone.app.life.dead) { kill(phone); await launch(phone); } phone.app!.life.writesLeft = 0; }
  await step(40_000);
  for (let round = 0; round < 12; round++) {
    for (const phone of phones) {
      let asked = false;
      void settled(phone).then((pending) => { asked = pending; });
      await step(100);
      // A phone on its own is never asked to merge its own uploads.
      if (asked && alone) problems.push("asked to merge");
      if (asked) { void merge(phone); await step(8_000); }
    }
    await step(61_000);
  }
  const report = () => `seed ${seed}${edits ? " with edits" : ""}\n${trace.join("\n")}\n${problems.join("\n")}`;
  expect(problems, report()).toEqual([]);
  expect(missing(server.payload), report()).toEqual([]);
  // Without another phone or lost storage, what was removed stays removed.
  if (alone) expect([...facts(server.payload)].sort(), report()).toEqual([...required].sort());
  for (const phone of phones) {
    const state = localGym(phone);
    expect(missing(state), report()).toEqual([]);
    expect([...facts(state)].sort(), report()).toEqual([...facts(server.payload)].sort());
    for (const workout of [state?.activeWorkout, ...(state?.history ?? [])]) {
      const ids = workout?.exercises.flatMap((exercise) => exercise.sets.map((set) => set.id)) ?? [];
      expect(new Set(ids).size, report()).toBe(ids.length);
    }
  }

  for (const phone of phones) kill(phone);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.stubGlobal("fetch", respond);
  // The real one answers on another thread, which fake time can't wait for.
  vi.spyOn(crypto.subtle, "digest").mockImplementation(async (_name, data) => new Uint8Array(createHash("sha256").update(data as Uint8Array).digest()).buffer);
});
afterEach(() => {
  for (const path of ["idb", "@/lib/storage/workspace", "@/lib/storage/profile-storage"]) vi.doUnmock(path);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const seeds = Number(process.env.GYM_SEEDS ?? 25);
const first = Number(process.env.GYM_SEED ?? 1);
it.each([["logging on two phones", false], ["also editing and deleting", true]])("keeps every set and workout: %s", async (_name, edits) => {
  for (let seed = first; seed < first + seeds; seed++) await run(seed, edits);
}, 1_800_000);
it("knows its own uploads: one phone never has to merge, and what it removes stays removed", async () => {
  for (let seed = first; seed < first + seeds; seed++) await run(seed, true, true);
}, 1_800_000);
