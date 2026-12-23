import { describe, expect, it } from "vitest";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { bestFirst, buildSections, hasFreeFood, isAcademicDate, isForSomeoneElse, kindOf, matchesFilter, pickScore, isOnCampus, priceLabel, seriesOf, titleOf, weekendDays } from "./picks";

// Tuesday afternoon in Dallas.
const NOW = Date.parse("2026-12-08T21:00:00Z");
let count = 0;
/** `at` is Dallas time (CST). */
function event(title: string, at: string, more: Partial<UtdEventCandidate> = {}): UtdEventCandidate {
  const start = Date.parse(`${at}:00-06:00`);
  return { externalId: `e${count++}`, title, start: new Date(start).toISOString(), end: new Date(start + 2 * 3_600_000).toISOString(), allDay: false, url: "https://a.b/c", sourceIds: ["visit-plano"], venue: `Place ${count}`, ...more };
}
const campus = (title: string, at: string, more: Partial<UtdEventCandidate> = {}) => event(title, at, { sourceIds: ["comet-calendar"], ...more });
const titles = (events: UtdEventCandidate[]) => events.map(titleOf);

describe("what an event is", () => {
  it("goes by its title first, then its place and tags", () => {
    expect(kindOf(event("Holiday Movies Trivia Night", "2026-12-08T19:00"))).toBe("games");
    expect(kindOf(event("Jasmine Ellis", "2026-12-08T19:30", { venue: "Mic Drop Comedy Plano" }))).toBe("comedy");
    expect(kindOf(event("Randy Hawkins", "2026-12-08T19:30", { tags: ["Music & Comedy", "Food & Drink"] }))).toBe("music");
    expect(kindOf(campus("General Meeting", "2026-12-08T19:00", { sourceIds: ["utd-clubs"] }))).toBe("clubs");
  });

  it("reads the lowest price, and knows a free happy hour isn't a free event", () => {
    expect(priceLabel(event("Show", "2026-12-08T19:00", { cost: "$16.27 - $212.72" }))).toBe("From $16");
    expect(priceLabel(event("Show", "2026-12-08T19:00", { cost: "Free - RSVP" }))).toBe("Free");
    expect(priceLabel(event("Happy Hour at Bill's", "2026-12-08T17:00", { cost: "Free", free: true }))).toBeNull();
    expect(priceLabel(event("Show", "2026-12-08T19:00", { cost: "None" }))).toBeNull();
    expect(priceLabel(event("Show", "2026-12-08T19:00", { cost: "$20 + $1.90 service fee" }))).toBe("From $20");
    expect(priceLabel(event("Show", "2026-12-08T19:00", { cost: "Adults: $16, Students: $12, Children (6-12): $6, Under 6: Free" }))).toBe("From $12");
    expect(priceLabel(event("Show", "2026-12-08T19:00", { cost: "$15 Adults (13+); $12 Youth (3-12); $12 Military $12 Seniors (65+)" }))).toBe("From $15");
    expect(priceLabel(event("Show", "2026-12-08T19:00", { cost: "$10 Seniors $20 Adults" }))).toBe("From $20");
    expect(priceLabel(event("Show", "2026-12-08T19:00", { cost: "$20 plus $2 fee" }))).toBe("From $20");
    expect(priceLabel(event("Show", "2026-12-08T19:00", { cost: "$42 to $108" }))).toBe("From $42");
    expect(priceLabel(event("Show", "2026-12-08T19:00", { cost: "$5 Early Bird. Free for UTD Comet Card Holders" }))).toBe("Free");
    expect(hasFreeFood(campus("Finals break", "2026-12-08T12:00", { description: "Lunch provided while it lasts." }))).toBe(true);
  });

  it("drops a year or month from the end of a title, never the whole title", () => {
    expect(titleOf(event("Deerfield Holiday Lights 2026", "2026-12-08T19:00"))).toBe("Deerfield Holiday Lights");
    expect(titleOf(event("Live Music in the Lounge | December", "2026-12-08T19:00"))).toBe("Live Music in the Lounge");
    expect(titleOf(event("2027", "2026-12-08T19:00"))).toBe("2027");
    expect(titleOf(event("General Meeting", "2026-12-08T19:00", { organizer: "Chess Club" }))).toBe("Chess Club: General Meeting");
    expect(kindOf(event("Soccer: More Than a Game Exhibit", "2026-12-08T10:00"))).toBe("arts");
  });
});

describe("what is left out", () => {
  it("leaves notices, staff training, children's events and applicants' sessions out", () => {
    for (const title of ["Canvas Training: Gradebook", "You Are Closer to a Master's Degree Than You Think!", "MS Finance Online Information Session", "EMBA Open House", "Family Fun Day! Create Your Own Squishy", "Santa's Portrait Studio"]) {
      expect(isForSomeoneElse(campus(title, "2026-12-08T12:00")), title).toBe(true);
    }
    expect(isForSomeoneElse(campus("Scholars and Sips", "2026-12-08T16:00", { tags: ["Faculty & Staff", "Research"] }))).toBe(true);
    expect(isForSomeoneElse(campus("Comet Men's Basketball", "2026-12-08T19:00", { tags: ["Undergraduate Students", "Faculty & Staff"] }))).toBe(false);
    // An assistant's explicit choice wins over the rules.
    expect(isForSomeoneElse(campus("Research Open House", "2026-12-08T19:00", { priority: "high_value" }))).toBe(false);
  });

  it("goes by a source's own page, not by a word Comet Calendar matched", () => {
    const guess = campus("Spring Play Auditions", "2026-12-10T19:00", { externalId: "localist:1:1", sourceIds: ["comet-calendar", "academic-calendar", "athletics-events"] });
    expect(isForSomeoneElse(guess)).toBe(false);
    expect(kindOf(guess)).toBe("arts");
  });

  it("knows what is really on campus, and leaves away games out", () => {
    const games = (title: string, more = {}) => campus(title, "2026-12-10T19:00", { externalId: "utd-athletics:1", sourceIds: ["athletics-events"], ...more });
    expect(isForSomeoneElse(games("Women's Basketball at Texas A&M International"))).toBe(true);
    expect(isForSomeoneElse(games("Women's Basketball vs UT Permian Basin"))).toBe(false);
    expect(isOnCampus(campus("Christmas Bird Count", "2026-12-10T07:00", { miles: 19.6 }))).toBe(false);
    expect(isOnCampus(campus("Meetup", "2026-12-10T07:00", { ingestionSource: "ai" }))).toBe(false);
    // Both calendars list the same game day.
    const day = [games("Women's Basketball vs Lamar"), campus("Comet Women's/Men's Basketball", "2026-12-10T17:30", { externalId: "localist:2:2" }), campus("Comet Men's Basketball", "2026-12-14T17:30", { externalId: "localist:3:3" })];
    expect(buildSections(day, { now: NOW }).count).toBe(2);
    expect(buildSections(day, { now: NOW, query: "lamar" }).count).toBe(0);
    expect(titleOf(campus("Comet Women's/Men's Basketball", "2026-12-10T17:30", { description: "UT Dallas vs. Angelo State. Doors open at five." }))).toBe("Comet Women's/Men's Basketball vs Angelo State");
  });

  it("keeps the dates a student needs apart, without the half-term ones", () => {
    const date = (title: string) => campus(title, "2026-12-10T00:00", { allDay: true, tags: ["Academic Calendar"] });
    expect(isAcademicDate(date("Spring 2027 Classes Begin Full Term Session"))).toBe(true);
    expect(isAcademicDate(date("Spring 2027 Classes Begin 1st 8-week Session"))).toBe(false);
    const sections = buildSections([date("Fall 2026 University Closings: Winter Break"), event("Trivia Night", "2026-12-09T19:00")], { now: NOW });
    expect(sections.dates).toHaveLength(1);
    expect(sections.count).toBe(1);
  });
});

describe("the order", () => {
  it("puts something free and near tonight before something dear, far or an advert", () => {
    const free = event("Trivia Night", "2026-12-08T19:00", { cost: "Free", miles: 4 });
    expect(pickScore(free)).toBeGreaterThan(pickScore(event("Trivia Night", "2026-12-08T19:00", { cost: "$75", miles: 30 })));
    expect(pickScore(event("Christmas Eve Dining at Taverna", "2026-12-08T19:00"))).toBeLessThan(5);
  });

  it("never fills up with one place or one kind", () => {
    const list = [1, 2, 3].map((n) => event(`Comedy Show ${n}`, "2026-12-09T20:00", { venue: "Mic Drop Comedy", cost: "Free" }));
    expect(kindOf(bestFirst([...list, event("Farmers Market", "2026-12-09T20:00", { cost: "Free" })])[1])).toBe("outdoors");
    expect(bestFirst(list, 2)).toHaveLength(2);
  });

  it("splits into tonight, the weekend and the days after", () => {
    const { top, today, weekend, later } = buildSections([
      event("Trivia Night", "2026-12-08T19:00", { cost: "Free", image: "https://a.b/i.jpg" }), event("Karaoke", "2026-12-08T21:00"),
      event("Concert", "2026-12-11T20:00"), event("Lunch Concert", "2026-12-11T12:00"), event("Run Club", "2026-12-13T08:00"), event("Open Mic", "2026-12-14T20:00"),
      event("Yesterday's Party", "2026-12-07T20:00"), event("Party in Spring", "2027-03-07T20:00"),
    ], { now: NOW });
    expect(titleOf(top!)).toBe("Trivia Night");
    expect(titles(today)).toEqual(["Karaoke"]);
    expect(titles(weekend).sort()).toEqual(["Concert", "Run Club"]);
    expect(later.map(({ day, events }) => [day, titles(events)])).toEqual([["2026-12-11", ["Lunch Concert"]], ["2026-12-14", ["Open Mic"]]]);
  });

  it("shows something nightly once, but every home game", () => {
    const nightly = ["09", "10", "11"].map((day) => event("City Rink", `2026-12-${day}T19:00`, { venue: "Main Street Garden" }));
    const games = ["09", "12"].map((day) => campus("Comet Men's Basketball", `2026-12-${day}T19:00`, { venue: "Activity Center" }));
    const sections = buildSections([...nightly.reverse(), ...games], { now: NOW });
    expect(sections.count).toBe(3);
  });

  it("lists exhibitions apart, and only what is on or near", () => {
    const { running, count: things } = buildSections([campus("Medieval Marvels", "2026-12-08T00:00", { allDay: true, end: "2026-12-09T06:00:00Z", lastDay: "2027-03-31", tags: ["Arts & Culture"] })], { now: NOW, all: true });
    expect(titles(running)).toEqual(["Medieval Marvels"]);
    expect(things).toBe(0);
  });

  it("knows which weekend is meant", () => {
    expect(weekendDays(NOW)).toEqual(["2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(weekendDays(Date.parse("2026-12-13T18:00:00Z"))).toEqual(["2026-12-13"]);
    // An hour before midnight, the night before the clocks go forward.
    expect(weekendDays(Date.parse("2027-03-13T05:30:00Z"))).toEqual(["2027-03-12", "2027-03-13", "2027-03-14"]);
  });
});

describe("a first look", () => {
  it("is short, spread over places, and says how much it left out", () => {
    const list = [
      ...Array.from({ length: 9 }, (_, n) => event(`Trivia Night ${n}`, "2026-12-08T19:00")),
      ...Array.from({ length: 4 }, (_, n) => event(`Concert ${n}`, `2026-12-1${4 + n}T20:00`, { venue: "Love & War" })),
      ...Array.from({ length: 5 }, (_, n) => event(`Karaoke ${n}`, "2026-12-15T20:00")),
      event("Trivia Finals", "2026-12-26T19:00"),
    ];
    const look = buildSections(list, { now: NOW });
    expect(look.today).toHaveLength(5);
    expect(look.later.every(({ events }) => events.length <= 2)).toBe(true);
    expect(look.later.flatMap(({ events }) => events).filter(({ venue }) => venue === "Love & War")).toHaveLength(2);
    expect(look.later.some(({ day }) => day === "2026-12-26")).toBe(false);
    const shown = 1 + look.today.length + look.later.flatMap(({ events }) => events).length;
    expect(look.more).toBe(list.length - shown);
    const all = buildSections(list, { now: NOW, all: true });
    expect([all.more, all.count, 1 + all.today.length + all.weekend.length + all.later.flatMap(({ events }) => events).length]).toEqual([0, 19, 19]);
    expect(buildSections(list, { now: NOW, filter: "music" }).later.flatMap(({ events }) => events).length).toBe(3);
  });

  it("knows a holiday menu, a dear dinner and a class in town are no nights out", () => {
    expect(pickScore(event("New Year's Eve at Toulouse", "2026-12-31T17:00", { description: "A four-course prix fixe menu." }))).toBeLessThan(5);
    expect(pickScore(event("New Year's Eve Bash", "2026-12-31T20:00", { cost: "Free" }))).toBeGreaterThan(20);
    expect(pickScore(event("Mahjong Tea", "2026-12-09T14:00", { cost: "$146" }))).toBeLessThan(5);
    expect(kindOf(event("Dealing with Anger", "2026-12-09T19:00"))).toBe("other");
    expect(isForSomeoneElse(campus("JSOM Alumni Induction Ceremony", "2026-12-09T19:00", { tags: ["Undergraduate Students"] }))).toBe(true);
  });

  it("counts a show's other performance once", () => {
    const shows = [event("Sleeping Beauty", "2026-12-15T19:00", { venue: "Eisemann" }), event("Sleeping Beauty – Outreach Performances", "2026-12-16T19:00", { venue: "Eisemann" })];
    expect(buildSections(shows, { now: NOW }).count).toBe(1);
  });
});

describe("narrowing it down", () => {
  const list = [event("Trivia Night", "2026-12-08T19:00", { cost: "Free" }), event("Stand-up Comedy", "2026-12-09T19:00", { cost: "$20" }), campus("Comet Men's Basketball", "2026-12-10T19:00"), event("Kids Night Out", "2026-12-10T17:00")];

  it("hides a whole series, and doesn't suggest the next one of what you are going to", () => {
    const nights = ["08", "09", "10"].map((day) => event("Cirque", `2026-12-${day}T19:30`, { venue: "Winspear" }));
    expect(buildSections(nights, { now: NOW, hidden: new Set([seriesOf(nights[1])]) }).count).toBe(0);
    expect(buildSections(nights, { now: NOW, going: new Set([nights[0].externalId]) }).count).toBe(0);
  });

  it("filters by kind, price and place", () => {
    expect(list.filter((item) => matchesFilter(item, "free"))).toEqual([list[0]]);
    expect(list.filter((item) => matchesFilter(item, "campus"))).toEqual([list[2]]);
    expect(list.filter((item) => matchesFilter(item, "sports"))).toEqual([list[2]]);
  });

  it("finds by any word, also what browsing leaves out, and never what was hidden", () => {
    expect(buildSections(list, { now: NOW, query: "kids night" }).count).toBe(1);
    expect(buildSections(list, { now: NOW, query: "comedy zebra" }).count).toBe(0);
    expect(buildSections(list, { now: NOW, hidden: new Set([seriesOf(list[0])]) }).count).toBe(2);
  });
});
