import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("unified LifeOS product shell", () => {
  it("makes Today the home and keeps planning, to dos, tracking, campus, and secondary tools together", () => {
    const page = read("../app/page.tsx");
    const navigation = read("./navigation.tsx");
    const app = read("./lifeos-app.tsx");

    expect(page).toContain("<LifeOSApp />");
    expect(page).toContain("<ProactiveWhatNowSurface />");
    expect(navigation).toContain('{ id: "today", label: "Today"');
    expect(navigation).toContain('{ id: "week", label: "Calendar"');
    expect(navigation).toContain('{ id: "todo", label: "To Do"');
    expect(navigation).toContain('{ id: "track", label: "Track"');
    expect(navigation).toContain('{ id: "campus", label: "Campus"');
    expect(navigation).toContain('{ id: "more", label: "More"');
    expect(app).toContain('activeView === "todo" && <SimpleTodoView />');
    expect(app).toContain('activeView === "track"');
    expect(app).toContain('activeView === "campus"');
    expect(app).toContain('activeView === "more"');
    expect(app).toContain('morePanel === "track"');
    expect(navigation).toContain('const LEGACY_VIEWS: AppView[] = ["inbox", "settings"]');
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
