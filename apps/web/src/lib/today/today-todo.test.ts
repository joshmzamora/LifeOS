import type { Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { tasksForTodayView, todoDueMeta } from "./today-todo";

const NOW = new Date("2026-08-18T23:15:00-05:00");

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

describe("Today to-do list", () => {
  it("shows every open task on Today, including undated work", () => {
    const result = tasksForTodayView([
      task("undated"),
      task("tomorrow", { due: "2026-08-19T23:59:00-05:00" }),
      task("done", { completed: true }),
    ], NOW, NOW);

    expect(result.map((item) => item.id)).toEqual(["tomorrow", "undated"]);
  });

  it("scopes another day to tasks due on that date", () => {
    const selected = new Date("2026-08-20T12:00:00-05:00");
    const result = tasksForTodayView([
      task("undated"),
      task("thursday", { due: "2026-08-20T18:00:00-05:00" }),
      task("friday", { due: "2026-08-21T18:00:00-05:00" }),
    ], selected, NOW);

    expect(result.map((item) => item.id)).toEqual(["thursday"]);
  });

  it("orders dated tasks before anytime tasks and uses priority as a tie-breaker", () => {
    const sameDue = "2026-08-18T23:59:00-05:00";
    const result = tasksForTodayView([
      task("anytime"),
      task("low", { due: sameDue, priority: "low" }),
      task("high", { due: sameDue, priority: "high" }),
    ], NOW, NOW);

    expect(result.map((item) => item.id)).toEqual(["high", "low", "anytime"]);
  });

  it("labels overdue, today, tomorrow, and undated tasks clearly", () => {
    expect(todoDueMeta(task("past", { due: "2026-08-17T23:59:00-05:00" }), NOW)).toEqual({ label: "Overdue", tone: "overdue" });
    expect(todoDueMeta(task("today", { due: "2026-08-18T23:59:00-05:00" }), NOW)).toEqual({ label: "Today", tone: "today" });
    expect(todoDueMeta(task("tomorrow", { due: "2026-08-19T23:59:00-05:00" }), NOW)).toEqual({ label: "Tomorrow", tone: "upcoming" });
    expect(todoDueMeta(task("anytime"), NOW)).toEqual({ label: "Anytime", tone: "anytime" });
  });
});
