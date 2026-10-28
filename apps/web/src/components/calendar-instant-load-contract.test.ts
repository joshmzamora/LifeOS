import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const appSource = readSource(import.meta.url, "./lifeos-app.tsx");
const shellSource = readSource(import.meta.url, "./lifeos-navigation-shell.tsx");
const storeSource = readSource(import.meta.url, "../lib/hooks/use-lifeos-store.ts");

describe("instant calendar opening", () => {
  it("renders the app shell while workspace data refreshes", () => {
    expect(appSource).not.toContain("if (store.loading) {");
    expect(appSource).toContain("loading={store.loading}");
    expect(shellSource).toContain('loading\n            ? "Opening saved workspace…"');
  });

  it("coalesces launch refresh requests and only replays a pending offline queue", () => {
    expect(storeSource).toContain("if (refreshInFlight.current) return refreshInFlight.current;");
    expect(storeSource).toContain("if (refreshInFlight.current === pending) refreshInFlight.current = null;");
    expect(storeSource).toContain('let bootstrapping = true;');
    expect(storeSource).toContain('hasPendingOfflineChanges = queued.some((record) => record.status === "pending");');
    expect(storeSource).toContain('if (navigator.onLine && hasPendingOfflineChanges) void syncOfflineMutations();');
    expect(storeSource).toContain('if (bootstrapping || document.visibilityState !== "visible") return;');
  });

  it("hydrates the saved snapshot without waiting for the network request", () => {
    expect(storeSource).toContain("readCachedSnapshot(getWorkspaceId())");
    expect(storeSource).toContain("commitData(projectPendingOfflineMutations(cached, queued));");
    expect(storeSource).toContain('let remoteState: "pending" | "success" | "failed" = "pending";');
  });
});
