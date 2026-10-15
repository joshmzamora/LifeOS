import { describe, expect, it } from "vitest";
import type { Task } from "@lifeos/core";
import { planTodoDeviceMerge, verifyTodoDeviceMerge, todoDeviceImportOperation } from "./todo-device-merge";

function task(id: string, overrides: Partial<Task> = {}): Task {
  return { id, title: id, completed: false, createdAt: "2026-10-14T10:00:00.000Z",
    updatedAt: "2026-10-14T10:00:00.000Z", schedulingType: "flexible", priority: "normal", ...overrides };
}
const snapshot = (tasks: Task[], revision = 1) => ({ tasks, revision });

describe("cross-device task migration", () => {
  it("unions disjoint tasks while preserving target tasks", () => {
    const phone = snapshot([task("phone")]);
    const computer = snapshot([task("computer")]);
    expect(planTodoDeviceMerge(phone, computer)).toEqual(phone.tasks);
    expect(() => verifyTodoDeviceMerge(phone, snapshot([...computer.tasks, ...phone.tasks]))).not.toThrow();
  });
  it("retries after earlier imports without duplicating them", () => {
    const phone = snapshot([task("one"), task("two", { completed: true, completedAt: "2026-10-14T12:00:00.000Z" })]);
    const target = snapshot([task("one", { updatedAt: "2026-10-15T12:00:00.000Z" })]);
    expect(planTodoDeviceMerge(phone, target)).toEqual([phone.tasks[1]]);
    expect(() => verifyTodoDeviceMerge(phone, target)).toThrow(/did not reach/);
  });
  it("blocks same-ID edits without overwriting either side", () => {
    expect(() => planTodoDeviceMerge(snapshot([task("same", { title: "Phone" })]), snapshot([task("same", { title: "Computer" })]))).toThrow(/conflict/i);
  });
  it("rejects unsupported task contents rather than losing details", () => {
    expect(() => planTodoDeviceMerge(snapshot([task("bad", { title: " " })]), snapshot([]))).toThrow(/cannot be imported/);
  });
  it("generates stable idempotent operations with preserved checklist fields", async () => {
    const t = task("a", { title: "Finish lab", notes: "LifeOS list: academic:phys", completed: true, completedAt: "2026-10-14T12:00:00.000Z" });
    const first = await todoDeviceImportOperation(t, "phone_workspace_12345");
    expect(first).toEqual(await todoDeviceImportOperation(t, "phone_workspace_12345"));
    expect(first.patch.completedAt).toBe(t.completedAt);
    expect(first.patch.notes).toBe(t.notes);
    expect(first.id).toMatch(/^device-merge:[0-9a-f]{64}$/);
  });
});
