import { describe, expect, it } from "vitest";
import {
  UTD_MORE_UPCOMING_SOURCES,
  UTD_PRIMARY_UPCOMING_SOURCES,
  UTD_UPCOMING_SOURCES,
  utdUpcomingSourceById,
} from "./upcoming-sources";

describe("UTD Upcoming source catalog", () => {
  it("keeps source ids unique and public links explicit", () => {
    const ids = UTD_UPCOMING_SOURCES.map((source) => source.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(UTD_UPCOMING_SOURCES.every((source) => source.officialUrl.startsWith("https://"))).toBe(true);
  });

  it("promotes the broadest event feeds without hiding specialty sources", () => {
    expect(UTD_PRIMARY_UPCOMING_SOURCES.map((source) => source.id)).toEqual([
      "comet-calendar",
      "utd-clubs",
      "bass-events",
      "urec-events",
      "athletics-events",
    ]);
    expect(UTD_MORE_UPCOMING_SOURCES.map((source) => source.id)).toEqual(expect.arrayContaining([
      "academic-calendar",
      "innovation-events",
      "honors-events",
      "student-emails",
      "acm-utd",
      "weeks-of-welcome",
      "iweek",
      "homecoming",
    ]));
  });

  it("marks direct public event feeds as live", () => {
    expect(utdUpcomingSourceById("utd-clubs")).toMatchObject({ liveInFeed: true, primary: true });
    expect(utdUpcomingSourceById("student-emails")).toMatchObject({ liveInFeed: true });
    expect(utdUpcomingSourceById("acm-utd")).toMatchObject({ liveInFeed: true });
  });
});
