// @vitest-environment jsdom
import { Activity, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getWeekDays } from "@/lib/dates/calendar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { useUpcomingCalendarData } from "@/lib/planning/use-upcoming-calendar-data";
import { UpcomingCalendarView } from "./upcoming-calendar-view";

vi.mock("@/lib/planning/use-upcoming-calendar-data", () => ({ useUpcomingCalendarData: vi.fn() }));
let mode: "for-you" | "agenda" = "for-you";
vi.mock("@/lib/planning/upcoming-calendar-preferences", () => ({
  restoreUpcomingDisplayMode: () => mode,
  saveUpcomingDisplayMode: vi.fn(),
}));

const anchor = new Date(2026, 9, 27, 9);
const days = getWeekDays(anchor, 1);
const none: never[] = [];
let host: HTMLDivElement;
let root: Root;

function event(id: string, day: number, hour: number): UtdEventCandidate {
  return {
    externalId: id, title: id, start: new Date(2026, 9, day, hour).toISOString(), end: new Date(2026, 9, day, hour + 1).toISOString(),
    allDay: false, url: "https://example.com/event", sourceIds: ["career-events"],
  };
}

function data(overrides: Record<string, unknown>) {
  vi.mocked(useUpcomingCalendarData).mockReturnValue({
    days, response: { events: [event("Morning fair", 27, 10), event("Evening fair", 27, 20), event("Next day fair", 28, 10)] }, aiEvents: none,
    availability: null, availabilityById: {}, availabilityLoading: false, weekAvailabilityLoading: false, weekAvailabilityResolved: true,
    weekAvailabilityError: false, retryWeekAvailability: vi.fn(), loading: false, refreshing: false, message: null, loadError: false,
    setMessage: vi.fn(), load: vi.fn(), ...overrides,
  } as unknown as ReturnType<typeof useUpcomingCalendarData>);
}

const render = (visibility: "visible" | "hidden" = "visible") => act(async () => {
  root.render(
    <Activity mode={visibility}>
      <UpcomingCalendarView anchorDate={anchor} weekStartsOn={1} calendarEvents={none} workSessions={none} tasks={none} onChangeAnchor={vi.fn()} discoveryOnly />
    </Activity>,
  );
});

beforeEach(() => {
  mode = "for-you";
  vi.useFakeTimers();
  vi.setSystemTime(anchor);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Upcoming as time passes", () => {
  it.each(["another tab", "the background"])("drops events that ended while the app was in %s", async (where) => {
    data({});
    await render();
    expect(host.textContent).toContain("Morning fair");

    if (where === "another tab") await render("hidden");
    vi.setSystemTime(new Date(2026, 9, 27, 15));
    if (where === "another tab") await render("visible");
    else await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });

    expect(host.textContent).not.toContain("Morning fair");
    expect(host.textContent).toContain("Evening fair");
  });

  it("moves Agenda's Today marker at local midnight", async () => {
    mode = "agenda";
    data({});
    vi.setSystemTime(new Date(2026, 9, 27, 23, 59));
    await render();
    const today = () => Array.from(host.querySelectorAll('header[data-today="true"]')).map((header) => header.textContent);
    expect(today()).toEqual([expect.stringContaining("Tuesday")]);
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000); });
    expect(today()).toEqual([expect.stringContaining("Wednesday")]);
  });

  it.each(["for-you", "agenda"] as const)("does not describe a failed first load as an empty week in %s", async (display) => {
    mode = display;
    data({ response: null, loadError: true, message: "Could not update Upcoming events. Try again." });
    await render();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Retry events");
    expect(host.textContent).not.toMatch(/0 events|matches these filters|No strongly matched|No Upcoming events|fit your schedule/);
  });
});
