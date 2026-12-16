import type { Event as LifeOSEvent } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { getWeekDays } from "@/lib/dates/calendar";
import { buildUpcomingWeekModel } from "./upcoming-calendar-data";
import {
  eventIsInCalendar,
  isOngoingUpcomingEvent,
  mergeDiscoveryEvents,
  studentEventReason,
  upcomingEventDay,
  upcomingEventStatus,
  upcomingEventTime,
  upcomingFilterMatches,
  upcomingRecommendationScore,
  upcomingRangePosition,
} from "./upcoming-calendar-presentation";

function candidate(overrides: Partial<UtdEventCandidate> = {}): UtdEventCandidate {
  return {
    externalId: "event-1",
    title: "Embedded Systems Workshop",
    start: "2026-10-12T18:00:00-05:00",
    end: "2026-10-12T19:00:00-05:00",
    allDay: false,
    url: "https://example.com/event",
    sourceIds: ["ecs-events"],
    priority: "high_value",
    ...overrides,
  };
}

describe("Upcoming calendar presentation", () => {
  it("finds student activities without relying on priority or the word student", () => {
    for (const title of ["Career Fair Prep Day", "Board Game Night", "Stressbusters", "Cometville", "Canvas & Clay", "Robotics Club Demo", "Temoc Sock Day"]) {
      expect(studentEventReason(candidate({ title, priority: "optional" }))).toBeTruthy();
    }
    expect(studentEventReason(candidate({ title: "Comet Corner", description: "Join us for free pizza!" }))).toBe("Food & giveaways");
    for (const title of ["Staff only workshop", "Faculty Senate Mixer", "Internship deadline", "Dissertation Defense", "Student Records", "Canceled Club Meetup"]) {
      expect(studentEventReason(candidate({ title }))).toBeNull();
    }
    expect(studentEventReason(candidate({ priority: "skip" }))).toBeNull();
  });

  it("matches discovery filters from both source ids and event text", () => {
    expect(upcomingFilterMatches(candidate(), "engineering")).toBe(true);
    expect(upcomingFilterMatches(candidate({
      sourceIds: ["comet-calendar"],
      title: "Employer Internship Mixer",
    }), "career")).toBe(true);
    expect(upcomingFilterMatches(candidate({ priority: "skip" }), "all")).toBe(false);
  });

  it("recognizes a previously added event by its marker", () => {
    const event = candidate();
    const calendarEvent: LifeOSEvent = {
      id: "calendar-1",
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
      title: event.title,
      start: event.start,
      end: event.end,
      category: "UT Dallas",
      schedulingType: "fixed",
      notes: `UTD event ID: ${event.externalId}`,
    };

    expect(eventIsInCalendar(event, [calendarEvent])).toBe(true);
  });

  it("ranks high-value free events above optional conflicts", () => {
    const highValue = candidate({ priority: "high_value" });
    const optional = candidate({ externalId: "optional", priority: "optional", sourceIds: ["comet-calendar"] });

    expect(upcomingRecommendationScore(highValue, {
      free: true,
      start: highValue.start,
      end: highValue.end,
      conflicts: [],
    }))
      .toBeGreaterThan(upcomingRecommendationScore(optional, {
        free: false,
        start: optional.start,
        end: optional.end,
        conflicts: [],
      }));
  });

  it("maps time ranges using the viewer's local clock", () => {
    const start = new Date(2026, 9, 12, 8);
    const end = new Date(2026, 9, 12, 9);
    expect(upcomingRangePosition(start.toISOString(), end.toISOString(), 60))
      .toEqual({ top: 60, height: 60 });
  });

  it("positions UTC timestamps at Dallas wall time across daylight saving changes", () => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = "America/Chicago";
    try {
      expect(upcomingRangePosition(
        "2026-07-01T14:00:00.000Z",
        "2026-07-01T15:00:00.000Z",
        60,
      )).toEqual({ top: 120, height: 60 });
      expect(upcomingRangePosition(
        "2026-01-07T15:00:00.000Z",
        "2026-01-07T16:00:00.000Z",
        60,
      )).toEqual({ top: 120, height: 60 });
    } finally {
      if (previousTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimezone;
    }
  });

  it("clips overnight events at the end of the local day", () => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = "America/Chicago";
    try {
      expect(upcomingRangePosition(
        "2026-07-01T03:30:00.000Z",
        "2026-07-01T05:30:00.000Z",
        60,
      )).toEqual({ top: 930, height: 30 });
    } finally {
      if (previousTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimezone;
    }
  });

  it("follows the official feed when an event an AI pick saved has moved", () => {
    const moved = candidate({ externalId: "localist:1:1", title: "Career Expo (new time)", start: "2026-10-14T23:00:00.000Z", end: "2026-10-15T01:00:00.000Z", priority: undefined });
    const saved = candidate({ externalId: "localist:1:1", title: "Career Expo", start: "2026-10-12T18:00:00.000Z", end: "2026-10-12T19:00:00.000Z", priority: "must_attend", priorityReason: "Internships", ingestionSource: "ai" });
    expect(mergeDiscoveryEvents([moved], [saved])).toEqual([expect.objectContaining({
      title: moved.title, start: moved.start, end: moved.end, priority: "must_attend", priorityReason: "Internships",
    })]);
  });

  function weekModel(events: UtdEventCandidate[], options: { now?: number } = {}) {
    return buildUpcomingWeekModel({
      ...options,
      officialEvents: events,
      aiEvents: [],
      calendarEvents: [],
      days: getWeekDays(new Date(2026, 9, 26), 1),
      filter: "all",
      query: "",
      hideAdded: false,
      freeOnly: false,
      weekAvailabilityResolved: false,
      availabilityById: {},
    });
  }

  it("shows an overnight event that began before the week in Monday's grid and agenda", () => {
    const overnight = candidate({
      externalId: "overnight",
      start: new Date(2026, 9, 25, 22).toISOString(),
      end: new Date(2026, 9, 26, 9).toISOString(),
    });
    const model = weekModel([overnight]);
    expect(model.weekEvents).toHaveLength(1);
    expect(model.timedByDay[0]).toEqual([overnight]);
    expect(model.agendaByDay[0]).toEqual([overnight]);
    expect(upcomingRangePosition(overnight.start, overnight.end, 60, new Date(2026, 9, 26)))
      .toEqual({ top: 0, height: 120 });
  });

  it.each(["America/Los_Angeles", "America/Chicago", "Asia/Kolkata"])("keeps all-day events on their published date on a phone in %s", (timeZone) => {
    // Deleting TZ after a foreign zone does not bring the system zone back on Windows.
    const systemTimezone = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    process.env.TZ = timeZone;
    try {
      const deadline = candidate({ externalId: "deadline", title: "Last day to drop", allDay: true, start: "2026-10-27T05:00:00.000Z", end: "2026-10-28T05:00:00.000Z" });
      // AI picks with a bare date are stored as midnight UTC.
      const dateOnly = candidate({ externalId: "ai:date", title: "Scholarship due", allDay: true, start: "2026-10-28T00:00:00.000Z", end: "2026-10-29T00:00:00.000Z" });
      const model = weekModel([deadline, dateOnly]);
      expect(model.allDayByDay.map((events) => events.map((event) => event.externalId)))
        .toEqual([[], ["deadline"], ["ai:date"], [], [], [], []]);
      expect(model.filtered.map(upcomingEventDay)).toEqual(["Tue, Oct 27", "Wed, Oct 28"]);
    } finally {
      process.env.TZ = systemTimezone;
    }
  });

  it("names the days of a timed event that lasts into another day", () => {
    const times = (start: Date, end: Date) => upcomingEventTime(candidate({ start: start.toISOString(), end: end.toISOString() }));
    expect(times(new Date(2026, 9, 23, 18), new Date(2026, 9, 25, 18))).toBe("Fri 6:00 PM – Sun 6:00 PM");
    expect(times(new Date(2026, 9, 23, 22), new Date(2026, 9, 24, 1))).toBe("10:00 PM–1:00 AM");
  });

  it("includes each occupied all-day date but excludes the exclusive end date", () => {
    const allDay = candidate({
      externalId: "multi-day",
      allDay: true,
      start: new Date(2026, 9, 26).toISOString(),
      end: new Date(2026, 9, 28).toISOString(),
    });
    const model = weekModel([allDay]);
    expect(model.allDayByDay[0]).toEqual([allDay]);
    expect(model.allDayByDay[1]).toEqual([allDay]);
    expect(model.allDayByDay[2]).toEqual([]);
    expect(model.agendaByDay[2]).toEqual([]);
  });

  it("lists term-long spans as ongoing instead of dated, recommended or conflict-checked events", () => {
    const termLong = candidate({
      externalId: "weekly-meetup",
      priority: "high_value",
      start: new Date(2026, 7, 27, 16).toISOString(),
      end: new Date(2026, 11, 10, 17).toISOString(),
    });
    const hackathon = candidate({
      externalId: "hackathon",
      start: new Date(2026, 9, 27, 18).toISOString(),
      end: new Date(2026, 9, 29, 18).toISOString(),
    });
    const model = weekModel([termLong, hackathon]);
    expect(model.ongoing).toEqual([termLong]);
    expect(model.filtered).toEqual([hackathon]);
    expect(model.recommendations).not.toContain(termLong);
    expect(model.agendaByDay.flat()).not.toContain(termLong);
    expect(isOngoingUpcomingEvent(termLong)).toBe(true);
    expect(isOngoingUpcomingEvent(hackathon)).toBe(false);
    expect(upcomingEventDay(termLong)).toMatch(/^Through Dec 10$/);
    expect(upcomingEventStatus(termLong, [], { "weekly-meetup": { free: false, conflicts: [] } as never }, false)).toBeNull();
  });

  it("leaves ended events out of For You but keeps them in the week", () => {
    const ended = candidate({ externalId: "ended", priority: "high_value", start: new Date(2026, 9, 26, 9).toISOString(), end: new Date(2026, 9, 26, 10).toISOString() });
    const later = candidate({ externalId: "later", priority: "high_value", start: new Date(2026, 9, 28, 9).toISOString(), end: new Date(2026, 9, 28, 10).toISOString() });
    const model = weekModel([ended, later], { now: new Date(2026, 9, 27, 12).getTime() });
    expect(model.recommendations.map((event) => event.externalId)).toEqual(["later"]);
    expect(model.nextEvents).toEqual([]);
    expect(model.agendaByDay[0]).toEqual([ended]);
  });

  it("keeps events outside the visible hour grid accessible in the agenda", () => {
    const early = candidate({
      externalId: "early",
      start: new Date(2026, 9, 26, 1).toISOString(),
      end: new Date(2026, 9, 26, 6).toISOString(),
    });
    const model = weekModel([early]);
    expect(model.agendaByDay[0]).toEqual([early]);
    expect(model.timedByDay[0]).toEqual([]);
    expect(upcomingRangePosition(early.start, early.end, 60, new Date(2026, 9, 26)))
      .toEqual({ top: 0, height: 0 });
  });

});
