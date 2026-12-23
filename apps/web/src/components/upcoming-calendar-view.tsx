"use client";
import type { Event as LifeOSEvent, Task, WorkSession } from "@lifeos/core";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  List, ListFilter,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { addDays } from "@/lib/dates/calendar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { TimedEventOverflow } from "@/lib/planning/upcoming-calendar-layout";
import { buildUpcomingWeekModel } from "@/lib/planning/upcoming-calendar-data";
import {
  restoreUpcomingDisplayMode as restoreDisplayMode,
  saveUpcomingDisplayMode as saveDisplayMode,
  type UpcomingDisplayMode as DisplayMode,
} from "@/lib/planning/upcoming-calendar-preferences";
import {
  UPCOMING_FILTERS as FILTERS,
  upcomingWeekRangeLabel as weekRangeLabel,
  type UpcomingFilterId as FilterId,
} from "@/lib/planning/upcoming-calendar-presentation";
import { useUpcomingCalendarData } from "@/lib/planning/use-upcoming-calendar-data";
import { UpcomingAgenda } from "./upcoming-agenda";
import { UpcomingEventMenu } from "@/components/upcoming-event-menu";
import { UpcomingForYou } from "./upcoming-for-you";
import { UpcomingWeekGrid } from "./upcoming-week-grid";
import { UpcomingDaySheet, UpcomingDetailSheet, UpcomingOverflowSheet } from "./upcoming-calendar-sheets";
import { upcomingCalendarViewStyles as styles } from "@/components/lifeos-style-classes";

interface UpcomingCalendarViewProps {
  anchorDate: Date;
  weekStartsOn: 0 | 1;
  calendarEvents: LifeOSEvent[];
  workSessions: WorkSession[];
  tasks: Task[];
  onChangeAnchor(date: Date): void;
  onAddEvent?(event: UtdEventCandidate): Promise<void>;
  discoveryOnly?: boolean;
}

export function UpcomingCalendarView({
  anchorDate,
  weekStartsOn,
  calendarEvents,
  workSessions,
  tasks,
  onChangeAnchor,
  onAddEvent,
  discoveryOnly = false,
}: UpcomingCalendarViewProps) {
  const [displayMode, setDisplayMode] = useState<DisplayMode>("for-you");
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [studentsOnly, setStudentsOnly] = useState(false);
  const [freeOnly, setFreeOnly] = useState(false);
  const [hideAdded, setHideAdded] = useState(true);
  const [desktopCalendarLayout, setDesktopCalendarLayout] = useState(false);
  const [selected, setSelected] = useState<UtdEventCandidate | null>(null);
  const [overflowEvents, setOverflowEvents] = useState<UtdEventCandidate[] | null>(null);
  const [daySheetIndex, setDaySheetIndex] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const {
    days,
    response,
    aiEvents,
    availability,
    availabilityById,
    availabilityLoading,
    weekAvailabilityLoading,
    weekAvailabilityResolved,
    weekAvailabilityError,
    retryWeekAvailability,
    loading,
    refreshing,
    message,
    loadError,
    setMessage,
    load,
  } = useUpcomingCalendarData({
    anchorDate,
    weekStartsOn,
    calendarEvents,
    workSessions,
    tasks,
    selected,
  });
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setDisplayMode(restoreDisplayMode());
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const sync = () => setDesktopCalendarLayout(media.matches);
    queueMicrotask(sync);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  function changeDisplayMode(mode: DisplayMode): void {
    setDisplayMode(mode);
    saveDisplayMode(mode);
  }

  // For You hides events that already ended; refresh that cut-off every few minutes,
  // and right away after another tab or the background, where this timer doesn't run.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => setNow((current) => Math.abs(Date.now() - current) < 60_000 ? current : Date.now());
    const reveal = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 5 * 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(reveal);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const {
    addedEventIds,
    filtered,
    ongoing,
    allDayByDay,
    timedByDay,
    agendaByDay,
    recommendations,
    nextEvents,
    freeCount,
    conflictCount,
  } = useMemo(() => buildUpcomingWeekModel({
    officialEvents: response?.events ?? [],
    aiEvents,
    calendarEvents,
    days,
    filter,
    studentsOnly,
    query,
    hideAdded,
    freeOnly,
    weekAvailabilityResolved,
    availabilityById,
    now,
  }), [response, aiEvents, calendarEvents, days, filter, studentsOnly, query, hideAdded, freeOnly, weekAvailabilityResolved, availabilityById, now]);
  const activeFilterCount = Number(studentsOnly) + Number(filter !== "all") + Number(freeOnly) + Number(!hideAdded);
  const narrowed = activeFilterCount > 0 || query.trim().length > 0;
  // One empty state for the whole week; For You would otherwise stack its own per-section empties under it.
  const showEmptyWeek = !loading && filtered.length === 0 && ongoing.length === 0
    && (!loadError || Boolean(response) || aiEvents.length > 0)
    && (!freeOnly || weekAvailabilityResolved || weekAvailabilityError);
  // Nothing has loaded yet, so there is no count to show and no list to call empty.
  const feedMissing = !response && aiEvents.length === 0;
  const daySheetEvents = daySheetIndex === null ? [] : agendaByDay[daySheetIndex] ?? [];
  const daySheetDate = daySheetIndex === null ? null : days[daySheetIndex];

  function clearFilters() {
    setFilter("all");
    setStudentsOnly(false);
    setFreeOnly(false);
    setHideAdded(true);
    setQuery("");
  }

  function showOverflow(overflow: TimedEventOverflow): void {
    setOverflowEvents(overflow.hiddenEvents);
  }

  async function addSelected() {
    if (!selected || !onAddEvent || adding || addedEventIds.has(selected.externalId)) return;
    setAdding(true);
    setMessage(null);
    try {
      await onAddEvent(selected);
      setMessage(`Added ${selected.title} to My Calendar.`);
      setSelected(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That event could not be added.");
    } finally {
      setAdding(false);
    }
  }

  return (
    <UpcomingEventMenu onSelect={setSelected}>
    <div className={`view ${styles.shell}`} data-upcoming-view="true">
      <header className={styles.topbar}>
        <div className={styles.identity}>
          <div className={styles.headingRow}>
            <div>
              <h1 className="lifeos-page-title">Calendar</h1>
              <p><span>{weekRangeLabel(days)}</span>{!feedMissing && <> · <span>{filtered.length} {filtered.length === 1 ? "event" : "events"}</span></>}</p>
            </div>
            <div className={`lifeos-stepper ${styles.weekNav}`} role="group" aria-label="Change calendar week">
              <button type="button" aria-label="Previous week" onClick={() => onChangeAnchor(addDays(anchorDate, -7))}><ChevronLeft size={18} aria-hidden="true" /></button>
              <button type="button" onClick={() => onChangeAnchor(new Date())}>Today</button>
              <button type="button" aria-label="Next week" onClick={() => onChangeAnchor(addDays(anchorDate, 7))}><ChevronRight size={18} aria-hidden="true" /></button>
            </div>
          </div>
        </div>

        <div className={styles.topActions}>
          <button type="button" className={styles.refreshButton} onClick={() => void load(true)} disabled={refreshing}>
            <RefreshCw size={15} className={refreshing ? styles.spin : undefined} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      <nav data-switches-content="" className={`lifeos-segmented ${styles.viewNav} lifeos-calendar-display-options`} aria-label="Upcoming views">
        <button type="button" data-active={displayMode === "for-you"} aria-pressed={displayMode === "for-you"} onClick={() => changeDisplayMode("for-you")}>
          <Sparkles size={15} /> For You
        </button>
        <button type="button" data-active={displayMode === "week"} aria-pressed={displayMode === "week"} onClick={() => changeDisplayMode("week")}>
          <CalendarDays size={15} /> Week
        </button>
        <button type="button" data-active={displayMode === "agenda"} aria-pressed={displayMode === "agenda"} onClick={() => changeDisplayMode("agenda")}>
          <List size={15} /> Agenda
        </button>
      </nav>

      <section className={styles.commandBar} aria-label="Upcoming search and filters">
        <div className={styles.searchBox}>
          <Search size={16} aria-hidden="true" />
          <input type="search" enterKeyHint="search" onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} aria-label="Search upcoming events" value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Find an event" />
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={14} /></button>}
        </div>
        <button
          type="button"
          className={styles.freeToggle}
          data-active={freeOnly}
          aria-pressed={freeOnly}
          disabled={!weekAvailabilityResolved && !freeOnly}
          aria-label={!weekAvailabilityResolved && !freeOnly ? "Schedule availability not yet confirmed" : `Free only: ${freeOnly ? "on" : "off"}`}
          onClick={() => setFreeOnly((current) => !current)}
        >
          <Check size={14} />
          <span className="upcoming-free-label">{weekAvailabilityLoading && !weekAvailabilityResolved ? "Checking schedule" : "Free only"}</span>
        </button>
        <button type="button" className={styles.filterButton} data-active={filtersOpen || activeFilterCount > 0} aria-label={`Filters${activeFilterCount ? `, ${activeFilterCount} active` : ""}`} aria-expanded={filtersOpen} onClick={() => setFiltersOpen((current) => !current)}>
          <ListFilter size={17} /><span className="upcoming-filter-label">Filters</span>{activeFilterCount > 0 && <span className="upcoming-filter-count">{activeFilterCount}</span>}
        </button>
      </section>

      {filtersOpen && (
        <section className={styles.filterPanel} aria-label="Upcoming filters">
          <div className={styles.filterPanelHeader}>
            <div><strong>Filter events</strong><span>Choose a category or show only open times.</span></div>
            <button type="button" onClick={clearFilters}>Reset</button>
          </div>
          <div className={styles.categoryGrid}>
            {FILTERS.map((option) => (
              <button key={option.id} type="button" data-active={filter === option.id} aria-pressed={filter === option.id} onClick={() => setFilter(option.id)}>{option.label}</button>
            ))}
          </div>
          <label className={styles.checkboxRow}>
            <input type="checkbox" checked={studentsOnly} onChange={event => setStudentsOnly(event.currentTarget.checked)} />
            <span><strong>Student picks</strong><small>Clubs, food, career prep, workshops, sports and socials.</small></span>
          </label>
          {!discoveryOnly && (
            <label className={styles.checkboxRow}>
              <input type="checkbox" checked={hideAdded} onChange={(event) => setHideAdded(event.currentTarget.checked)} />
              <span><strong>Hide events already on My Calendar</strong><small>They stay saved. This only removes them from discovery.</small></span>
            </label>
          )}
        </section>
      )}

      {message && <div className={styles.message} role={loadError ? "alert" : "status"} data-upcoming-feed-error={loadError || undefined}>
        <span>{message}</span>
        {loadError && <button type="button" onClick={() => void load(true)} disabled={refreshing}>Retry events</button>}
      </div>}
      {weekAvailabilityError && (
        <div className={styles.message} role="alert" data-upcoming-availability-error="true">
          <span>Schedule availability could not be checked.{freeOnly ? " Free only is paused, so all events are shown until availability is confirmed." : ""}</span>
          <button type="button" onClick={retryWeekAvailability}>Retry availability</button>
        </div>
      )}
      {freeOnly && !weekAvailabilityResolved && !weekAvailabilityError && (
        <p className={styles.message} role="status">Checking schedule availability. Showing all events until availability is confirmed.</p>
      )}

      {loading && !response ? (
        <div className="suite-skeleton upcoming-skeleton" role="status" aria-label="Loading events"><span /><span /><span /></div>
      ) : feedMissing ? null : displayMode === "for-you" ? (
        showEmptyWeek ? null : <UpcomingForYou
          nextTimedId={filtered.find(event => !event.allDay && Date.parse(event.start) > now)?.externalId}
          recommendations={recommendations}
          studentsOnly={studentsOnly}
          onToggleStudents={() => setStudentsOnly(value => !value)}
          nextEvents={nextEvents}
          ongoing={ongoing}
          weekAvailabilityResolved={weekAvailabilityResolved}
          weekAvailabilityError={weekAvailabilityError}
          freeCount={freeCount}
          conflictCount={conflictCount}
          calendarEvents={calendarEvents}
          availabilityById={availabilityById}
          weekAvailabilityLoading={weekAvailabilityLoading}
          onSelect={setSelected}
          onOpenAgenda={() => changeDisplayMode("agenda")}
        />
      ) : displayMode === "week" ? (
        <UpcomingWeekGrid
          days={days}
          focusedDate={anchorDate}
          allDayByDay={allDayByDay}
          timedByDay={timedByDay}
          agendaByDay={agendaByDay}
          calendarEvents={calendarEvents}
          availabilityById={availabilityById}
          weekAvailabilityLoading={weekAvailabilityLoading}
          desktopCalendarLayout={desktopCalendarLayout}
          onSelect={setSelected}
          onOpenDay={setDaySheetIndex}
          onOverflow={showOverflow}
        />
      ) : (
        <UpcomingAgenda
          days={days}
          agendaByDay={agendaByDay}
          ongoing={ongoing}
          calendarEvents={calendarEvents}
          availabilityById={availabilityById}
          weekAvailabilityLoading={weekAvailabilityLoading}
          onSelect={setSelected}
        />
      )}

      {showEmptyWeek && (
        <div className={styles.emptyState} data-upcoming-empty={narrowed ? "filtered" : "week"}>
          <strong>{narrowed ? "Nothing matches these filters this week." : "No Upcoming events this week."}</strong>
          {narrowed
            ? <button type="button" onClick={clearFilters}>Reset filters</button>
            : <button type="button" onClick={() => onChangeAnchor(addDays(anchorDate, 7))}>Next week</button>}
        </div>
      )}

      {daySheetIndex !== null && daySheetDate && (
        <UpcomingDaySheet
          date={daySheetDate}
          events={daySheetEvents}
          onClose={() => setDaySheetIndex(null)}
          onSelect={(event) => {
            setDaySheetIndex(null);
            setSelected(event);
          }}
        />
      )}

      {overflowEvents && (
        <UpcomingOverflowSheet
          events={overflowEvents}
          onClose={() => setOverflowEvents(null)}
          onSelect={(event) => {
            setOverflowEvents(null);
            setSelected(event);
          }}
        />
      )}

      {selected && (
        <UpcomingDetailSheet
          event={selected}
          calendarEvents={calendarEvents}
          availabilityById={availabilityById}
          availability={availability}
          availabilityLoading={availabilityLoading}
          alreadyAdded={addedEventIds.has(selected.externalId)}
          adding={adding}
          onClose={() => setSelected(null)}
          onAdd={discoveryOnly ? undefined : () => void addSelected()}
        />
      )}
    </div>
    </UpcomingEventMenu>
  );
}
