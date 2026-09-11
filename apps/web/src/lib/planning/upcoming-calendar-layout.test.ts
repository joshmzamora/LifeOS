import { describe, expect, it } from "vitest";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { layoutUpcomingTimedEvents } from "./upcoming-calendar-layout";

function event(id: string, start: string, end: string, priority?: UtdEventCandidate["priority"]): UtdEventCandidate {
  return {
    externalId: id,
    title: id,
    start,
    end,
    allDay: false,
    url: `https://example.com/${id}`,
    sourceIds: ["test"],
    ...(priority ? { priority } : {}),
  };
}

describe("layoutUpcomingTimedEvents", () => {
  it("only narrows events inside the collision group that actually overlaps", () => {
    const result = layoutUpcomingTimedEvents([
      event("morning-a", "2026-09-14T09:00:00-05:00", "2026-09-14T10:00:00-05:00"),
      event("morning-b", "2026-09-14T09:30:00-05:00", "2026-09-14T10:30:00-05:00"),
      event("afternoon", "2026-09-14T16:00:00-05:00", "2026-09-14T17:00:00-05:00"),
    ]);

    const morning = result.layouts.filter((item) => item.event.externalId.startsWith("morning"));
    const afternoon = result.layouts.find((item) => item.event.externalId === "afternoon");
    expect(morning.map((item) => item.laneCount)).toEqual([2, 2]);
    expect(afternoon?.laneCount).toBe(1);
    expect(result.overflows).toHaveLength(0);
  });

  it("keeps high-priority lanes visible when a time block overflows", () => {
    const result = layoutUpcomingTimedEvents([
      event("a", "2026-09-14T12:00:00-05:00", "2026-09-14T13:00:00-05:00"),
      event("b", "2026-09-14T12:00:00-05:00", "2026-09-14T13:00:00-05:00"),
      event("c", "2026-09-14T12:00:00-05:00", "2026-09-14T13:00:00-05:00", "must_attend"),
      event("d", "2026-09-14T12:00:00-05:00", "2026-09-14T13:00:00-05:00", "high_value"),
    ], 3);

    expect(result.layouts).toHaveLength(2);
    expect(result.layouts.every((item) => item.laneCount === 3)).toBe(true);
    expect(result.layouts.map((item) => item.event.externalId)).toEqual(["c", "d"]);
    expect(result.overflows).toHaveLength(1);
    expect(result.overflows[0]?.lane).toBe(2);
    expect(result.overflows[0]?.hiddenEvents.map((item) => item.externalId)).toEqual(["a", "b"]);
  });

  it("reuses a lane when one event ends exactly as the next begins", () => {
    const result = layoutUpcomingTimedEvents([
      event("anchor", "2026-09-14T09:00:00-05:00", "2026-09-14T11:00:00-05:00"),
      event("first", "2026-09-14T09:30:00-05:00", "2026-09-14T10:00:00-05:00"),
      event("second", "2026-09-14T10:00:00-05:00", "2026-09-14T10:30:00-05:00"),
    ]);

    expect(result.layouts.map((item) => item.laneCount)).toEqual([2, 2, 2]);
    expect(result.overflows).toHaveLength(0);
  });
});
