import { describe, expect, it } from "vitest";
import { TODO_LEGACY_ID_PREFIX } from "@/lib/todos/simple-todo-model";

// The hook itself is covered by integration behavior. Keep this file focused on
// the compatibility marker contract that determines stable imported task ids.
describe("simple todo legacy task ids", () => {
  it("keeps the legacy marker text stable", () => {
    expect(TODO_LEGACY_ID_PREFIX).toBe("Legacy To Do ID: ");
  });
});
