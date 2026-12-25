// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Task } from "@lifeos/core";
import type { LifeChangeProposal } from "@lifeos/commands";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TodoTaskActions } from "./todo-task-actions";

vi.mock("@/lib/todos/use-simple-todo-lists", () => ({ useSimpleTodoLists: () => ({ courses: [], personalLists: ["Calls"] }) }));
const task: Task = { id: "original", title: "Call home", due: "2026-10-12T23:59:00Z", estimatedMinutes: 30, completed: false, priority: "normal", schedulingType: "flexible", notes: "LifeOS list: personal\nLifeOS order: 1000\nLegacy To Do ID: old-id\nAsk about the visit", createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:00:00Z" };
let host: HTMLDivElement;
let root: Root;
const save = vi.fn(async () => undefined);
const preview = vi.fn<() => Promise<LifeChangeProposal>>();
const apply = vi.fn(async () => ({}) as never);
const remove = vi.fn(async () => undefined);
const close = vi.fn();
async function click(text: string) {
  const button = [...host.querySelectorAll("button")].find(item => item.textContent?.trim() === text)!;
  expect(button).toBeDefined();
  await act(async () => button.click());
}
async function fill(label: string, value: string) {
  const input = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`)!;
  const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  HTMLDialogElement.prototype.showModal = vi.fn(function(this: HTMLDialogElement) { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function(this: HTMLDialogElement) { this.open = false; });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(createElement(TodoTaskActions, { task, tasks: [task], sessions: [], timeFormat: "12-hour", onSave: save, onPreview: preview, onApply: apply, onToggle: async () => undefined, onDelete: remove, onClose: close })));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
describe("shared task detail sheet", () => {
  it("preserves an unfamiliar saved list when editing details from Calendar", async () => {
    const legacyTask = { ...task, notes: "LifeOS list: legacy-calendar\nAsk about the visit" };
    await act(async () => root.render(createElement(TodoTaskActions, { task: legacyTask, tasks: [legacyTask], sessions: [], timeFormat: "12-hour", onSave: save, onPreview: preview, onApply: apply, onToggle: async () => undefined, onDelete: remove, onClose: close, key: "legacy" })));
    const list = [...host.querySelectorAll("select")].find(item => item.getAttribute("aria-label") === "Task list")!;
    expect(list.value).toBe("legacy-calendar");
    await fill("Task notes", "Ask about the ride");
    await click("Save");
    expect(save).toHaveBeenCalledWith({ notes: "LifeOS list: legacy-calendar\nAsk about the ride" }, ["text"]);
  });
  describe("closing", () => {
    const dialog = () => host.querySelector("dialog")!;
    const press = (type: string, clientX: number) => act(async () => { dialog().dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY: 200 })); });
    const ways: [string, () => Promise<unknown>][] = [
      ["a tap outside", async () => { await press("pointerdown", 20); await press("click", 20); }],
      ["Escape or a pull", () => act(async () => { dialog().dispatchEvent(new Event("cancel", { cancelable: true })); })],
      ["Close", () => act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Close task options"]')!.click())],
    ];
    beforeEach(() => {
      vi.spyOn(dialog(), "getBoundingClientRect").mockReturnValue({ left: 100, right: 500, top: 100, bottom: 500 } as DOMRect);
      // The sheet has been open for a while: right after it opens, a tap outside is the end of a double tap.
      const later = performance.now() + 1_000;
      vi.spyOn(performance, "now").mockReturnValue(later);
    });

    it.each(ways)("%s keeps typed notes until the person chooses", async (_name, leave) => {
      await fill("Task notes", "A paragraph");
      await leave();
      expect(close).not.toHaveBeenCalled();
      expect(host.textContent).toContain("Save your changes?");
      await leave();
      expect(close).not.toHaveBeenCalled();
      expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Task notes"]')!.value).toBe("A paragraph");
      await leave();
      await click("Save");
      expect(save).toHaveBeenCalledWith({ notes: expect.stringContaining("A paragraph") }, ["text"]);
      expect(close).toHaveBeenCalledOnce();
    });
    it.each(ways)("%s closes an unchanged task at once", async (_name, leave) => {
      await leave();
      expect(close).toHaveBeenCalledOnce();
    });
    it("Discard drops the changes, and a failed Save keeps them", async () => {
      save.mockRejectedValueOnce(new Error("Storage full"));
      await fill("Task title", "Call family");
      await ways[2][1]();
      await click("Save");
      expect(close).not.toHaveBeenCalled();
      expect(host.querySelector('[role="alert"]')?.textContent).toBe("Storage full");
      expect(host.querySelector<HTMLInputElement>('[aria-label="Task title"]')!.value).toBe("Call family");
      save.mockClear();
      await ways[2][1]();
      await click("Discard");
      expect(save).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledOnce();
    });
  });
  it("keeps typed text when the task is deleted elsewhere, and puts it back only if asked", async () => {
    await fill("Task notes", "Typing");
    const latest = { ...task, title: "Call Dad", notes: "LifeOS list: personal:Calls\nAsk about the visit" };
    await act(async () => root.render(createElement(TodoTaskActions, { task: latest, missing: true, tasks: [], sessions: [], timeFormat: "12-hour", onSave: save, onPreview: preview, onApply: apply, onToggle: async () => undefined, onDelete: remove, onClose: close })));
    expect(host.textContent).toContain("deleted on another device");
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Task notes"]')!.value).toBe("Typing");
    expect(host.textContent).not.toContain("Delete task");
    expect(save).not.toHaveBeenCalled();
    await click("Restore task");
    expect(save).toHaveBeenCalledExactlyOnceWith({ ...latest, notes: "LifeOS list: personal:Calls\nTyping" }, ["text"]);
  });
  it("moves lists and clears optional details while preserving ordering and legacy identity metadata", async () => {
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Task notes"]')?.value).toBe("Ask about the visit");
    await fill("Task due date", ""); await fill("Estimated minutes", ""); await fill("Task notes", "New notes");
    const list = [...host.querySelectorAll("select")].find(item => item.getAttribute("aria-label") === "Task list")!;
    await act(async () => { list.value = "personal:Calls"; list.dispatchEvent(new Event("change", { bubbles: true })); });
    await click("Save");
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ due: null, estimatedMinutes: null, notes: "LifeOS list: personal:Calls\nLifeOS order: 1000\nLegacy To Do ID: old-id\nNew notes" }), ["list", "text"]);
    expect(host.textContent).toContain("Task saved.");
  });
  it("retains edits and offers retry after a save fails", async () => {
    save.mockRejectedValueOnce(new Error("Storage full"));
    await fill("Task title", "Call family"); await click("Save");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Storage full");
    expect(host.querySelector<HTMLInputElement>('[aria-label="Task title"]')?.value).toBe("Call family");
    await click("Save"); expect(save).toHaveBeenCalledTimes(2);
  });
  it("keeps deletion reversible under the original identity", async () => {
    await click("Delete task"); expect(remove).toHaveBeenCalledOnce();
    await click("Undo delete"); expect(save).toHaveBeenCalledWith(task);
    expect(host.textContent).toContain("Task restored.");
  });
  it("saves details before preview and only reserves time after review", async () => {
    preview.mockResolvedValue({ id: "review", status: "ready_for_review", preview: { schedule: { blocks: [{ id: "block", start: "2026-10-12T14:00:00Z", end: "2026-10-12T14:30:00Z" }], unscheduled: [] } } } as unknown as LifeChangeProposal);
    await click("Find available time");
    expect(save.mock.invocationCallOrder.at(-1)).toBeLessThan(preview.mock.invocationCallOrder[0]);
    expect(apply).not.toHaveBeenCalled(); expect(host.textContent).toContain("Reserve calendar time");
    await click("Reserve time"); expect(apply).toHaveBeenCalledWith("review"); expect(close).toHaveBeenCalledOnce();
  });
  it("saves unsaved edits before completing a task, and keeps them when saving fails", async () => {
    const toggle = vi.fn(async () => undefined);
    await act(async () => root.render(createElement(TodoTaskActions, { task, tasks: [task], sessions: [], timeFormat: "12-hour", onSave: save, onPreview: preview, onApply: apply, onToggle: toggle, onDelete: remove, onClose: close })));
    await fill("Task title", "Call family");
    save.mockRejectedValueOnce(new Error("Sync unavailable"));
    await click("Complete");
    expect(toggle).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Sync unavailable");
    await click("Complete");
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Call family" }), []);
    expect(save.mock.invocationCallOrder.at(-1)).toBeLessThan(toggle.mock.invocationCallOrder[0]);
    expect(close).toHaveBeenCalledOnce();
  });
  it("completes an unchanged task in one request without a redundant detail save", async () => {
    const toggle = vi.fn(async () => undefined);
    await act(async () => root.render(createElement(TodoTaskActions, { task, tasks: [task], sessions: [], timeFormat: "12-hour", onSave: save, onPreview: preview, onApply: apply, onToggle: toggle, onDelete: remove, onClose: close })));
    await click("Complete");
    expect(save).not.toHaveBeenCalled();
    expect(toggle).toHaveBeenCalledOnce();
  });
  it("retains newer untouched shared fields when saving a notes-only change", async () => {
    await fill("Task notes", "Bring groceries");
    const updatedTask = { ...task, title: "Call Dad", priority: "high" as const, updatedAt: "2026-10-02T12:00:00Z" };
    await act(async () => root.render(createElement(TodoTaskActions, { task: updatedTask, tasks: [updatedTask], sessions: [], timeFormat: "12-hour", onSave: save, onPreview: preview, onApply: apply, onToggle: async () => undefined, onDelete: remove, onClose: close })));
    await click("Save");
    expect(save).toHaveBeenCalledWith({ notes: expect.stringContaining("Bring groceries") }, ["text"]);
  });
  it("sends only edited fields, so an offline save cannot revert another device's changes", async () => {
    // This device has not yet received the other device's new title, due date or notes.
    await act(async () => {
      const priority = [...host.querySelectorAll("select")].find(item => item.getAttribute("aria-label") === "Task priority")!;
      priority.value = "high"; priority.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click("Save");
    expect(save).toHaveBeenCalledExactlyOnceWith({ priority: "high" }, []);
  });
  it("names only the list when a move is saved from notes that may be stale", async () => {
    const list = [...host.querySelectorAll("select")].find(item => item.getAttribute("aria-label") === "Task list")!;
    await act(async () => { list.value = "personal:Calls"; list.dispatchEvent(new Event("change", { bubbles: true })); });
    await click("Save");
    expect(save).toHaveBeenCalledExactlyOnceWith({ notes: "LifeOS list: personal:Calls\nLifeOS order: 1000\nLegacy To Do ID: old-id\nAsk about the visit" }, ["list"]);
  });
  it("accepts another edit after saving notes that end with a blank line", async () => {
    const show = (next: Task) => act(async () => root.render(createElement(TodoTaskActions, { task: next, tasks: [next], sessions: [], timeFormat: "12-hour", onSave: save, onPreview: preview, onApply: apply, onToggle: async () => undefined, onDelete: remove, onClose: close })));
    await fill("Task notes", "Bring snacks\n"); await click("Save");
    await show({ ...task, notes: "LifeOS list: personal\nBring snacks" });
    await fill("Task notes", "Bring snacks and water"); await click("Save");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(save).toHaveBeenCalledTimes(2);
  });
  it("saves the same field again without reporting its own first save as another device's change", async () => {
    const show = (next: Task) => act(async () => root.render(createElement(TodoTaskActions, { task: next, tasks: [next], sessions: [], timeFormat: "12-hour", onSave: save, onPreview: preview, onApply: apply, onToggle: async () => undefined, onDelete: remove, onClose: close })));
    await fill("Task title", "Call Mom"); await click("Save");
    await show({ ...task, title: "Call Mom" });
    await fill("Task title", "Call Grandma"); await click("Save");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Call Grandma" }), []);
    await show({ ...task, title: "Call Grandma" });
    // Returning to the title the sheet opened with is still an edit.
    await fill("Task title", "Call home"); await click("Save");
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Call home" }), []);
  });
  it("blocks a conflicting remote field update instead of overwriting it", async () => {
    await fill("Task title", "Call Mom");
    const updatedTask = { ...task, title: "Call Dad", updatedAt: "2026-10-02T12:00:00Z" };
    await act(async () => root.render(createElement(TodoTaskActions, { task: updatedTask, tasks: [updatedTask], sessions: [], timeFormat: "12-hour", onSave: save, onPreview: preview, onApply: apply, onToggle: async () => undefined, onDelete: remove, onClose: close })));
    await click("Save");
    expect(save).not.toHaveBeenCalled();
    expect(host.textContent).toContain("changed on another device");
  });
});
