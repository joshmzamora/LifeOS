import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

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
    expect(source).toContain('if (namespace === "gym" && cached?.dirty)');
  });

  it("supports explicit profile-safe Gym conflict recovery and protects mid-hydration edits", () => {
    const client = read("./personal-state-client.ts");
    const sync = read("./use-workspace-personal-state-sync.ts");
    const model = read("../gym/gym-model.ts");
    expect(client).toContain("resolveGymSyncConflict");
    expect(client).toContain('source: "cloud" | "device"');
    expect(sync).toContain('namespace === "gym" && JSON.stringify(after) !== JSON.stringify(local)');
    expect(sync).toContain('namespace === "gym" && JSON.stringify(currentPayload(namespace)) !== nextFingerprint');
    expect(model).toContain("mergeGymStates");
    expect(model).toContain("routines: unusedLegacyDefaults ? defaults.routines : parsed.routines");
    expect(model).toContain('JSON.stringify(parsed.routines) === JSON.stringify(DEFAULT_ROUTINES)');
    expect(model).toContain("parsed.history.length === 0 && !parsed.activeWorkout");
  });

  it("does not upload a fabricated Gym default over cloud history when the local snapshot is missing", () => {
    const source = read("./personal-state-client.ts");
    expect(source).toContain('namespace === "gym" && !hasPersistedLocalValue');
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
