import { expect, it } from "vitest";
import { parseRangers, parseStars, parseTribe, parseVisitPlano, plainText } from "./dallas-sources";

const NOW = Date.parse("2026-12-22T18:00:00Z");
const DAY = 86_400_000;

it("reads Visit Plano with its photo, price and distance, and links only to web pages", () => {
  const [event] = parseVisitPlano({ events: [{ event: {
    id: 7, title: "Trivia Night 2026", localist_url: "https://events.visitplano.com/event/trivia", location_name: "Legacy Hall", ticket_cost: "Free - RSVP", free: true, last_date: "2027-01-05",
    photo_url: "https://img.example/a.jpg", geo: { latitude: "33.076229", longitude: "-96.822581" }, filters: { event_types: [{ name: "Food & Drink" }] },
    event_instances: [{ event_instance: { id: 9, start: "2026-12-22T19:00:00-06:00", end: "2026-12-22T21:00:00-06:00" } }],
  } }] }, NOW);
  expect(event).toMatchObject({ externalId: "visit-plano:7:9", venue: "Legacy Hall", cost: "Free - RSVP", free: true, image: "https://img.example/a.jpg", lastDay: "2027-01-05", tags: ["Food & Drink"], sourceIds: ["visit-plano"] });
  expect(event.miles).toBeGreaterThan(5);
  expect(event.miles).toBeLessThan(10);
});

it("reads WordPress calendars, whose text is HTML and whose times are UTC", () => {
  const base = { id: 1, title: "Fish &#038; Chips &#8211; Live", url: "https://downtowndallas.com/event/x/", utc_start_date: "2026-12-23 16:00:00", utc_end_date: "2026-12-24 04:00:00", description: "<p>Hello&nbsp;<b>there</b></p>", cost: "Free", categories: [{ name: "Food &amp; Drink" }],
    image: { url: "https://img.example/full.png", sizes: { small: { url: "https://img.example/s.png", width: 300 }, big: { url: "https://img.example/b.png", width: 768 } } },
    venue: { venue: "Main Street Garden", address: "1902 Main Street", city: "Dallas", geo_lat: 32.78, geo_lng: -96.79 } };
  expect(parseTribe({ events: [base] }, "downtown-dallas")).toEqual([expect.objectContaining({
    title: "Fish & Chips – Live", start: "2026-12-23T16:00:00.000Z", end: "2026-12-24T04:00:00.000Z", description: "Hello there", image: "https://img.example/b.png", free: true, tags: ["Food & Drink"], location: "Main Street Garden · 1902 Main Street · Dallas",
  })]);
  expect(parseTribe({ events: [{ ...base, url: "javascript:alert(1)" }, { ...base, utc_start_date: "" }, null] }, "grandscape")).toEqual([]);
  // No venue comes as an empty list.
  expect(parseTribe({ events: [{ ...base, venue: [], image: false }] }, "grandscape")[0]).toMatchObject({ venue: "Grandscape" });
  expect(parseTribe("nonsense", "grandscape")).toEqual([]);
  expect(plainText("&lt;b&gt; &#x1F600; &bogus;")).toContain("😀");
});

it("keeps only home games that are still on", () => {
  const nhl = (id: number, home: string, extra = {}) => ({ id, startTimeUTC: "2026-12-24T01:00:00Z", homeTeam: { abbrev: home }, awayTeam: { commonName: { default: "Flames" } }, venue: { default: "American Airlines Center" }, gameScheduleState: "OK", ...extra });
  expect(parseStars({ games: [nhl(1, "DAL"), nhl(2, "CGY"), nhl(3, "DAL", { gameScheduleState: "PPD" }), nhl(4, "DAL", { startTimeUTC: "2027-02-24T01:00:00Z" })] }, NOW, NOW + 21 * DAY)).toMatchObject([{ externalId: "stars:1", title: "Stars vs Flames" }]);
  const mlb = (gamePk: number, home: number, detailedState = "Scheduled") => ({ gamePk, gameDate: "2026-12-24T01:00:00Z", status: { detailedState }, teams: { home: { team: { id: home } }, away: { team: { name: "Houston Astros" } } } });
  expect(parseRangers({ dates: [{ games: [mlb(1, 140), mlb(2, 117), mlb(3, 140, "Postponed")] }] }, NOW, NOW + 21 * DAY)).toMatchObject([{ title: "Rangers vs Houston Astros", venue: "Globe Life Field" }]);
  // An error page isn't "no games", or it would replace the saved list.
  expect(() => parseStars({ message: "maintenance" }, 0, 1)).toThrow();
  expect(() => parseRangers({ dates: "x" }, 0, 1)).toThrow();
});
