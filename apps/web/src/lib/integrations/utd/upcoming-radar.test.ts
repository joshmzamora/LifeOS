import type { Event as LifeOSEvent } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import type { UtdEventCandidate } from "./localist";
import {
  dedupeUpcomingEvents,
  learnedUpcomingPreferenceScore,
  rankUpcomingEvents,
  scoreUpcomingEvent,
  upcomingCalendarFit,
  upcomingEventBadges,
  whyUpcomingEvent,
} from "./upcoming-radar";

const NOW = Date.parse("2026-09-05T12:00:00Z");

function candidate(overrides: Partial<UtdEventCandidate> = {}): UtdEventCandidate {
  return {
    externalId: "event-1",
    title: "Campus Event",
    start: "2026-09-06T18:00:00.000Z",
    end: "2026-09-06T19:00:00.000Z",
    allDay: false,
    url: "https://example.com/event",
    sourceIds: ["comet-calendar"],
    ...overrides,
  };
}

function calendarEvent(overrides: Partial<LifeOSEvent> = {}): LifeOSEvent {
  return {
    id: "life-event-1",
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    title: "Calc 3",
    start: "2026-09-06T18:30:00.000Z",
    end: "2026-09-06T19:30:00.000Z",
    category: "Academic",
    schedulingType: "fixed",
    ...overrides,
  };
}

describe("Upcoming radar", () => {
  it("extracts high-value event badges without duplicating generic free", () => {
    const badges = upcomingEventBadges(candidate({
      title: "Employer Night with Free Chick-fil-A Giveaway",
      description: "RSVP required. Meet recruiters for internship opportunities.",
      sourceIds: ["comet-calendar", "career-events"],
    }));

    expect(badges.map((badge) => badge.id)).toEqual(expect.arrayContaining([
      "free-food",
      "giveaway",
      "rsvp",
      "career",
    ]));
    expect(badges.some((badge) => badge.id === "free")).toBe(false);
  });

  it("detects calendar conflicts while ignoring an already-added copy", () => {
    const event = candidate();
    expect(upcomingCalendarFit(event, [calendarEvent()])).toMatchObject({
      status: "conflict",
      conflictTitle: "Calc 3",
    });

    expect(upcomingCalendarFit(event, [calendarEvent({
      notes: `Imported from UT Dallas\nUTD event ID: ${event.externalId}`,
    })])).toEqual({ status: "free", label: "Free at this time" });
  });

  it("ranks relevant, free-time career and robotics events over conflicting generic events", () => {
    const robotics = candidate({
      externalId: "robotics",
      title: "Comet Robotics Embedded Systems Workshop",
      description: "Free food provided. Internship recruiters will attend.",
      organizer: "Comet Robotics",
      sourceIds: ["utd-clubs", "student-organizations", "ecs-events"],
    });
    const generic = candidate({
      externalId: "generic",
      title: "General Campus Talk",
      start: "2026-09-06T18:30:00.000Z",
      end: "2026-09-06T19:30:00.000Z",
    });

    const options = {
      now: NOW,
      calendarEvents: [calendarEvent()],
      followedOrganizers: ["Comet Robotics"],
    };
    expect(scoreUpcomingEvent(robotics, options)).toBeGreaterThan(scoreUpcomingEvent(generic, options));
    expect(rankUpcomingEvents([generic, robotics], options)[0]?.externalId).toBe("robotics");
    expect(whyUpcomingEvent(robotics, options)).toBe("You follow Comet Robotics");
  });

  it("learns from Interested and Not interested feedback", () => {
    const liked = candidate({
      externalId: "liked",
      title: "Comet Robotics Controls Workshop",
      description: "Hands-on embedded systems and robot controls.",
      organizer: "Comet Robotics",
      sourceIds: ["utd-clubs", "ecs-events"],
    });
    const disliked = candidate({
      externalId: "disliked",
      title: "General Recreation Social",
      description: "Open recreation and casual games.",
      sourceIds: ["urec-events"],
    });
    const similar = candidate({
      externalId: "similar",
      title: "Comet Robotics Embedded Hardware Night",
      description: "Build robot hardware and embedded controls.",
      organizer: "Comet Robotics",
      sourceIds: ["utd-clubs", "ecs-events"],
    });
    const recreation = candidate({
      externalId: "recreation",
      title: "Recreation Games Night",
      description: "Casual recreation games.",
      sourceIds: ["urec-events"],
    });
    const options = {
      feedbackByEventId: { liked: "interested", disliked: "not_interested" } as const,
      learningEvents: [liked, disliked, similar, recreation],
    };

    expect(learnedUpcomingPreferenceScore(similar, options)).toBeGreaterThan(0);
    expect(learnedUpcomingPreferenceScore(recreation, options)).toBeLessThan(0);
    expect(scoreUpcomingEvent(similar, { ...options, now: NOW })).toBeGreaterThan(scoreUpcomingEvent(recreation, { ...options, now: NOW }));
    expect(whyUpcomingEvent(similar, options)).toBe("Based on events you marked Interested");
  });

  it("deduplicates the same event surfaced by multiple feeds and keeps richer metadata", () => {
    const sparse = candidate({
      externalId: "feed-a",
      title: "UTD Robotics Night!",
      sourceIds: ["comet-calendar"],
    });
    const rich = candidate({
      externalId: "feed-b",
      title: "Robotics Night",
      description: "Hands-on robot hardware and controls.",
      location: "ECSW 1.315",
      sourceIds: ["utd-clubs", "ecs-events"],
    });

    const unique = dedupeUpcomingEvents([sparse, rich]);
    expect(unique).toHaveLength(1);
    expect(unique[0]).toMatchObject({ externalId: "feed-b", location: "ECSW 1.315" });
    expect(unique[0]?.sourceIds).toEqual(expect.arrayContaining(["comet-calendar", "utd-clubs", "ecs-events"]));
  });

  it("caps repeated similar feedback so one organizer cannot grow the learner forever", () => {
    const target = candidate({
      externalId: "target",
      title: "Robotics Hardware Workshop",
      organizer: "Comet Robotics",
      sourceIds: ["utd-clubs", "ecs-events"],
    });
    const samples = Array.from({ length: 12 }, (_, index) => candidate({
      externalId: `liked-${index}`,
      title: `Comet Robotics Hardware Workshop ${index}`,
      organizer: "Comet Robotics",
      sourceIds: ["utd-clubs", "ecs-events"],
    }));
    const feedbackByEventId = Object.fromEntries(samples.map((event) => [event.externalId, "interested" as const]));

    expect(learnedUpcomingPreferenceScore(target, { feedbackByEventId, learningEvents: samples })).toBeLessThanOrEqual(45);
  });

  it("keeps same-named parties at different places apart", () => {
    const party = (externalId: string, venue?: string) => candidate({ externalId, title: "New Year's Eve Party", ...(venue ? { venue } : {}) });
    expect(dedupeUpcomingEvents([party("a", "Bar One"), party("b", "Bar Two")])).toHaveLength(2);
    expect(dedupeUpcomingEvents([party("a", "Legacy Hall"), party("b", "Lexus Box Garden at Legacy Hall"), party("c")])).toHaveLength(1);
  });

  it("keeps same-named meetings of different clubs in one feed apart", () => {
    const meetings = ["Chess Club", "Robotics Club"].map((organizer, index) => candidate({
      externalId: `utd-clubs:${index}`, title: "General Meeting", organizer, sourceIds: ["utd-clubs"],
    }));
    expect(dedupeUpcomingEvents(meetings)).toHaveLength(2);
    const copy = candidate({ externalId: "localist:1:1", title: "General Meeting", organizer: "Robotics Club" });
    expect(dedupeUpcomingEvents([...meetings, copy]).map((event) => event.organizer)).toEqual(["Chess Club", "Robotics Club"]);
  });

  it("keeps the AI priority when the official copy has the longer description", () => {
    const official = candidate({ externalId: "localist:1:1", title: "Career Expo", description: "Meet fifty employers in the Galaxy Rooms." });
    const ai = candidate({ externalId: "ai:expo", title: "Career Expo", sourceIds: ["ai-discovery"], priority: "must_attend", priorityReason: "Matches your internship search", ingestionSource: "ai" });
    for (const order of [[official, ai], [ai, official]]) {
      expect(dedupeUpcomingEvents(order)).toEqual([expect.objectContaining({
        externalId: "localist:1:1", priority: "must_attend", priorityReason: "Matches your internship search",
      })]);
    }
  });
});
