import { describe, expect, it } from "vitest";
import { normalizeAcmUtdEvents } from "./acm";

const NOW = Date.parse("2026-09-05T12:00:00Z");

describe("ACM UTD public events", () => {
  it("normalizes future events from ACM's public website API", () => {
    const [event] = normalizeAcmUtdEvents({
      events: [{
        id: "abc123",
        title: "ACM Industry Night",
        start: "2026-09-10T23:00:00.000Z",
        location: "ECSW 1.315",
        description: "Meet industry partners and learn about internships.",
      }],
    }, NOW);

    expect(event).toMatchObject({
      externalId: "acm-utd:abc123",
      title: "ACM Industry Night",
      location: "ECSW 1.315",
      organizer: "ACM UTD",
      url: "https://acmutd.co/events",
      sourceIds: ["acm-utd", "ecs-events", "student-organizations"],
    });
    expect(Date.parse(event.end) - Date.parse(event.start)).toBe(60 * 60 * 1_000);
  });

  it("keeps an event that is under way, like the other feeds", () => {
    const started = new Date(NOW - 20 * 60_000).toISOString();
    expect(normalizeAcmUtdEvents({ events: [{ id: "now", title: "Started", start: started }] }, NOW)).toHaveLength(1);
  });

  it("drops past and out-of-window events", () => {
    expect(normalizeAcmUtdEvents({
      events: [
        { id: "past", title: "Past", start: "2026-09-01T00:00:00Z" },
        { id: "far", title: "Far", start: "2027-01-01T00:00:00Z" },
      ],
    }, NOW, Date.parse("2026-10-01T00:00:00Z"))).toEqual([]);
  });
});
