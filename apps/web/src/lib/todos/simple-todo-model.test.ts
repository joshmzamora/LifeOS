import type { Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  buildTodoTaskModel,
  todoDueState,
  todoListMarker,
  todoMatchesFocus,
  todoOpenSummary,
  todoPlacedNotes,
  todoTaskList,
  personalTodoList,
  personalTodoListNames,
  todoTasksInList,
} from "./simple-todo-model";

function task(id: string, patch: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    completed: false,
    priority: "normal",
    schedulingType: "flexible",
    createdAt: "2026-10-01T12:00:00.000Z",
    updatedAt: "2026-10-01T12:00:00.000Z",
    ...patch,
  };
}

describe("simple todo model", () => {
  it("counts deadline filters in the same task scope as the rendered lists", () => {
    const now = new Date(2026, 9, 8, 12).getTime();
    const due = new Date(2026, 9, 7, 12).toISOString();
    const tasks = [
      task("personal", { due }),
      task("class", { due, notes: todoListMarker("academic:old-class") }),
      task("unknown", { due, notes: "LifeOS list: legacy-calendar" }),
      task("done", { due, completed: true }),
    ];
    expect(tasks.filter(item => todoMatchesFocus(item, "all", now)).length).toBe(buildTodoTaskModel(tasks).openCount);
    expect(tasks.filter(item => todoMatchesFocus(item, "overdue", now)).map(item => item.id)).toEqual(["personal", "class"]);
    expect(todoTaskList(tasks[2])).toBeNull();
  });
  it("keeps named personal lists separate and recovers their names from synced tasks", () => {
    const list = personalTodoList("  Work & research 🛠  ");
    const tasks = [task("default"), task("work", { notes: todoListMarker(list) }), task("done", { notes: todoListMarker(list), completed: true })];
    const model = buildTodoTaskModel(tasks);
    expect(model.personal.map(item => item.id)).toEqual(["default"]);
    expect(todoTasksInList(model, list).map(item => item.id)).toEqual(["work"]);
    expect(model.personalOpenCount).toBe(2);
    expect(model.openCount).toBe(2);
    expect(model.completed.map(item => item.id)).toEqual(["done"]);
    expect(personalTodoListNames(tasks, ["Shopping"])).toEqual(["Shopping", "Work & research 🛠"]);
    expect(todoTaskList(task("empty", { notes: "LifeOS list: personal:" }))).toBeNull();
  });

  it("keeps unmarked legacy tasks personal and recognizes academic lists", () => {
    expect(todoTaskList(task("plain"))).toBe("personal");
    expect(todoTaskList(task("personal", { notes: todoListMarker("personal") }))).toBe("personal");
    expect(todoTaskList(task("physics", { notes: todoListMarker("academic:phys-2325") }))).toBe("academic:phys-2325");
    expect(todoTaskList(task("future", { notes: "LifeOS list: someday" }))).toBeNull();
  });

  it("rewrites list and order metadata without deleting human notes", () => {
    const notes = todoPlacedNotes(task("a", {
      notes: "LifeOS list: academic:old\nLifeOS order: 500\nBring calculator",
    }), "personal", 2000);

    expect(notes).toBe("LifeOS list: personal\nLifeOS order: 2000\nBring calculator");
  });

  it("builds one deterministic model for personal, class, and completed tasks", () => {
    const model = buildTodoTaskModel([
      task("later", { priority: "low" }),
      task("first", { notes: "LifeOS list: personal\nLifeOS order: 1000" }),
      task("physics", { notes: "LifeOS list: academic:phys-2325" }),
      task("done", { completed: true, completedAt: "2026-10-03T12:00:00.000Z" }),
      task("unknown", { notes: "LifeOS list: future-list" }),
    ]);

    expect(model.personal.map(item => item.id)).toEqual(["first", "later"]);
    expect(model.academic.get("phys-2325")?.map(item => item.id)).toEqual(["physics"]);
    expect(model.completed.map(item => item.id)).toEqual(["done"]);
    expect(model.openCount).toBe(3);
    expect(model.personalOpenCount).toBe(2);
    expect(model.academicOpenCount).toBe(1);
  });

  it("classifies due dates relative to the caller-provided day", () => {
    const now = new Date(2026, 9, 4, 12, 0, 0).getTime();
    expect(todoDueState(task("none"), now)).toBe("none");
    expect(todoDueState(task("late", { due: new Date(2026, 9, 3, 23, 0, 0).toISOString() }), now)).toBe("overdue");
    expect(todoDueState(task("today", { due: new Date(2026, 9, 4, 18, 0, 0).toISOString() }), now)).toBe("today");
    expect(todoDueState(task("next", { due: new Date(2026, 9, 5, 9, 0, 0).toISOString() }), now)).toBe("upcoming");
  });

  it("summarizes open, overdue and due-today tasks without completed or unknown-list tasks", () => {
    const now = new Date(2026, 9, 4, 12, 0, 0).getTime();
    const tasks = [
      task("plain"),
      task("late", { due: new Date(2026, 9, 3, 23, 0, 0).toISOString() }),
      task("today", { due: new Date(2026, 9, 4, 18, 0, 0).toISOString(), notes: todoListMarker("academic:course") }),
      task("next", { due: new Date(2026, 9, 5, 9, 0, 0).toISOString() }),
      task("done-late", { due: new Date(2026, 9, 1, 9, 0, 0).toISOString(), completed: true }),
      task("unknown", { due: new Date(2026, 9, 1, 9, 0, 0).toISOString(), notes: "LifeOS list: future:thing" }),
    ];
    expect(todoOpenSummary(tasks, now)).toEqual({ open: 4, overdue: 1, today: 1 });
    expect(todoOpenSummary([], now)).toEqual({ open: 0, overdue: 0, today: 0 });
  });
});
