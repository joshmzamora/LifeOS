import type { Event as LifeOSEvent } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  eventIsInCalendar,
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
});
