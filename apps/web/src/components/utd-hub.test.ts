import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UtdHub } from "./utd-hub";
import { isDiningClosedForDay, isDiningOpenNow } from "@/lib/integrations/utd/campus-presentation";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readLifeosAppSource(): string {
  return [
    "./lifeos-app.tsx",
    "./lifeos-workspace-views.tsx",
    "./lifeos-navigation-shell.tsx",
    "./lifeos-more-view.tsx",
    "../lib/hooks/use-app-navigation.ts",
  ].map(read).join("\n");
}

function readUtdCampusPanelSource(): string {
  return [
    "./utd-campus-panel.tsx",
    "./utd-dining-panel.tsx",
    "./utd-gym-panel.tsx",
    "./utd-hours-panel.tsx",
  ].map(read).join("\n");
}

function readGymSurfaceSource(): string {
  return [
    "./gym-surface.tsx",
    "../lib/gym/use-gym-runtime.ts",
  ].map(read).join("\n");
}

describe("UTD hub", () => {
  it("renders the UTD content without repeating the global section picker", () => {
    const html = renderToStaticMarkup(createElement(UtdHub));

    expect(html).not.toContain(">UTD</h1>");
    expect(html).not.toContain("<header");
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="UTD dining content"');
    expect(html).not.toContain('aria-label="UTD sections"');
    expect(html).not.toContain('role="tab"');
  });

  it("routes the current app directly to Roommates and the UTD sections", () => {
    const page = read("../app/page.tsx");
    const app = readLifeosAppSource();
    const shell = read("./utd-hub.tsx");
    const legacy = readUtdCampusPanelSource();
    const navigation = read("./navigation.tsx");

    expect(page).toContain("<LifeOSApp />");
    expect(app).toContain('<RoommatesView basic={basic} onBack=');
    expect(app).toContain('<UtdHub basic={basic} />');
    expect(shell).not.toContain('id: "tracker", label: "Tracker"');
    expect(shell).toContain('const UTD_TABS = ["gym", "hours", "dining"] as const;');
    expect(navigation).toContain('onUtdShortcut(section ?? "dining")');
    expect(shell).toContain('window.addEventListener("lifeos:utd-route", restore)');
    expect(shell).not.toContain('role="tablist"');
    expect(shell).toContain('<UtdCampusPanel part="gym" />');
    expect(shell).toContain('<UtdCampusPanel part={tab}');
    expect(shell).toContain('onOpenDining={() => chooseTab("dining")}');
    expect(shell).toContain('profileSessionStorage().getItem("lifeos.utd-scroll.v1")');
    expect(legacy).not.toContain("TrackerDashboardV2");
  });

  it("uses live UTD endpoints and keeps a verified Dining Hall West menu fallback", () => {
    const shell = readUtdCampusPanelSource();
    const cache = read("../lib/integrations/utd/client-view-cache.ts");
    expect(shell).toContain("CAMPUS_STATUS_CACHE");
    expect(shell).toContain("DINING_STATUS_CACHE");
    expect(shell).toContain("diningMenuCache");
    expect(shell).toContain("readClientViewSnapshot");
    expect(cache).toContain('url: "/api/integrations/utd/campus-status"');
    expect(cache).toContain('url: "/api/integrations/utd/dining"');
    expect(cache).toContain("/api/integrations/utd/dining/menu?locationId=");
    expect(cache).toContain('export const DHW_LOCATION_ID = "5871478b3191a200db4e6a2b"');
    expect(shell).not.toMatch(/crowd(?:ed|ing)?\s*(?:level|score|estimate)/i);
  });

  it("shows the official weekly dining schedule with selectable days and split hours", () => {
    const shell = readUtdCampusPanelSource();
    expect(shell).toContain("dining?.schedule");
    expect(shell).toContain("hours-day-strip");
    expect(shell).toContain("item.windows.map");
    expect(shell).toContain("Official schedule");
  });

  it("uses a real upper-lower split and opens the full workout logger", () => {
    const shell = readUtdCampusPanelSource();
    const gym = readGymSurfaceSource();
    expect(shell).toContain('"upper-a"');
    expect(shell).toContain('"lower-a"');
    expect(shell).toContain('"upper-b"');
    expect(shell).toContain('"lower-b"');
    expect(shell).toContain("Upper / lower · 4 days");
    expect(shell).toContain("recommendNextGymRoutine");
    expect(shell).toContain("requestGymOpen(routineId)");
    expect(gym).toContain("detail?.routineId");
    expect(gym).toContain("createWorkoutFromRoutine");
    expect(shell).toContain("Facility details");
    expect(shell).toContain("https://urec.utdallas.edu/urec-facilities/");
  });

  it("offers only one workout resume action while a session is active", () => {
    const gymPanel = read("./utd-gym-panel.tsx");
    expect(gymPanel).toContain('aria-label="Current workout"');
    expect(gymPanel).toContain('onClick={() => openWorkoutLog()}>Resume');
    expect(gymPanel).toContain('{!activeWorkout && <button type="button" onClick={() => openWorkoutLog()}');
    expect(gymPanel).toContain('{!activeWorkout && <button type="button" onClick={() => openWorkoutLog(routine.id)}');
    expect(gymPanel).not.toContain('activeWorkout ? "Resume workout" :');
  });

  it("makes hours an open-now decision surface with direct dining access", () => {
    const shell = readUtdCampusPanelSource();
    expect(shell).toContain('["open", "Open now"]');
    expect(shell).toContain('className="hours-overview"');
    expect(shell).toContain("openDiningCount");
    expect(shell).toContain("openFacilityCount");
    expect(shell).toContain("hours-facility-rail");
    expect(shell).toContain("onOpenDining");
    expect(shell).toContain("View menu");
    expect(read("./utd-hours-panel.tsx")).not.toContain(">DHW menu</button>");
  });

  it("supports meal counts, menu search, and dietary filters", () => {
    const shell = readUtdCampusPanelSource();
    const cache = read("../lib/integrations/utd/client-view-cache.ts");
    expect(shell).toContain("Search Dining Hall West menu");
    expect(shell).toContain("DINING_FILTERS");
    expect(shell).toContain("Gluten-friendly");
    expect(shell).toContain("matching dishes");
    expect(shell).toContain('className="dhw-location-summary"');
    expect(shell).toContain("collapsedCategories");
    expect(shell).toContain("orderedDiningCategories");
    expect(shell).toContain("DINING_MENU_STALE_MAX_AGE_MS");
    expect(shell).toContain('setLoading(!saved)');
    expect(shell).not.toContain("loadingLocations || loading");
    expect(cache).toContain("const menu = diningMenuCache(DHW_LOCATION_ID, dallasDate())");
    expect(shell).toContain("aria-expanded={!collapsed}");
  });

  it("does not duplicate Dining recovery actions when menu filters or the provider fail", () => {
    const dining = read("./utd-dining-panel.tsx");
    expect(dining).toContain('(menuQuery || dietFilter !== "all") && visibleItemCount > 0');
    expect(dining).toContain('Show the full menu');
    expect(dining).toContain('!loading && !error && menu && !menu.unavailable && menu.periods.length > 0');
    expect(dining).toContain('Check official menu');
    expect(dining).toContain('Open Dine On Campus');
  });

  it("keeps four primary destinations available in the phone navigation", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(css).not.toContain('.item[data-view="track"]');
  });
  it("keeps today\'s live closures and future dining schedules distinct", () => {
    const scheduled = { area: "Student Union", venue: "Coffee", windows: ["8 AM – 5 PM"], closed: false };
    const noService = { ...scheduled, closed: true };
    const liveOpen = { area: "Student Union", venue: "Coffee", hours: "Open", open: true, closingSoon: false, boost: false, deliveryRobot: false, sourceIds: ["dine-on-campus" as const] };
    const liveClosed = { ...liveOpen, open: false };

    expect(isDiningClosedForDay(scheduled, liveClosed, true)).toBe(true);
    expect(isDiningOpenNow(scheduled, liveClosed, true)).toBe(false);
    expect(isDiningClosedForDay(noService, liveOpen, true)).toBe(true);
    expect(isDiningOpenNow(noService, liveOpen, true)).toBe(false);
    expect(isDiningClosedForDay(scheduled, liveOpen, true)).toBe(false);
    expect(isDiningOpenNow(scheduled, liveOpen, true)).toBe(true);
    expect(isDiningClosedForDay(scheduled, undefined, true)).toBe(false);
    expect(isDiningOpenNow(scheduled, undefined, true)).toBe(false);
    expect(isDiningClosedForDay(scheduled, liveClosed, false)).toBe(false);
    expect(isDiningOpenNow(scheduled, liveOpen, false)).toBe(false);
    expect(isDiningClosedForDay(noService, liveOpen, false)).toBe(true);
  });

  it("applies the closed toggle to facilities without hiding unknown status", () => {
    const hours = read("./utd-hours-panel.tsx");
    expect(hours).toContain("if (!showClosed && facility.open === false) return false;");
    expect(hours).toContain("isDiningClosedForDay(item, live, activeDay?.id === today)");
    expect(hours).toContain("isDiningOpenNow(item, liveLocationFor(item, dining?.locations ?? []), true)");
  });

});
