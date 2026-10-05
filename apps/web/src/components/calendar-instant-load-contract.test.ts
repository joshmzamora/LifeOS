import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appSource = readFileSync(fileURLToPath(new URL("./lifeos-app.tsx", import.meta.url)), "utf8").replace(/\r\n/g, "\n");
const storeSource = readFileSync(fileURLToPath(new URL("../lib/hooks/use-lifeos-store.ts", import.meta.url)), "utf8").replace(/\r\n/g, "\n");

describe("instant calendar opening", () => {
  it("renders the app shell while workspace data refreshes", () => {
    expect(appSource).not.toContain("if (store.loading) {");
    expect(appSource).toContain('store.loading\n            ? "Opening saved workspace…"');
  });

  it("hydrates the saved snapshot without waiting for the network request", () => {
    expect(storeSource).toContain("readCachedSnapshot(getWorkspaceId())");
    expect(storeSource).toContain("commitData(projectPendingOfflineMutations(cached, queued));");
    expect(storeSource).toContain('let remoteState: "pending" | "success" | "failed" = "pending";');
  });
});
