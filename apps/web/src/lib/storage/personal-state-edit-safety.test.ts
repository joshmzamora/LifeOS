// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const stores = vi.hoisted(() => new Map<string, Map<string, Record<string, unknown>>>());

vi.mock("idb", () => {
  const store = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name)!;
  };
  const api = (name: string, key: string) => ({
    get: async (id: string) => structuredClone(store(name).get(id)),
    put: async (value: Record<string, unknown>) => { store(name).set(value[key] as string, structuredClone(value)); },
  });
  return {
    openDB: async () => ({
      get: async (name: string, id: string) => structuredClone(store(name).get(id)),
      put: async (name: string, value: Record<string, unknown>) => { store(name).set(value.id as string, structuredClone(value)); },
      getAllFromIndex: async (name: string) => [...store(name).values()].map((value) => structuredClone(value)),
      transaction: (name: string) => ({ store: api(name, "id"), done: Promise.resolve() }),
    }),
  };
});
vi.mock("@/lib/storage/workspace", () => ({
  getWorkspaceId: () => "edit-safety",
  WORKSPACE_HEADER: "x-lifeos-workspace",
}));

const { flushPersonalState, gymPendingSync, hydratePersonalState, queuePersonalStateSync, resolveGymSyncConflict } =
  await import("./personal-state-client");

/** One workspace namespace on the server, with the Durable Object's revision check. */
function cloud(payload: unknown, revision: number) {
  const state = { payload, revision, puts: [] as unknown[] };
  const envelope = () => ({ namespace: "gym", payload: state.payload, revision: state.revision, updatedAt: "2026-12-01T00:00:00Z" });
  const commit = (body: string) => {
    const write = JSON.parse(body) as { baseRevision: number; payload: unknown };
    if (write.baseRevision !== state.revision) return Response.json({ current: envelope() }, { status: 409 });
    state.payload = write.payload;
    state.revision += 1;
    state.puts.push(write.payload);
    return Response.json(envelope());
  };
  const respond = vi.fn(async (_url: string, options?: RequestInit) =>
    options?.method === "PUT" ? commit(options.body as string) : Response.json(envelope()));
  vi.stubGlobal("fetch", respond);
  return { state, commit, respond };
}

const gym = (...ids: string[]) => ({
  version: 1, unit: "lb", routines: [], customExercises: [], activeWorkout: null,
  history: ids.map((id) => ({
    id, name: id, startedAt: "2026-12-01T10:00:00Z", endedAt: "2026-12-01T11:00:00Z", exercises: [],
  })),
  bodyweight: [], location: null,
});
const ids = (state: unknown) => (state as ReturnType<typeof gym>).history.map((log) => log.id).sort();
const record = (namespace = "gym") => stores.get("workspaceStates")?.get(`edit-safety:${namespace}`);

function cache(namespace: string, payload: unknown, revision: number, dirty = false) {
  if (!stores.has("workspaceStates")) stores.set("workspaceStates", new Map());
  stores.get("workspaceStates")!.set(`edit-safety:${namespace}`, {
    id: `edit-safety:${namespace}`, workspaceId: "edit-safety", namespace, payload,
    fingerprint: JSON.stringify(payload), revision, dirty,
  });
}

beforeEach(() => {
  stores.clear();
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a saved edit that had not reached the sync queue when the app closed", () => {
  it("survives reopening without a connection, then syncs", async () => {
    cache("gym", gym("monday"), 1);
    const server = cloud(gym("monday"), 1);
    server.respond.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const local = gym("monday", "tonight");

    const offline = await hydratePersonalState("gym", local, true);
    expect(offline).toMatchObject({ payload: local, changed: false });

    expect(await flushPersonalState("gym")).toBe("cloud");
    expect(ids(server.state.payload)).toEqual(["monday", "tonight"]);
  });

  it("still restores the cached copy when the browser lost its own", async () => {
    cache("gym", gym("monday"), 1);
    cloud(null, 1).respond.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const result = await hydratePersonalState("gym", gym(), false);
    expect(result).toMatchObject({ source: "cache", changed: true });
    expect(ids(result.payload)).toEqual(["monday"]);
  });
});

describe("a newer cloud copy that this device has not applied", () => {
  it("does not let an edit made during the read overwrite the other device's workout", async () => {
    cache("gym", gym("monday"), 1);
    const server = cloud(gym("monday", "other-device"), 2);

    // The read returns the newer copy, but the user has already changed the old one.
    await hydratePersonalState("gym", gym("monday"), true);
    await queuePersonalStateSync("gym", gym("monday", "tonight"));
    expect(await flushPersonalState("gym")).toBe("offline");

    expect(ids(server.state.payload)).toEqual(["monday", "other-device"]);
    expect(ids(record()?.payload)).toEqual(["monday", "tonight"]);
    expect(record()).toMatchObject({ dirty: true });
    await expect(gymPendingSync()).resolves.toBe(true);
  });

  it("does not upload the old copy when the newer one could not be saved on this device", async () => {
    cache("gym", gym("monday"), 1);
    const server = cloud(gym("monday", "other-device"), 2);

    await hydratePersonalState("gym", gym("monday"), true); // Browser storage is full: nothing is applied.
    const retry = await hydratePersonalState("gym", gym("monday"), true);

    expect(retry.changed).toBe(true);
    expect(server.state.puts).toEqual([]);
  });

  it("is settled once applied, without a false conflict", async () => {
    cache("gym", gym("monday"), 1);
    const server = cloud(gym("monday", "other-device"), 2);
    const result = await hydratePersonalState("gym", gym("monday"), true);
    await result.accept?.();

    await queuePersonalStateSync("gym", gym("monday", "other-device", "tonight"));
    expect(await flushPersonalState("gym")).toBe("cloud");
    expect(ids(server.state.payload)).toEqual(["monday", "other-device", "tonight"]);
  });

  it("settles on the next read when the app closed between applying and accepting it", async () => {
    cache("gym", gym("monday"), 1);
    const remote = gym("monday", "other-device");
    const server = cloud(remote, 2);
    expect(await hydratePersonalState("gym", remote, true)).toMatchObject({ changed: false });
    expect(record()).toMatchObject({ dirty: false, revision: 2 });
    expect(server.state.puts).toEqual([]);
  });
});
