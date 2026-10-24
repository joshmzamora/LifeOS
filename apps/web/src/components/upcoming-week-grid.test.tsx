import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getWeekDays } from "@/lib/dates/calendar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { readSource } from "@/test/read-source";
import { UpcomingWeekGrid } from "./upcoming-week-grid";

const day = new Date(2026, 9, 24, 12);
const days = getWeekDays(day, 1);
const timedEvent: UtdEventCandidate = {
  externalId: "workshop",
  title: "Robotics workshop",
  start: new Date(2026, 9, 24, 14).toISOString(),
  end: new Date(2026, 9, 24, 15).toISOString(),
  allDay: false,
  location: "Engineering building",
  url: "https://example.com/workshop",
  sourceIds: ["engineering"],
};
const allDayEvent: UtdEventCandidate = {
  ...timedEvent,
  externalId: "tour",
  title: "Lab tour",
  allDay: true,
};

describe("Upcoming week grid date navigation", () => {
  it("announces full dates and event details without changing the visual grid", () => {
    vi.useFakeTimers();
    vi.setSystemTime(day);
    try {
      const allDayByDay = days.map((_, index) => index === 5 ? [allDayEvent] : []);
      const timedByDay = days.map((_, index) => index === 5 ? [timedEvent] : []);
      const agendaByDay = days.map((_, index) => index === 5 ? [allDayEvent, timedEvent] : []);
      const html = renderToStaticMarkup(createElement(UpcomingWeekGrid, {
        days,
        focusedDate: day,
        allDayByDay,
        timedByDay,
        agendaByDay,
        calendarEvents: [],
        availabilityById: {},
        weekAvailabilityLoading: false,
        desktopCalendarLayout: false,
        onSelect: vi.fn(),
        onOpenDay: vi.fn(),
        onOverflow: vi.fn(),
      }));

      expect(html).toContain('data-calendar-date="2026-10-24"');
      expect(html).toContain('aria-current="date"');
      expect(html).toContain('aria-label="Saturday, October 24, 2026, 2 events"');
      expect(html).toContain('aria-label="Lab tour, all day, October 24, 2026"');
      expect(html).toMatch(/aria-label="Robotics workshop, [^"]*October 24, 2026, Engineering building"/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("scrolls to the anchored day only on narrow screens and on week changes", () => {
    const grid = readSource(import.meta.url, "./upcoming-week-grid.tsx");
    const view = readSource(import.meta.url, "./upcoming-calendar-view.tsx");
    expect(view).toContain("focusedDate={anchorDate}");
    expect(grid).toContain('window.matchMedia("(max-width: 820px)")');
    expect(grid).toContain("button[data-calendar-date]");
    expect(grid).toContain("frame.scrollLeft = Math.max(0");
    expect(grid).toContain("[focusedDayKey, weekStartKey]");
    expect(grid).toContain("window.cancelAnimationFrame(frameId)");
  });
});
