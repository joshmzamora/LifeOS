import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readWorkspacePersonalStateSyncSource(): string {
  return [
    "./workspace-personal-state-sync.tsx",
    "../lib/storage/use-workspace-personal-state-sync.ts",
  ].map(read).join("\n");
}

describe("workspace personal-state sync", () => {
  it("does not fingerprint unapplied remote state as local state", () => {
    const source = readWorkspacePersonalStateSyncSource();

    expect(source).toContain("function applyRemote(namespace: PersonalStateNamespace, payload: unknown): boolean");
    expect(source).toContain("return false;");
    expect(source).toContain("return true;");
    expect(source).toContain(
      "fingerprints.current.set(namespace, applied && hydrated.payload !== local ? JSON.stringify(hydrated.payload) : localFingerprint);",
    );
    expect(source).toContain(
      "fingerprints.current.set(namespace, applied ? JSON.stringify(hydrated.payload) : nextFingerprint);",
    );
  });

  it("validates Gym snapshots before treating them as authoritative", () => {
    const source = readWorkspacePersonalStateSyncSource();
    expect(source).toContain('namespace === "gym"');
    expect(source).toContain("isGymState(JSON.parse(raw))");
    expect(source).toContain("saveGymState(normalized as GymState)");
  });

  it("includes the simple To Do document in workspace sync", () => {
    const source = readWorkspacePersonalStateSyncSource();

    expect(source).toContain('todos: "lifeos.simple-todo.v1"');
    expect(source).toContain('detail: { namespace, payload: normalized }');
  });
});
