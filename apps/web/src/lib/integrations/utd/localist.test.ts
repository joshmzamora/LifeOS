import { describe, expect, it } from "vitest";
import { normalizeUtdLocalistResponse } from "./localist";

const NOW = Date.parse("2026-08-10T12:00:00-05:00");

describe("UTD Localist normalization", () => {
  it("normalizes and classifies an ECS recruiting event", () => {
    const [event] = normalizeUtdLocalistResponse({
      events: [{
        event: {
          id: 42,
          title: "Jonsson School Engineering Internship Fair",
          localist_url: "https://calendar.utdallas.edu/event/example",
          location_name: "ECSW",
          description_text: "Meet recruiting employers.",
          departments: [{ name: "Erik Jonsson School of Engineering and Computer Science" }],
          topics: [{ name: "Career and Professional Development" }],
          event_instances: [{
            event_instance: {
              id: 420,
              start: "2026-08-20T13:00:00-05:00",
              end: "2026-08-20T16:00:00-05:00",
              all_day: false,
            },
          }],
        },
      }],
    }, NOW);

    expect(event.externalId).toBe("localist:42:420");
    expect(event.sourceIds).toEqual(expect.arrayContaining(["comet-calendar", "ecs-events", "career-events"]));
    expect(event.location).toBe("ECSW");
  });

  it("uses a one-hour fallback when Localist omits an end time", () => {
    const [event] = normalizeUtdLocalistResponse({
      events: [{
        event: {
          id: 7,
          title: "Honors Book Party",
          event_instances: [{ event_instance: { id: 70, start: "2026-08-21T18:00:00-05:00" } }],
        },
      }],
    }, NOW);
    expect(Date.parse(event.end) - Date.parse(event.start)).toBe(60 * 60 * 1_000);
    expect(event.sourceIds).toContain("honors-events");
  });

  it("classifies Bass School events from their official department metadata", () => {
    const [event] = normalizeUtdLocalistResponse({
      events: [{
        event: {
          id: 75,
          title: "Visiting Artist Exhibition",
          departments: [{ name: "Harry W. Bass Jr. School of Arts, Humanities, and Technology" }],
          event_instances: [{ event_instance: { id: 750, start: "2026-09-08T11:00:00-05:00" } }],
        },
      }],
    }, NOW);

    expect(event.sourceIds).toEqual(expect.arrayContaining(["comet-calendar", "bass-events"]));
  });

  it("uses a full-day fallback for all-day events without an end time", () => {
    const [event] = normalizeUtdLocalistResponse({
      events: [{
        event: {
          id: 71,
          title: "Fall Census Day",
          event_instances: [{ event_instance: { id: 710, start: "2026-08-31T00:00:00-05:00", all_day: true } }],
        },
      }],
    }, NOW);

    expect(event.allDay).toBe(true);
    expect(Date.parse(event.end) - Date.parse(event.start)).toBe(24 * 60 * 60 * 1_000);
  });

  it("keeps an ongoing instance current when its end time is omitted", () => {
    const now = Date.parse("2026-08-21T18:30:00-05:00");
    const [event] = normalizeUtdLocalistResponse({
      events: [{
        event: {
          id: 8,
          title: "Recurring Campus Event",
          event_instances: [
            { event_instance: { id: 80, start: "2026-08-21T18:00:00-05:00" } },
            { event_instance: { id: 81, start: "2026-08-28T18:00:00-05:00" } },
          ],
        },
      }],
    }, now);

    expect(event.externalId).toBe("localist:8:80");
    expect(event.start).toBe("2026-08-21T23:00:00.000Z");
    expect(event.end).toBe("2026-08-22T00:00:00.000Z");
  });

  it("deduplicates repeated instances returned by an upstream page", () => {
    const event = {
      id: 9,
      title: "Campus Event",
      event_instances: [{ event_instance: { id: 90, start: "2026-08-21T18:00:00-05:00" } }],
    };
    expect(normalizeUtdLocalistResponse({ events: [{ event }, { event }] }, NOW)).toHaveLength(1);
  });

  it("ends an all-day event without an end time at the next Dallas midnight on daylight-saving days", () => {
    const ends = ["2027-03-14T00:00:00-06:00", "2026-11-01T00:00:00-05:00"].map((start, index) => normalizeUtdLocalistResponse({
      events: [{ event: { id: 100 + index, title: "Registration Day", event_instances: [{ event_instance: { id: index + 1, start, all_day: true } }] } }],
    }, NOW)[0].end);
    expect(ends).toEqual(["2027-03-15T05:00:00.000Z", "2026-11-02T06:00:00.000Z"]);
  });
});
