// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { TodoTaskPatch } from "@/lib/storage/shared-todos";
import type { Task } from "@lifeos/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareOnPress } from "@/lib/navigation/view-preload";
import { TaskEditorPress } from "./task-editor-press";
import { SimpleTodoView } from "./simple-todo-view";
import { personalTodoList, todoListMarker } from "@/lib/todos/simple-todo-model";

vi.mock("./tracker-dashboard-v2", () => ({ TrackerDashboardV2: () => null }));
vi.mock("@/lib/academics/academic-workspace", () => ({ loadAcademicWorkspace: () => ({ courses: [{ id: "phys", code: "PHYS 2325", title: "Mechanics" }] }) }));

let host: HTMLDivElement;
let root: Root;
const mutate = vi.fn<(operation: string, id: string, input: TodoTaskPatch, notesParts?: string[]) => Promise<void>>(async () => undefined);
const retry = vi.fn(async () => undefined);
const openTask = vi.fn();

async function render(tasks: Task[] = [], trackOpenRequest = 0, onTrackRequestHandled?: (request: number) => void, taskPress?: () => void) {
  await act(async () => { root.render(createElement(TaskEditorPress, { value: { task: taskPress && prepareOnPress(taskPress) } }, createElement(SimpleTodoView, { shared: { tasks, status: "All changes saved", mutate, retry, flush: retry, locked: false, lockNotice: null, lockEnded: null }, workSessions: [], onAddDetailed: () => undefined, onOpenTask: openTask, trackOpenRequest, onTrackRequestHandled }))); });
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
  const label = value === "personal" ? "Personal"
    : value === "academic:phys" ? "PHYS 2325"
    : value.startsWith("personal:") ? decodeURIComponent(value.slice("personal:".length)) : value;
  // The heading keeps the overview open on desktop. Use the explicit list
  // picker for tests that require a single list, regardless of viewport.
  const option = [...host.querySelectorAll<HTMLButtonElement>('nav[aria-label="To do lists"] button')]
    .find(button => button.textContent === label);
  expect(option).toBeTruthy();
  await act(async () => option!.click());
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
  openTask.mockClear();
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
  it("opens Track when a request arrives before the lazy To Do component mounts", async () => {
    const handled = vi.fn();
    await render([], 1, handled);
    expect(host.querySelector('[data-simple-todo-view="true"]')?.getAttribute("data-active-tab")).toBe("daily");
    expect(handled).toHaveBeenCalledExactlyOnceWith(1);

    // Acknowledging the request allows the user to return to Tasks without
    // the retained screen reopening Track on its next render.
    await render([], 0, handled);
    await click("Back to tasks");
    await render([], 0, handled);
    expect(host.querySelector('[data-simple-todo-view="true"]')?.getAttribute("data-active-tab")).toBe("tasks");
    expect(handled).toHaveBeenCalledTimes(1);
  });
  it("focuses the existing composer for the selected list without losing a draft", async () => {
    await render();
    await chooseList("academic:phys");
    await fill('textarea[aria-label="Add task to PHYS 2325"]', "Finish experiment");
    const input = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to PHYS 2325"]')!;
    input.blur();

    await act(async () => window.dispatchEvent(new Event("lifeos:focus-todo-composer")));

    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("Finish experiment");
    expect(host.querySelectorAll('textarea[aria-label^="Add task to"]').length).toBeGreaterThan(1);
  });

  it("offers one-tap task entry from Completed using the same composer", async () => {
    await render();
    const completed = [...host.querySelectorAll<HTMLButtonElement>('nav[aria-label="To do lists"] button')]
      .find(button => button.textContent?.startsWith("Completed"))!;
    await act(async () => completed.click());
    expect(host.querySelector('[data-mobile-completed="true"]')).toBeTruthy();

    await act(async () => window.dispatchEvent(new Event("lifeos:focus-todo-composer")));

    const input = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')!;
    expect(host.querySelector('[data-mobile-completed="true"]')).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(host.querySelectorAll('textarea[aria-label^="Add task to"]').length).toBeGreaterThan(1);
    await fill('textarea[aria-label="Add task to Personal"]', "Buy groceries");
    await act(async () => host.querySelector('form[aria-label="Add tasks to Personal"]')!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(mutate).toHaveBeenCalledWith("create", expect.any(String), expect.objectContaining({
      title: "Buy groceries",
      notes: todoListMarker("personal"),
    }));
  });

  it.each(["personal", "academic"] as const)("reveals a new %s list created from Completed", async (kind) => {
    await render();
    const completed = [...host.querySelectorAll<HTMLButtonElement>('nav[aria-label="To do lists"] button')]
      .find(button => button.textContent?.startsWith("Completed"))!;
    await act(async () => completed.click());
    expect(host.querySelector('[data-mobile-completed="true"]')).toBeTruthy();

    await click("List");
    expect(host.querySelector('[data-mobile-completed="true"]')).toBeNull();
    const name = kind === "personal" ? "Field notes" : "Research 3300";
    await fill('input[aria-label="New list name"]', name);
    const kindSelect = [...host.querySelectorAll("select")]
      .find(select => select.getAttribute("aria-label") === "List type")!;
    await act(async () => { kindSelect.value = kind; kindSelect.dispatchEvent(new Event("change", { bubbles: true })); });
    await click("Create list");

    const section = host.querySelector<HTMLElement>(`section[aria-label="${name} list"]`)!;
    const composer = section.querySelector<HTMLTextAreaElement>(`textarea[aria-label="Add task to ${name}"]`)!;
    expect(section.hasAttribute("hidden")).toBe(false);
    expect(host.querySelector('[data-mobile-completed="true"]')).toBeNull();
    expect(document.activeElement).toBe(composer);
    const selected = [...host.querySelectorAll<HTMLButtonElement>('nav[aria-label="To do lists"] button')]
      .find(button => button.textContent?.trim() === name)!;
    expect(selected.getAttribute("aria-pressed")).toBe("true");

    await act(async () => root.unmount());
    root = createRoot(host);
    await render();
    expect(host.querySelector(`section[aria-label="${name} list"]`)).toBeTruthy();
  });

  it("does not reopen the keyboard over a different list after an async task save", async () => {
    let releaseSave: (() => void) | undefined;
    mutate.mockImplementationOnce(() => new Promise<void>(resolve => { releaseSave = resolve; }));
    await render();
    await fill('textarea[aria-label="Add task to Personal"]', "Keep this task");

    await act(async () => {
      host.querySelector('form[aria-label="Add tasks to Personal"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(releaseSave).toBeDefined();

    const course = [...host.querySelectorAll<HTMLButtonElement>('nav[aria-label="To do lists"] button')]
      .find(button => button.textContent?.startsWith("PHYS 2325"))!;
    await act(async () => course.click());
    course.focus();
    await act(async () => { releaseSave!(); await Promise.resolve(); });

    expect(document.activeElement).toBe(course);
    expect(host.querySelector('textarea[aria-label="Add task to PHYS 2325"]')).toBeTruthy();
  });

  it("does not refocus a hidden list when an iPhone tap changes lists during a save", async () => {
    let finishSave: (() => void) | undefined;
    mutate.mockImplementationOnce(() => new Promise<void>(resolve => { finishSave = resolve; }));
    await render();
    await fill('textarea[aria-label="Add task to Personal"]', "Keep this draft");
    const personalInput = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')!;
    await act(async () => {
      personalInput.focus();
      host.querySelector('form[aria-label="Add tasks to Personal"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const course = [...host.querySelectorAll<HTMLButtonElement>('nav[aria-label="To do lists"] button')]
      .find(button => button.textContent?.startsWith("PHYS 2325"))!;
    await act(async () => {
      course.click();
      course.focus();
      course.blur(); // iOS Safari does not always keep focus on tapped buttons.
    });
    await act(async () => { finishSave!(); await Promise.resolve(); });

    expect(host.querySelector('section[aria-label="Personal list"]')?.hasAttribute("hidden")).toBe(true);
    expect(document.activeElement).not.toBe(personalInput);
  });

  it("does not reopen a checklist keyboard after switching to Completed during a save", async () => {
    let finishSave: (() => void) | undefined;
    mutate.mockImplementationOnce(() => new Promise<void>(resolve => { finishSave = resolve; }));
    await render();
    await fill('textarea[aria-label="Add task to Personal"]', "Add later");
    const personalInput = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')!;
    await act(async () => {
      personalInput.focus();
      host.querySelector('form[aria-label="Add tasks to Personal"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const completed = [...host.querySelectorAll<HTMLButtonElement>('nav[aria-label="To do lists"] button')]
      .find(button => button.textContent?.startsWith("Completed"))!;
    await act(async () => {
      completed.click();
      completed.focus();
      completed.blur();
    });
    await act(async () => { finishSave!(); await Promise.resolve(); });

    expect(host.querySelector('[data-mobile-completed="true"]')).toBeTruthy();
    expect(document.activeElement).not.toBe(personalInput);
  });

  it("does not reopen a checklist keyboard after visiting Track during a save", async () => {
    let finishSave: (() => void) | undefined;
    mutate.mockImplementationOnce(() => new Promise<void>(resolve => { finishSave = resolve; }));
    await render();
    await fill('textarea[aria-label="Add task to Personal"]', "Later task");
    const personalInput = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')!;
    await act(async () => {
      personalInput.focus();
      host.querySelector('form[aria-label="Add tasks to Personal"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => window.dispatchEvent(new Event("lifeos:open-track")));
    const back = [...host.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent === "Back to tasks")!;
    await act(async () => { back.focus(); back.blur(); });
    await act(async () => { finishSave!(); await Promise.resolve(); });

    expect(host.querySelector('[data-active-tab="daily"]')).toBeTruthy();
    expect(document.activeElement).not.toBe(personalInput);
  });

  it("names a task in its completion control for assistive technology", async () => {
    await render([{
      id: "qc", title: "Finish lab", completed: false, priority: "normal",
      schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z",
      updatedAt: "2026-10-05T12:00:00Z",
    }]);
    expect(host.querySelector('[data-lifeos-task-toggle="true"]')?.getAttribute("aria-label"))
      .toBe("Mark Finish lab complete");
  });

  it("returns from Track and focuses the same task composer on quick create", async () => {
    await render();
    await act(async () => window.dispatchEvent(new Event("lifeos:open-track")));
    expect(host.querySelector('[data-simple-todo-view="true"]')?.getAttribute("data-active-tab")).toBe("daily");

    await act(async () => window.dispatchEvent(new Event("lifeos:focus-todo-composer")));

    expect(host.querySelector('[data-simple-todo-view="true"]')?.getAttribute("data-active-tab")).toBe("tasks");
    expect(document.activeElement).toBe(host.querySelector('textarea[aria-label="Add task to Personal"]'));
  });

  it("keeps class headings visible after their final task is completed or removed", async () => {
    const task: Task = { id: "last-class-task", title: "Finish lab", notes: todoListMarker("academic:phys"), completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" };
    await render([task]);
    await render([{ ...task, completed: true }]);
    expect(host.querySelector('section[aria-label="PHYS 2325 list"]')).toBeTruthy();
    expect(host.querySelector('section[aria-label="PHYS 2325 list"] [data-lifeos-task-row]')).toBeNull();
    await render([]);
    expect(host.querySelector('section[aria-label="PHYS 2325 list"]')).toBeTruthy();
    await act(async () => host.querySelector<HTMLButtonElement>('section[aria-label="PHYS 2325 list"] h2 button')!.click());
    expect(host.querySelector('textarea[aria-label="Add task to PHYS 2325"]')).toBe(document.activeElement);
    await fill('textarea[aria-label="Add task to PHYS 2325"]', "Next assignment");
    await act(async () => host.querySelector('form[aria-label="Add tasks to PHYS 2325"]')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(mutate.mock.calls[0][2].notes).toBe(todoListMarker("academic:phys"));
  });

  it("shows empty saved lists and classes in All lists", async () => {
    await render();
    await newList("Research seminar", "academic");
    await newList("Shopping");
    await click("All lists");
    expect(host.querySelector('section[aria-label="Research seminar list"]')).toBeTruthy();
    expect(host.querySelector('section[aria-label="Shopping list"]')).toBeTruthy();
    expect(host.querySelector('section[aria-label="PHYS 2325 list"]')).toBeTruthy();
  });

  it("keeps one editable checklist line per class with drafts retained when filtering", async () => {
    await render();
    expect(host.querySelectorAll("textarea").length).toBeGreaterThan(1);
    expect(host.querySelector(".simple-todo-view_commandBar")).toBeNull();
    expect(host.querySelector(".todo-google-doc-view")).toBeNull();
    expect(host.querySelector(".todo-quick-add")).toBeNull();
    expect(host.querySelector('section[aria-label="PHYS 2325 list"] .todo-inline-entry')).toBeTruthy();
    expect(host.querySelector('section[aria-label="PHYS 2325 list"] .todo-inline-entry button')).toBeNull();
    await chooseList("academic:phys");
    await fill('textarea[aria-label="Add task to PHYS 2325"]', "Finish lab");
    await chooseList("personal");
    await fill('textarea[aria-label="Add task to Personal"]', "Call home");
    await chooseList("academic:phys");
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to PHYS 2325"]')?.value).toBe("Finish lab");
    await chooseList("personal");
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')?.value).toBe("Call home");
    expect(host.querySelectorAll("textarea").length).toBeGreaterThan(1);
  });

  it("offers a compact inline Add action only when a class draft has text", async () => {
    await render();
    const section = host.querySelector('section[aria-label="PHYS 2325 list"]')!;
    expect(section.querySelector('.todo-inline-save')).toBeNull();

    await fill('textarea[aria-label="Add task to PHYS 2325"]', "Finish lab");
    const add = section.querySelector<HTMLButtonElement>('.todo-inline-save')!;
    expect(add).toBeTruthy();
    expect(add.textContent).toBe("Add");
    expect(add.getAttribute("aria-label")).toBe("Add task to PHYS 2325");
    expect(section.querySelector('form')?.getAttribute('data-has-draft')).toBe("true");

    await act(async () => add.click());
    expect(mutate).toHaveBeenCalledWith("create", expect.any(String), expect.objectContaining({
      title: "Finish lab",
      notes: todoListMarker("academic:phys"),
    }));
    expect(section.querySelector('.todo-inline-save')).toBeNull();
    expect(host.querySelector('.todo-quick-add')).toBeNull();
  });

  it("keeps the inline Add control disabled while a save is pending", async () => {
    let finishSave: (() => void) | undefined;
    mutate.mockImplementationOnce(() => new Promise<void>(resolve => { finishSave = resolve; }));
    await render();
    await fill('textarea[aria-label="Add task to Personal"]', "One task");
    const button = host.querySelector<HTMLButtonElement>('section[aria-label="Personal list"] .todo-inline-save')!;
    await act(async () => { button.click(); await Promise.resolve(); });
    const saving = host.querySelector<HTMLButtonElement>('section[aria-label="Personal list"] .todo-inline-save')!;
    expect(saving.disabled).toBe(true);
    expect(saving.textContent).toBe("Adding…");
    await act(async () => { finishSave!(); await Promise.resolve(); });
    expect(host.querySelector('section[aria-label="Personal list"] .todo-inline-save')).toBeNull();
  });

  it("returns to Personal when the selected recovered list disappears", async () => {
    await render([{ id: "last", title: "Lab QC", notes: todoListMarker(personalTodoList("Research")), completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" }]);
    await chooseList(personalTodoList("Research"));
    await render([]);
    expect(host.querySelector('textarea[aria-label="Add task to Personal"]')).toBeTruthy();
    await fill('textarea[aria-label="Add task to Personal"]', "Call home");
    await act(async () => host.querySelector('form[aria-label="Add tasks to Personal"]')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    const call = mutate.mock.calls[0] as unknown as [string, string, Partial<Task>];
    expect(call[2].notes).toBe(todoListMarker("personal"));
  });

  it("moves a task into an empty list by dropping on its section", async () => {
    await render([{ id: "move-me", title: "Call home", completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" }]);
    await newList("Calls");
    await click("All lists");
    const row = host.querySelector('[data-lifeos-task-row="true"]')!;
    const start = new Event("dragstart", { bubbles: true });
    Object.defineProperty(start, "dataTransfer", { value: { setData: () => undefined } });
    await act(async () => row.dispatchEvent(start));
    const destination = host.querySelector('section[aria-label="Calls list"]')!;
    await act(async () => destination.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true })));
    const call = mutate.mock.calls[0] as unknown as [string, string, Partial<Task>];
    expect(call[0]).toBe("update");
    expect(call[1]).toBe("move-me");
    expect(call[2].notes).toContain(todoListMarker(personalTodoList("Calls")));
  });

  it("leaves tasks whose position did not change untouched when one is moved", async () => {
    // Rewriting them would replace notes just edited on another device.
    const base = { completed: false, priority: "normal" as const, schedulingType: "flexible" as const, createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" };
    const placed = (id: string, list: Parameters<typeof todoListMarker>[0], order: number) =>
      ({ ...base, id, title: id, notes: `${todoListMarker(list)}\nLifeOS order: ${order}\nNotes for ${id}` });
    const calls = personalTodoList("Calls");
    await render([placed("first", "personal", 1000), placed("moved", "personal", 2000), placed("last", "personal", 3000), placed("call", calls, 1000)]);
    const start = new Event("dragstart", { bubbles: true });
    Object.defineProperty(start, "dataTransfer", { value: { setData: () => undefined } });
    await act(async () => host.querySelector('[data-task-id="moved"]')!.dispatchEvent(start));
    await act(async () => host.querySelector('section[aria-label="Calls list"]')!.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true })));
    expect(mutate.mock.calls).toEqual([["update", "moved", { notes: `${todoListMarker(calls)}\nLifeOS order: 2000\nNotes for moved` }, ["list", "order"]]]);
  });

  it("shows only the selected list and restores the overview with All lists", async () => {
    const base = { completed: false, priority: "normal" as const, schedulingType: "flexible" as const, createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" };
    await render([{ ...base, id: "p", title: "Call home" }, { ...base, id: "w", title: "Inspect robot", notes: todoListMarker(personalTodoList("Work")) }]);
    await chooseList(personalTodoList("Work"));
    expect(host.querySelectorAll('section[aria-label$=" list"]:not([hidden]) [data-lifeos-task-row="true"]')).toHaveLength(1);
    expect(host.querySelector('section[aria-label="Work list"]')?.textContent).toContain("Inspect robot");
    expect(host.querySelector('section[aria-label="Personal list"]')?.hasAttribute("hidden")).toBe(true);
    expect(host.querySelector('section[aria-label="Personal list"] [data-lifeos-task-row]')).toBeNull();
    expect(host.querySelector('section[aria-label="Personal list"] textarea[aria-label="Add task to Personal"]')).toBeTruthy();
    await click("All lists");
    expect(host.querySelectorAll('[data-lifeos-task-row="true"]')).toHaveLength(2);
  });

  it("searches all underlying tasks in the current All, selected, and Completed scopes", async () => {
    const common = { completed: false, priority: "normal" as const, schedulingType: "flexible" as const,
      createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" };
    const tasks = [
      ...Array.from({ length: 220 }, (_, index) => ({ ...common, id: `bulk-${index}`, title: `General task ${index}` })),
      { ...common, id: "robot", title: "Inspect robot number 42", notes: todoListMarker(personalTodoList("Work")) },
      { ...common, id: "done", title: "Inspect completed robot", completed: true },
    ];
    await render(tasks);
    const search = 'input[aria-label="Search tasks"]';
    await fill(search, "robot");
    expect(host.querySelector('[role="search"] [role="status"]')?.textContent).toBe("1 found");
    expect(host.querySelector('section[aria-label="Work list"]')?.textContent).toContain("Inspect robot number 42");
    expect(host.querySelector('section[aria-label="Personal list"]')?.hasAttribute("hidden")).toBe(true);
    expect(host.querySelectorAll('section[aria-label="Tasks"] [data-lifeos-task-row]')).toHaveLength(1);
    await chooseList(personalTodoList("Work"));
    expect(host.querySelector('[role="search"] [role="status"]')?.textContent).toBe("1 found");
    await fill(search, "General task");
    expect(host.querySelector('[role="search"] [role="status"]')?.textContent).toBe("No matches");
    const completed = [...host.querySelectorAll<HTMLButtonElement>('nav[aria-label="To do lists"] button')]
      .find(button => button.textContent?.startsWith("Completed"))!;
    await act(async () => completed.click());
    await fill(search, "completed robot");
    expect(host.querySelector('[role="search"] [role="status"]')?.textContent).toBe("1 found");
    expect(host.querySelector(".todo-mobile-completed")?.textContent).toContain("Inspect completed robot");
  });

  it("retains an unsent composer draft while global search hides its group", async () => {
    const common = { completed: false, priority: "normal" as const, schedulingType: "flexible" as const,
      createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" };
    await render([
      { ...common, id: "personal", title: "Call home" },
      { ...common, id: "course", title: "Submit mechanics notes", notes: todoListMarker("academic:phys") },
    ]);
    const composer = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')!;
    await fill('textarea[aria-label="Add task to Personal"]', "Unsaved personal draft");
    await fill('input[aria-label="Search tasks"]', "mechanics");
    expect(host.querySelector('section[aria-label="Personal list"]')?.hasAttribute("hidden")).toBe(true);
    await fill('input[aria-label="Search tasks"]', "");
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')).toBe(composer);
    expect(composer.value).toBe("Unsaved personal draft");
  });

  it("keeps an open title editor and its draft across list switching and search filtering", async () => {
    let rejectSave: ((error: Error) => void) | undefined;
    mutate.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectSave = reject; }));
    const common = { completed: false, priority: "normal" as const, schedulingType: "flexible" as const,
      createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" };
    await render([
      { ...common, id: "personal-edit", title: "Call home" },
      { ...common, id: "course-edit", title: "Study mechanics", notes: todoListMarker("academic:phys") },
    ]);
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Edit Call home"]')!.click());
    const draft = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Task name"]')!;
    await fill('textarea[aria-label="Task name"]', "Call home after work");
    await act(async () => host.querySelector<HTMLInputElement>('input[aria-label="Search tasks"]')!.focus());
    await fill('input[aria-label="Search tasks"]', "mechanics");
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Task name"]')).toBe(draft);
    await chooseList("academic:phys");
    expect(host.querySelector('section[aria-label="Personal list"]')?.hasAttribute("hidden")).toBe(true);
    await chooseList("personal");
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Task name"]')).toBe(draft);
    expect(draft.value).toBe("Call home after work");
    expect(mutate).toHaveBeenCalledTimes(1);
    await act(async () => { rejectSave?.(new Error("Offline")); await Promise.resolve(); });
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Task name"]')).toBe(draft);
    expect(draft.value).toBe("Call home after work");
  });

  it("hands task options to the shared detail sheet", async () => {
    await render([{ id: "move", title: "Call home", completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" }]);
    await newList("Calls");
    await click("All lists");
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Options for Call home"]')!.click());
    expect(openTask).toHaveBeenCalledWith("move");
    expect(mutate).not.toHaveBeenCalled();
    expect(host.querySelector("dialog")).toBeNull();
  });


  it("keeps list browsing from opening the task keyboard", async () => {
    await render();
    const menu = host.querySelector('nav[aria-label="To do lists"]')!;
    const course = [...menu.querySelectorAll("button")].find(button => button.textContent?.startsWith("PHYS 2325"))!;
    await act(async () => course.click());
    expect(host.querySelector('textarea[aria-label="Add task to PHYS 2325"]')).toBeTruthy();
    expect(document.activeElement).not.toBe(host.querySelector("textarea"));
  });

  it("keeps the list picker and heading focus in mobile mode on short landscape screens", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("orientation: landscape") || query === "(min-width: 721px)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    try {
      await render();
      const menu = host.querySelector('nav[aria-label="To do lists"]')!;
      const course = [...menu.querySelectorAll("button")].find(button => button.textContent?.startsWith("PHYS 2325"))!;
      await act(async () => course.click());
      expect(host.querySelector('section[aria-label="Personal list"]')?.hasAttribute("hidden")).toBe(true);
      expect(course.getAttribute("aria-pressed")).toBe("true");
      expect(scrollIntoView).toHaveBeenCalled();

      const heading = host.querySelector<HTMLButtonElement>('section[aria-label="PHYS 2325 list"] h2 button')!;
      await act(async () => heading.click());
      expect(host.querySelector('section[aria-label="Personal list"]')?.hasAttribute("hidden")).toBe(true);
    } finally {
      if (originalScrollIntoView) HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
      else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    }
  });


  it("retains a draft while visiting Completed and returning to Tasks", async () => {
    await render();
    await fill('textarea[aria-label="Add task to Personal"]', "Keep my draft");
    await act(async () => host.querySelector<HTMLElement>(".simple-todo-view_completedDocument summary")!.click());
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')?.value).toBe("Keep my draft");
  });

  it("creates personal lists from the toolbar, saves them across remounts, and queues each pasted task in its list", async () => {
    await render();
    await newList("Work");
    await newList("Shopping");
    expect(host.querySelectorAll("textarea").length).toBeGreaterThan(1);
    expect(host.querySelector('select[aria-label="Task list"]')).toBeNull();
    expect(host.querySelectorAll('textarea[aria-label^="Add task to"]').length).toBeGreaterThan(1);
    await newList("work");
    expect([...host.querySelectorAll('nav[aria-label="To do lists"] button')].filter(button => button.textContent?.startsWith("Work"))).toHaveLength(1);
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

  it("creates entries directly within a newly created class", async () => {
    await render();
    await newList("Research seminar", "academic");
    expect(host.querySelector('textarea[aria-label="Add task to Research seminar"]')).toBeTruthy();
    await fill('textarea[aria-label="Add task to Research seminar"]', "Prepare slides");
    await act(async () => host.querySelector('form[aria-label="Add tasks to Research seminar"]')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    const call = mutate.mock.calls[0] as unknown as [string, string, Partial<Task>];
    expect(call[2].notes).toMatch(/^LifeOS list: academic:name:Research%20seminar$/);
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

  it("says finished tasks are under Completed when only they keep a list from being removed", async () => {
    await render([{ id: "done", title: "Lab QC", notes: todoListMarker(personalTodoList("Research")), completed: true, priority: "normal", schedulingType: "flexible", createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" }]);
    await chooseList(personalTodoList("Research"));
    await act(async () => host.querySelector<HTMLElement>('summary[aria-label="Task options"]')!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Remove Research"]')!.click());
    expect(host.textContent).toContain("Research still has finished tasks. Move or delete them under Completed");
  });

  it("names a class made on another device, and typing that name again reuses it", async () => {
    const base = { completed: false, priority: "normal" as const, schedulingType: "flexible" as const, createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" };
    await render([
      { ...base, id: "new", title: "Lab", notes: todoListMarker("academic:name:%E6%95%B0%E5%AD%A6") },
      { ...base, id: "old", title: "Essay", notes: todoListMarker("academic:custom-organic-chem-mjk3x2a1") },
    ]);
    expect(host.querySelector('section[aria-label="数学 list"]')?.textContent).toContain("Lab");
    expect(host.querySelector('section[aria-label="Organic chem list"]')?.textContent).toContain("Essay");
    await newList("organic chem", "academic");
    await fill('textarea[aria-label="Add task to Organic chem"]', "Notes");
    await act(async () => host.querySelector('form[aria-label="Add tasks to Organic chem"]')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(mutate.mock.calls[0][2].notes).toBe(todoListMarker("academic:custom-organic-chem-mjk3x2a1"));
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


  it("offers a flat mobile list menu and in-section editors without dropdowns", async () => {
    await render();
    const menu = host.querySelector('nav[aria-label="To do lists"]')!;
    expect(menu).toBeTruthy();
    expect(menu.querySelectorAll("button").length).toBeGreaterThan(2);
    expect(menu.querySelector("select, details, summary")).toBeNull();
    expect(host.querySelectorAll('textarea[aria-label^="Add task to"]').length).toBeGreaterThan(1);
    const course = [...menu.querySelectorAll("button")].find(button => button.textContent?.startsWith("PHYS 2325"))!;
    await act(async () => course.click());
    expect(host.querySelector('section[aria-label="PHYS 2325 list"]')).toBeTruthy();
    expect(host.querySelector('section[aria-label="Personal list"]')?.hasAttribute("hidden")).toBe(true);
    expect(host.querySelector('textarea[aria-label="Add task to PHYS 2325"]')).toBeTruthy();
  });

  it("switches to completed through the menu rather than a dropdown", async () => {
    const base = { id: "completed-test", title: "Finished lab", completed: true, priority: "normal" as const, schedulingType: "flexible" as const, createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" };
    await render([base]);
    const menu = host.querySelector('nav[aria-label="To do lists"]')!;
    const completed = [...menu.querySelectorAll("button")].find(button => button.textContent?.startsWith("Completed"))!;
    await act(async () => completed.click());
    expect(host.querySelector('[data-mobile-completed="true"]')).toBeTruthy();
    expect(host.querySelector('.todo-mobile-completed')?.textContent).toContain("Finished lab");
    const all = [...menu.querySelectorAll("button")].find(button => button.textContent?.trim() === "All")!;
    await act(async () => all.click());
    expect(host.querySelector('[data-mobile-completed="true"]')).toBeNull();
  });

describe("document checklist editing", () => {
  const base = { id: "detail", title: "Assignment", completed: false, priority: "normal" as const, schedulingType: "flexible" as const, createdAt: "2026-10-05T12:00:00Z", updatedAt: "2026-10-05T12:00:00Z" };

  it("only prepares task details on an options press and leaves activation to click", async () => {
    const load = vi.fn();
    await render([base], 0, undefined, load);
    const options = host.querySelector<HTMLButtonElement>('button[aria-label="Options for Assignment"]')!;
    expect(load).not.toHaveBeenCalled();
    await act(async () => {
      options.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    });
    expect(load).toHaveBeenCalledOnce();
    expect(openTask).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
    await act(async () => options.click());
    expect(openTask).toHaveBeenCalledExactlyOnceWith("detail");
  });

  it("edits text directly and saves once on Enter without changing other fields", async () => {
    await render([{ ...base, notes: todoListMarker("academic:phys"), due: "2027-01-01T12:00:00Z" }]);
    const edit = host.querySelector<HTMLButtonElement>('button[aria-label="Edit Assignment"]')!;
    const date = edit.querySelector<HTMLElement>(".todo-task-due")!;
    expect(edit.getAttribute("aria-describedby")).toBe(date.id);
    await act(async () => date.click());
    expect(openTask).not.toHaveBeenCalled();
    await fill('textarea[aria-label="Task name"]', "Finish assignment");
    await act(async () => host.querySelector('textarea[aria-label="Task name"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    expect(mutate.mock.calls).toEqual([["update", "detail", { title: "Finish assignment" }]]);
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Options for Assignment"]')!.click());
    expect(openTask).toHaveBeenCalledWith("detail");
  });

  it("cancels an edit with Escape and saves a changed name on blur", async () => {
    await render([base]);
    await click("Assignment");
    await fill('textarea[aria-label="Task name"]', "Cancelled title");
    await act(async () => host.querySelector('textarea[aria-label="Task name"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(mutate).not.toHaveBeenCalled();
    await click("Assignment");
    await fill('textarea[aria-label="Task name"]', "Saved on blur");
    await act(async () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Task name"]')!.blur());
    expect(mutate).toHaveBeenCalledWith("update", "detail", { title: "Saved on blur" });
  });

  it("keeps a rename from another device when an open title editor closes unedited", async () => {
    await render([base]);
    await click("Assignment");
    await render([{ ...base, title: "Renamed on laptop" }]);
    await act(async () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Task name"]')!.blur());
    expect(mutate).not.toHaveBeenCalled();
    expect(host.querySelector("[data-lifeos-task-edit]")?.textContent).toBe("Renamed on laptop");
  });

  it("retains unsaved text after an error and retries without duplicating a task", async () => {
    await render([base]);
    mutate.mockRejectedValueOnce(new Error("Storage full"));
    await click("Assignment");
    await fill('textarea[aria-label="Task name"]', "Keep this edit");
    const enter = () => host.querySelector('textarea[aria-label="Task name"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await act(async () => { enter(); });
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Task name"]')!.value).toBe("Keep this edit");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Storage full");
    await act(async () => { enter(); });
    expect(mutate.mock.calls).toEqual([["update", "detail", { title: "Keep this edit" }], ["update", "detail", { title: "Keep this edit" }]]);
  });

  it("rejects blank titles and does not save unchanged titles", async () => {
    await render([base]);
    await click("Assignment");
    await fill('textarea[aria-label="Task name"]', "  ");
    await act(async () => host.querySelector('textarea[aria-label="Task name"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Give this task a name");
    expect(mutate).not.toHaveBeenCalled();
    await fill('textarea[aria-label="Task name"]', "Assignment");
    await act(async () => host.querySelector('textarea[aria-label="Task name"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    expect(mutate).not.toHaveBeenCalled();
    expect(host.querySelector('textarea[aria-label="Task name"]')).toBeNull();
  });

  it("shows open tasks together and keeps completed tasks in a collapsed disclosure", async () => {
    await render([base, { ...base, id: "old", title: "Old assignment", due: "2020-01-01T12:00:00Z", notes: todoListMarker("academic:phys") }, { ...base, id: "done", title: "Finished", completed: true }]);
    const documentSection = host.querySelector('section[aria-label="Tasks"]')!;
    expect(documentSection.querySelectorAll('[data-lifeos-task-row="true"]')).toHaveLength(2);
    expect(documentSection.textContent).not.toContain("Finished");
    const completed = host.querySelector<HTMLDetailsElement>(".simple-todo-view_completedDocument")!;
    expect(completed.open).toBe(false);
    expect(completed.querySelector("summary")?.textContent).toBe("Completed (1)");
    expect(completed.querySelector('[data-lifeos-task-row="true"]')).toBeNull();
    await act(async () => {
      completed.open = true;
      completed.dispatchEvent(new Event("toggle"));
    });
    expect(completed.querySelectorAll('[data-lifeos-task-row="true"]')).toHaveLength(1);
    expect(completed.textContent).toContain("Finished");
    expect(host.querySelector('[aria-label="Task deadlines"]')).toBeNull();
    expect(host.querySelector('[role="tablist"]')).toBeNull();
  });

  it("exposes a Tasks region without introducing a nested main landmark", async () => {
    await render();
    const workspace = document.createElement("main");
    workspace.setAttribute("aria-label", "LifeOS workspace");
    host.replaceWith(workspace);
    workspace.append(host);
    try {
      expect(workspace.querySelectorAll("main")).toHaveLength(0);
      expect(workspace.querySelector('section[aria-label="Tasks"]')).toBeTruthy();
    } finally {
      workspace.replaceWith(host);
    }
  });

  it("keeps the overdue date visible so late tasks can be scanned quickly", async () => {
    await render([{ ...base, due: "2020-01-01T12:00:00Z" }]);
    expect(host.querySelector('.todo-task-due')?.textContent).toBe("Overdue · Jan 1, 2020");
  });
});
