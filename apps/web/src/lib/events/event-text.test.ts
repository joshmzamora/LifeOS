import { describe, expect, it } from "vitest";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { fullWhenText, whenText } from "./event-text";

const event = (start: string, end: string, more: Partial<UtdEventCandidate> = {}): UtdEventCandidate =>
  ({ externalId: "e", title: "Show", start, end, allDay: true, url: "https://a.b/c", sourceIds: [], ...more });

describe("something open for a while", () => {
  // January 2 to 14, all day.
  const show = event("2027-01-02T06:00:00Z", "2027-01-15T05:59:59Z");
  it("says when it opens, then until when it is open", () => {
    const [before, after] = [Date.parse("2026-12-23T23:00:00Z"), Date.parse("2027-01-05T18:00:00Z")];
    expect([whenText(show, before), fullWhenText(show, before)]).toEqual(["From Jan 2", "Saturday, January 2 – Thursday, January 14"]);
    expect([whenText(show, after), fullWhenText(show, after)]).toEqual(["Until Jan 14", "Until Thursday, January 14"]);
    // Opens later today.
    expect(whenText({ ...show, allDay: false, start: "2027-01-05T20:00:00Z" }, after)).toBe("From 2 PM");
  });
});

describe("all-day events", () => {
  it("name their last day only when it is another day", () => {
    expect(fullWhenText(event("2026-12-31T06:00:00Z", "2027-01-03T05:59:59Z"))).toBe("Thursday, December 31 – Saturday, January 2, all day");
    expect(fullWhenText(event("2026-12-31T06:00:00Z", "2027-01-01T06:00:00Z"))).toBe("Thursday, December 31, all day");
    // The clocks change on these days, which have 23 and 25 hours.
    expect(fullWhenText(event("2027-03-14T06:00:00Z", "2027-03-15T05:00:00Z"))).toBe("Sunday, March 14, all day");
    expect(fullWhenText(event("2026-11-01T05:00:00Z", "2026-11-02T06:00:00Z"))).toBe("Sunday, November 1, all day");
  });
});
