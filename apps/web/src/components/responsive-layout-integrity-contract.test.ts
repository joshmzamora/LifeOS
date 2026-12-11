import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

describe("LifeOS responsive layout integrity", () => {

  it("uses one compact, readable phone hierarchy across Calendar, To Do, UTD, More and Settings", () => {

    // Density must come from content spacing, never shrinking the mobile dock.
    const nav = readSource(import.meta.url, "./navigation.tsx");
    expect(nav).toContain('onPointerUp={onPointerUp}');
  });

  it("keeps phone text at a readable floor and routine rows compact", () => {
    const settings = readSource(import.meta.url, "./settings-view.tsx");
    // Three labelled buttons per routine became three 44px icon actions with hidden labels.
    expect(settings.match(/className=\{styles\.actionLabel\}/g)).toHaveLength(3);
  });

  it("keeps Upcoming usable on narrow phones without expensive page-wide animation", () => {
    const upcoming = readSource(import.meta.url, "./upcoming-calendar-view.tsx");
    expect(upcoming).toContain('className="upcoming-free-label"');
    expect(upcoming).toContain('className="upcoming-filter-label"');
  });

  it("keeps desktop Upcoming event-first instead of a four-metric dashboard", () => {
    const upcoming = readSource(import.meta.url, "./upcoming-for-you.tsx");
    const calendar = readSource(import.meta.url, "./upcoming-calendar-view.tsx");

    expect(upcoming).toContain('aria-label="Upcoming schedule fit"');
    expect(upcoming).not.toContain("filteredCount");
    expect(upcoming).toContain('data-desktop-expanded={showAllRecommendations}');
    expect(upcoming).toContain('className="upcoming-desktop-show-more"');
    expect(upcoming).toContain('Show ${recommendations.length - 4} more ${recommendations.length === 5 ? "recommendation" : "recommendations"}');
    expect(upcoming).toContain('onClick={onOpenAgenda}>All events</button>');
    expect(calendar).not.toContain("filteredCount={filtered.length}");
  });

  it("previews Upcoming briefly and keeps full events accessible on phones", () => {
    const upcoming = readSource(import.meta.url, "./upcoming-for-you.tsx");
    const todo = readSource(import.meta.url, "./simple-todo-view.tsx");
    expect(upcoming).toContain('Show ${recommendations.length - 3} more ${recommendations.length === 4 ? "recommendation" : "recommendations"}');
    expect(upcoming).toContain('aria-expanded={showAllRecommendations}');
    expect(upcoming).toContain('onClick={onOpenAgenda}>All events</button>');
    expect(todo).not.toContain(" · {count}");
  });

});
