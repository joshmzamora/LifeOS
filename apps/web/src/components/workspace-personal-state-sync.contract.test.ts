import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("workspace personal-state sync", () => {
  it("does not fingerprint unapplied remote state as local state", () => {
    const source = read("./workspace-personal-state-sync.tsx");

    expect(source).toContain("function applyRemote(namespace: PersonalStateNamespace, payload: unknown): boolean");
    expect(source).toContain("return false;");
    expect(source).toContain("return true;");
    expect(source).toContain(
      "fingerprints.current.set(namespace, JSON.stringify(applied ? hydrated.payload : local));",
    );
    expect(source).toContain(
      "fingerprints.current.set(namespace, JSON.stringify(applied ? hydrated.payload : payload));",
    );
  });

  it("includes the simple To Do document in workspace sync", () => {
    const source = read("./workspace-personal-state-sync.tsx");

    expect(source).toContain('todos: "lifeos.simple-todo.v1"');
    expect(source).toContain('detail: { namespace, payload: normalized }');
  });
});
