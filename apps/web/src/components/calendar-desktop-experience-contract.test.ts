import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(new URL(relativeUrl, import.meta.url), "utf8");
}

describe("desktop Calendar experience", () => {
  it("uses one calendar scroll surface and a bounded To Do preview", () => {
    const week = read("./week-view.tsx");
    const css = read("../app/desktop-calendar-outlook-final.css");

    expect(week).toContain("taskPanelTasks.slice(0, 6)");
    expect(week).toContain("View all ${openCalendarTasks.length} tasks");
    expect(css).toContain('.app-shell[data-active-view="week"] .workspace');
    expect(css).toContain("overflow: hidden;");
    expect(css).toContain('[class*="timelineScroll"]');
    expect(css).toContain("flex: 1 1 auto;");
  });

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

    expect(week).toContain('placeholder={calendarScale === "month" ? "Search month" : "Search week"}');
    expect(week).toContain('if (event.key === "/" && !typing)');
    expect(week).toContain('".lifeos-outlook-new-event"');
    expect(css).toContain(".lifeos-outlook-search");
    expect(css).toContain('button.week-native-event[data-category="class"]');
  });

  it("locks class meetings and turns class clicks into quick To Do capture", () => {
    const week = read("./week-view.tsx");
    const app = read("./lifeos-app.tsx");
    const css = read("./week-view.module.css");

    expect(week).toContain('calendarCategory(entry.category) === "class"');
    expect(week).toContain('!entry.recurring && !isClassEvent(entry)');
    expect(week).toContain("Add to To Do");
    expect(week).toContain("Type an assignment, exam, or reminder…");
    expect(week).toContain("New work will stay attached to this class on Calendar.");
    expect(week).toContain("ref={classTaskInput}");
    expect(week).toContain("defaultValue={toDateInputValue(eventPreview.entry.start)}");
    expect(week).toContain('|| toDateInputValue(eventPreview.entry.start)');
    expect(app).toContain("onCreateClassTask={createClassTask}");
    expect(app).toContain('notes: `Class: ${classTitle}`');
    expect(css).toContain(".classTaskComposer");
  });

  it("keeps Event and Task creation on the same desktop composer without stale form state", () => {
    const sheet = read("./add-item-sheet.tsx");
    const css = read("../app/desktop-calendar-outlook-final.css");
    const itemCss = read("./item-management.module.css");

    expect(sheet).toContain("setDraft(readFormDraft(itemDraftStorageKey(nextKind)))");
    expect(sheet).toContain("setDraftVersion((current) => current + 1)");
    expect(sheet).toContain('data-task-plan="true"');
    expect(css).toContain(".add-sheet[data-editor-kind][data-editor-stage=\"details\"]");
    expect(css).toContain("width: min(760px, calc(100vw - 64px));");
    expect(css).toContain("min-height: 38px;");
    expect(css).toContain('.add-sheet[data-editor-kind="task"] [data-task-plan="true"]');
    expect(css).toContain('.add-sheet[data-editor-kind="task"] .scheduling-type');
    expect(itemCss).toContain(".quickTaskSheet");
    expect(itemCss).toContain("grid-template-columns: 1fr 1fr");
  });

  it("renders a desktop-native event composer with explicit actions", () => {
    const sheet = read("./add-item-sheet.tsx");
    const css = read("../app/desktop-calendar-outlook-final.css");

    expect(sheet).toContain('data-editor-kind={kind} data-editor-stage="details"');
    expect(sheet).toContain('placeholder={kind === "event" ? "Event title" : "Task title"}');
    expect(sheet).toContain('kind === "event" ? "Review event" : "Review task"');
    expect(sheet).toContain('kind === "event" ? "Save event" : "Save task"');
    expect(css).toContain(".add-sheet[data-editor-kind][data-editor-stage=\"details\"]");
    expect(css).toContain("grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);");
  });
});


describe("LifeOS change receipts", () => {
  it("does not render success/undo notification receipts", () => {
    const app = read("./lifeos-app.tsx");
    expect(app).not.toContain('className="change-receipt"');
    expect(app).not.toContain("undoLastChange");
    expect(app).not.toContain("Undoing…");
  });
});


describe("Calendar generated targets", () => {
  it("hides the repeated Sleep · target blocks from Calendar and workload", () => {
    const week = read("./week-view.tsx");
    expect(week).toContain("isSleepTargetEvent");
    expect(week).toContain("!isSleepTargetEvent(event.title)");
    expect(week).toContain("events: calendarEvents");
  });
});


describe("Class-linked calendar work", () => {
  it("attaches class tasks under the nearest course meeting instead of the all-day rail", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");

    expect(week).toContain("taskClassTitle");
    expect(week).toContain("sameCourse");
    expect(week).toContain("classTasksByEntry");
    expect(week).toContain("attachedClassTaskIds");
    expect(week).toContain("!attachedClassTaskIds.has(task.id)");
    expect(week).toContain("classTaskStack");
    expect(week).toContain("classTasks.slice(0, 3)");
    expect(css).toContain(".classTaskStack");
    expect(css).toContain(".classTaskChild");
  });

  it("turns the class popup into a compact course work hub", () => {
    const week = read("./week-view.tsx");
    expect(week).toContain("previewClassTasks");
    expect(week).toContain("open item");
    expect(week).toContain("classTaskOpenList");
  });
});


describe("Class child readability", () => {
  it("keeps attached class work readable and omits empty due labels", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");
    expect(week).toContain("classTaskCalendarLabel");
    expect(css).toContain("min-height: 30px;");
    expect(css).toContain("font-size: 11px;");
    expect(css).toContain("font-weight: 740;");
  });
});


describe("Upcoming events calendar overlay", () => {
  it("keeps the normal week calendar and overlays upcoming events instead of creating another mode", () => {
    const week = read("./week-view.tsx");
    const mode = read("../lib/planning/week-mode.ts");
    const css = read("./week-view.module.css");

    expect(mode).toContain('"calendar" | "workload"');
    expect(mode).not.toContain('"upcoming"');
    expect(week).not.toContain('changeMode("upcoming")');
    expect(week).toContain("lifeos-outlook-upcoming-toggle");
    expect(week).toContain("toggleUpcomingOverlay");
    expect(week).toContain("showUpcoming && upcomingByDay");
    expect(week).toContain("upcomingGhostEvent");
    expect(week).toContain("UPCOMING_PREVIEW_CACHE");
    expect(week).toContain("Add to Calendar");
    expect(css).toContain(".upcomingGhostEvent");
  });
});


describe("Upcoming overlay readability", () => {
  it("uses readable suggestion blocks with one-click add instead of repeated Upcoming labels", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");

    expect(week).toContain("upcomingGhostKicker");
    expect(week).toContain("upcomingGhostAdd");
    expect(week).toContain("addUpcomingCandidate(event)");
    expect(week).toContain('event.priority !== "skip"');
    expect(css).toContain(".upcomingGhostMain");
    expect(css).toContain("font-size: 10.5px;");
    expect(css).toContain("-webkit-line-clamp: 2;");
  });
});


describe("Calendar month view", () => {
  it("renders a six-week month grid with events, due tasks, navigation, search, and add actions", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");

    expect(week).toContain('type CalendarScale = "week" | "month"');
    expect(week).toContain('calendarScale === "month"');
    expect(week).toContain("monthDays = Array.from({ length: 42 }");
    expect(week).toContain("monthOccurrences");
    expect(week).toContain("visibleMonthDueTasksByDay");
    expect(week).toContain('aria-label="Month view"');
    expect(week).toContain('changeCalendarScale("week", day)');
    expect(css).toContain(".monthView");
    expect(css).toContain(".monthGrid");
    expect(css).toContain("grid-template-columns: repeat(7, minmax(0, 1fr));");
    expect(css).toContain("grid-template-rows: repeat(6");
  });
});


describe("Calendar day focus", () => {
  it("expands a clicked desktop day into the full calendar canvas and returns with Week", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");

    expect(week).toContain("focusedDayIndex");
    expect(week).toContain("moveCalendarPeriod");
    expect(week).toContain('data-day-focus={focusedDayIndex !== null || undefined}');
    expect(week).toContain('data-focus-hidden={focusedDayIndex !== null && focusedDayIndex !== index || undefined}');
    expect(week).toContain('calendarScale === "week" && focusedDayIndex !== null ? "← Week" : "Week"');
    expect(week).toContain("taskPanelOpen && focusedDayIndex === null");
    expect(css).toContain('.calendarShell[data-day-focus="true"] .dayColumns');
    expect(css).toContain('[data-focus-hidden="true"]');
  });
});


describe("Focused-day Upcoming density", () => {
  it("keeps floating suggestions but limits dense groups and preserves real schedule width", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");
    const layout = read("../lib/planning/upcoming-calendar-layout.ts");

    expect(week).toContain("layoutUpcomingTimedEvents");
    expect(week).toContain("layoutUpcomingTimedEvents(eventsForDay.filter((event) => !event.allDay), 2)")
    expect(week).toContain("hasFocusedUpcoming");
    expect(week).toContain('data-upcoming-split=');
    expect(week).toContain("upcomingOverflowEvent");
    expect(layout).toContain("if (laneCount < stack)");
    expect(css).toContain('content: "Upcoming"');
    expect(css).toContain("left: 50%");
  });

  it("adds simple filters, a free-time-only toggle, and smart focused-day hours", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");
    const calendarLayout = read("../lib/planning/week-calendar-layout.ts");

    expect(week).toContain('type UpcomingFilter = "all" | "career" | "engineering"');
    expect(week).toContain('useState<UpcomingFilter>("all")');
    expect(week).toContain('["all", "All"]');
    expect(week).not.toContain('["recommended", "Recommended"]');
    expect(week).toContain("upcomingFreeOnly");
    expect(week).toContain("Free time only");
    expect(week).toContain("smartFocusedDayWindow");
    expect(week).toContain('wholeDay ? "Smart hours" : "Full day"');
    expect(css).toContain(".upcomingQuickFilters");
    expect(calendarLayout).toContain("smartFocusedDayWindow");
  });
});


describe("Focused-day Upcoming hover preview", () => {
  it("uses a balanced schedule/upcoming split and previews a hovered suggestion in the schedule half", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");

    expect(week).toContain("hoveredUpcomingId");
    expect(week).toContain("upcomingSchedulePreview");
    expect(week).toContain('regionLeft = focused ? 51');
    expect(week).toContain('regionWidth = focused ? 48');
    expect(week).toContain('left: "1%", width: "48%"');
    expect(week).toContain("onMouseEnter={() => focused && setHoveredUpcomingId(event.externalId)}");
    expect(css).toContain("left: 50%");
    expect(css).toContain(".upcomingSchedulePreview");
    expect(css).toContain("pointer-events: none;");
  });
});


describe("Focused-day desktop sizing and fast entry", () => {
  it("keeps canonical desktop sizing in focused day and opens the 50-50 Upcoming view in one click", () => {
    const week = read("./week-view.tsx");
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(week).toContain("if (expanding) setShowUpcoming(true)");
    expect(week).toContain("fetchClientViewSnapshot<UpcomingPreviewResponse>");
    expect(desktop).not.toContain('section[aria-label="Week calendar"]');
    expect(desktop).toContain('section[class*="calendarShell"]');
    expect(desktop).toContain('section[class*="calendarShell"][data-day-focus="true"] [class*="timelineScroll"]');
    expect(desktop).toContain('height: auto;');
    expect(desktop).toContain('flex: 1 1 auto;');
  });
});


describe("Focused-day Upcoming card size", () => {
  it("defaults to All and avoids tiny three-column suggestion cards", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");

    expect(week).toContain('useState<UpcomingFilter>("all")');
    expect(week).toContain("layoutUpcomingTimedEvents(eventsForDay.filter((event) => !event.allDay), 2)");
    expect(week).not.toContain('["recommended", "Recommended"]');
    expect(css).toContain(".calendarShell[data-day-focus=\"true\"] .upcomingGhostEvent .upcomingGhostMain strong");
    expect(css).toContain("font-size: 12px;");
  });
});


describe("Zero-click focused calendar flow", () => {
  it("opens desktop Calendar directly into focused Upcoming mode with inline filters", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(week).toContain("desktopInitialFocusApplied");
    expect(week).toContain("setFocusedDayIndex(selectedDayIndex)");
    expect(week).toContain("setShowUpcoming(true)");
    expect(week).toContain("setTaskPanelOpen(false)");
    expect(week).toContain("lifeos-outlook-upcoming-filters");
    expect(css).toContain(".upcomingQuickFilters");
    expect(desktop).toContain(".lifeos-outlook-upcoming-filters");
  });

  it("uses the full Upcoming half for the visible card and scales hours to fill the screen", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(week).toContain("timelineViewportHeight");
    expect(week).toContain("timelineViewportHeight / visibleHourCount");
    expect(week).toContain("\"--week-hour-height\": hourHeight + \"px\"");
    expect(week).toContain("const laneWidth = focused ? regionWidth");
    expect(week).toContain("left: \"calc(99% - 92px)\"");
    expect(css).toContain("var(--week-hour-height, 64px)");
    expect(desktop).toContain("height: auto;");
    expect(desktop).toContain("flex: 1 1 auto;");
  });
});


describe("Desktop calendar navigation state", () => {
  it("lets Today leave month mode and lets Week leave focused-day mode", () => {
    const week = read("./week-view.tsx");
    const today = week.slice(week.indexOf("function jumpToday()"), week.indexOf("function selectDay("));
    const scale = week.slice(week.indexOf("function changeCalendarScale"), week.indexOf("function toggleUpcomingOverlay"));

    expect(today).toContain('setCalendarScale("week")');
    expect(today).toContain('setFocusedDayIndex(desktopCalendarLayout ? nextIndex : null)');
    expect(today).toContain('setShowUpcoming(false)');
    expect(scale).toContain('setFocusedDayIndex(null)');
    expect(scale).toContain('setShowUpcoming(false)');
  });
});

describe("Desktop calendar theme contract", () => {
  it("derives desktop Calendar colors from LifeOS theme tokens", () => {
    const desktop = read("../app/desktop-calendar-outlook-final.css");
    const weekCss = read("./week-view.module.css");

    expect(desktop).toContain("--outlook-canvas: var(--surface);");
    expect(desktop).toContain("--outlook-text: var(--ink);");
    expect(desktop).toContain("--outlook-grid: var(--line);");
    expect(desktop).toContain("flex-wrap: wrap;");
    expect(desktop).not.toContain("--outlook-canvas: #000000;");
    expect(weekCss).toContain("background: var(--surface-raised);");
    expect(weekCss).toContain("background: var(--surface);");
    expect(weekCss).toContain("background: var(--ink);");
  });
});


describe("Desktop calendar mode ownership", () => {
  it("keeps calendar navigation inside WeekView instead of a DOM-click shim", () => {
    const template = read("../app/template.tsx");
    const week = read("./week-view.tsx");

    expect(template).not.toContain("DesktopCalendarDayWindow");
    expect(template).not.toContain("desktop-calendar-day-window");
    expect(week).toContain('onClick={() => changeCalendarScale("week")}');
    expect(week).toContain('onClick={jumpToday}');
  });
});
