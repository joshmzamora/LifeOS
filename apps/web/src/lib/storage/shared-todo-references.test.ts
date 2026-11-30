import type { Task } from "@lifeos/core";
import { describe, expect, it, vi } from "vitest";
import { sameTodoTaskList, shareTodoTaskReferences } from "./shared-todos";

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

  it("keeps the entire array when reordered object keys describe the same persisted tasks", () => {
    const a = {
      ...task("a"),
      due: "2026-12-01T12:00:00Z",
      estimatedMinutes: 45,
      notes: "Class: 501",
      source: { kind: "import" as const, provider: "calendar", externalId: "event-a" },
      auditTrail: [{ id: "entry", at: "2026-11-30T12:00:00Z", actor: "user" as const, action: "create", summary: "Imported" }],
    };
    const equivalent = {
      auditTrail: [{ summary: "Imported", action: "create", actor: "user" as const, at: "2026-11-30T12:00:00Z", id: "entry" }],
      source: { externalId: "event-a", provider: "calendar", kind: "import" as const },
      notes: "Class: 501",
      estimatedMinutes: 45,
      due: "2026-12-01T12:00:00Z",
      ...task("a"),
    };
    const old = [a, task("b")];
    const incoming = [equivalent, { ...old[1] }];
    const stringify = vi.spyOn(JSON, "stringify");
    try {
      expect(sameTodoTaskList(old, incoming)).toBe(true);
      expect(shareTodoTaskReferences(old, incoming)).toBe(old);
      expect(stringify).not.toHaveBeenCalled();
    } finally {
      stringify.mockRestore();
    }
  });

  it("detects every persisted field including nested metadata and unknown future fields", () => {
    const original: Task & { futureTag: string } = {
      ...task("a"), futureTag: "old", due: "2026-12-01T12:00:00Z", estimatedMinutes: 15,
      completedAt: "2026-11-30T12:00:00Z", notes: "Personal", source: { kind: "manual", provider: "web" },
      auditTrail: [{ id: "log", at: "2026-11-30T12:00:00Z", actor: "user", action: "save" }],
    };
    const changes: Task[] = [
      { ...original, title: "renamed" },
      { ...original, completed: true },
      { ...original, priority: "high" },
      { ...original, schedulingType: "fixed" },
      { ...original, due: undefined },
      { ...original, estimatedMinutes: 30 },
      { ...original, completedAt: undefined },
      { ...original, notes: "Class: 501" },
      { ...original, createdAt: "2026-11-28T12:00:00Z" },
      { ...original, updatedAt: "2026-11-29T12:00:00Z" },
      { ...original, source: { kind: "manual", provider: "phone" } },
      { ...original, auditTrail: [{ ...original.auditTrail![0], summary: "changed" }] },
      { ...original, futureTag: "new" },
      { ...original, source: undefined },
    ];
    for (const incoming of changes) {
      expect(sameTodoTaskList([original], [incoming])).toBe(false);
      expect(shareTodoTaskReferences([original], [incoming])[0]).toBe(incoming);
    }
    expect(sameTodoTaskList([original, task("b")], [task("b"), original])).toBe(false);
    expect(sameTodoTaskList([original], [])).toBe(false);
  });
});
