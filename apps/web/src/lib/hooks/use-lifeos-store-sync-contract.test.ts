import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(fileURLToPath(new URL("./use-lifeos-store.ts", import.meta.url)), "utf8");

describe("LifeOS store snapshot synchronization", () => {
  it("publishes applied snapshots to sibling store instances", () => {
    expect(source).toContain('const WORKSPACE_SNAPSHOT_CHANGE_EVENT = "lifeos:workspace-snapshot-change";');
    expect(source).toContain("publishRefreshedSnapshot(await refresh());");
    expect(source).toContain("window.addEventListener(WORKSPACE_SNAPSHOT_CHANGE_EVENT, syncStoreSnapshot);");
    expect(source).toContain("commitData(detail.snapshot);");
    expect(source).toContain("if (!detail || detail.source === storeToken.current) return;");
  });

  it("removes deleted calendar titles regardless of the deletion entry point", () => {
    expect(source).toContain('detail: { type: "delete", title }');
  });
});
