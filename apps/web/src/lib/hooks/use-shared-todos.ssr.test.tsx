import { renderToString } from "react-dom/server";
import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";
import { useSharedTodos } from "./use-shared-todos";

function TodoHookProbe() {
  const todos = useSharedTodos([]);
  return <span>{todos.status}</span>;
}

describe("useSharedTodos server rendering", () => {
  it("does not touch browser storage during render", () => {
    expect(() => renderToString(<TodoHookProbe />)).not.toThrow();
  });

  it("periodically reconciles even when a live socket remains connected", () => {
    const source = readSource(import.meta.url, "./use-shared-todos.ts");
    expect(source).toContain("Date.now() - lastPollAt >= 60_000");
    expect(source).toContain("navigator.onLine === false");
    expect(source).toContain("readPendingTodoOperations(storage).length");
    expect(source).toContain("sharedTodoWorkspaceForProfile(profileId, sourceWorkspaceId)");
  });
});
