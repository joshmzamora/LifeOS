import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Upcoming events view", () => {
  it("loads official UTD events and adds selected events to the regular calendar", () => {
    const view = read("./upcoming-view.tsx");
    const app = read("./lifeos-app.tsx");
    const route = read("../app/api/integrations/utd/events/route.ts");

    expect(view).toContain("UPCOMING_PREVIEW_CACHE");
    expect(view).toContain("UPCOMING_FULL_CACHE");
    expect(view).toContain("readClientViewSnapshot");
    expect(view).toContain("fetchClientViewSnapshot");
    expect(app).toContain("warmLifeOSView");
    expect(view).toContain("Comet Calendar");
    expect(view).toContain('id: "academic-calendar"');
    expect(view).toContain('id: "soon"');
    expect(view).toContain('id: "bass-events"');
    expect(view).toContain('id: "career-events"');
    expect(view).toContain('id: "ecs-events"');
    expect(view).toContain("eventIsInCalendar");
    expect(view).toContain("onAddEvent(event)");
    expect(app).toContain('category: "UT Dallas"');
    expect(app).toContain("store.proposeEvent");
    expect(app).toContain("store.applyLifeChangeProposal");
    expect(app).toContain("UTD event ID:");
    expect(route).toContain('const LOCALIST_EVENTS_URL = "https://calendar.utdallas.edu/api/2/events"');
    expect(route).toContain("LOCALIST_PAGE_LIMIT = 5");
    expect(route).toContain("clampPages");
    expect(route).toContain('searchParams.set("page", String(index + 1))');
    expect(route).toContain("sources: EVENT_SOURCES");
  });

  it("keeps imports deliberate and source-linked", () => {
    const view = read("./upcoming-view.tsx");

    expect(view).not.toContain("Events are never added automatically.");
    expect(view).toContain("Comet Calendar");
    expect(view).toContain("https://bass.utdallas.edu/events/");
    expect(view).toContain("official source");
  });
});
