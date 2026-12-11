import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readTrackerDashboardV2Source(): string {
  return [
    "./tracker-dashboard-v2.tsx",
    "./tracker-dashboard-sections.tsx",
    "./tracker-dashboard-controls.tsx",
    "../lib/trackers/tracker-storage.ts",
    "../lib/trackers/tracker-model.ts",
  ].map(read).join("\n");
}

describe("unified LifeOS product shell", () => {

  it("owns one main workspace landmark and keeps retained screens as sections", () => {
    const app = read("./lifeos-app.tsx");
    const roommates = read("./roommates-view.tsx");
    const todo = read("./simple-todo-view.tsx");
    const campus = read("./utd-campus-panel.tsx");
    const gym = read("./gym-surface.tsx");
    const profiles = read("./mobile-profiles-surface.tsx");

    expect(app).toContain('id="lifeos-main-content" tabIndex={-1} className="workspace" aria-label="LifeOS workspace"');
    expect(roommates).not.toContain("<main");
    expect(todo).not.toContain("<main");
    expect(campus).not.toContain("<main");
    expect(gym).not.toContain("<main");
    expect(profiles).not.toContain("<main");
  });

  it("keeps tracking checklist-first without scores or levels", () => {
    const tracker = readTrackerDashboardV2Source();

    expect(tracker).toContain('className="tracker-week"');
    expect(tracker).not.toContain("Highest-impact actions");
    expect(tracker).not.toContain("XP");
    expect(tracker).not.toContain("Personal best");
  });

  it("starts fresh tracker installs calmly and preserves existing saved trackers", () => {
    const tracker = readTrackerDashboardV2Source();

    expect(tracker).toContain('if (!raw) return { trackers: [], setupComplete: false, version: 2 }');
    expect(tracker).toContain('setupComplete: parsed.setupComplete ?? true');
    expect(tracker).toContain('What is worth tracking?');
    expect(tracker).toContain('Start with {starterIds.length}');
    expect(tracker).toContain('if (!(tracker.lastDone ?? tracker.createdAt)) return false;');
    expect(tracker).toContain('return "Set a baseline"');
  });
});
