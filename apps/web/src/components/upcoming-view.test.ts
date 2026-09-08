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
    expect(view).not.toContain("Worth checking out");
    expect(view).toContain("upcomingCalendarFit");
    expect(view).toContain("upcomingEventBadges");
    expect(view).toContain("scoreUpcomingEvent");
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

  it("learns from event feedback and exposes opt-in smart alerts", () => {
    const view = read("./upcoming-view.tsx");
    const radar = read("../lib/integrations/utd/upcoming-radar.ts");
    const sync = read("./workspace-personal-state-sync.tsx");

    expect(view).toContain("feedbackByEventId");
    expect(view).toContain("Interested");
    expect(view).toContain("Not interested");
    expect(view).toContain("Enable smart alerts");
    expect(view).toContain("ensureNotificationPermission");
    expect(view).toContain("showUpcomingNotification");
    expect(view).toContain("smartAlertedEventIds");
    expect(radar).toContain("learnedUpcomingPreferenceScore");
    expect(radar).toContain('sampleFeedback === "interested"');
    expect(sync).toContain("feedbackByEventId");
    expect(sync).toContain("smartAlertedEventIds");
  });

  it("uses mobile-specific filters, sheets, readable sizing, and safe-area padding", () => {
    const view = read("./upcoming-view.tsx");
    const css = read("./upcoming-view.module.css");

    expect(view).toContain("showMobileFilters");
    expect(view).toContain("mobileFilterSheet");
    expect(view).toContain("mobileDetailHeader");
    expect(view).toContain("mobileTapTargetEnabled");
    expect(view).toContain('window.matchMedia("(max-width: 720px)")');
    expect(view).toContain('touchAction: "manipulation"');
    expect(view).toContain('data-mobile-primary={option.id === "for-you" || option.id === "today" || option.id === "week"}');
    expect(css).toContain("env(safe-area-inset-bottom)");
    expect(css).toContain("font-size: 16px");
    expect(css).toContain("min-height: 46px");
    expect(css).toContain("position: sticky");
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
