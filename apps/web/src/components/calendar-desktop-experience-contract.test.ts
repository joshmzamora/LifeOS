import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(new URL(relativeUrl, import.meta.url), "utf8");
}

describe("desktop Calendar experience", () => {
  it("uses one calendar scroll surface and a bounded To Do preview", () => {
    const week = read("./week-view.tsx");
    const css = read("../app/desktop-calendar-experience.css");

    expect(week).toContain("openCalendarTasks.slice(0, 6)");
    expect(week).toContain("View all ${openCalendarTasks.length} tasks");
    expect(css).toContain('.app-shell[data-active-view="week"] .workspace');
    expect(css).toContain("overflow: hidden;");
    expect(css).toContain('[class*="timelineScroll"]');
    expect(css).toContain("flex: 1 1 auto;");
    it("keeps dense all-day tasks compact and makes the task rail contextual", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");

    expect(week).toContain("allDayEntries.slice(0, 3)");
    expect(week).toContain("hiddenCount");
    expect(week).toContain('"selected" | "overdue" | "unscheduled"');
    expect(week).toContain('data-task-panel={taskPanelOpen ? "open" : "closed"}');
    expect(css).toContain('.calendarWorkspace[data-task-panel="closed"]');
    expect(css).toContain(".taskPanelFilters");
  });

  it("adds desktop calendar search and keyboard-first commands", () => {
    const week = read("./week-view.tsx");
    const css = read("../app/desktop-calendar-outlook-final.css");

    expect(week).toContain('placeholder="Search week"');
    expect(week).toContain('if (event.key === "/" && !typing)');
    expect(week).toContain('if (key === "n") addOnDate(selectedDay)');
    expect(css).toContain(".lifeos-outlook-search");
    expect(css).toContain('button.week-native-event[data-category="class"]');
  });
});

  it("renders a desktop-native event composer with explicit actions", () => {
    const sheet = read("./add-item-sheet.tsx");
    const css = read("../app/desktop-calendar-experience.css");

    expect(sheet).toContain('data-editor-kind={kind} data-editor-stage="details"');
    expect(sheet).toContain('placeholder={kind === "event" ? "Event title" : "Task title"}');
    expect(sheet).toContain('kind === "event" ? "Review event" : "Review task"');
    expect(sheet).toContain('kind === "event" ? "Save event" : "Save task"');
    expect(css).toContain('data-editor-kind="event"][data-editor-stage="details"]');
    expect(css).toContain("grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);");
  });
});
