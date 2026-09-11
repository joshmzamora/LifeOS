import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Upcoming calendar view", () => {
  it("renders Upcoming as a separate read-only calendar instead of the real LifeOS schedule", () => {
    const view = read("./upcoming-view.tsx");
    const calendar = read("./upcoming-calendar-view.tsx");
    const app = read("./lifeos-app.tsx");

    expect(view).toContain("UpcomingCalendarView");
    expect(calendar).toContain("UPCOMING_PREVIEW_CACHE");
    expect(calendar).toContain("UPCOMING_FULL_CACHE");
    expect(calendar).toContain("dedupeUpcomingEvents");
    expect(calendar).toContain("Upcoming Calendar");
    expect(calendar).toContain("My Calendar");
    expect(calendar).toContain("Nothing here is added to your real calendar unless you choose it.");
    expect(calendar).toContain("Add to My Calendar");
    expect(calendar).toContain("eventIsInCalendar");
    expect(app).toContain('category: "UT Dallas"');
    expect(app).toContain("store.proposeEvent");
    expect(app).toContain("store.applyLifeChangeProposal");
    expect(app).toContain("UTD event ID:");
  });

  it("lays Upcoming events on a weekly time grid with useful category filters", () => {
    const calendar = read("./upcoming-calendar-view.tsx");
    const css = read("./upcoming-calendar-view.module.css");

    expect(calendar).toContain('id: "career"');
    expect(calendar).toContain('id: "engineering"');
    expect(calendar).toContain('id: "clubs"');
    expect(calendar).toContain('id: "academic"');
    expect(calendar).toContain('id: "research"');
    expect(calendar).toContain('id: "sports"');
    expect(calendar).toContain('id: "arts"');
    expect(calendar).toContain('id: "wellness"');
    expect(calendar).toContain('id: "honors"');
    expect(calendar).toContain("getWeekDays");
    expect(calendar).toContain("eventPosition");
    expect(calendar).toContain("allDayByDay");
    expect(calendar).toContain("timedByDay");
    expect(css).toContain("grid-template-columns: 54px repeat(7");
    expect(css).toContain("overflow-x: auto");
  });

  it("provides a two-way My Calendar and Upcoming Calendar switch", () => {
    const view = read("./upcoming-view.tsx");
    const switcher = read("./calendar-kind-switcher.tsx");
    const bootstrap = read("./personal-profile-bootstrap.tsx");

    expect(view).toContain('detail: "week"');
    expect(switcher).toContain("My Calendar");
    expect(switcher).toContain("Upcoming Calendar");
    expect(switcher).toContain('detail: "upcoming"');
    expect(bootstrap).toContain("<CalendarKindSwitcher />");
  });

  it("keeps source data deliberate and linked", () => {
    const calendar = read("./upcoming-calendar-view.tsx");
    const sources = read("../lib/integrations/utd/upcoming-sources.ts");
    const route = read("../app/api/integrations/utd/events/route.ts");

    expect(calendar).toContain("Official source");
    expect(sources).toContain("https://clubs.utdnebula.com/events");
    expect(sources).toContain("https://bass.utdallas.edu/events/");
    expect(route).toContain('const LOCALIST_EVENTS_URL = "https://calendar.utdallas.edu/api/2/events"');
    expect(route).toContain("buildUtdClubsRequestUrl");
    expect(route).toContain("loadUtdClubsEvents");
  });
});
