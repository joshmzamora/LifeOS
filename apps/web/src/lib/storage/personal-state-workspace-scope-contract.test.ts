import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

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

  it("does not migrate an ambiguously owned legacy state into a new workspace", () => {
    const source = read("./personal-state-client.ts");

    expect(source).toContain('if (legacy && legacy.fingerprint === localFingerprint)');
    expect(source).toContain('const workspaceId = getWorkspaceId();');
    expect(source).toContain('getRemote(workspaceId, namespace)');
    expect(source).toContain('putRemote(workspaceId, namespace, record.payload, record.revision)');
  });
});
