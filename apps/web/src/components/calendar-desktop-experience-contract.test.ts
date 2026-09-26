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

    expect(week).toContain('placeholder={calendarScale === "month" ? "Search month" : "Search calendar"}');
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


describe("Calendar discovery drawer", () => {
  it("keeps optional event discovery outside the personal schedule grid", () => {
    const week = read("./week-view.tsx");
    const mode = read("../lib/planning/week-mode.ts");
    const css = read("./week-view.module.css");

    expect(mode).toContain('"calendar" | "workload"');
    expect(mode).not.toContain('"upcoming"');
    expect(week).not.toContain('changeMode("upcoming")');
    expect(week).toContain("lifeos-outlook-upcoming-toggle");
    expect(week).toContain("toggleUpcomingOverlay");
    expect(week).toContain("const renderUpcomingInGrid = false");
    expect(week).toContain('aria-label="Discover events"');
    expect(week).toContain("Nothing enters your calendar until you add it.");
    expect(week).toContain("discoveryEvents.slice(0, 12)");
    expect(week).toContain("UPCOMING_PREVIEW_CACHE");
    expect(week).toContain("addUpcomingCandidate(event)");
    expect(css).toContain(".discoveryPanel");
    expect(css).toContain('.calendarWorkspace[data-discovery-panel="open"]');
  });

  it("provides compact filters and an explicit add action", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");

    expect(week).toContain('aria-label="Discover filters"');
    expect(week).toContain('[["all", "All"], ["career", "Career"], ["engineering", "Engineering"]]');
    expect(week).toContain("Free time");
    expect(week).toContain('aria-label={`Add ${event.title} to Calendar`}');
    expect(css).toContain(".discoveryFilters");
    expect(css).toContain(".discoveryAdd");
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


describe("Calendar day selection", () => {
  it("keeps a weekday click inside the current Outlook view instead of secretly changing layout", () => {
    const week = read("./week-view.tsx");
    const selectDay = week.slice(week.indexOf("function selectDay("), week.indexOf("function launchAdd("));

    expect(week).toContain("focusedDayIndex");
    expect(week).toContain("moveCalendarPeriod");
    expect(selectDay).toContain("setSelectedDayIndex(index)");
    expect(selectDay).toContain("setFocusedDayIndex(null)");
    expect(week).toContain('<option value="day">Day</option>');
    expect(week).toContain('<option value="week">Week</option>');
  });
});


describe("Calendar-first desktop flow", () => {
  it("opens the complete personal week at full width and keeps side tools opt-in", () => {
    const week = read("./week-view.tsx");
    const initialState = week.slice(
      week.indexOf("if (!desktopCalendarLayout || desktopInitialFocusApplied.current) return;"),
      week.indexOf("}, [desktopCalendarLayout, selectedDayIndex]);"),
    );
    const selectDay = week.slice(week.indexOf("function selectDay("), week.indexOf("function launchAdd("));

    expect(week).toContain("desktopInitialFocusApplied");
    expect(initialState).toContain("setFocusedDayIndex(null)");
    expect(initialState).toContain("setShowUpcoming(false)");
    expect(initialState).toContain("setTaskPanelOpen(false)");
    expect(selectDay).not.toContain("setShowUpcoming(true)");
    expect(week).toContain("useState(false)");
    const desktop = read("../app/desktop-calendar-outlook-final.css");
    expect(desktop).toContain('aside[aria-label="Discover events"]');
    expect(desktop).toContain("position: absolute;");
  });

  it("keeps desktop weekday selection subtle instead of painting the whole day black", () => {
    const theme = read("../app/dark-theme.css");
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(theme).toContain("Calendar selection should orient, not dominate");
    expect(theme).toContain('background: color-mix(in srgb, var(--ink) 3.5%, transparent) !important;');
    expect(desktop).toContain('button.week-native-event');
    expect(desktop).toContain('border-radius: 6px;');
  });

  it("uses a quiet desktop calendar scrollbar without a horizontal rail", () => {
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(desktop).toContain("overflow-x: hidden;");
    expect(desktop).toContain("overflow-y: auto;");
    expect(desktop).toContain("scrollbar-color: transparent transparent;");
    expect(desktop).toContain("height: 0;");
    expect(desktop).toContain("background-clip: content-box;");
  });

  it("uses the current Outlook command hierarchy and real desktop view controls", () => {
    const week = read("./week-view.tsx");
    const bridge = read("./outlook-calendar-experience.tsx");
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(week).toContain("lifeos-outlook-ribbon");
    expect(week).toContain("lifeos-outlook-datebar");
    expect(week).toContain('data-outlook-view-select="true"');
    expect(week).toContain('<option value="day">Day</option>');
    expect(week).toContain('<option value="workweek">Work week</option>');
    expect(week).toContain('<option value="week">Week</option>');
    expect(week).toContain('<option value="month">Month</option>');
    expect(bridge).toContain("onChangeCapture");
    expect(desktop).toContain("--outlook-blue: #0f6cbd;");
    expect(desktop).toContain("flex-wrap: nowrap;");
  });

  it("matches the current Outlook ribbon hierarchy and preserves category color in light mode", () => {
    const week = read("./week-view.tsx");
    const desktop = read("../app/desktop-calendar-outlook-final.css");
    const theme = read("../app/dark-theme.css");

    expect(week).toContain("lifeos-outlook-new-event");
    expect(week).toContain('data-outlook-view-select="true"');
    expect(desktop).toContain("grid-template-rows: 44px 44px;");
    expect(desktop).toContain(".lifeos-outlook-view-menu");
    expect(theme).toContain('button.week-native-event[data-category="class"] { background: #deecf9 !important; }');
  });

  it("uses Outlook week-range titles and weekday-over-date headers", () => {
    const week = read("./week-view.tsx");
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(week).toContain("function outlookWeekTitle");
    expect(week).toContain("data-week-title={outlookWeekTitle(days)}");
    expect(desktop).toContain("grid-template-rows: 15px 27px 5px;");
    expect(desktop).toContain("background: var(--outlook-today);");
  });

  it("uses flat Outlook-style task and discovery side panes", () => {
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(desktop).toContain('border-left: 1px solid var(--outlook-grid-strong);');
    expect(desktop).toContain('[class*="taskPanelFilters"] button[data-active="true"]');
    expect(desktop).toContain("box-shadow: inset 0 -2px 0 var(--outlook-blue);");
    expect(desktop).toContain(':is([class*="taskPanelHeader"], [class*="discoveryHeader"]) h2');
  });

  it("implements Outlook new-look time focus, past-day shading, and hidden-meeting badges", () => {
    const week = read("./week-view.tsx");
    const moduleCss = read("./week-view.module.css");
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(week).toContain("data-past={startOfLocalDay(day) < startOfLocalDay(now) || undefined}");
    expect(week).toContain("lifeos-outlook-overflow-badge");
    expect(week).toContain(">All day<");
    expect(moduleCss).toContain(".nowTimeLabel");
    expect(desktop).toContain('[data-past="true"]');
    expect(desktop).toContain(".week-native-event-preview-head");
  });

  it("uses the current New Outlook top-right view dropdown", () => {
    const week = read("./week-view.tsx");
    const bridge = read("./outlook-calendar-experience.tsx");
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(week).toContain('className="lifeos-outlook-view-menu"');
    expect(week).toContain('defaultValue="week"');
    expect(bridge).toContain('data-outlook-view-select="true"');
    expect(bridge).toContain('"data-calendar-scale"');
    expect(desktop).toContain(".lifeos-outlook-datebar-spacer");
  });

  it("owns the Outlook view-menu chrome and keeps keyboard view switching coherent", () => {
    const week = read("./week-view.tsx");
    const bridge = read("./outlook-calendar-experience.tsx");
    const desktop = read("../app/desktop-calendar-outlook-final.css");

    expect(week).toContain("ChevronDown");
    expect(week).toContain("lifeos-outlook-view-menu-wrap");
    expect(bridge).toContain("const requestView");
    expect(bridge).toContain('select.dispatchEvent(new Event("change", { bubbles: true }))');
    expect(desktop).toContain("appearance: none;");
  });

  it("keeps smart focused-day sizing for the personal schedule", () => {
    const week = read("./week-view.tsx");
    const css = read("./week-view.module.css");
    const desktop = read("../app/desktop-calendar-outlook-final.css");
    const calendarLayout = read("../lib/planning/week-calendar-layout.ts");

    expect(week).toContain("smartFocusedDayWindow");
    expect(calendarLayout).toContain("smartFocusedDayWindow");
    expect(week).toContain("timelineViewportHeight");
    expect(week).toContain("timelineViewportHeight / visibleHourCount");
    expect(week).toContain("\"--week-hour-height\": hourHeight + \"px\"");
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
    expect(today).toContain('setFocusedDayIndex(null)');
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
    expect(desktop).toContain("flex-wrap: nowrap;");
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
