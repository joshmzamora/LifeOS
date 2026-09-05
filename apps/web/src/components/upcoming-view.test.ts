import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Upcoming events view", () => {
  it("loads public UTD events and adds selected events to the regular calendar", () => {
    const view = read("./upcoming-view.tsx");
    const app = read("./lifeos-app.tsx");
    const route = read("../app/api/integrations/utd/events/route.ts");

    expect(view).toContain("UPCOMING_PREVIEW_CACHE");
    expect(view).toContain("UPCOMING_FULL_CACHE");
    expect(view).toContain("readClientViewSnapshot");
    expect(view).toContain("fetchClientViewSnapshot");
    expect(app).toContain("warmLifeOSView");
    expect(view).toContain('id: "for-you"');
    expect(view).toContain('id: "today"');
    expect(view).toContain('id: "weekend"');
    expect(view).toContain('id: "career"');
    expect(view).toContain('id: "engineering"');
    expect(view).toContain('id: "free-food"');
    expect(view).toContain("Worth checking out");
    expect(view).toContain("upcomingCalendarFit");
    expect(view).toContain("upcomingEventBadges");
    expect(view).toContain("rankUpcomingEvents");
    expect(view).toContain("followedOrganizers");
    expect(view).toContain("eventIsInCalendar");
    expect(view).toContain("onAddEvent(event)");
    expect(app).toContain('category: "UT Dallas"');
    expect(app).toContain("store.proposeEvent");
    expect(app).toContain("store.applyLifeChangeProposal");
    expect(app).toContain("UTD event ID:");
    expect(route).toContain('const LOCALIST_EVENTS_URL = "https://calendar.utdallas.edu/api/2/events"');
    expect(route).toContain("buildUtdClubsRequestUrl");
    expect(route).toContain("loadUtdClubsEvents");
    expect(route).toContain("LOCALIST_PAGE_LIMIT = 5");
    expect(route).toContain("clampPages");
    expect(route).toContain('searchParams.set("page", String(index + 1))');
    expect(route).toContain("sources: EVENT_SOURCES");
  });

  it("keeps imports deliberate and source-linked", () => {
    const view = read("./upcoming-view.tsx");
    const sources = read("../lib/integrations/utd/upcoming-sources.ts");

    expect(view).not.toContain("Events are never added automatically.");
    expect(view).toContain("Official source");
    expect(sources).toContain("https://clubs.utdnebula.com/events");
    expect(sources).toContain("https://bass.utdallas.edu/events/");
    expect(sources).toContain("Student Emails");
    expect(sources).toContain("Weeks of Welcome");
    expect(sources).toContain("Homecoming");
  });
});
