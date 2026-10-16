import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LifeOSSnapshot } from "@lifeos/core";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { WeekView } from "./week-view";

const CREATED_AT = "2026-09-14T12:00:00.000Z";

const SNAPSHOT: LifeOSSnapshot = {
  schemaVersion: 2,
  events: [],
  routines: [],
  tasks: [
    {
      id: "task-due",
      title: "Submit lab report",
      due: "2026-09-16T23:59:59.999Z",
      estimatedMinutes: 45,
      priority: "high",
      schedulingType: "flexible",
      completed: false,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    },
  ],
  workSessions: [
    {
      id: "session-1",
      taskId: "task-due",
      plannedStart: "2026-09-16T15:00:00.000Z",
      plannedEnd: "2026-09-16T15:45:00.000Z",
      status: "planned",
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
      planFingerprint: "plan",
      planningWindow: { start: "2026-09-16T13:00:00.000Z", end: "2026-09-16T22:00:00.000Z" },
      chunk: { index: 0, count: 1, plannedMinutes: 45 },
      schedulerReason: "Test session",
      provenance: { kind: "scheduler" },
    },
  ],
};

describe("Calendar and To Do integration", () => {
  it("preserves the selected weekday across week navigation with either week start", () => {
    for (const weekStartsOn of [0, 1] as const) {
      const markup = renderToStaticMarkup(createElement(WeekView, {
        data: SNAPSHOT,
        anchorDate: new Date(2026, 9, 14, 12),
        selectedDate: new Date(2026, 9, 5, 12),
        onChangeAnchor: vi.fn(),
        onSelectDate: vi.fn(),
        onAddTask: vi.fn(),
        onEditEvent: vi.fn(),
        preferences: { ...DEFAULT_PREFERENCES, weekStartsOn },
      }));
      expect(markup).toMatch(/aria-pressed="true" aria-label="Select Monday, October 12"/);
    }
  });

  it("keeps linked class work in the default phone schedule even without a due date", () => {
    const selectedDate = new Date(2026, 8, 16, 12);
    const markup = renderToStaticMarkup(createElement(WeekView, {
      data: { ...SNAPSHOT, workSessions: [], tasks: [{ ...SNAPSHOT.tasks[0], due: undefined, notes: "Class: PHYS 2325" }], events: [{
        id: "physics", title: "PHYS 2325", start: new Date(2026, 8, 16, 10).toISOString(), end: new Date(2026, 8, 16, 11).toISOString(),
        category: "Class", schedulingType: "fixed", createdAt: CREATED_AT, updatedAt: CREATED_AT,
      }] },
      anchorDate: selectedDate, selectedDate,
      onChangeAnchor: vi.fn(), onSelectDate: vi.fn(), onAddTask: vi.fn(), onEditEvent: vi.fn(), preferences: DEFAULT_PREFERENCES,
    }));
    const agenda = markup.slice(markup.indexOf('aria-label="Agenda for'), markup.indexOf('</section>', markup.indexOf('aria-label="Agenda for')));
    expect(markup).toContain('data-phone-calendar-view="agenda"');
    expect(agenda).toContain("Submit lab report");
    expect(agenda).toContain("<span>Task</span>");
  });

  it("renders one shared task as a due item and planned time block while the task rail stays opt-in", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-16T12:00:00.000Z"));
    const markup = renderToStaticMarkup(createElement(WeekView, {
      data: SNAPSHOT,
      anchorDate: new Date("2026-09-16T12:00:00.000Z"),
      selectedDate: new Date("2026-09-16T12:00:00.000Z"),
      onChangeAnchor: vi.fn(),
      onSelectDate: vi.fn(),
      onAddTask: vi.fn(),
      onEditEvent: vi.fn(),
      onEditTask: vi.fn(),
      onToggleTask: vi.fn(async () => undefined),
      preferences: DEFAULT_PREFERENCES,
    }));

    expect(markup).toContain('title="Tasks"');
    expect(markup).toContain('data-category="task"');
    expect(markup).toContain('data-calendar-task="true"');
    expect(markup.match(/Submit lab report/g)?.length).toBeGreaterThanOrEqual(2);
    expect(markup).toContain("Planned");
    vi.useRealTimers();
  });
});
