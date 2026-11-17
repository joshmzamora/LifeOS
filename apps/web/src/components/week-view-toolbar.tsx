"use client";

import {
  BarChart3,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ListTodo,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { RefObject } from "react";
import type { WeekMode } from "@/lib/planning/week-mode";
import {
  outlookWeekTitle,
  weekRangeLabel,
  weekTitle,
} from "@/lib/planning/week-view-presentation";
import { weekViewStyles as weekStyles, weekWorkloadStyles as workloadStyles } from "@/components/lifeos-style-classes";

type CalendarScale = "week" | "month";
type PhoneCalendarView = "agenda" | "timeline";

interface WeekViewToolbarProps {
  calendarScale: CalendarScale;
  calendarSearch: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  showUpcoming: boolean;
  upcomingVisibleCount: number;
  taskPanelOpen: boolean;
  days: Date[];
  selectedDay: Date;
  selectedDate?: Date;
  monthStart: Date;
  phoneCalendarView: PhoneCalendarView;
  mode: WeekMode;
  wholeDay: boolean;
  onCalendarSearch(value: string): void;
  onToggleUpcoming(): void;
  onToggleTasks(): void;
  onJumpToday(): void;
  onMovePeriod(offset: number): void;
  onMoveWeek(offset: number): void;
  onChangeScale(scale: CalendarScale): void;
  onAddDate(date: Date): void;
  onPhoneCalendarView(view: PhoneCalendarView): void;
  onFullDay(): void;
  onModeChange(mode: WeekMode): void;
}

export function WeekViewToolbar({
  calendarScale,
  calendarSearch,
  searchInputRef,
  showUpcoming,
  upcomingVisibleCount,
  taskPanelOpen,
  days,
  selectedDay,
  selectedDate,
  monthStart,
  phoneCalendarView,
  mode,
  wholeDay,
  onCalendarSearch,
  onToggleUpcoming,
  onToggleTasks,
  onJumpToday,
  onMovePeriod,
  onMoveWeek,
  onChangeScale,
  onAddDate,
  onPhoneCalendarView,
  onFullDay,
  onModeChange,
}: WeekViewToolbarProps) {
  const selectedDateInMonth = selectedDate
    && selectedDate.getMonth() === monthStart.getMonth()
    && selectedDate.getFullYear() === monthStart.getFullYear();
  const addDate = calendarScale === "month" ? (selectedDateInMonth ? selectedDate : monthStart) : selectedDay;
  const monthTitle = monthStart.toLocaleDateString("en", { month: "long", year: "numeric" });

  function changePhoneView(view: PhoneCalendarView | "month") {
    if (view === "month") {
      if (calendarScale !== "month") onChangeScale("month");
      return;
    }
    // A presentation change must not reset the week or scroll position.
    if (calendarScale === "month") onChangeScale("week");
    onPhoneCalendarView(view);
  }

  return (
    <>
      <div className="lifeos-outlook-calendar-toolbar" aria-label="Calendar commands">
        <div className="lifeos-outlook-ribbon" role="toolbar" aria-label="Calendar Home">
          <button className="lifeos-outlook-new-event" type="button" onClick={() => onAddDate(addDate)}>
            <Plus aria-hidden="true" size={16} /> New event
          </button>
          <span className="lifeos-outlook-toolbar-spacer" aria-hidden="true" />
          <div className="lifeos-outlook-search" data-active={Boolean(calendarSearch) || undefined}>
            <Search aria-hidden="true" size={15} />
            <input
              ref={searchInputRef}
              type="search"
              value={calendarSearch}
              onChange={(event) => onCalendarSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape") return;
                onCalendarSearch("");
                event.currentTarget.blur();
              }}
              placeholder={calendarScale === "month" ? "Search month" : "Search calendar"}
              aria-label={calendarScale === "month" ? "Search this month" : "Search this calendar"}
            />
            {calendarSearch && (
              <button type="button" onClick={() => onCalendarSearch("")} aria-label="Clear calendar search">
                <X aria-hidden="true" size={13} />
              </button>
            )}
          </div>
          {calendarScale === "week" && (
            <button className="lifeos-outlook-upcoming-toggle" data-active={showUpcoming || undefined} type="button" onClick={onToggleUpcoming} aria-pressed={showUpcoming} title="Upcoming events">
              <Sparkles aria-hidden="true" size={15} /> Upcoming{showUpcoming && upcomingVisibleCount > 0 ? ` · ${upcomingVisibleCount}` : ""}
            </button>
          )}
          {calendarScale === "week" && (
            <button className="lifeos-outlook-task-toggle" data-active={taskPanelOpen || undefined} type="button" onClick={onToggleTasks} aria-pressed={taskPanelOpen} title="Tasks">
              <ListTodo aria-hidden="true" size={15} /> Tasks
            </button>
          )}
        </div>

        <div className="lifeos-outlook-datebar" role="toolbar" aria-label={calendarScale === "month" ? "Month navigation" : "Week navigation"}>
          <button className="lifeos-outlook-today" type="button" onClick={onJumpToday}>Today</button>
          <div className="lifeos-outlook-period-nav" role="group" aria-label={calendarScale === "month" ? "Change month" : "Change week"}>
            <button className="lifeos-outlook-nav-button" type="button" onClick={() => onMovePeriod(-1)} aria-label={calendarScale === "month" ? "Previous month" : "Previous week"}><ChevronLeft aria-hidden="true" size={17} /></button>
            <button className="lifeos-outlook-nav-button" type="button" onClick={() => onMovePeriod(1)} aria-label={calendarScale === "month" ? "Next month" : "Next week"}><ChevronRight aria-hidden="true" size={17} /></button>
          </div>
          <strong
            className="lifeos-outlook-date-title"
            data-week-title={outlookWeekTitle(days)}
            data-selected-title={selectedDay.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}
          >
            {calendarScale === "month" ? monthTitle : outlookWeekTitle(days)}
          </strong>
          <span className="lifeos-outlook-datebar-spacer" aria-hidden="true" />
          <label className="lifeos-outlook-view-menu-wrap">
            <select
              className="lifeos-outlook-view-menu"
              data-outlook-view-select="true"
              value={calendarScale}
              aria-label="Calendar view"
              onChange={(event) => onChangeScale(event.currentTarget.value === "month" ? "month" : "week")}
            >
              <option value="week">Week</option>
              <option value="month">Month</option>
            </select>
            <ChevronDown aria-hidden="true" size={14} />
          </label>
        </div>
      </div>

      <header className={`view-header week-header ${weekStyles.header}`}>
        <div className={weekStyles.headerCopy}>
          <p className="eyebrow">Calendar</p>
          <h1 className="lifeos-page-title" aria-label={calendarScale === "month" ? monthTitle : weekTitle(days)}>
            <span className="week-title-full" aria-hidden="true">{calendarScale === "month" ? monthTitle : weekTitle(days)}</span>
            <span className="week-title-compact" aria-hidden="true">
              {(calendarScale === "month" ? monthStart : selectedDay).toLocaleDateString("en", { month: "long", year: "numeric" })}
            </span>
          </h1>
          <span className={weekStyles.range}>{calendarScale === "month" ? "Month view" : weekRangeLabel(days)}</span>
        </div>
        <div className={`week-controls ${weekStyles.controls}`}>
          <button type="button" onClick={() => calendarScale === "month" ? onMovePeriod(-1) : onMoveWeek(-1)} aria-label={calendarScale === "month" ? "Previous month" : "Previous week"}><ChevronLeft aria-hidden="true" size={20} /></button>
          <button className={`today-jump ${weekStyles.todayJump}`} type="button" onClick={onJumpToday}>Today</button>
          <button type="button" onClick={() => calendarScale === "month" ? onMovePeriod(1) : onMoveWeek(1)} aria-label={calendarScale === "month" ? "Next month" : "Next week"}><ChevronRight aria-hidden="true" size={20} /></button>
          <button className={weekStyles.headerAdd} data-lifeos-calendar-add="true" type="button" onClick={() => onAddDate(addDate)} aria-label={`Add on ${addDate.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}`}>
            <Plus aria-hidden="true" size={18} />
          </button>
        </div>
      </header>

      <div className={weekStyles.phoneControls} aria-label="Phone calendar controls">
        <div role="group" aria-label="Change calendar period">
          <button type="button" aria-label={calendarScale === "month" ? "Previous month" : "Previous week"} onClick={() => onMovePeriod(-1)}><ChevronLeft size={20} aria-hidden="true" /></button>
          <button type="button" onClick={onJumpToday}>Today</button>
          <button type="button" aria-label={calendarScale === "month" ? "Next month" : "Next week"} onClick={() => onMovePeriod(1)}><ChevronRight size={20} aria-hidden="true" /></button>
        </div>
        <div className="lifeos-mobile-calendar-views lifeos-calendar-display-options" role="group" aria-label="Phone calendar view">
          <button type="button" aria-pressed={calendarScale === "week" && phoneCalendarView === "agenda"} onClick={() => changePhoneView("agenda")}>Schedule</button>
          <button type="button" aria-pressed={calendarScale === "week" && phoneCalendarView === "timeline"} onClick={() => changePhoneView("timeline")}>Timeline</button>
          <button type="button" aria-pressed={calendarScale === "month"} onClick={() => changePhoneView("month")}>Month</button>
        </div>
      </div>

      <p className="calendar-key">
        <span data-category="class">Class</span><span data-category="work">Work</span><span data-category="task">Tasks</span><span data-category="personal">Personal</span><span data-category="chores">Chores</span><small>Open space is available time</small>
      </p>

      <div className={weekStyles.viewOptions}>
        <div className={workloadStyles.modeSwitch} role="group" aria-label="Week view mode">
          <button type="button" data-active={mode === "calendar" && calendarScale === "week" && !wholeDay} aria-pressed={mode === "calendar" && calendarScale === "week" && !wholeDay} onClick={() => onChangeScale("week")}><CalendarDays aria-hidden="true" size={15} /> Week</button>
          <button type="button" data-active={mode === "calendar" && calendarScale === "month"} aria-pressed={mode === "calendar" && calendarScale === "month"} onClick={() => onChangeScale("month")}><CalendarDays aria-hidden="true" size={15} /> Month</button>
          <button type="button" data-active={mode === "calendar" && calendarScale === "week" && wholeDay} aria-pressed={mode === "calendar" && calendarScale === "week" && wholeDay} onClick={onFullDay}><Clock3 aria-hidden="true" size={15} /> Full day</button>
          <button type="button" data-active={mode === "workload"} aria-pressed={mode === "workload"} onClick={() => onModeChange("workload")}><BarChart3 aria-hidden="true" size={15} /> Workload</button>
        </div>
        {calendarScale === "week" && (
          <button className={weekStyles.upcomingInlineToggle} data-active={showUpcoming || undefined} type="button" onClick={onToggleUpcoming} aria-pressed={showUpcoming}>
            <Sparkles aria-hidden="true" size={14} /> Upcoming{showUpcoming && upcomingVisibleCount > 0 ? ` · ${upcomingVisibleCount}` : ""}
          </button>
        )}
      </div>
    </>
  );
}
