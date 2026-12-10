import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readUpcomingCalendarViewSource(): string {
  return [
    "./upcoming-calendar-view.tsx",
    "./upcoming-calendar-sheets.tsx",
    "./upcoming-for-you.tsx",
    "./upcoming-week-grid.tsx",
    "./upcoming-agenda.tsx",
    "../lib/planning/use-upcoming-calendar-data.ts",
  ].map(read).join("\n");
}

describe("Upcoming calendar view", () => {
  it("keeps Upcoming as a separate discovery calendar under Calendar", () => {
    const view = read("./upcoming-view.tsx");
    const calendar = readUpcomingCalendarViewSource();
    const presentation = read("../lib/planning/upcoming-calendar-presentation.ts");
    const navigation = read("./navigation.tsx");
    const utdHub = read("./utd-hub.tsx");

    expect(view).toContain("UpcomingCalendarView");
    expect(calendar).toContain("UPCOMING_PREVIEW_CACHE");
    expect(calendar).toContain("UPCOMING_FULL_CACHE");
    expect(presentation).toContain("dedupeUpcomingEvents");
    expect(read("./calendar-kind-switcher.tsx")).toContain("My calendar");
    expect(calendar).toContain("Upcoming");
    expect(calendar).toContain("Add to My Calendar");
    expect(presentation).toContain("eventIsInCalendar");
    expect(navigation).toContain('item.id === "upcoming" && activeView === "week"');
    expect(utdHub).not.toContain('id: "upcoming"');
  });

  it("uses a decision-first information architecture for dense discovery", () => {
    const calendar = readUpcomingCalendarViewSource();
    const presentation = read("../lib/planning/upcoming-calendar-presentation.ts");
    const preferences = read("../lib/planning/upcoming-calendar-preferences.ts");
    const css = read("../app/lifeos.css");

    expect(preferences).toContain('UpcomingDisplayMode = "for-you" | "week" | "agenda"');
    expect(calendar).toContain("For You");
    expect(calendar).toContain("Recommended");
    expect(calendar).toContain("More this week");
    expect(calendar).toContain("Free only");
    expect(calendar).toContain("Hide events already on My Calendar");
    expect(calendar).toContain("layoutUpcomingTimedEvents");
    expect(calendar).toContain("showOverflow");
    expect(presentation).toContain('id: "career"');
    expect(presentation).toContain('id: "engineering"');
    expect(presentation).toContain('id: "research"');
    expect(presentation).toContain('id: "innovation"');
    expect(presentation).toContain("upcomingRecommendationScore");
    expect(css).toContain(".upcoming-calendar-view_recommendationGrid");
    expect(css).toContain(".upcoming-calendar-view_summaryStrip");
    expect(css).toContain(".upcoming-calendar-view_weekFrame");
    expect(css).toContain(".upcoming-calendar-view_agendaRow");
    expect(css).not.toContain(".dayView");
  });

  it("progressively discloses secondary category controls", () => {
    const calendar = readUpcomingCalendarViewSource();
    const css = read("../app/lifeos.css");

    expect(calendar).toContain("filtersOpen");
    expect(calendar).toContain("Choose a category or show only open times.");
    expect(calendar).toContain("categoryGrid");
    expect(calendar).toContain("Reset");
    expect(css).toContain(".upcoming-calendar-view_filterPanel");
    expect(css).toContain(".upcoming-calendar-view_categoryGrid");
  });

  it("announces search and filter state to assistive technology", () => {
    const calendar = read("./upcoming-calendar-view.tsx");

    // Placeholder text is not a persistent accessible name for the search input.
    expect(calendar).toContain('aria-label="Search upcoming events"');
    // Visual data-active styling alone does not expose toggled state to screen readers.
    expect(calendar).toContain("aria-pressed={freeOnly}");
    expect(calendar).toContain("aria-expanded={filtersOpen}");
    expect(calendar).toContain("aria-pressed={filter === option.id}");
  });

  it("keeps availability recovery visible on mobile in every Upcoming mode", () => {
    const calendar = read("./upcoming-calendar-view.tsx");
    const forYou = read("./upcoming-for-you.tsx");
    const productCss = read("../app/lifeos.css");

    // The mobile layout deliberately hides the For You summary, not the shared error banner.
    expect(productCss).toContain('[data-upcoming-view="true"] .upcoming-calendar-view_summaryStrip { display: none; }');
    expect(calendar).toContain('data-upcoming-availability-error="true"');
    expect(calendar).toContain('weekAvailabilityError && (');
    expect(calendar).not.toContain('weekAvailabilityError && displayMode !== "for-you"');
    expect(forYou).not.toContain("onRetryAvailability");
    expect(productCss).toContain('.upcoming-calendar-view_message:is([data-upcoming-availability-error="true"], [data-upcoming-feed-error="true"]) button {\n  min-width: 44px;\n  min-height: 44px;');
    expect(calendar).toContain("Free only is paused, so all events are shown until availability is confirmed.");
  });

  it("supports slash-to-search without cluttering the visible toolbar", () => {
    const view = read("./upcoming-view.tsx");

    expect(view).toContain('event.key !== "/"');
    expect(view).toContain('[aria-label="Upcoming search and filters"] input');
    expect(view).toContain("input.focus()");
    expect(view).toContain("input.select()");
  });

  it("loads AI-ingested discovery events separately from My Calendar with batched availability", () => {
    const calendar = readUpcomingCalendarViewSource();
    const presentation = read("../lib/planning/upcoming-calendar-presentation.ts");
    const route = read("../app/api/upcoming/events/route.ts");
    const worker = read("../worker/lifeos-user-with-calendar-feed.ts");

    expect(calendar).toContain('fetch("/api/upcoming/events"');
    expect(presentation).toContain("mergeDiscoveryEvents");
    expect(route).toContain('"https://lifeos.internal/upcoming-events"');
    expect(route).toContain('"https://lifeos.internal/snapshot"');
    expect(route).toContain("calendarAvailability(snapshot");
    expect(worker).toContain("upcoming_event_candidates");
    expect(worker).toContain("ai-discovery");
    expect(worker).toContain("must_attend");
    expect(worker).not.toContain("applyLifeChangeProposal");
  });

  it("checks and batches real schedule availability for discovery filtering", () => {
    const calendar = readUpcomingCalendarViewSource();
    const availabilityRoute = read("../app/api/calendar/availability/route.ts");
    const availability = read("../lib/planning/calendar-availability.ts");

    expect(calendar).toContain('fetch("/api/calendar/availability"');
    expect(calendar).toContain("ranges: chunk.map");
    expect(calendar).toContain("availabilityById");
    expect(calendar).toContain("This fits your schedule");
    expect(calendar).toContain("This conflicts with My Calendar");
    expect(calendar).toContain("Add anyway");
    expect(availabilityRoute).toContain("Array.isArray(payload.ranges)");
    expect(availabilityRoute).toContain('"https://lifeos.internal/snapshot"');
    expect(availabilityRoute).toContain("calendarAvailabilityBatch(");
    expect(availability).toContain('DEFAULT_TIME_ZONE = "America/Chicago"');
    expect(availability).toContain("workSessions");
    expect(availability).toContain("recurrenceDays");
  });

  it("adds density filters to My Calendar without changing the stored schedule", () => {
    const controls = read("./calendar-visibility-controls.tsx");
    const css = read("../app/lifeos.css");
    const bootstrap = read("./personal-profile-bootstrap.tsx");

    expect(controls).toContain('label: "Classes"');
    expect(controls).toContain('label: "Events"');
    expect(controls).toContain('label: "Work"');
    expect(controls).toContain("dataset.calendarFilter");
    expect(css).toContain('data-calendar-filter="classes"');
    expect(bootstrap).toContain("<CalendarVisibilityControls />");
  });

  it("keeps a single persistent switch and synchronized week navigation", () => {
    const view = read("./upcoming-view.tsx");
    const switcher = read("./calendar-kind-switcher.tsx");
    const workspace = read("./lifeos-workspace-views.tsx");
    const bootstrap = read("./personal-profile-bootstrap.tsx");

    expect(switcher).toContain('aria-label="Calendar sections"');
    expect(switcher).toContain('onChangeView("week")');
    expect(switcher).toContain('onChangeView("upcoming")');
    expect(workspace).not.toContain('<CalendarKindSwitcher activeView={activeView} onChangeView={onChangeView} />');
    expect(workspace).toContain('anchorDate={weekAnchor}');
    expect(workspace).toContain('onChangeAnchor={onSelectFromWeek}');
    expect(view).not.toContain("useState");
    expect(bootstrap).not.toContain("<CalendarKindSwitcher");
  });
});
