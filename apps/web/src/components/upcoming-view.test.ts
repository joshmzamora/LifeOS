import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Upcoming calendar view", () => {
  it("renders Upcoming as a separate discovery calendar under Calendar", () => {
    const view = read("./upcoming-view.tsx");
    const calendar = read("./upcoming-calendar-view.tsx");
    const navigation = read("./navigation.tsx");
    const utdHub = read("./lifeos-four-part-shell.tsx");

    expect(view).toContain("UpcomingCalendarView");
    expect(calendar).toContain("UPCOMING_PREVIEW_CACHE");
    expect(calendar).toContain("UPCOMING_FULL_CACHE");
    expect(calendar).toContain("dedupeUpcomingEvents");
    expect(calendar).toContain("My Calendar");
    expect(calendar).toContain("Discovery from AI and UTD sources");
    expect(calendar).toContain("Add to My Calendar");
    expect(calendar).toContain("eventIsInCalendar");
    expect(navigation).toContain('item.id === "week" && activeView === "upcoming"');
    expect(utdHub).not.toContain('id: "upcoming"');
  });

  it("supports dense-event browsing with week, day, agenda, filters, and overflow", () => {
    const calendar = read("./upcoming-calendar-view.tsx");
    const css = read("./upcoming-calendar-view.module.css");

    expect(calendar).toContain('id: "top"');
    expect(calendar).toContain('id: "career"');
    expect(calendar).toContain('id: "engineering"');
    expect(calendar).toContain('id: "clubs"');
    expect(calendar).toContain('id: "research"');
    expect(calendar).toContain("Must attend");
    expect(calendar).toContain("High value");
    expect(calendar).toContain('DisplayMode = "week" | "day" | "agenda"');
    expect(calendar).toContain("layoutUpcomingTimedEvents");
    expect(calendar).toContain("showOverflow");
    expect(calendar).toContain("Free only");
    expect(calendar).toContain("Hide added");
    expect(calendar).toContain("Best this week");
    expect(css).toContain("grid-template-columns: 50px repeat(7");
    expect(css).toContain(".dayView");
    expect(css).toContain(".timedMore");
    expect(css).toContain(".agendaEvent");
  });

  it("loads AI-ingested discovery events separately from My Calendar with batched availability", () => {
    const calendar = read("./upcoming-calendar-view.tsx");
    const route = read("../app/api/upcoming/events/route.ts");
    const worker = read("../worker/lifeos-user-with-calendar-feed.ts");

    expect(calendar).toContain('fetch("/api/upcoming/events"');
    expect(calendar).toContain("mergeDiscoveryEvents");
    expect(route).toContain('"https://lifeos.internal/upcoming-events"');
    expect(route).toContain('"https://lifeos.internal/snapshot"');
    expect(route).toContain("calendarAvailability(snapshot");
    expect(worker).toContain("upcoming_event_candidates");
    expect(worker).toContain("ai-discovery");
    expect(worker).toContain("must_attend");
    expect(worker).not.toContain("applyLifeChangeProposal");
  });

  it("checks and batches real schedule availability for discovery filtering", () => {
    const calendar = read("./upcoming-calendar-view.tsx");
    const availabilityRoute = read("../app/api/calendar/availability/route.ts");
    const availability = read("../lib/planning/calendar-availability.ts");

    expect(calendar).toContain('fetch("/api/calendar/availability"');
    expect(calendar).toContain("ranges: chunk.map");
    expect(calendar).toContain("availabilityById");
    expect(calendar).toContain("You’re free");
    expect(calendar).toContain("Schedule conflict");
    expect(calendar).toContain("Add anyway");
    expect(availabilityRoute).toContain("Array.isArray(payload.ranges)");
    expect(availabilityRoute).toContain('"https://lifeos.internal/snapshot"');
    expect(availabilityRoute).toContain("calendarAvailability(snapshot");
    expect(availability).toContain('DEFAULT_TIME_ZONE = "America/Chicago"');
    expect(availability).toContain("workSessions");
    expect(availability).toContain("recurrenceDays");
  });

  it("adds density filters to My Calendar without changing the stored schedule", () => {
    const controls = read("./calendar-visibility-controls.tsx");
    const css = read("./calendar-visibility-controls.module.css");
    const bootstrap = read("./personal-profile-bootstrap.tsx");

    expect(controls).toContain('label: "Classes"');
    expect(controls).toContain('label: "Events"');
    expect(controls).toContain('label: "Work"');
    expect(controls).toContain("dataset.calendarFilter");
    expect(css).toContain('data-calendar-filter="classes"');
    expect(bootstrap).toContain("<CalendarVisibilityControls />");
  });

  it("provides a two-way My Calendar and Upcoming switch", () => {
    const view = read("./upcoming-view.tsx");
    const switcher = read("./calendar-kind-switcher.tsx");
    const bootstrap = read("./personal-profile-bootstrap.tsx");

    expect(view).toContain('detail: "week"');
    expect(switcher).toContain("My Calendar");
    expect(switcher).toContain("Upcoming Calendar");
    expect(switcher).toContain('detail: "upcoming"');
    expect(bootstrap).toContain("<CalendarKindSwitcher />");
  });
});
