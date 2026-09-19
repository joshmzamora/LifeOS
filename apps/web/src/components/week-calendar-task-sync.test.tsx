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
  it("renders one shared task as a due item, a planned time block, and a live task-rail item", () => {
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

    expect(markup).toContain("Live with To Do");
    expect(markup).toContain("Due dates appear in the all-day row");
    expect(markup).toContain('data-category="task"');
    expect(markup).toContain('data-calendar-task="true"');
    expect(markup.match(/Submit lab report/g)?.length).toBeGreaterThanOrEqual(3);
    expect(markup).toContain("Due today");
    expect(markup).toContain("Planned");
    vi.useRealTimers();
  });
});
