// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getWeekDays } from "@/lib/dates/calendar";
import { useUpcomingCalendarData } from "@/lib/planning/use-upcoming-calendar-data";
import { UpcomingCalendarView } from "./upcoming-calendar-view";

vi.mock("@/lib/planning/use-upcoming-calendar-data", () => ({ useUpcomingCalendarData: vi.fn() }));
vi.mock("@/lib/planning/upcoming-calendar-preferences", () => ({
  restoreUpcomingDisplayMode: () => "for-you",
  saveUpcomingDisplayMode: vi.fn(),
}));
vi.mock("./upcoming-week-grid", () => ({ UpcomingWeekGrid: () => createElement("div", { "data-mode": "week" }) }));
vi.mock("./upcoming-agenda", () => ({ UpcomingAgenda: () => createElement("div", { "data-mode": "agenda" }) }));

let host: HTMLDivElement;
let root: Root;
const retry = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  retry.mockReset();
  vi.mocked(useUpcomingCalendarData).mockReturnValue({
    days: getWeekDays(new Date(2026, 9, 26), 1),
    response: { events: [] },
    aiEvents: [],
    availability: null,
    availabilityById: {},
    availabilityLoading: false,
    weekAvailabilityLoading: false,
    weekAvailabilityResolved: false,
    weekAvailabilityError: true,
    retryWeekAvailability: retry,
    loading: false,
    refreshing: false,
    message: null,
    setMessage: vi.fn(),
    load: vi.fn(),
  } as unknown as ReturnType<typeof useUpcomingCalendarData>);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("Upcoming availability recovery", () => {
  it("keeps a single actionable error outside the mobile-hidden summary in all three views", async () => {
    await act(async () => {
      root.render(createElement(UpcomingCalendarView, {
        anchorDate: new Date(2026, 9, 26),
        weekStartsOn: 1,
        calendarEvents: [],
        workSessions: [],
        tasks: [],
        onChangeAnchor: vi.fn(),
        onAddEvent: vi.fn(),
      }));
    });

    for (const mode of ["For You", "Week", "Agenda"]) {
      const button = Array.from(host.querySelectorAll('nav[aria-label="Upcoming views"] button'))
        .find((item) => item.textContent?.includes(mode));
      expect(button, `${mode} view control`).toBeTruthy();
      await act(async () => { (button as HTMLButtonElement).click(); });

      const alerts = host.querySelectorAll('[role="alert"]');
      expect(alerts).toHaveLength(1);
      expect(alerts[0].closest(".upcoming-calendar-view_summaryStrip")).toBeNull();
      expect(alerts[0].textContent).toContain("Schedule availability could not be checked");
      const retryButton = alerts[0].querySelector("button");
      expect(retryButton?.textContent).toBe("Retry availability");
      await act(async () => { retryButton?.click(); });
    }
    expect(retry).toHaveBeenCalledTimes(3);
  });
});
