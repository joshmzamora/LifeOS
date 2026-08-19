import type { Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  filterTodoTasks,
  groupTodoTasks,
  sortTodoTasks,
  todoBucket,
  todoCounts,
  todoDueLabel,
} from "./todo-view-model";

const NOW = new Date("2026-08-18T23:30:00-05:00");

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

describe("todo view model", () => {
  it("classifies tasks into useful native-list buckets", () => {
    expect(todoBucket(task("past", { due: "2026-08-17T23:59:00-05:00" }), NOW)).toBe("overdue");
    expect(todoBucket(task("today", { due: "2026-08-18T23:59:00-05:00" }), NOW)).toBe("today");
    expect(todoBucket(task("future", { due: "2026-08-20T23:59:00-05:00" }), NOW)).toBe("upcoming");
    expect(todoBucket(task("anytime"), NOW)).toBe("anytime");
    expect(todoBucket(task("done", { completed: true }), NOW)).toBe("completed");
  });

  it("treats overdue work as part of the Today smart filter", () => {
    const result = filterTodoTasks([
      task("past", { due: "2026-08-17T23:59:00-05:00" }),
      task("today", { due: "2026-08-18T23:59:00-05:00" }),
      task("future", { due: "2026-08-20T23:59:00-05:00" }),
      task("done", { completed: true }),
    ], "today", "", NOW);
    expect(result.map((item) => item.id)).toEqual(["past", "today"]);
  });

  it("searches task titles and notes", () => {
    const result = filterTodoTasks([
      task("calc", { title: "Finish calculus", notes: "WebAssign set" }),
      task("gym", { title: "Go lift", notes: "Upper day" }),
    ], "open", "webassign", NOW);
    expect(result.map((item) => item.id)).toEqual(["calc"]);
  });

  it("smart-sorts overdue and today work before upcoming and anytime tasks", () => {
    const result = sortTodoTasks([
      task("anytime"),
      task("upcoming", { due: "2026-08-20T23:59:00-05:00", priority: "high" }),
      task("today-low", { due: "2026-08-18T23:59:00-05:00", priority: "low" }),
      task("today-high", { due: "2026-08-18T23:59:00-05:00", priority: "high" }),
      task("overdue", { due: "2026-08-17T23:59:00-05:00" }),
    ], "smart", NOW);
    expect(result.map((item) => item.id)).toEqual(["overdue", "today-high", "today-low", "upcoming", "anytime"]);
  });

  it("groups and counts the full task workspace", () => {
    const tasks = [
      task("past", { due: "2026-08-17T23:59:00-05:00" }),
      task("today", { due: "2026-08-18T23:59:00-05:00" }),
      task("future", { due: "2026-08-20T23:59:00-05:00" }),
      task("anytime"),
      task("done", { completed: true }),
    ];
    expect(groupTodoTasks(tasks, NOW).map((group) => group.id)).toEqual(["overdue", "today", "upcoming", "anytime", "completed"]);
    expect(todoCounts(tasks, NOW)).toEqual({ open: 4, today: 2, upcoming: 1, anytime: 1, completed: 1 });
  });

  it("uses compact due labels", () => {
    expect(todoDueLabel(task("today", { due: "2026-08-18T23:59:00-05:00" }), NOW)).toBe("Today");
    expect(todoDueLabel(task("tomorrow", { due: "2026-08-19T23:59:00-05:00" }), NOW)).toBe("Tomorrow");
    expect(todoDueLabel(task("later", { due: "2026-08-24T23:59:00-05:00" }), NOW)).toBe("Aug 24");
  });
});
