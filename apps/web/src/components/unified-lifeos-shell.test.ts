import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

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
  it("keeps dock swipe, accessible keyboard navigation and both quick-create surfaces wired", () => {
    const navigation = read("./navigation.tsx");
    const shell = read("./lifeos-navigation-shell.tsx");
    const css = read("../app/lifeos.css");

    expect(navigation).toContain('data-swipe-navigation="true"');
    expect(navigation).toContain("onPointerDown={onPointerDown}");
    expect(navigation).toContain("onPointerUp={onPointerUp}");
    expect(navigation).toContain("onClickCapture={onClickCapture}");
    expect(navigation).toContain('case "ArrowRight":');
    expect(shell).toContain('className="mobile-quick-add"');
    expect(shell).toContain('aria-label="Add calendar event"');
    expect(shell).toContain('onClick={onCalendarAdd}');
    expect(shell).toContain('activeView === "week" || activeView === "upcoming"');
    expect(shell).toContain('window.addEventListener("keydown", onKeyDown)');
    expect(shell).toContain('if (!window.matchMedia("(min-width: 721px)").matches) return;');
    expect(shell).not.toContain('dataset.lifeosStandalone === "true") return;');
    expect(css).toContain('html[data-lifeos-keyboard="true"] body .app-shell .mobile-quick-add');
    expect(css).toContain('body:has(dialog[open], [aria-modal="true"]) .app-shell .mobile-quick-add');
    expect(css).toContain("--lifeos-shell-sidebar: 224px;");
    expect(css).toContain("touch-action: pan-y;");
    expect(css).toContain("bottom: calc(86px + env(safe-area-inset-bottom));");
  });

  it("keeps the primary destinations direct and makes More a plain phone destination list", () => {
    const page = read("../app/page.tsx");
    const navigation = read("./navigation.tsx");
    const app = readLifeosAppSource();

    expect(page).toContain("<LifeOSApp />");
    expect(page).not.toContain("<ProactiveWhatNowSurface />");
    expect(navigation).not.toContain('{ id: "today", label: "Today"');
    expect(navigation).toContain('{ id: "week", label: "Calendar"');
    expect(app).toContain("Upcoming events");
    expect(navigation).toContain('{ id: "todo", label: "To Do"');
    expect(navigation).not.toContain('{ id: "roommates", label: "Roommates"');
    expect(app).toContain("<strong>Roommates</strong>");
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
    expect(app).toContain('onChangeView("todo")');
    expect(app).toContain('lifeos:open-profiles');
    expect(app).toContain('<div className="mobile-nav-wrap">');
    expect(app).toContain("<Navigation activeView={activeView} onChange={onChange} onUtdShortcut={onUtdShortcut} />");
    expect(app).toContain('onChangeView("settings")');
    expect(app).not.toContain('activeView === "today"');
    expect(app).not.toContain("morePanel");
    expect(navigation).toContain('const SECONDARY_VIEWS: AppView[] = ["settings"]');
  });

  it("owns one main workspace landmark and keeps retained screens as sections", () => {
    const app = read("./lifeos-app.tsx");
    const roommates = read("./roommates-view.tsx");
    const todo = read("./simple-todo-view.tsx");
    const campus = read("./utd-campus-panel.tsx");
    const gym = read("./gym-surface.tsx");
    const profiles = read("./mobile-profiles-surface.tsx");
    const tracker = read("./tracker-dashboard-v2.tsx");
    const activeGym = read("./gym-active-workout-view.tsx");

    expect(app).toContain('<main className="workspace" aria-label="LifeOS workspace">');
    expect(roommates).not.toContain("<main");
    expect(todo).not.toContain("<main");
    expect(campus).not.toContain("<main");
    expect(gym).not.toContain("<main");
    expect(profiles).not.toContain("<main");
    expect(tracker).toContain('const Root = embedded ? "section" : "main";');
    expect(activeGym).not.toContain("<main");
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
    expect(tracker).not.toContain('...cloneDefaults().filter');
  });
});
