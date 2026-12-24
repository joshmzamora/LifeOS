import { describe, expect, it } from "vitest";
import type { UtdEventCandidate } from "./localist";
import { mergeUtdEventSources, normalizeUtdAthleticsPage } from "./sidearm";

const NOW = Date.parse("2026-09-04T12:00:00Z");

describe("UTD Athletics normalization", () => {
  it("extracts future games from Sidearm component data", () => {
    const html = `
      <script>var obj = {"type":"events","data":[
        {"id":9313,"date_utc":"2026-09-05T04:30:00Z","location":"Waipahu, Hawaii","location_indicator":"A","sport":{"title":"Men's Soccer"},"opponent":{"title":"Hawaii Pacific"},"schedule":{"url":"https://utdcomets.com/schedule.aspx?schedule=339"}},
        {"id":9000,"date_utc":"2026-09-01T14:00:00Z","sport":{"title":"Volleyball"},"opponent":{"title":"Example"}}
      ]};</script>
    `;

    const [event] = normalizeUtdAthleticsPage(html, NOW);
    expect(event).toMatchObject({
      externalId: "sidearm:9313",
      title: "Men's Soccer at Hawaii Pacific",
      location: "Waipahu, Hawaii",
      sourceIds: ["athletics-events"],
    });
    expect(Date.parse(event.end) - Date.parse(event.start)).toBe(2 * 60 * 60 * 1_000);
  });

  it("marks a game at neither team's home", () => {
    const game = (id: number, place: string) => ({ id, date_utc: "2026-11-27T20:00:00Z", location_indicator: place, sport: { title: "Men's Basketball" }, opponent: { title: "Oklahoma Baptist" } });
    const [neutral, home] = normalizeUtdAthleticsPage(`<script>var obj = ${JSON.stringify({ type: "events", data: [game(1, "N"), game(2, "H")] })};</script>`, NOW);
    expect([neutral.neutralSite, home.neutralSite]).toEqual([true, undefined]);
  });

  it("merges matching events while keeping the richest metadata", () => {
    const localist: UtdEventCandidate = {
      externalId: "localist:1:1",
      title: "Men's Soccer at Hawaii Pacific",
      start: "2026-09-05T04:30:00.000Z",
      end: "2026-09-05T06:30:00.000Z",
      allDay: false,
      description: "Match",
      location: "Away",
      url: "https://calendar.utdallas.edu/event/1",
      sourceIds: ["comet-calendar"],
    };
    const sidearm: UtdEventCandidate = {
      ...localist,
      externalId: "sidearm:9313",
      description: "Hawaii Invitational opening match",
      location: "Waipahu, Hawaii",
      organizer: "UT Dallas Athletics",
      sourceIds: ["athletics-events"],
    };

    expect(mergeUtdEventSources([localist], [sidearm])).toEqual([expect.objectContaining({
      externalId: "localist:1:1",
      description: "Hawaii Invitational opening match",
      location: "Waipahu, Hawaii",
      organizer: "UT Dallas Athletics",
      sourceIds: ["comet-calendar", "athletics-events"],
    })]);
  });

  it("keeps an all-day tournament on its own day when daylight saving time starts", () => {
    const [event] = normalizeUtdAthleticsPage(
      '<script>var obj = {"type":"events","data":[{"id":1,"date_utc":"2027-03-14T06:00:00Z","allday":true,"sport":{"title":"Golf"}}]};</script>',
      NOW,
    );
    expect(event.end).toBe("2027-03-15T05:00:00.000Z");
  });

  describe("events that share a start time", () => {
    const start = "2026-10-03T14:00:00Z";
    const event = (externalId: string, title: string, organizer?: string): UtdEventCandidate => ({
      externalId, title, start, end: "2026-10-03T16:00:00Z", allDay: false, url: "https://example.com", sourceIds: [], ...(organizer ? { organizer } : {}),
    });
    const ids = (events: UtdEventCandidate[]) => events.map((item) => item.externalId).sort();

    it("keeps the men's and women's meets apart", () => {
      const meets = [
        event("sidearm:1", "Men's Cross Country at UTD Invitational"),
        event("sidearm:2", "Women's Cross Country at UTD Invitational"),
      ];
      expect(ids(mergeUtdEventSources([], meets))).toEqual(["sidearm:1", "sidearm:2"]);
      // Comet Calendar carries only one of them.
      expect(ids(mergeUtdEventSources([event("localist:1:1", "Men's Cross Country at UTD Invitational")], meets)))
        .toEqual(["localist:1:1", "sidearm:2"]);
    });

    it("keeps different clubs' general meetings apart", () => {
      const clubs = [
        event("utd-clubs:a", "IEEE General Meeting", "IEEE"),
        event("utd-clubs:b", "ACM General Meeting", "ACM"),
        event("utd-clubs:c", "General Meeting", "Chess Club"),
        event("utd-clubs:d", "General Meeting", "Robotics Club"),
      ];
      expect(ids(mergeUtdEventSources([], clubs))).toHaveLength(4);
      // A second feed's copy joins the matching club, not the first similar title.
      const merged = mergeUtdEventSources(clubs, [{ ...event("acm-utd:1", "ACM General Meeting", "ACM UTD"), sourceIds: ["acm-utd"] }]);
      expect(merged.filter((item) => item.sourceIds.includes("acm-utd")).map((item) => item.externalId)).toEqual(["utd-clubs:b"]);
      expect(merged).toHaveLength(4);
    });
  });
});
