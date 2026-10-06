// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Task } from "@lifeos/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SimpleTodoView } from "./simple-todo-view";
import { personalTodoList, todoListMarker } from "@/lib/todos/simple-todo-model";

vi.mock("./tracker-dashboard-v2", () => ({ TrackerDashboardV2: () => null }));
vi.mock("@/lib/academics/academic-workspace", () => ({ loadAcademicWorkspace: () => ({ courses: [{ id: "phys", code: "PHYS 2325", title: "Mechanics" }] }) }));

let host: HTMLDivElement;
let root: Root;
const mutate = vi.fn<(operation: string, id: string, input: Partial<Task>) => Promise<void>>(async () => undefined);
const retry = vi.fn(async () => undefined);

async function render(tasks: Task[] = []) {
  await act(async () => { root.render(createElement(SimpleTodoView, { shared: { tasks, status: "All changes saved", mutate, retry }, workSessions: [], onAddDetailed: () => undefined })); });
}

async function click(text: string) {
  const button = [...host.querySelectorAll("button")].find(button => button.textContent?.trim() === text)!;
  expect(button).toBeDefined();
  await act(async () => button.click());
}

async function fill(selector: string, value: string) {
  const input = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function chooseList(value: string) {
  const select = [...host.querySelectorAll("select")].find(select => select.getAttribute("aria-label") === "Task list")!;
  await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); });
}

async function newList(name: string, kind = "personal") {
  await click("New list");
  await fill('input[aria-label="New list name"]', name);
  const select = [...host.querySelectorAll("select")].find(select => select.getAttribute("aria-label") === "List type")!;
  await act(async () => { select.value = kind; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await click("Create list");
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
  localStorage.clear();
  mutate.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("To Do list workflows", () => {
  it("uses exactly one add field and preserves separate drafts when switching lists", async () => {
    await render();
    expect(host.querySelectorAll("textarea")).toHaveLength(1);
    expect(host.textContent).not.toContain("Enter to add");
    await chooseList("academic:phys");
    await fill('textarea[aria-label="Add task to PHYS 2325"]', "Finish lab");
    await chooseList("personal");
    await fill('textarea[aria-label="Add task to Personal"]', "Call home");
    await chooseList("academic:phys");
    expect(host.querySelector("textarea")?.value).toBe("Finish lab");
    await chooseList("personal");
    expect(host.querySelector("textarea")?.value).toBe("Call home");
    expect(host.querySelectorAll("textarea")).toHaveLength(1);
  });

  it("returns to Personal when the selected recovered list disappears", async () => {
    await render([{ id: "last", title: "Lab QC", notes: todoListMarker(personalTodoList("Research")), completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" }]);
    await chooseList(personalTodoList("Research"));
    await render([]);
    expect(host.querySelector("select")?.value).toBe("personal");
    await fill('textarea[aria-label="Add task to Personal"]', "Call home");
    await act(async () => host.querySelector('form[aria-label="Add tasks to Personal"]')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    const call = mutate.mock.calls[0] as unknown as [string, string, Partial<Task>];
    expect(call[2].notes).toBe(todoListMarker("personal"));
  });

  it("moves a task into an empty selected list by dropping on the shared add bar", async () => {
    await render([{ id: "move-me", title: "Call home", completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" }]);
    await newList("Calls");
    await click("All lists");
    const row = host.querySelector('[data-lifeos-task-row="true"]')!;
    const start = new Event("dragstart", { bubbles: true });
    Object.defineProperty(start, "dataTransfer", { value: { setData: () => undefined } });
    await act(async () => row.dispatchEvent(start));
    await act(async () => host.querySelector('[data-drop-target="true"]')!.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true })));
    const call = mutate.mock.calls[0] as unknown as [string, string, Partial<Task>];
    expect(call[0]).toBe("update");
    expect(call[1]).toBe("move-me");
    expect(call[2].notes).toContain(todoListMarker(personalTodoList("Calls")));
  });

  it("shows only the selected list and restores the overview with All lists", async () => {
    const base = { completed: false, priority: "normal" as const, schedulingType: "flexible" as const, createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" };
    await render([{ ...base, id: "p", title: "Call home" }, { ...base, id: "w", title: "Inspect robot", notes: todoListMarker(personalTodoList("Work")) }]);
    await chooseList(personalTodoList("Work"));
    expect(host.querySelectorAll('[data-lifeos-task-row="true"]')).toHaveLength(1);
    expect(host.textContent).toContain("Inspect robot");
    expect(host.textContent).not.toContain("Call home");
    await click("All lists");
    expect(host.querySelectorAll('[data-lifeos-task-row="true"]')).toHaveLength(2);
  });

  it("moves a task to an empty list using its options without dragging", async () => {
    await render([{ id: "move", title: "Call home", completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" }]);
    await newList("Calls");
    await click("All lists");
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Options for Call home"]')!.click());
    expect(host.querySelector("dialog")?.open).toBe(true);
    const select = [...host.querySelectorAll("select")].find(item => item.getAttribute("aria-label") === "Move Call home to list")!;
    await act(async () => { select.value = personalTodoList("Calls"); select.dispatchEvent(new Event("change", { bubbles: true })); });
    const call = mutate.mock.calls[0] as unknown as [string, string, Partial<Task>];
    expect(call[1]).toBe("move");
    expect(call[2].notes).toContain(todoListMarker(personalTodoList("Calls")));
    expect(host.querySelector("dialog")).toBeNull();
  });

  it("keeps failed task actions open so the user can retry", async () => {
    await render([{ id: "delete", title: "Call home", completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" }]);
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Options for Call home"]')!.click());
    mutate.mockRejectedValueOnce(new Error("Storage full"));
    await click("Delete task");
    expect(host.querySelector("dialog")?.open).toBe(true);
    expect(host.querySelector('dialog [role="alert"]')?.textContent).toBe("Storage full");
    await click("Delete task");
    expect(host.querySelector("dialog")).toBeNull();
    expect(host.textContent).toContain("Undo");
  });

  it("keeps list browsing from opening the task keyboard", async () => {
    await render();
    const select = host.querySelector('select[aria-label="Task list"]') as unknown as HTMLSelectElement;
    select.focus();
    await chooseList("academic:phys");
    expect(document.activeElement).toBe(select);
  });

  it("expires success feedback but keeps failed actions available", async () => {
    await render([{ id: "delete", title: "Call home", completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" }]);
    vi.useFakeTimers();
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Options for Call home"]')!.click());
    mutate.mockRejectedValueOnce(new Error("Storage full"));
    await click("Delete task");
    await act(async () => { vi.advanceTimersByTime(9000); });
    expect(host.querySelector('dialog [role="alert"]')?.textContent).toBe("Storage full");
    await click("Delete task");
    expect(host.textContent).toContain("Undo");
    await act(async () => { vi.advanceTimersByTime(8000); });
    expect(host.textContent).not.toContain("Deleted “Call home”");
    expect([...host.querySelectorAll("button")].some(button => button.textContent === "Undo")).toBe(false);
  });

  it("retains a draft while visiting Completed and returning to Tasks", async () => {
    await render();
    await fill('textarea[aria-label="Add task to Personal"]', "Keep my draft");
    await click("Completed");
    await click("Tasks");
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')?.value).toBe("Keep my draft");
  });

  it("creates personal lists from the toolbar, saves them across remounts, and queues each pasted task in its list", async () => {
    await render();
    await newList("Work");
    await newList("Shopping");
    expect(host.querySelectorAll("textarea")).toHaveLength(1);
    expect(host.querySelectorAll('select[aria-label="Task list"] option')).toHaveLength(4);
    await newList("work");
    expect(host.querySelectorAll('select[aria-label="Task list"] option[value="personal:Work"]')).toHaveLength(1);
    await fill('textarea[aria-label="Add task to Work"]', "Inspect robots\nCall Seth");
    await act(async () => host.querySelector('form[aria-label="Add tasks to Work"]')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(mutate.mock.calls).toHaveLength(2);
    for (const call of mutate.mock.calls as unknown as [string, string, Partial<Task>][]) {
      expect(call[0]).toBe("create");
      expect(call[2].notes).toBe(todoListMarker(personalTodoList("Work")));
    }
    await act(async () => root.unmount());
    root = createRoot(host);
    await render();
    await chooseList(personalTodoList("Work"));
    expect(host.querySelector('textarea[aria-label="Add task to Work"]')).toBeTruthy();
    await chooseList(personalTodoList("Shopping"));
    expect(host.querySelector('textarea[aria-label="Add task to Shopping"]')).toBeTruthy();
  });

  it("selects a newly created class in the single add bar without an empty class card", async () => {
    await render();
    await newList("Research seminar", "academic");
    expect(host.querySelector('textarea[aria-label="Add task to Research seminar"]')).toBeTruthy();
    await fill('textarea[aria-label="Add task to Research seminar"]', "Prepare slides");
    await act(async () => host.querySelector('form[aria-label="Add tasks to Research seminar"]')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    const call = mutate.mock.calls[0] as unknown as [string, string, Partial<Task>];
    expect(call[2].notes).toMatch(/^LifeOS list: academic:custom-research-seminar-/);
    expect(host.querySelector('textarea[aria-label="Add task to Research seminar"]')).toBeTruthy();
  });

  it("recovers a populated personal list from synced tasks and blocks removing a list that still owns tasks", async () => {
    await render([{ id: "shared", title: "Lab QC", notes: todoListMarker(personalTodoList("Research")), completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" }]);
    expect(host.querySelector('section[aria-label="Research list"]')?.textContent).toContain("Lab QC");
    await chooseList(personalTodoList("Research"));
    await act(async () => host.querySelector<HTMLElement>('summary[aria-label="Task options"]')!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Remove Research"]')!.click());
    expect(host.textContent).toContain("Move or delete the tasks in Research");
    expect(mutate).not.toHaveBeenCalled();
  });

  it("retains the list form and name when browser persistence fails", async () => {
    await render();
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage full"); });
    await newList("Keep this name");
    expect(host.querySelector<HTMLInputElement>('input[aria-label="New list name"]')?.value).toBe("Keep this name");
    expect(host.textContent).toContain("Storage full");
    expect(host.querySelector('textarea[aria-label="Add task to Keep this name"]')).toBeNull();
    setItem.mockRestore();
    await click("Create list");
    expect(host.querySelector('textarea[aria-label="Add task to Keep this name"]')).toBeTruthy();
  });
});
