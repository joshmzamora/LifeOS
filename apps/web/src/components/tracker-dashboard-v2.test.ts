// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { clearTrackerDay, completeTrackerOnDay, lastDoneLabel, recurringDueState } from "@/lib/trackers/tracker-model";
import { TrackerGroups, TrackerSetupView } from "./tracker-dashboard-sections";
import { AddTrackerDialog } from "./tracker-dashboard-controls";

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
  it("undoes today's recurring completion without losing the previous due-date baseline", () => {
    const previous = tracker({ lastDone: "2026-08-20", logs: {} });
    const completed = completeTrackerOnDay(previous, "2026-08-29");
    expect(completed.lastDone).toBe("2026-08-29");
    const reset = clearTrackerDay(completed, "2026-08-29");
    expect(reset.lastDone).toBe("2026-08-20");
    expect(reset.logs).toEqual({ "2026-08-20": 1 });
    expect(recurringDueState(reset, new Date("2026-08-29T12:00:00")).kind).toBe("overdue");
  });
  it("clears a first completion and preserves other days during Reset today", () => {
    const completed = completeTrackerOnDay(tracker(), "2026-08-29");
    expect(clearTrackerDay(completed, "2026-08-29")).toMatchObject({ lastDone: undefined, logs: {} });
    expect(clearTrackerDay(tracker({ lastDone: "2026-08-20", logs: { "2026-08-20": 1 } }), "2026-08-29").lastDone).toBe("2026-08-20");
  });
  it("counts calendar days since the last completion across the spring clock change", () => {
    const originalTimeZone = process.env.TZ;
    process.env.TZ = "America/Chicago";
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2027, 2, 14, 9) });
    try {
      expect(lastDoneLabel(tracker({ lastDone: "2027-03-14" }))).toBe("Today");
      expect(lastDoneLabel(tracker({ lastDone: "2027-03-13" }))).toBe("Yesterday");
      expect(lastDoneLabel(tracker({ lastDone: "2027-03-07" }))).toBe("7 days ago");
      expect(lastDoneLabel(tracker({ lastDone: "bad" }))).toBe("Not logged yet");
    } finally {
      vi.useRealTimers();
      if (originalTimeZone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimeZone;
    }
  });
  it("marks the days a recurring tracker was done in its seven-day history", () => {
    const completed = completeTrackerOnDay(tracker({ lastDone: "2026-08-25" }), "2026-08-29");
    const recentDays = ["2026-08-25", "2026-08-28", "2026-08-29"].map(key => ({ key, label: key }));
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(createElement(TrackerGroups, {
      grouped: [["Life", [completed]]], today: "2026-08-29", recentDays, compact: true,
      onSetTodayValue: () => {}, onMarkDone: () => {}, onRemove: () => {},
    }));
    expect([...host.querySelectorAll(".tracker-week span")].map(day => day.getAttribute("title"))).toEqual([
      "2026-08-25 complete", "2026-08-28 not complete", "2026-08-29 complete",
    ]);
  });
});

describe("embedded Track accessibility", () => {
  it("uses a named section inside LifeOS and retains standalone main outside the shell", () => {
    const base = { ready: false, compact: true, starterIds: [], onToggleStarter: () => {}, onFinishSetup: () => {} };
    expect(renderToStaticMarkup(createElement(TrackerSetupView, { ...base, embedded: true }))).toContain('<section class="tracker-app tracker-app--embedded tracker-app--compact" aria-label="Track setup">');
    expect(renderToStaticMarkup(createElement(TrackerSetupView, { ...base, embedded: false }))).toContain('<main class="tracker-app tracker-app--compact">');
  });

  it("traps keyboard navigation and closes the Add Tracker dialog on Escape", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const close = vi.fn();
    const mockRects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(() => ({ length: 1 } as DOMRectList));
    const noop = () => {};
    try {
      await act(async () => root.render(createElement(AddTrackerDialog, {
        name: "Laundry", category: "Room", type: "lastDone", unit: "", goal: 1, intervalDays: 7,
        onNameChange: noop, onCategoryChange: noop, onTypeChange: noop, onUnitChange: noop,
        onGoalChange: noop, onIntervalDaysChange: noop, onClose: close, onAdd: noop,
      })));
      const first = host.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;
      const last = [...host.querySelectorAll("button")].at(-1)!;
      first.focus();
      await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true })));
      expect(document.activeElement).toBe(last);
      await act(async () => last.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
      expect(close).toHaveBeenCalledOnce();
    } finally {
      await act(async () => root.unmount());
      host.remove();
      mockRects.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

