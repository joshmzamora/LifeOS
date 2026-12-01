import { readSource } from "@/test/read-source";
import { afterEach, describe, expect, it, vi } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("personal state workspace cache", () => {
  it("keeps cached state, conflicts, and delayed flushes bound to one workspace", () => {
    const source = read("./personal-state-client.ts");

    expect(source).toContain('openDB<PersonalStateDB>("lifeos-personal-state", 2');
    expect(source).toContain('workspaceStates: {');
    expect(source).toContain('workspaceConflicts: {');
    expect(source).toContain('function stateId(workspaceId: string, namespace: PersonalStateNamespace)');
    expect(source).toContain('flushPersonalStateForWorkspace(workspaceId, namespace)');
    expect(source).toContain('scheduleFlush(workspaceId, namespace)');
    expect(source).toContain('getAllFromIndex("workspaceConflicts", "by-workspace", workspaceId)');
  });

  it("never retries a conflicting Gym snapshot over another device and guards late save acknowledgments", () => {
    const source = read("./personal-state-client.ts");
    expect(source).toContain('if (namespace === "gym") {');
    expect(source).toContain('window.dispatchEvent(new Event("lifeos:gym-sync-conflict"))');
    expect(source).toContain('const changedDuringUpload = Boolean(latest?.dirty');
    expect(source).toContain("saveAcknowledged(workspaceId, record, saved)");
    expect(source).toContain('if (cached?.dirty) {');
  });

  it("supports explicit profile-safe Gym conflict recovery and protects edits in every namespace during hydration", () => {
    const client = read("./personal-state-client.ts");
    const sync = read("./use-workspace-personal-state-sync.ts");
    const model = read("../gym/gym-model.ts");
    expect(client).toContain("resolveGymSyncConflict");
    expect(client).toContain('source: "cloud" | "device"');
    expect(sync).toContain('const afterFingerprint = after === local ? localFingerprint : JSON.stringify(after);');
    expect(sync).toContain('if (afterFingerprint !== localFingerprint) {');
    expect(sync).toContain('if (JSON.stringify(currentPayload(namespace)) !== nextFingerprint) {');
    expect(sync).not.toContain('namespace === "gym" && afterFingerprint');
    expect(sync).not.toContain('namespace === "gym" && JSON.stringify(currentPayload(namespace))');
    expect(model).toContain("mergeGymStates");
    expect(model).toContain("routines: unusedLegacyDefaults ? defaults.routines : parsed.routines");
    expect(model).toContain('JSON.stringify(parsed.routines) === JSON.stringify(DEFAULT_ROUTINES)');
    expect(model).toContain("parsed.history.length === 0 && !parsed.activeWorkout");
  });

  it("does not upload a fabricated Gym default over cloud history when the local snapshot is missing", () => {
    const source = read("./personal-state-client.ts");
    expect(source).toContain('(namespace === "gym" || linked) && !hasPersistedLocalValue');
    expect(source).toContain('payload: remote.payload as T');
    expect(source).toContain('if (cached) return { payload: cached.payload as T');
  });

  it("does not migrate an ambiguously owned legacy state into a new workspace", () => {
    const source = read("./personal-state-client.ts");

    expect(source).toContain('if (legacy && legacy.fingerprint === localFingerprint)');
    expect(source).toContain('const workspaceId = getWorkspaceId();');
    expect(source).toContain('getRemote(workspaceId, namespace)');
    expect(source).toContain('putRemote(workspaceId, namespace, record.payload, record.revision)');
  });
});


const personalStateRecords = vi.hoisted(() => new Map<string, Record<string, unknown>>());

vi.mock("idb", () => ({
  openDB: async () => ({
    get: async (store: string, key: string) =>
      store === "workspaceStates" ? personalStateRecords.get(key) : undefined,
    put: async (store: string, value: Record<string, unknown>) => {
      if (store === "workspaceStates") personalStateRecords.set(value.id as string, value);
    },
    transaction: () => ({
      store: {
        get: async (key: string) => personalStateRecords.get(key),
        put: async (value: Record<string, unknown>) => {
          personalStateRecords.set(value.id as string, value);
        },
      },
      done: Promise.resolve(),
    }),
  }),
}));

vi.mock("@/lib/storage/workspace", () => ({
  getWorkspaceId: () => "audit-workspace",
  WORKSPACE_HEADER: "x-lifeos-workspace",
}));

function cachePersonalState(payload: unknown, dirty: boolean) {
  personalStateRecords.set("audit-workspace:preferences", {
    id: "audit-workspace:preferences",
    workspaceId: "audit-workspace",
    namespace: "preferences",
    payload,
    fingerprint: JSON.stringify(payload),
    revision: 1,
    dirty,
  });
}

afterEach(() => {
  personalStateRecords.clear();
  vi.unstubAllGlobals();
});

describe("pending personal-state hydration", () => {
  it("does not replace unsent preferences with a newer cloud read while offline", async () => {
    const pending = { theme: "dark" };
    cachePersonalState(pending, true);
    vi.stubGlobal("navigator", { onLine: false });
    const fetchMock = vi.fn(async () => Response.json({
      namespace: "preferences", payload: { theme: "light" }, revision: 2, updatedAt: "2026-10-24T00:00:00Z",
    }));
    vi.stubGlobal("fetch", fetchMock);

    const { hydratePersonalState } = await import("./personal-state-client");
    expect(await hydratePersonalState("preferences", pending, true)).toEqual({
      payload: pending, source: "local", changed: false,
    });
    expect(await hydratePersonalState("preferences", { theme: "default" }, false)).toEqual({
      payload: pending, source: "local", changed: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(personalStateRecords.get("audit-workspace:preferences")).toMatchObject({ dirty: true, payload: pending });
  });

  it("keeps pending edits when an upload fails even if cloud reads would succeed", async () => {
    const pending = { theme: "dark" };
    cachePersonalState(pending, true);
    vi.stubGlobal("navigator", { onLine: true });
    const fetchMock = vi.fn(async (_url: string, options?: RequestInit) =>
      options?.method === "PUT"
        ? new Response(null, { status: 503 })
        : Response.json({
            namespace: "preferences", payload: { theme: "light" }, revision: 2, updatedAt: "2026-10-24T00:00:00Z",
          }));
    vi.stubGlobal("fetch", fetchMock);

    const { hydratePersonalState } = await import("./personal-state-client");
    expect(await hydratePersonalState("preferences", pending, true)).toEqual({
      payload: pending, source: "local", changed: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.method).toBe("PUT");
    expect(personalStateRecords.get("audit-workspace:preferences")).toMatchObject({ dirty: true, payload: pending });
  });

  it("still applies newer cloud state after the local cache is clean", async () => {
    const local = { theme: "dark" };
    const cloud = { theme: "light" };
    cachePersonalState(local, false);
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      namespace: "preferences", payload: cloud, revision: 2, updatedAt: "2026-10-24T00:00:00Z",
    })));

    const { hydratePersonalState } = await import("./personal-state-client");
    expect(await hydratePersonalState("preferences", local, true)).toEqual({
      payload: cloud, source: "cloud", changed: true,
    });
    expect(personalStateRecords.get("audit-workspace:preferences")).toMatchObject({ dirty: false, payload: cloud });
  });
});

describe("personal-state upload concurrency", () => {
  it("shares one in-flight upload across simultaneous flush callers", async () => {
    const pending = { theme: "dark" };
    cachePersonalState(pending, true);
    vi.stubGlobal("navigator", { onLine: true });

    let finishUpload!: (response: Response) => void;
    const upload = new Promise<Response>((resolve) => { finishUpload = resolve; });
    const fetchMock = vi.fn(() => upload);
    vi.stubGlobal("fetch", fetchMock);

    const { flushPersonalState } = await import("./personal-state-client");
    const first = flushPersonalState("preferences");
    const second = flushPersonalState("preferences");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    finishUpload(Response.json({
      namespace: "preferences", payload: pending, revision: 2, updatedAt: "2026-10-24T00:00:00Z",
    }));

    expect(await Promise.all([first, second])).toEqual(["cloud", "cloud"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(personalStateRecords.get("audit-workspace:preferences")).toMatchObject({
      dirty: false, payload: pending, revision: 2,
    });
  });

  it("releases the in-flight guard after a failed upload so a later retry succeeds", async () => {
    const pending = { theme: "dark" };
    cachePersonalState(pending, true);
    vi.stubGlobal("navigator", { onLine: true });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({
        namespace: "preferences", payload: pending, revision: 2, updatedAt: "2026-10-24T00:00:00Z",
      }));
    vi.stubGlobal("fetch", fetchMock);

    const { flushPersonalState } = await import("./personal-state-client");
    expect(await flushPersonalState("preferences")).toBe("offline");
    expect(personalStateRecords.get("audit-workspace:preferences")).toMatchObject({ dirty: true });
    expect(await flushPersonalState("preferences")).toBe("cloud");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(personalStateRecords.get("audit-workspace:preferences")).toMatchObject({
      dirty: false, payload: pending, revision: 2,
    });
  });
});
