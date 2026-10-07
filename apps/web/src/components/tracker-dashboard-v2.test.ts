import { describe, expect, it } from "vitest";
import { recurringDueState } from "@/lib/trackers/tracker-model";

type RecurringTracker = Parameters<typeof recurringDueState>[0];

function tracker(overrides: Partial<RecurringTracker> = {}): RecurringTracker {
  return {
    id: "weekly-task",
    name: "Weekly task",
    category: "Life",
    type: "lastDone",
    intervalDays: 7,
    logs: {},
    ...overrides,
  };
}

describe("recurringDueState", () => {
  it("does not mark a never-logged weekly task due before its scheduled day", () => {
    const result = recurringDueState(tracker({ scheduleDays: [6] }), new Date("2026-08-28T12:00:00"));

    expect(result).toMatchObject({ kind: "not-due", label: "Due tomorrow" });
  });

  it("marks a scheduled task due on its planned day", () => {
    const result = recurringDueState(tracker({ scheduleDays: [6] }), new Date("2026-08-29T12:00:00"));

    expect(result).toMatchObject({ kind: "due-today", label: "Due today" });
  });

  it("reports genuinely overdue intervals with the number of overdue days", () => {
    const result = recurringDueState(tracker({ lastDone: "2026-08-20" }), new Date("2026-08-29T12:00:00"));

    expect(result).toMatchObject({ kind: "overdue", label: "2d overdue" });
  });

  it("keeps recently completed recurring tasks out of attention", () => {
    const result = recurringDueState(tracker({ lastDone: "2026-08-28" }), new Date("2026-08-29T12:00:00"));

    expect(result).toMatchObject({ kind: "not-due", label: "Due in 6d" });
  });

  it("starts a custom recurring task interval from its creation date", () => {
    const result = recurringDueState(tracker({ createdAt: "2026-08-29" }), new Date("2026-08-29T12:00:00"));

    expect(result).toMatchObject({ kind: "not-due", label: "Due in 7d" });
  });
});

