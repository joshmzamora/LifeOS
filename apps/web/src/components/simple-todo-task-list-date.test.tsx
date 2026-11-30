/** @vitest-environment jsdom */
import type { Task } from "@lifeos/core";
import { Activity, act, createElement, memo } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SimpleTodoTaskList } from "./simple-todo-task-list";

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

it("renders a long list in batches and preserves a mounted rename while the tail arrives", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const items = Array.from({ length: 240 }, (_, index) => ({ ...task, id: "task-" + index, title: "Task " + index }));
  try {
    act(() => root.render(<SimpleTodoTaskList {...props} items={items} />));
    expect(host.querySelectorAll("[data-lifeos-task-row]")).toHaveLength(40);
    act(() => host.querySelector<HTMLButtonElement>('[data-lifeos-task-edit]')!.click());
    const draft = host.querySelector("textarea")!;
    expect(draft.value).toBe("Task 0");
    for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(32));
    expect(host.querySelectorAll("[data-lifeos-task-row]")).toHaveLength(240);
    expect(host.querySelector("textarea")).toBe(draft);
    expect(host.textContent).toContain("Task 239");
  } finally { act(() => root.unmount()); }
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
  const root = createRoot(host);
  const render = (mode: "visible" | "hidden") => <Activity mode={mode}><StableTodoTaskList {...props} /></Activity>;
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
