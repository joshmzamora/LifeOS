// @vitest-environment jsdom
import type { LifeOSSnapshot } from "@lifeos/core";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WeekView } from "@/components/week-view";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { deriveWeekMonthData } from "./week-view-derived-data";

vi.mock("./week-view-derived-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./week-view-derived-data")>();
  return { ...actual, deriveWeekMonthData: vi.fn(actual.deriveWeekMonthData) };
});

const CREATED_AT = "2026-08-31T12:00:00.000Z";
const snapshot: LifeOSSnapshot = {
  schemaVersion: 2,
  events: [{
    id: "lecture",
    title: "Engineering lecture",
    start: new Date(2026, 8, 2, 10).toISOString(),
    end: new Date(2026, 8, 2, 11).toISOString(),
    category: "Class",
    schedulingType: "fixed",
    recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [3] },
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }],
  routines: [],
  tasks: [{
    id: "lab",
    title: "Submit lab",
    due: new Date(2026, 8, 16, 23, 59).toISOString(),
    estimatedMinutes: 30,
    priority: "high",
    schedulingType: "flexible",
    completed: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }],
  workSessions: [],
};

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  vi.mocked(deriveWeekMonthData).mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(() => {
  if (root) act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("Week's deferred month data", () => {
  it("skips the month expansion on initial mobile Week and reuses it while browsing the same month", async () => {
    const onChangeAnchor = vi.fn();
    const onSelectDate = vi.fn();
    const props = {
      data: snapshot,
      anchorDate: new Date(2026, 8, 16, 12),
      selectedDate: new Date(2026, 8, 16, 12),
      onChangeAnchor,
      onSelectDate,
      onEditEvent: vi.fn(),
      preferences: DEFAULT_PREFERENCES,
    };
    root = createRoot(host);
    await act(async () => { root.render(createElement(WeekView, props)); });
    expect(deriveWeekMonthData).not.toHaveBeenCalled();
    expect(host.querySelector("[data-calendar-scale='week']")).not.toBeNull();

    const monthButton = Array.from(host.querySelectorAll("button"))
      .find((button) => button.textContent?.trim() === "Month");
    expect(monthButton).toBeDefined();
    await act(async () => { monthButton!.click(); });
    expect(deriveWeekMonthData).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll("button[data-month-date]")).toHaveLength(42);

    await act(async () => {
      root.render(createElement(WeekView, {
        ...props,
        anchorDate: new Date(2026, 8, 23, 12),
        selectedDate: new Date(2026, 8, 23, 12),
      }));
    });
    expect(deriveWeekMonthData).toHaveBeenCalledTimes(1);
  });

  it("keeps recurring events, due tasks and search filters correct when Month opens", () => {
    const september = new Date(2026, 8, 1);
    const model = deriveWeekMonthData(snapshot, september, 0, "");
    expect(model.monthDays).toHaveLength(42);
    const september16 = model.monthDays.findIndex((day) => day.getMonth() === 8 && day.getDate() === 16);
    expect(model.visibleMonthEntriesByDay[september16].some((entry) => entry.title === "Engineering lecture")).toBe(true);
    expect(model.visibleMonthDueTasksByDay[september16].map((task) => task.id)).toEqual(["lab"]);

    const searched = deriveWeekMonthData(snapshot, september, 0, "lecture");
    expect(searched.visibleMonthEntriesByDay[september16].some((entry) => entry.title === "Engineering lecture")).toBe(true);
    expect(searched.visibleMonthDueTasksByDay[september16]).toEqual([]);
  });
});
