import { describe, expect, it } from "vitest";
import { buildUtdClubsRequestUrl, normalizeUtdClubsResponse } from "./clubs";

const NOW = Date.parse("2026-09-05T00:00:00Z");

describe("UTD Clubs events", () => {
  it("normalizes the public tRPC event payload", () => {
    const payload = [{
      result: {
        data: {
          json: {
            data: [{
              id: "club-event-1",
              name: "Robotics General Meeting",
              description: "Meet the team and learn about current projects.",
              startTime: "2026-09-06T23:00:00.000Z",
              endTime: "2026-09-07T00:00:00.000Z",
              location: "ECSW 1.315",
              club: { name: "Comet Robotics" },
            }],
          },
        },
      },
    }];

    expect(normalizeUtdClubsResponse(payload, NOW)).toEqual([expect.objectContaining({
      externalId: "utd-clubs:club-event-1",
      title: "Robotics General Meeting",
      start: "2026-09-06T23:00:00.000Z",
      end: "2026-09-07T00:00:00.000Z",
      location: "ECSW 1.315",
      organizer: "Comet Robotics",
      description: "Meet the team and learn about current projects.",
      sourceIds: ["utd-clubs", "student-organizations"],
      url: "https://clubs.utdnebula.com/events/club-event-1",
    })]);
  });

  it("drops past and out-of-window events", () => {
    const payload = {
      data: [
        { id: "past", name: "Past", startTime: "2026-09-01T00:00:00Z", endTime: "2026-09-01T01:00:00Z" },
        { id: "far", name: "Far", startTime: "2026-12-01T00:00:00Z", endTime: "2026-12-01T01:00:00Z" },
      ],
    };

    expect(normalizeUtdClubsResponse(payload, NOW, Date.parse("2026-10-01T00:00:00Z"))).toEqual([]);
  });

  it("builds a bounded public Upcoming query", () => {
    const url = new URL(buildUtdClubsRequestUrl(500));
    expect(url.origin + url.pathname).toBe("https://clubs.utdnebula.com/api/trpc/event.findByFilters");
    expect(url.searchParams.get("batch")).toBe("1");
    const input = JSON.parse(url.searchParams.get("input") ?? "{}") as { 0?: { json?: { filters?: { size?: number; sort?: string; past?: boolean } } } };
    expect(input[0]?.json?.filters).toMatchObject({ size: 100, sort: "upcoming", past: false });
  });
});
