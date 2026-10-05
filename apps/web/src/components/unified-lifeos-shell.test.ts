import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("unified LifeOS product shell", () => {
  it("keeps the primary destinations direct and makes More a plain phone destination list", () => {
    const page = read("../app/page.tsx");
    const navigation = read("./navigation.tsx");
    const app = read("./lifeos-app.tsx");

    expect(page).toContain("<LifeOSApp />");
    expect(page).not.toContain("<ProactiveWhatNowSurface />");
    expect(navigation).not.toContain('{ id: "today", label: "Today"');
    expect(navigation).toContain('{ id: "week", label: "Calendar"');
    expect(app).toContain("Upcoming events");
    expect(navigation).toContain('{ id: "todo", label: "To Do"');
    expect(navigation).toContain('{ id: "roommates", label: "Roommates"');
    expect(navigation).toContain('{ id: "utd", label: "UTD"');
    expect(navigation).toContain('{ id: "more", label: "More"');
    expect(app).toContain('activeView === "todo"');
    expect(app).not.toContain('<TodayView');
    expect(app).toContain('activeView === "upcoming"');
    expect(app).toContain("<UpcomingView");
    expect(app).toContain('activeView === "roommates"');
    expect(app).toContain('activeView === "utd"');
    expect(app).not.toContain('activeView === "track"');
    expect(app).toContain('activeView === "more"');
    expect(app).toContain('changeActiveView("todo")');
    expect(app).toContain('lifeos:open-profiles');
    expect(app).toContain('<div className="mobile-nav-wrap">');
    expect(app).toContain("<Navigation activeView={activeView} onChange={changeActiveView} />");
    expect(app).toContain('changeActiveView("settings")');
    expect(app).not.toContain('activeView === "today"');
    expect(app).not.toContain("morePanel");
    expect(navigation).toContain('const SECONDARY_VIEWS: AppView[] = ["settings"]');
  });

  it("keeps tracking checklist-first without scores or levels", () => {
    const tracker = read("./tracker-dashboard-v2.tsx");

    expect(tracker).toContain('className="tracker-week"');
    expect(tracker).not.toContain("Highest-impact actions");
    expect(tracker).not.toContain("XP");
    expect(tracker).not.toContain("Personal best");
  });

  it("starts fresh tracker installs calmly and preserves existing saved trackers", () => {
    const tracker = read("./tracker-dashboard-v2.tsx");

    expect(tracker).toContain('if (!raw) return { trackers: [], setupComplete: false, version: 2 }');
    expect(tracker).toContain('setupComplete: parsed.setupComplete ?? true');
    expect(tracker).toContain('What is worth tracking?');
    expect(tracker).toContain('Start with {starterIds.length}');
    expect(tracker).toContain('if (!(tracker.lastDone ?? tracker.createdAt)) return false;');
    expect(tracker).toContain('return "Set a baseline"');
    expect(tracker).not.toContain('...cloneDefaults().filter');
  });
});
