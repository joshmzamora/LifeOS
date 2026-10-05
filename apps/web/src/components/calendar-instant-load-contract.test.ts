import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const appSource = readSource(import.meta.url, "./lifeos-app.tsx");
const storeSource = readSource(import.meta.url, "../lib/hooks/use-lifeos-store.ts");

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
