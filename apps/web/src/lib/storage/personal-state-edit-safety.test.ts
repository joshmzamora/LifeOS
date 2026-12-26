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

let { flushPersonalState, gymPendingSync, hydratePersonalState, queuePersonalStateSync, resolveGymSyncConflict } =
  await import("./personal-state-client");
/** Close and reopen the app: only what was saved survives. */
async function restartApp() {
  vi.resetModules();
  ({ flushPersonalState, gymPendingSync, hydratePersonalState, queuePersonalStateSync, resolveGymSyncConflict } = await import("./personal-state-client"));
}

/** One workspace namespace on the server, with the Durable Object's revision check. */
function cloud(payload: unknown, revision: number, namespace = "gym") {
  const state = { payload, revision, puts: [] as unknown[] };
  const envelope = () => ({ namespace, payload: state.payload, revision: state.revision, updatedAt: "2026-12-01T00:00:00Z" });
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
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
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

describe("a browser that lost its Gym history", () => {
  it("restores it from the server instead of uploading an empty one", async () => {
    for (const cached of [true, false]) {
      stores.clear();
      if (cached) cache("gym", gym("monday"), 1);
      const server = cloud(gym("monday"), 1);
      const result = await hydratePersonalState("gym", gym(), false);
      expect(result.changed).toBe(true);
      expect(ids(result.payload)).toEqual(["monday"]);
      expect(server.state.puts).toEqual([]);
    }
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

describe("Gym conflicts", () => {
  it("does not report this device's own upload as another device's when the reply was lost", async () => {
    cache("gym", gym("monday"), 1);
    const server = cloud(gym("monday"), 1);
    await queuePersonalStateSync("gym", gym("monday", "tonight"));
    server.respond.mockImplementationOnce(async (_url, options) => {
      server.commit(options?.body as string);
      throw new TypeError("Connection lost");
    });
    expect(await flushPersonalState("gym")).toBe("offline");

    const conflict = vi.fn();
    window.addEventListener("lifeos:gym-sync-conflict", conflict);
    try {
      expect(await flushPersonalState("gym")).toBe("cloud");
      expect(record()).toMatchObject({ dirty: false, revision: 2 });

      // The same loss, followed by another set before the retry.
      await queuePersonalStateSync("gym", gym("monday", "tonight", "second"));
      server.respond.mockImplementationOnce(async (_url, options) => {
        server.commit(options?.body as string);
        throw new TypeError("Connection lost");
      });
      expect(await flushPersonalState("gym")).toBe("offline");
      await queuePersonalStateSync("gym", gym("monday", "tonight", "second", "third"));
      expect(await flushPersonalState("gym")).toBe("cloud");
      expect(ids(server.state.payload)).toEqual(["monday", "second", "third", "tonight"]);
      expect(conflict).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("lifeos:gym-sync-conflict", conflict);
    }
  });

  it("stops reporting a conflict that was already merged", async () => {
    cache("gym", gym("monday"), 1);
    const server = cloud(gym("monday", "other-device"), 2);
    await queuePersonalStateSync("gym", gym("monday", "tonight"));
    expect(await flushPersonalState("gym")).toBe("offline");
    expect(await gymPendingSync()).toBe(true);

    const merged = await resolveGymSyncConflict();
    expect(merged.applied).toBe(true);
    expect(ids(server.state.payload)).toEqual(["monday", "other-device", "tonight"]);
    // A later set logged without a connection is only waiting to upload.
    await queuePersonalStateSync("gym", gym("monday", "other-device", "tonight", "later"));
    expect(await gymPendingSync()).toBe(false);
  });

  it("keeps the merge and the newest set when one is logged while merging", async () => {
    cache("gym", gym("monday"), 1);
    const server = cloud(gym("monday", "other-device"), 2);
    await queuePersonalStateSync("gym", gym("monday", "tonight"));
    expect(await flushPersonalState("gym")).toBe("offline");

    server.respond.mockImplementationOnce(async () => {
      await queuePersonalStateSync("gym", gym("monday", "tonight", "latest"));
      return Response.json({ namespace: "gym", payload: server.state.payload, revision: 2, updatedAt: "2026-12-01T00:00:00Z" });
    });
    expect((await resolveGymSyncConflict()).applied).toBe(false);
    await flushPersonalState("gym");
    expect(ids(server.state.payload)).toContain("other-device");

    expect((await resolveGymSyncConflict()).applied).toBe(true);
    expect(ids(server.state.payload)).toEqual(["latest", "monday", "other-device", "tonight"]);
  });

  it("merges a set that was saved after the last queued copy", async () => {
    cache("gym", gym("monday"), 1);
    const server = cloud(gym("monday", "other-device"), 2);
    await queuePersonalStateSync("gym", gym("monday", "tonight"));
    await flushPersonalState("gym");
    localStorage.setItem("lifeos.profile-state.josh.v1:lifeos.gym.v1", JSON.stringify(gym("monday", "tonight", "just-now")));

    expect((await resolveGymSyncConflict()).applied).toBe(true);
    expect(ids(server.state.payload)).toEqual(["just-now", "monday", "other-device", "tonight"]);
  });
});

describe("trackers changed on two devices", () => {
  const trackers = (...items: Array<{ id: string; logs: Record<string, number> }>) => ({ trackers: items, setupComplete: true, version: 2 });
  const shared = trackers({ id: "water", logs: { "2026-12-01": 1 } });
  const phone = trackers({ id: "water", logs: { "2026-12-01": 1, "2026-12-02": 1 } });
  const laptop = trackers({ id: "water", logs: { "2026-12-01": 1, "2026-12-03": 1 } }, { id: "read", logs: {} });
  const both = trackers({ id: "water", logs: { "2026-12-01": 1, "2026-12-02": 1, "2026-12-03": 1 } }, { id: "read", logs: {} });

  it("keeps both devices' logs, on the server and then on this device", async () => {
    cache("trackers", shared, 1);
    const server = cloud(laptop, 2, "trackers");
    await queuePersonalStateSync("trackers", phone);
    expect(await flushPersonalState("trackers")).toBe("cloud");
    expect(server.state.payload).toEqual(both);

    const result = await hydratePersonalState("trackers", phone, true);
    expect(result).toMatchObject({ changed: true, payload: both });
    await result.accept?.();
    expect(record("trackers")).toMatchObject({ dirty: false, revision: 3, payload: both });
    expect(await hydratePersonalState("trackers", both, true)).toMatchObject({ changed: false });
    expect(server.state.puts).toHaveLength(1);
  });

  it("merges an edit made before the first merge reached this device", async () => {
    cache("trackers", shared, 1);
    const server = cloud(laptop, 2, "trackers");
    await queuePersonalStateSync("trackers", phone);
    await flushPersonalState("trackers");
    await queuePersonalStateSync("trackers", trackers({ id: "water", logs: { "2026-12-01": 1, "2026-12-02": 1, "2026-12-04": 1 } }));
    await flushPersonalState("trackers");
    expect((server.state.payload as typeof shared).trackers[0].logs).toEqual({ "2026-12-01": 1, "2026-12-02": 1, "2026-12-03": 1, "2026-12-04": 1 });
    expect((server.state.payload as typeof shared).trackers.map((item) => item.id)).toEqual(["water", "read"]);
  });

  it("does not upload again when the reply to a merge was lost", async () => {
    cache("trackers", shared, 1);
    const server = cloud(laptop, 2, "trackers");
    await queuePersonalStateSync("trackers", phone);
    server.respond.mockImplementationOnce(async (_url, options) => server.commit(options?.body as string))
      .mockImplementationOnce(async (_url, options) => { server.commit(options?.body as string); throw new TypeError("Failed to fetch"); });
    expect(await flushPersonalState("trackers")).toBe("offline");
    expect(await flushPersonalState("trackers")).toBe("cloud");
    expect(server.state.payload).toEqual(both);
    expect(server.state.puts).toHaveLength(1);
  });

  it("gives up on a request that never settles, so later syncs still run", async () => {
    cache("trackers", shared, 1);
    const server = cloud(shared, 1, "trackers");
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new DOMException("Timed out", "TimeoutError")));
    server.respond.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
      if (options?.signal?.aborted) reject(options.signal.reason);
    }));
    await queuePersonalStateSync("trackers", phone);
    expect(await flushPersonalState("trackers")).toBe("offline");
    timeout.mockRestore();
    expect(await flushPersonalState("trackers")).toBe("cloud");
    expect(server.state.payload).toEqual(phone);
  });

  it("does not undo an undo when the reply to the merge was lost", async () => {
    cache("trackers", shared, 1);
    const server = cloud(laptop, 2, "trackers");
    await queuePersonalStateSync("trackers", phone);
    server.respond.mockImplementationOnce(async (_url, options) => server.commit(options?.body as string))
      .mockImplementationOnce(async (_url, options) => { server.commit(options?.body as string); throw new TypeError("Failed to fetch"); });
    await flushPersonalState("trackers");
    await queuePersonalStateSync("trackers", shared);
    expect(await flushPersonalState("trackers")).toBe("cloud");
    expect(server.state.payload).toEqual(laptop);
  });

  it.each([false, true])("keeps a tracker removed after a lost reply and a restart (merged: %s)", async (merged) => {
    const oops = { id: "oops", logs: {} };
    cache("trackers", shared, 1);
    const server = cloud(merged ? laptop : shared, merged ? 2 : 1, "trackers");
    await queuePersonalStateSync("trackers", trackers(...phone.trackers, oops));
    if (merged) server.respond.mockImplementationOnce(async (_url, options) => server.commit(options?.body as string));
    server.respond.mockImplementationOnce(async (_url, options) => { server.commit(options?.body as string); throw new TypeError("Failed to fetch"); });
    expect(await flushPersonalState("trackers")).toBe("offline");
    expect(JSON.stringify(server.state.payload)).toContain("oops");

    await queuePersonalStateSync("trackers", phone);
    await restartApp();
    expect(await flushPersonalState("trackers")).toBe("cloud");
    expect(server.state.payload).toEqual(merged ? both : phone);
  });

  it("shows the latest completion when each device finished a repeating chore", async () => {
    const laundry = (lastDone: string, ...days: string[]) => ({
      trackers: [{ id: "laundry", type: "lastDone", lastDone, logs: Object.fromEntries(days.map((day) => [day, 1])) }], setupComplete: true, version: 2,
    });
    cache("trackers", laundry("2026-12-01", "2026-12-01"), 1);
    const server = cloud(laundry("2026-12-15", "2026-12-01", "2026-12-15"), 2, "trackers");
    await queuePersonalStateSync("trackers", laundry("2026-12-08", "2026-12-01", "2026-12-08"));
    await flushPersonalState("trackers");
    expect(server.state.payload).toMatchObject({ trackers: [{ lastDone: "2026-12-15", logs: { "2026-12-08": 1, "2026-12-15": 1 } }] });
  });

  it("does not replace the real trackers with an edit from a device that never synced", async () => {
    const server = cloud(laptop, 2, "trackers");
    const empty = trackers();
    server.respond.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await hydratePersonalState("trackers", empty, false);
    await queuePersonalStateSync("trackers", trackers({ id: "gym", logs: {} }), empty);
    expect(await flushPersonalState("trackers")).toBe("cloud");
    expect((server.state.payload as typeof shared).trackers.map((item) => item.id).sort()).toEqual(["gym", "read", "water"]);
  });

  it("does not count a new device's default settings as choices", async () => {
    const server = cloud({ accent: "pink", textSize: "large" }, 2, "preferences");
    await queuePersonalStateSync("preferences", { accent: "tab", textSize: "small" }, { accent: "tab", textSize: "standard" });
    await flushPersonalState("preferences");
    expect(server.state.payload).toMatchObject({ accent: "pink", textSize: "small" });
  });

  it("neither lets an older version drop a look, nor an updated device undo By tab", async () => {
    const quiet = { accent: "ink", lettering: "clean", corners: "soft", motion: "calm" };
    // The older version didn't know Ink and saved what was left of it.
    const server = cloud({ accent: "tab", tideBar: false }, 3, "preferences");
    await queuePersonalStateSync("preferences", { ...quiet, tideBar: true, textSize: "large" }, { ...quiet, tideBar: true, textSize: "small" });
    await flushPersonalState("preferences");
    expect(server.state.payload).toMatchObject({ ...quiet, textSize: "large", tideBar: false });
  });

  it("keeps By tab when another device chose it and this one only just updated", async () => {
    const pod = { accent: "pod", lettering: "round", corners: "soft", motion: "bouncy" };
    const server = cloud({ ...pod, accent: "tab" }, 3, "preferences");
    await queuePersonalStateSync("preferences", { ...pod, textSize: "large" }, { accent: "tab", textSize: "small" });
    await flushPersonalState("preferences");
    expect(server.state.payload).toMatchObject({ accent: "tab", textSize: "large" });
  });

  it("restores from the server when the browser lost its own copy", async () => {
    cache("trackers", shared, 1);
    const server = cloud(shared, 1, "trackers");
    expect(await hydratePersonalState("trackers", trackers(), false)).toMatchObject({ changed: true, payload: shared });
    expect(server.state.puts).toEqual([]);
  });
});

it("recovers cached trackers without putting defaults when both copies are missing", async () => {
  const saved = { trackers: [{ id: "water" }], setupComplete: true, version: 2 };
  cache("trackers", saved, 4);
  const request = vi.fn(async () => new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", request);
  const result = await hydratePersonalState("trackers", { ...saved, trackers: [] }, false);
  expect(result).toMatchObject({ source: "cache", payload: saved, changed: true });
  expect(request).toHaveBeenCalledTimes(1);
  expect(record("trackers")).toMatchObject({ payload: saved, dirty: false });
});
