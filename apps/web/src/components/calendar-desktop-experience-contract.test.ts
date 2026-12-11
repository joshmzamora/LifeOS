import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readSource(import.meta.url, relativeUrl);
}

// Contracts follow the current feature owners after component extraction.
function readWeekViewSource(): string {
  return [
    "./week-view.tsx",
    "./week-view-toolbar.tsx",
    "./week-calendar-rails.tsx",
    "./week-calendar-timeline.tsx",
    "./week-task-panel.tsx",
    "./week-preview-sheets.tsx",
    "./week-month-view.tsx",
    "./week-workload-view.tsx",
    "./week-discovery-panel.tsx",
    "./week-day-agenda.tsx",
    "../lib/planning/week-view-derived-data.ts",
    "../lib/planning/week-view-data.ts",
    "../lib/planning/week-view-presentation.ts",
    "../lib/planning/use-week-view-environment.ts",
    "../lib/planning/use-week-upcoming-overlay.ts",
  ].map(read).join("\n");
}

function readLifeosAppSource(): string {
  return [
    "./lifeos-app.tsx",
    "./lifeos-workspace-views.tsx",
    "./lifeos-navigation-shell.tsx",
    "./lifeos-more-view.tsx",
    "../lib/hooks/use-app-navigation.ts",
  ].map(read).join("\n");
}

function readAddItemSheetSource(): string {
  return [
    "./add-item-sheet.tsx",
    "./item-details-form.tsx",
    "./item-proposal-review.tsx",
  ].map(read).join("\n");
}

describe("desktop Calendar experience", () => {
  it("only presents implemented calendar scales and reflects external month/week changes", () => {
    const toolbar = read("./week-view-toolbar.tsx");
    expect(toolbar).toContain("value={calendarScale}");
    expect(toolbar).not.toContain('defaultValue="week"');
    expect(toolbar).toContain('<option value="week">Week</option>');
    expect(toolbar).toContain('<option value="month">Month</option>');
    expect(toolbar).not.toContain('<option value="workweek">');
    expect(toolbar).not.toContain('<option value="day">');
    expect(toolbar).toContain('aria-pressed={mode === "workload"}');
  });

  it("uses one calendar scroll surface and a bounded To Do preview", () => {
    const week = readWeekViewSource();

    expect(week).toContain("tasks.slice(0, 6)");
    expect(week).toContain("View all ${openTaskCount} tasks");
  });

  it("keeps dense all-day tasks compact and makes the task rail contextual", () => {
    const week = readWeekViewSource();

    expect(week).toContain("allDayEntries.slice(0, 3)");
    expect(week).toContain("hiddenCount");
    expect(week).toContain('"selected" | "overdue" | "unscheduled"');
    expect(week).toContain('data-task-panel={taskPanelOpen ? "open" : "closed"}');
  });

  it("adds desktop calendar search and keyboard-first commands", () => {
    const week = readWeekViewSource();

    expect(week).toContain('placeholder={calendarScale === "month" ? "Search month" : "Search calendar"}');
    expect(week).toContain('if (event.key === "/" && !typing)');
    expect(week).toContain('document.querySelector(\'dialog[open], [aria-modal="true"], .sheet-backdrop\')');
    expect(week).not.toContain('key === "n"');
  });

  it("locks class meetings and turns class clicks into quick To Do capture", () => {
    const week = readWeekViewSource();
    const app = readLifeosAppSource();

    expect(week).toContain('calendarCategory(entry.category) === "class"');
    expect(week).toContain('!entry.recurring && !isClassEvent(entry)');
    expect(week).toContain("Add to To Do");
    expect(week).toContain("Type an assignment, exam, or reminder…");
    expect(week).toContain("New work will stay attached to this class on Calendar.");
    expect(week).toContain("ref={classTaskInput}");
    expect(week).toContain("defaultValue={toDateInputValue(entry.start)}");
    expect(week).toContain('|| toDateInputValue(entry.start)');
    expect(app).toContain("onCreateClassTask={createClassTask}");
    expect(app).toContain('notes: `Class: ${classTitle}`');
  });

  it("keeps Event and Task creation on the same desktop composer without stale form state", () => {
    const sheet = readAddItemSheetSource();

    expect(sheet).toContain("setDraft(readFormDraft(itemDraftStorageKey(nextKind)))");
    expect(sheet).toContain("setDraftVersion((current) => current + 1)");
    expect(sheet).toContain('data-task-plan="true"');
  });

  it("renders a desktop-native event composer with explicit actions", () => {
    const sheet = readAddItemSheetSource();

    expect(sheet).toContain('data-editor-kind={kind} data-editor-stage="details"');
    expect(sheet).toContain('placeholder={kind === "event" ? "Event title" : "Task title"}');
    expect(sheet).toContain('kind === "event" ? "Review event" : "Review task"');
    expect(sheet).toContain('kind === "event" ? "Save event" : "Save task"');
  });
});


describe("LifeOS change receipts", () => {
  it("does not render success/undo notification receipts", () => {
    const app = readLifeosAppSource();
    expect(app).not.toContain('className="change-receipt"');
    expect(app).not.toContain("undoLastChange");
    expect(app).not.toContain("Undoing…");
  });
});


describe("Calendar generated targets", () => {
  it("hides the repeated Sleep · target blocks from Calendar and workload", () => {
    const week = readWeekViewSource();
    expect(week).toContain("isSleepTargetEvent");
    expect(week).toContain("!isSleepTargetEvent(event.title)");
    expect(week).toContain("events: calendarEvents");
  });
});


describe("Class-linked calendar work", () => {
  it("attaches class tasks under the nearest course meeting instead of the all-day rail", () => {
    const week = readWeekViewSource();

    expect(week).toContain("taskClassTitle");
    expect(week).toContain("sameCourse");
    expect(week).toContain("classTasksByEntry");
    expect(week).toContain("attachedClassTaskIds");
    expect(week).toContain("!attachedClassTaskIds.has(task.id)");
    expect(week).toContain("classTaskStack");
    expect(week).toContain("classTasks.slice(0, 3)");
  });

  it("turns the class popup into a compact course work hub", () => {
    const week = readWeekViewSource();
    expect(week).toContain("classTasks");
    expect(week).toContain("open item");
    expect(week).toContain("classTaskOpenList");
  });
});


describe("Class child readability", () => {
  it("keeps attached class work readable and omits empty due labels", () => {
    const week = readWeekViewSource();
    expect(week).toContain("classTaskCalendarLabel");
  });
});


describe("Calendar discovery drawer", () => {
  it("keeps optional event discovery outside the personal schedule grid", () => {
    const week = readWeekViewSource();
    const mode = read("../lib/planning/week-mode.ts");

    expect(mode).toContain('"calendar" | "workload"');
    expect(mode).not.toContain('"upcoming"');
    expect(week).not.toContain('changeMode("upcoming")');
    expect(week).toContain("lifeos-outlook-upcoming-toggle");
    expect(week).toContain("toggleUpcomingOverlay");
    expect(week).toContain("buildRangeEntries(data, calendarEvents, days");
    expect(week).toContain('aria-label="Discover events"');
    expect(week).toContain("Nothing enters your calendar until you add it.");
    expect(week).toContain("events.slice(0, 12)");
    expect(week).toContain("UPCOMING_PREVIEW_CACHE");
    expect(week).toContain("onAdd(event)");
  });

  it("provides compact filters and an explicit add action", () => {
    const week = readWeekViewSource();

    expect(week).toContain('aria-label="Discover filters"');
    expect(week).toContain('[["all", "All"], ["career", "Career"], ["engineering", "Engineering"]]');
    expect(week).toContain("Free time");
    expect(week).toContain('aria-label={`Add ${event.title} to Calendar`}');
  });
});


describe("Calendar month view", () => {
  it("renders a six-week month grid with events, due tasks, navigation, search, and add actions", () => {
    const week = readWeekViewSource();

    expect(week).toContain('type CalendarScale = "week" | "month"');
    expect(week).toContain('calendarScale === "month"');
    expect(week).toContain("monthDays = Array.from({ length: 42 }");
    expect(week).toContain("monthEntriesByDay");
    expect(week).toContain("visibleMonthDueTasksByDay");
    expect(week).toContain('} month calendar`}');
    expect(week).toContain('onSelectDate(day);');
  });
});


describe("Calendar day selection", () => {
  it("keeps a weekday click inside the current Outlook view instead of secretly changing layout", () => {
    const week = readWeekViewSource();
    const selectDay = week.slice(week.indexOf("function selectDay("), week.indexOf("function launchAdd("));

    expect(week).toContain("focusedDayIndex");
    expect(week).toContain("moveCalendarPeriod");
    expect(selectDay).toContain("setSelectedDayIndex(index)");
    expect(selectDay).toContain("setFocusedDayIndex(null)");
    expect(week).toContain('<option value="week">Week</option>');
    expect(week).toContain('<option value="month">Month</option>');
  });
});


describe("Calendar-first desktop flow", () => {
  it("opens the complete personal week at full width and keeps side tools opt-in", () => {
    const week = readWeekViewSource();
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
  });

  it("uses the current Outlook command hierarchy and real desktop view controls", () => {
    const week = readWeekViewSource();

    expect(week).toContain("lifeos-outlook-ribbon");
    expect(week).toContain("lifeos-outlook-datebar");
    expect(week).toContain('data-outlook-view-select="true"');
    expect(week).not.toContain('<option value="day">Day</option>');
    expect(week).not.toContain('<option value="workweek">Work week</option>');
    expect(week).toContain('<option value="week">Week</option>');
    expect(week).toContain('<option value="month">Month</option>');
  });

  it("matches the current Outlook ribbon hierarchy and preserves category color in light mode", () => {
    const week = readWeekViewSource();

    expect(week).toContain("lifeos-outlook-new-event");
    expect(week).toContain('data-outlook-view-select="true"');
  });

  it("uses Outlook week-range titles and weekday-over-date headers", () => {
    const week = readWeekViewSource();
    const presentation = read("../lib/planning/week-view-presentation.ts");

    expect(presentation).toContain("function outlookWeekTitle");
    expect(week).toContain("data-week-title={outlookWeekTitle(days)}");
  });

  it("implements Outlook new-look time focus, past-day shading, and hidden-meeting badges", () => {
    const week = readWeekViewSource();

    expect(week).toContain("data-past={localDayTimestamp(day) < localDayTimestamp(now) || undefined}");
    expect(week).toContain("lifeos-outlook-overflow-badge");
    expect(week).toContain(">All day<");
  });

  it("uses the current New Outlook top-right view dropdown", () => {
    const week = readWeekViewSource();

    expect(week).toContain('className="lifeos-outlook-view-menu"');
    expect(week).toContain("value={calendarScale}");
  });

  it("owns the Outlook view-menu chrome and keeps keyboard view switching coherent", () => {
    const week = readWeekViewSource();

    expect(week).toContain("ChevronDown");
    expect(week).toContain("lifeos-outlook-view-menu-wrap");
  });

  it("keeps smart focused-day sizing for the personal schedule", () => {
    const week = readWeekViewSource();
    const calendarLayout = read("../lib/planning/week-calendar-layout.ts");

    expect(week).toContain("smartFocusedDayWindow");
    expect(calendarLayout).toContain("smartFocusedDayWindow");
    expect(week).toContain("timelineViewportHeight");
    expect(week).toContain("timelineViewportHeight / visibleHourCount");
    expect(week).toContain("\"--week-hour-height\": hourHeight + \"px\"");
  });
});


describe("Desktop calendar navigation state", () => {
  it("switches views around the browsed anchor, not a stale selected date", () => {
    const week = read("./week-view.tsx");
    const scale = week.slice(week.indexOf("function changeCalendarScale"), week.indexOf("function toggleUpcomingOverlay"));
    expect(scale).toContain("const target = targetDate ?? anchorDate;");
    expect(scale).not.toContain("targetDate ?? selectedDate");
    expect(scale).toContain("onSelectDate(target)");
  });

  it("does not repopulate a discovered event after the last suggestion is added", () => {
    const overlay = read("../lib/planning/use-week-upcoming-overlay.ts");
    expect(overlay).toContain("if (upcomingLoaded || upcomingEvents.length > 0)");
    expect(overlay).toContain("addedUpcomingIds.current.add(candidate.externalId)");
    expect(overlay).toContain("!addedUpcomingIds.current.has(event.externalId)");
    expect(overlay).toContain("addingUpcomingIdRef.current");
  });

  it("lets Today leave month mode and lets Week leave focused-day mode", () => {
    const week = readWeekViewSource();
    const today = week.slice(week.indexOf("function jumpToday()"), week.indexOf("function selectDay("));
    const scale = week.slice(week.indexOf("function changeCalendarScale"), week.indexOf("function toggleUpcomingOverlay"));

    expect(today).toContain('setCalendarScale("week")');
    expect(today).toContain('setFocusedDayIndex(null)');
    expect(today).toContain('setShowUpcoming(false)');
    expect(scale).toContain('setFocusedDayIndex(null)');
    expect(scale).toContain('setShowUpcoming(false)');
  });
});


describe("Desktop calendar mode ownership", () => {
  it("keeps calendar navigation inside WeekView instead of a DOM-click shim", () => {
    const week = readWeekViewSource();

    expect(week).toContain('onChangeScale(event.currentTarget.value === "month" ? "month" : "week")');
    expect(week).toContain('onClick={onJumpToday}');
  });
});
