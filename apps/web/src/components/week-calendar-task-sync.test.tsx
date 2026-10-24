// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LifeOSSnapshot } from "@lifeos/core";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { addDays, getWeekDays } from "@/lib/dates/calendar";
import type { WeekEntry } from "@/lib/planning/week-view-data";
import { WeekCalendarRails } from "./week-calendar-rails";
import { WeekMonthView } from "./week-month-view";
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

describe("My Calendar week day strip keyboard navigation", () => {
  it("moves focus with arrow and boundary keys without selecting until activation", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const days = getWeekDays(new Date(2026, 9, 14, 12), 1);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const onSelectDay = vi.fn();

    try {
      act(() => root.render(createElement(WeekCalendarRails, {
        days,
        now: new Date(2026, 9, 14, 12),
        selectedDayIndex: 2,
        focusedDayIndex: null,
        desktopCalendarLayout: true,
        visibleEntriesByDay: days.map(() => []),
        visibleDueTasksByDay: days.map(() => []),
        classTasksByEntry: new Map(),
        showAllDayRail: false,
        expandedAllDayDay: null,
        savingTaskId: null,
        canToggleTask: false,
        onWeekPointerDown: vi.fn(),
        onWeekPointerUp: vi.fn(),
        onWeekPointerCancel: vi.fn(),
        onSelectDay,
        onOpenEntry: vi.fn(),
        onCompleteTask: vi.fn(async () => {}),
        onToggleExpandedDay: vi.fn(),
      })));
      const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>("button[data-calendar-date]"));
      expect(tabs).toHaveLength(7);
      const press = (key: string) => act(() => {
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
          key, bubbles: true, cancelable: true,
        }));
      });

      tabs[3].focus();
      press("ArrowRight");
      expect(document.activeElement).toBe(tabs[4]);
      press("ArrowLeft");
      expect(document.activeElement).toBe(tabs[3]);
      press("Home");
      expect(document.activeElement).toBe(tabs[0]);
      press("End");
      expect(document.activeElement).toBe(tabs[6]);
      press("ArrowRight");
      expect(document.activeElement).toBe(tabs[6]);
      expect(onSelectDay).not.toHaveBeenCalled();

      act(() => tabs[6].click());
      expect(onSelectDay).toHaveBeenCalledExactlyOnceWith(6);
    } finally {
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  });
});

describe("My Calendar month selected-day schedule", () => {
  it("opens month overflow in the selected-day schedule without changing calendar views", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("matchMedia", () => ({ matches: true }));

    const monthStart = new Date(2026, 10, 1, 12);
    const monthDays = Array.from({ length: 7 }, (_, index) => addDays(monthStart, index));
    const dueTasksByDay = monthDays.map(() => [] as LifeOSSnapshot["tasks"]);
    dueTasksByDay[0] = Array.from({ length: 5 }, (_, index) => ({
      ...SNAPSHOT.tasks[0],
      id: `overflow-${index}`,
      title: `Task ${index + 1}`,
      due: new Date(2026, 10, 1, 9 + index).toISOString(),
    }));
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const onSelectDate = vi.fn();
    const onChangeAnchor = vi.fn();

    function MonthHarness() {
      const [selectedDay, setSelectedDay] = useState(monthDays[1]);
      return createElement(WeekMonthView, {
        monthStart, monthDays,
        entriesByDay: monthDays.map(() => []),
        dueTasksByDay,
        selectedDay,
        now: monthDays[1],
        timeFormat: DEFAULT_PREFERENCES.timeFormat,
        onSelectDate: (day: Date) => {
          onSelectDate(day);
          setSelectedDay(day);
        },
        onChangeAnchor, onAddDate: vi.fn(),
        onPreviewEvent: vi.fn(),
      });
    }

    try {
      act(() => root.render(createElement(MonthHarness)));
      const more = host.querySelector<HTMLButtonElement>('button[aria-label^="Show all 5 items"]');
      expect(more?.textContent).toContain("+1 more");
      act(() => more?.click());
      expect(onSelectDate).toHaveBeenCalledExactlyOnceWith(monthDays[0]);
      expect(onChangeAnchor).not.toHaveBeenCalled();
      const schedule = host.querySelector(".lifeos-month-selected-day");
      expect(document.activeElement).toBe(schedule);
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
      expect(host.querySelectorAll(".lifeos-month-selected-list button")).toHaveLength(5);
      expect(schedule?.getAttribute("aria-label")).toContain("November 1");
      expect(host.querySelector(".week-view_monthGrid")).not.toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
      if (originalScrollIntoView) HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
      else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
      vi.unstubAllGlobals();
    }
  });

  it("shows due tasks between earlier and later events in chronological order", () => {
    const monthStart = new Date(2026, 10, 1, 12);
    const monthDays = Array.from({ length: 7 }, (_, index) => addDays(monthStart, index));
    const entriesByDay: WeekEntry[][] = monthDays.map(() => []);
    const dueTasksByDay: LifeOSSnapshot["tasks"][number][][] = monthDays.map(() => []);
    entriesByDay[0] = [
      {
        kind: "event", key: "evening", eventId: "evening", title: "Evening event",
        start: new Date(2026, 10, 1, 18), end: new Date(2026, 10, 1, 19),
        schedulingType: "fixed", category: "Personal", recurring: false,
      },
      {
        kind: "event", key: "morning", eventId: "morning", title: "Morning event",
        start: new Date(2026, 10, 1, 9), end: new Date(2026, 10, 1, 10),
        schedulingType: "fixed", category: "Personal", recurring: false,
      },
    ];
    dueTasksByDay[0] = [{
      ...SNAPSHOT.tasks[0],
      id: "midday", title: "Midday task", due: new Date(2026, 10, 1, 12).toISOString(),
    }];

    const markup = renderToStaticMarkup(createElement(WeekMonthView, {
      monthStart, monthDays, entriesByDay, dueTasksByDay,
      selectedDay: monthDays[0], now: monthDays[0],
      timeFormat: DEFAULT_PREFERENCES.timeFormat,
      onSelectDate: vi.fn(), onChangeAnchor: vi.fn(), onAddDate: vi.fn(),
      onPreviewEvent: vi.fn(), onEditTask: vi.fn(),
    }));
    const listStart = markup.indexOf('class="lifeos-month-selected-list"');
    expect(listStart).toBeGreaterThan(-1);
    const selectedDayList = markup.slice(listStart);
    expect(selectedDayList.indexOf("Morning event")).toBeLessThan(selectedDayList.indexOf("Midday task"));
    expect(selectedDayList.indexOf("Midday task")).toBeLessThan(selectedDayList.indexOf("Evening event"));
  });
});

describe("My Calendar month grid keyboard navigation", () => {
  it("moves focus by day and week without selecting or opening anything until activation", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const monthStart = new Date(2026, 10, 1, 12);
    const monthDays = Array.from({ length: 35 }, (_, index) => addDays(new Date(2026, 9, 26, 12), index));
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const onSelectDate = vi.fn();
    const onChangeAnchor = vi.fn();
    const onAddDate = vi.fn();

    try {
      act(() => root.render(createElement(WeekMonthView, {
        monthStart,
        monthDays,
        entriesByDay: monthDays.map(() => []),
        dueTasksByDay: monthDays.map(() => []),
        selectedDay: monthDays[9],
        now: monthDays[9],
        timeFormat: DEFAULT_PREFERENCES.timeFormat,
        onSelectDate,
        onChangeAnchor,
        onAddDate,
        onPreviewEvent: vi.fn(),
      })));
      const dates = Array.from(host.querySelectorAll<HTMLButtonElement>("button[data-month-date]"));
      expect(dates).toHaveLength(35);
      const press = (key: string) => act(() => {
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
          key, bubbles: true, cancelable: true,
        }));
      });

      dates[9].focus();
      press("ArrowRight");
      expect(document.activeElement).toBe(dates[10]);
      press("ArrowLeft");
      expect(document.activeElement).toBe(dates[9]);
      press("ArrowDown");
      expect(document.activeElement).toBe(dates[16]);
      press("ArrowUp");
      expect(document.activeElement).toBe(dates[9]);
      press("Home");
      expect(document.activeElement).toBe(dates[0]);
      press("ArrowUp");
      expect(document.activeElement).toBe(dates[0]);
      press("End");
      expect(document.activeElement).toBe(dates[34]);
      press("ArrowRight");
      expect(document.activeElement).toBe(dates[34]);
      expect(onSelectDate).not.toHaveBeenCalled();
      expect(onChangeAnchor).not.toHaveBeenCalled();
      expect(onAddDate).not.toHaveBeenCalled();

      act(() => dates[9].click());
      expect(onSelectDate).toHaveBeenCalledExactlyOnceWith(monthDays[9]);
      expect(onChangeAnchor).not.toHaveBeenCalled();
      act(() => dates[0].click());
      expect(onChangeAnchor).toHaveBeenCalledExactlyOnceWith(monthDays[0]);
    } finally {
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  });
});
