import type { Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { shareTodoTaskReferences } from "./shared-todos";

const task = (id: string): Task => ({
  id, title: id, completed: false, priority: "normal", schedulingType: "flexible",
  createdAt: "2026-11-30T12:00:00Z", updatedAt: "2026-11-30T12:00:00Z",
});

describe("shared To Do render identities", () => {
  it("keeps unchanged objects while honoring remote order, additions, deletes and same-timestamp changes", () => {
    const a = task("a");
    const b = task("b");
    const c = task("c");
    const changed = { ...b, completed: true, notes: "new remote edit" };
    const added = task("d");
    const next = shareTodoTaskReferences([a, b, c], [changed, { ...a }, added]);
    expect(next).toEqual([changed, a, added]);
    expect(next[0]).toBe(changed);
    expect(next[1]).toBe(a);
    expect(next[2]).toBe(added);
    expect(next).not.toContain(c);
  });
});
