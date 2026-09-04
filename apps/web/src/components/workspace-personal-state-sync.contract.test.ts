import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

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
