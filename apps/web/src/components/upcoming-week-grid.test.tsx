// @vitest-environment jsdom
import { Activity, act, createElement, memo } from "react";
import { createRoot } from "react-dom/client";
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
const StableUpcomingWeekGrid = memo(UpcomingWeekGrid);

describe("Upcoming week grid date navigation", () => {
  it.each(["active", "reveal"])("updates the current day marker after midnight while %s", (mode) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 14, 23, 59));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const host = document.createElement("div");
    const root = createRoot(host);
    const anchor = new Date(2026, 10, 14, 12);
    const week = getWeekDays(anchor, 1);
    const props = {
      days: week,
      focusedDate: anchor,
      allDayByDay: week.map(() => []),
      timedByDay: week.map(() => []),
      agendaByDay: week.map(() => []),
      calendarEvents: [],
      availabilityById: {},
      weekAvailabilityLoading: false,
      desktopCalendarLayout: true,
      onSelect: vi.fn(),
      onOpenDay: vi.fn(),
      onOverflow: vi.fn(),
    };
    const render = (visibility: "visible" | "hidden") => <Activity mode={visibility}><StableUpcomingWeekGrid {...props} /></Activity>;
    const header = (key: string) => host.querySelector<HTMLButtonElement>(`button[data-calendar-date="${key}"]`);
    try {
      act(() => { root.render(render("visible")); });
      expect(header("2026-11-14")?.getAttribute("aria-current")).toBe("date");
      if (mode === "reveal") act(() => { root.render(render("hidden")); });
      if (mode === "active") act(() => { vi.advanceTimersByTime(2 * 60_000); });
      else vi.setSystemTime(new Date(2026, 10, 15, 0, 1));
      if (mode === "reveal") act(() => { root.render(render("visible")); });

      expect(header("2026-11-14")?.hasAttribute("aria-current")).toBe(false);
      expect(header("2026-11-14")?.getAttribute("data-today")).toBe("false");
      expect(header("2026-11-15")?.getAttribute("aria-current")).toBe("date");
      expect(header("2026-11-15")?.getAttribute("data-today")).toBe("true");
    } finally {
      act(() => { root.unmount(); });
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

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


  it("moves keyboard focus across day headers without opening the day sheet", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("matchMedia", vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const onOpenDay = vi.fn();

    try {
      act(() => root.render(createElement(UpcomingWeekGrid, {
        days,
        focusedDate: day,
        allDayByDay: days.map(() => []),
        timedByDay: days.map(() => []),
        agendaByDay: days.map(() => []),
        calendarEvents: [],
        availabilityById: {},
        weekAvailabilityLoading: false,
        desktopCalendarLayout: true,
        onSelect: vi.fn(),
        onOpenDay,
        onOverflow: vi.fn(),
      })));
      const headers = Array.from(host.querySelectorAll<HTMLButtonElement>("button[data-calendar-date]"));
      expect(headers).toHaveLength(7);
      const press = (key: string) => act(() => {
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        }));
      });

      headers[3].focus();
      press("ArrowRight");
      expect(document.activeElement).toBe(headers[4]);
      press("ArrowLeft");
      expect(document.activeElement).toBe(headers[3]);
      press("Home");
      expect(document.activeElement).toBe(headers[0]);
      press("End");
      expect(document.activeElement).toBe(headers[6]);
      press("ArrowRight");
      expect(document.activeElement).toBe(headers[6]);
      expect(onOpenDay).not.toHaveBeenCalled();

      act(() => headers[6].click());
      expect(onOpenDay).toHaveBeenCalledExactlyOnceWith(6);
    } finally {
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  });

  it("re-focuses the selected day on a desktop-to-phone resize without interrupting manual swipes", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    let narrow = false;
    const media = {
      get matches() { return narrow; },
      addEventListener: vi.fn((type: string, listener: (event: MediaQueryListEvent) => void) => {
        if (type === "change") listeners.add(listener);
      }),
      removeEventListener: vi.fn((type: string, listener: (event: MediaQueryListEvent) => void) => {
        if (type === "change") listeners.delete(listener);
      }),
    };
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("matchMedia", vi.fn(() => media));
    vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const props = {
      days,
      focusedDate: day,
      allDayByDay: days.map(() => []),
      timedByDay: days.map(() => []),
      agendaByDay: days.map(() => []),
      calendarEvents: [],
      availabilityById: {},
      weekAvailabilityLoading: false,
      desktopCalendarLayout: true,
      onSelect: vi.fn(),
      onOpenDay: vi.fn(),
      onOverflow: vi.fn(),
    };
    const setNarrow = (value: boolean) => {
      narrow = value;
      act(() => listeners.forEach((listener) => listener({ matches: value } as MediaQueryListEvent)));
    };
    const flushFrame = () => {
      const callbacks = frames.splice(0);
      act(() => callbacks.forEach((callback) => callback(0)));
    };

    try {
      act(() => root.render(createElement(UpcomingWeekGrid, props)));
      const frame = host.querySelector<HTMLElement>('section[aria-label="Upcoming week calendar"]');
      if (!frame) throw new Error("Missing Upcoming week frame");
      const header = frame.querySelector<HTMLButtonElement>('button[data-calendar-date="2026-10-24"]');
      if (!header) throw new Error("Missing anchored day header");
      const corner = frame.firstElementChild as HTMLElement;
      frame.getBoundingClientRect = () => ({ left: 10 } as DOMRect);
      corner.getBoundingClientRect = () => ({ width: 48 } as DOMRect);
      header.getBoundingClientRect = () => ({ left: 310 } as DOMRect);

      expect(frames).toHaveLength(0); // Desktop does not scroll.
      setNarrow(true);
      expect(frames).toHaveLength(1);
      flushFrame();
      expect(frame.scrollLeft).toBe(252);

      frame.scrollLeft = 180; // A deliberate user swipe must remain intact.
      act(() => root.render(createElement(UpcomingWeekGrid, {
        ...props,
        agendaByDay: days.map(() => []),
      })));
      act(() => window.dispatchEvent(new Event("resize")));
      expect(frames).toHaveLength(0);
      expect(frame.scrollLeft).toBe(180);

      setNarrow(false);
      expect(frames).toHaveLength(0);
      setNarrow(true);
      flushFrame();
      expect(frame.scrollLeft).toBe(432);
    } finally {
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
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
    expect(grid).toContain('media.addEventListener("change", onViewportChange)');
    expect(grid).toContain('media.removeEventListener("change", onViewportChange)');
  });
});
