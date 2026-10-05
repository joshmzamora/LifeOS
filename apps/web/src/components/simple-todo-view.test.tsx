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
const mutate = vi.fn(async () => undefined);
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

async function newList(name: string, kind = "personal") {
  await click("New list");
  await fill('input[aria-label="New list name"]', name);
  const select = host.querySelector("select")!;
  await act(async () => { select.value = kind; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await click("Create list");
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  localStorage.clear();
  mutate.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("To Do list workflows", () => {
  it("preserves a class draft while empty classes are hidden and shown again", async () => {
    await render();
    await click("Classes");
    await fill('textarea[aria-label="Add task to PHYS 2325"]', "Finish lab");
    await act(async () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')!.focus());
    await click("Classes");
    await click("Classes");
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to PHYS 2325"]')?.value).toBe("Finish lab");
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
    expect(host.querySelector('textarea[aria-label="Add task to Work"]')).toBeTruthy();
    expect(host.querySelector('textarea[aria-label="Add task to Shopping"]')).toBeTruthy();
    await newList("work");
    expect(host.querySelectorAll('section[aria-label="Work list"]')).toHaveLength(1);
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
    expect(host.querySelector('textarea[aria-label="Add task to Work"]')).toBeTruthy();
    expect(host.querySelector('textarea[aria-label="Add task to Shopping"]')).toBeTruthy();
  });

  it("keeps a newly created empty class visible even when empty profile classes are hidden", async () => {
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
