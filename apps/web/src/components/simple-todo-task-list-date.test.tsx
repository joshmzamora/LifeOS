/** @vitest-environment jsdom */
import type { Task } from "@lifeos/core";
import { Activity, act, createElement, memo } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SimpleTodoTaskList, createTaskSearchIndex, taskMatchesFullSearch } from "./simple-todo-task-list";

const due = new Date(2026, 10, 14, 12).toISOString();
const task = {
  id: "lab-report",
  title: "Lab report",
  due,
  completed: false,
  priority: "normal",
  schedulingType: "flexible",
  createdAt: due,
  updatedAt: due,
} satisfies Task;

const props = {
  items: [task],
  completingIds: new Set<string>(),
  draggingId: null,
  onToggleTask: vi.fn(),
  onDraggingChange: vi.fn(),
  onMoveTask: vi.fn(async () => {}),
  onSelectTask: vi.fn(),
  onRenameTask: vi.fn(async () => {}),
};
const StableTodoTaskList = memo(SimpleTodoTaskList);

it("keeps a long list windowed while preserving an offscreen rename draft", () => {
  const host = document.createElement("div");
  host.className = "workspace";
  Object.defineProperty(host, "clientHeight", { configurable: true, value: 640 });
  Object.defineProperty(host, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640, toJSON: () => ({}) }) });
  host.scrollTo = vi.fn();
  const root = createRoot(host);
  const items = Array.from({ length: 240 }, (_, index) => ({ ...task, id: "task-" + index, title: "Task " + index }));
  try {
    act(() => root.render(<SimpleTodoTaskList {...props} items={items} />));
    expect(host.querySelectorAll("[data-lifeos-task-row]").length).toBeLessThan(240);
    expect(host.querySelectorAll("[data-lifeos-task-row]").length).toBeGreaterThan(0);
    act(() => host.querySelector<HTMLButtonElement>('[data-lifeos-task-edit]')!.click());
    const draft = host.querySelector("textarea")!;
    expect(draft.value).toBe("Task 0");
    host.scrollTop = 12_000;
    act(() => host.dispatchEvent(new Event("scroll")));
    expect(host.textContent).toContain("Task 239");
    expect(host.querySelector("textarea")).toBe(draft);
    expect(host.querySelectorAll("[data-lifeos-task-row]").length).toBeLessThan(240);
    expect(host.querySelectorAll("[data-lifeos-task-row]").length).toBeLessThan(240);
    expect(host.querySelector("textarea")).toBe(draft);
  } finally { act(() => root.unmount()); }
});

it("keeps a new name when another device finishes the task while it is typed, but not after Escape", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const rename = async (value: string, key?: string) => {
    props.onRenameTask.mockClear();
    await act(async () => root.render(<SimpleTodoTaskList {...props} />));
    await act(async () => host.querySelector<HTMLButtonElement>("[data-lifeos-task-edit]")!.click());
    const input = host.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      if (key) input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
    await act(async () => root.render(<SimpleTodoTaskList {...props} items={[]} />));
  };
  try {
    await rename("Lab report, part 2");
    expect(props.onRenameTask).toHaveBeenCalledExactlyOnceWith("lab-report", "Lab report, part 2");
    await rename("Not this", "Escape");
    expect(props.onRenameTask).not.toHaveBeenCalled();
    await rename("Lab report");
    expect(props.onRenameTask).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

it("finds a task by the due date shown on its row, not the next UTC day", () => {
  const originalTimeZone = process.env.TZ;
  process.env.TZ = "America/Chicago";
  try {
    // Task details saves the end of the chosen local day.
    const evening = { ...task, due: new Date(2026, 10, 14, 23, 59, 59).toISOString() };
    expect(evening.due).toMatch(/^2026-11-15/);
    expect(taskMatchesFullSearch(evening, ["2026-11-14"])).toBe(true);
    expect(taskMatchesFullSearch(evening, ["nov", "14"])).toBe(true);
    expect(taskMatchesFullSearch(evening, ["2026-11-15"])).toBe(false);
    expect(taskMatchesFullSearch({ ...task, due: undefined }, ["nov"])).toBe(false);
  } finally {
    if (originalTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimeZone;
  }
});

it("searches and renders an offscreen task without mounting the full list", () => {
  const host = document.createElement("div");
  host.className = "workspace";
  Object.defineProperty(host, "clientHeight", { configurable: true, value: 640 });
  Object.defineProperty(host, "getBoundingClientRect", { configurable: true, value: () => ({ top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640 }) });
  host.scrollTo = vi.fn();
  const root = createRoot(host);
  const items = Array.from({ length: 1200 }, (_, index) => ({ ...task, id: `task-${index}`, title: `Task ${index}` }));
  try {
    act(() => root.render(<SimpleTodoTaskList {...props} items={items} searchQuery="Task 1199" />));
    expect(host.querySelectorAll("[data-lifeos-task-row]")).toHaveLength(1);
    expect(host.querySelector("[data-task-id]")?.getAttribute("data-task-id")).toBe("task-1199");
    act(() => root.render(<SimpleTodoTaskList {...props} items={items} searchQuery="" />));
    expect(host.querySelectorAll("[data-lifeos-task-row]").length).toBeLessThan(1200);
    act(() => root.render(<SimpleTodoTaskList {...props} items={items} searchQuery="nothing fits" />));
    // The view reports "No matches" once; individual lists render no rows.
    expect(host.querySelectorAll("[data-lifeos-task-row]")).toHaveLength(0);
  } finally { act(() => root.unmount()); }
});

it("keeps DOM bounded during drag and moves across rows with correct forward and reverse tab focus", () => {
  const host = document.createElement("div");
  host.className = "workspace";
  document.body.append(host);
  Object.defineProperty(host, "clientHeight", { configurable: true, value: 640 });
  Object.defineProperty(host, "scrollHeight", { configurable: true, value: 1200 * 48 });
  Object.defineProperty(host, "getBoundingClientRect", { configurable: true, value: () => ({ top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640 }) });
  // jsdom has no layout engine; otherwise every measured row reports 0px
  // height and TanStack keeps mounting more rows to fill the fake viewport.
  // Model actual CSS row dimensions rather than loosening the test timeout.
  const originalHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")?.get;
  const measureRow = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.matches("li[data-lifeos-task-row]") ? 48 : (originalHeight?.call(this) ?? 0);
  });
  host.scrollTo = vi.fn();
  const root = createRoot(host);
  let indexedReads = 0;
  const items = new Proxy(Array.from({ length: 1200 }, (_, index) => ({ ...task, id: `task-${index}`, title: `Task ${index}` })), {
    get(target, key, receiver) {
      if (typeof key === "string" && /^(0|[1-9]\d*)$/.test(key)) indexedReads++;
      return Reflect.get(target, key, receiver);
    },
  });
  try {
    act(() => root.render(<SimpleTodoTaskList {...props} items={items} draggingId="task-0" list="personal" />));
    expect(host.querySelectorAll("[data-lifeos-task-row]").length).toBeLessThan(1200);
    expect(host.querySelectorAll("[data-lifeos-task-row]").length).toBeLessThan(100);
    indexedReads = 0;
    const first = host.querySelector<HTMLElement>('[data-task-id="task-0"]')!;
    const firstOptions = first.querySelector<HTMLButtonElement>('button[aria-label^="Options for"]')!;
    act(() => firstOptions.focus());
    // Merely focusing a mounted row does not invalidate every keyed position.
    // Scrolling to mount a new row later legitimately measures the new region.
    expect(indexedReads).toBeLessThan(300);
    act(() => firstOptions.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
    const second = host.querySelector<HTMLElement>('[data-task-id="task-1"]')!;
    expect(second).toBeTruthy();
    const secondCheck = second.querySelector<HTMLButtonElement>('button[aria-label^="Mark"]')!;
    expect(document.activeElement).toBe(secondCheck);
    act(() => secondCheck.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(firstOptions);
    // Spacer drops can target a virtual row using its offset without all rows mounted.
    const ul = host.querySelector("ul")!;
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "clientY", { value: 120 });
    Object.defineProperty(drop, "dataTransfer", { value: { getData: () => "task-0" } });
    act(() => ul.dispatchEvent(drop));
    // A 120px drop lands on row 2 with real 48px item measurements. The
    // previous undefined target was an artifact of every jsdom row sizing to 0.
    expect(props.onMoveTask).toHaveBeenCalledWith("task-0", "personal", "task-2");
  } finally {
    act(() => root.unmount());
    measureRow.mockRestore();
    host.remove();
  }
});

it("focuses adjacent mounted controls synchronously without a virtual scroll command", () => {
  const host = document.createElement("div");
  host.className = "workspace";
  document.body.append(host);
  Object.defineProperty(host, "clientHeight", { configurable: true, value: 640 });
  Object.defineProperty(host, "getBoundingClientRect", { configurable: true, value: () => ({
    top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640,
  }) });
  const scrollTo = vi.fn();
  host.scrollTo = scrollTo;
  const root = createRoot(host);
  const items = Array.from({ length: 5 }, (_, index) => ({ ...task, id: `item-${index}`, title: `Item ${index}` }));
  try {
    act(() => root.render(<SimpleTodoTaskList {...props} items={items} />));
    const firstOptions = host.querySelector<HTMLButtonElement>('[data-task-id="item-0"] button[aria-label^="Options"]')!;
    const secondCheck = host.querySelector<HTMLButtonElement>('[data-task-id="item-1"] button[aria-label^="Mark"]')!;
    scrollTo.mockClear();
    act(() => firstOptions.focus());
    act(() => firstOptions.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(secondCheck);
    act(() => secondCheck.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(firstOptions);
    expect(scrollTo).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

it("restores the same visible task after a live snapshot inserts a row above it", () => {
  const host = document.createElement("div");
  host.className = "workspace";
  Object.defineProperty(host, "clientHeight", { configurable: true, value: 640 });
  // jsdom has no layout engine; TanStack reads scrollHeight to clamp scrollToOffset.
  Object.defineProperty(host, "scrollHeight", { configurable: true, value: 321 * 48 });
  Object.defineProperty(host, "getBoundingClientRect", { configurable: true, value: () => ({
    top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640,
  }) });
  const scrollTo = vi.fn();
  host.scrollTo = scrollTo;
  const root = createRoot(host);
  const items = Array.from({ length: 320 }, (_, index) => ({ ...task, id: `task-${index}`, title: `Task ${index}` }));
  try {
    act(() => root.render(<SimpleTodoTaskList {...props} items={items} />));
    host.scrollTop = 960;
    act(() => host.dispatchEvent(new Event("scroll")));
    scrollTo.mockClear();
    act(() => root.render(<SimpleTodoTaskList {...props} items={[{ ...task, id: "new-task", title: "New" }, ...items]} />));
    expect(scrollTo).toHaveBeenCalled();
    expect(scrollTo.mock.calls[0]?.[0]?.top).toBeGreaterThan(960);
    expect(host.querySelectorAll("[data-lifeos-task-row]").length).toBeLessThan(321);
  } finally { act(() => root.unmount()); }
});

it("keeps the visible row in place when an earlier list changes the scroll margin", () => {
  const host = document.createElement("div");
  host.className = "workspace";
  document.body.append(host);
  Object.defineProperty(host, "clientHeight", { configurable: true, value: 640 });
  Object.defineProperty(host, "scrollHeight", { configurable: true, value: 400 * 48 + 400 });
  Object.defineProperty(host, "getBoundingClientRect", { configurable: true, value: () => ({
    top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640,
  }) });
  let listTop = 200;
  const originalRect = HTMLElement.prototype.getBoundingClientRect;
  const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.matches("li[data-lifeos-task-row]")) return {
      top: 0, left: 0, right: 420, bottom: 48, width: 420, height: 48,
    } as DOMRect;
    if (this.matches("ul.simple-todo-view_list")) {
      const top = listTop - host.scrollTop;
      return { top, left: 0, right: 420, bottom: top + 400 * 48, width: 420, height: 400 * 48 } as DOMRect;
    }
    return originalRect.call(this);
  });
  // The layout, which a slide into place doesn't change.
  const offsetSpy = vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) { return this.matches("ul.simple-todo-view_list") ? listTop : 0; });
  const scrollTo = vi.fn();
  host.scrollTo = scrollTo;
  const root = createRoot(host);
  const items = Array.from({ length: 400 }, (_, index) => ({ ...task, id: `task-${index}`, title: `Task ${index}` }));
  try {
    act(() => root.render(<SimpleTodoTaskList {...props} items={items} />));
    const list = host.querySelector("ul")!;
    expect(list.matches("ul.simple-todo-view_list")).toBe(true);
    host.scrollTop = 960;
    act(() => host.dispatchEvent(new Event("scroll")));
    scrollTo.mockClear();
    listTop = 260;
    expect(list.getBoundingClientRect().top).toBe(-700);
    act(() => window.dispatchEvent(new Event("resize")));
    expect(host.scrollTop).toBe(1020);
  } finally {
    act(() => root.unmount());
    rectSpy.mockRestore();
    offsetSpy.mockRestore();
    host.remove();
  }
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 14, 23, 59));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("refreshes the overdue state and label on a mounted list at local midnight", () => {
  const host = document.createElement("div");
  host.className = "workspace";
  Object.defineProperty(host, "clientHeight", { configurable: true, value: 640 });
  Object.defineProperty(host, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640, toJSON: () => ({}) }) });
  host.scrollTo = vi.fn();
  const root = createRoot(host);
  try {
    act(() => { root.render(createElement(SimpleTodoTaskList, props)); });
    expect(host.querySelector(".todo-task-due")?.textContent).toBe("Today");
    expect(host.querySelector("[data-due-state]")?.getAttribute("data-due-state")).toBe("today");

    act(() => { vi.advanceTimersByTime(2 * 60_000); });
    expect(host.querySelector(".todo-task-due")?.textContent).toBe("Overdue · Nov 14");
    expect(host.querySelector("[data-due-state]")?.getAttribute("data-due-state")).toBe("overdue");
  } finally {
    act(() => { root.unmount(); });
  }
});

it("updates labels on React Activity reveal without needing a focus or visibility event", () => {
  const host = document.createElement("div");
  host.className = "workspace";
  Object.defineProperty(host, "clientHeight", { configurable: true, value: 640 });
  Object.defineProperty(host, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640, toJSON: () => ({}) }) });
  host.scrollTo = vi.fn();
  const root = createRoot(host);
  const render = (mode: "visible" | "hidden") => <Activity mode={mode}><StableTodoTaskList {...props} items={mode === "visible" ? [...props.items] : props.items} /></Activity>;
  try {
    act(() => { root.render(render("visible")); });
    expect(host.querySelector(".todo-task-due")?.textContent).toBe("Today");
    act(() => { root.render(render("hidden")); });

    vi.setSystemTime(new Date(2026, 10, 15, 0, 1));
    act(() => { root.render(render("visible")); });
    expect(host.querySelector(".todo-task-due")?.textContent).toBe("Overdue · Nov 14");
  } finally {
    act(() => { root.unmount(); });
  }
});

it("rechecks the date on iPhone foregrounding after suspended timers", () => {
  const host = document.createElement("div");
  host.className = "workspace";
  Object.defineProperty(host, "clientHeight", { configurable: true, value: 640 });
  Object.defineProperty(host, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640, toJSON: () => ({}) }) });
  host.scrollTo = vi.fn();
  const root = createRoot(host);
  try {
    act(() => { root.render(createElement(SimpleTodoTaskList, props)); });
    expect(host.querySelector(".todo-task-due")?.textContent).toBe("Today");

    // Advancing the clock alone simulates the throttled timer in a sleeping tab.
    vi.setSystemTime(new Date(2026, 10, 15, 0, 1));
    expect(host.querySelector(".todo-task-due")?.textContent).toBe("Today");
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(host.querySelector(".todo-task-due")?.textContent).toBe("Overdue · Nov 14");
  } finally {
    act(() => { root.unmount(); });
  }
});

it("shares one midnight timer across multiple task lists", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const setTimeout = vi.spyOn(window, "setTimeout");
  try {
    act(() => {
      root.render(createElement("div", null,
        createElement(SimpleTodoTaskList, { ...props, items: [task] }),
        createElement(SimpleTodoTaskList, { ...props, items: [{ ...task, id: "another" }] }),
      ));
    });
    expect(setTimeout).toHaveBeenCalledTimes(1);
  } finally {
    act(() => { root.unmount(); });
  }
});

it("shares search results across counts and rows and refreshes renamed tasks", () => {
  const index = createTaskSearchIndex();
  const search = index(["lab"]);
  const original = [{ ...task, notes: "LifeOS list: hidden\nFinish figures" }];
  const first = search(original);
  expect(first).toEqual(original);
  expect(search(original)).toBe(first);
  const renamed = [{ ...original[0], title: "New title" }];
  expect(search(renamed)).toEqual([]);
  expect(index(["figures"])(renamed)).toEqual(renamed);
  expect(index(["hidden"])(original)).toEqual([]);
  expect(index([])(renamed)).toBe(renamed);
});
