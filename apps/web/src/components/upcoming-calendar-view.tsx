"use client";
import type { Event as LifeOSEvent } from "@lifeos/core";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ListFilter,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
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
  UPCOMING_PRIORITY_LABELS as PRIORITY_LABELS,
  eventIsInCalendar,
  upcomingCategoryLabel as categoryLabel,
  upcomingConflictTime as conflictTime,
  upcomingEventDay as eventDay,
  upcomingEventStatus as eventStatus,
  upcomingEventTime as eventTime,
  upcomingSourceLabel as sourceLabel,
  upcomingWeekTitle as weekTitle,
  type UpcomingFilterId as FilterId,
} from "@/lib/planning/upcoming-calendar-presentation";
import { useUpcomingCalendarData } from "@/lib/planning/use-upcoming-calendar-data";
import { UpcomingAgenda, UpcomingForYou, UpcomingWeekGrid } from "./upcoming-calendar-modes";
import { ModalSheet } from "./modal-sheet";
import styles from "./upcoming-calendar-view.module.css";

interface UpcomingCalendarViewProps {
  anchorDate: Date;
  weekStartsOn: 0 | 1;
  calendarEvents: LifeOSEvent[];
  onChangeAnchor(date: Date): void;
  onShowMyCalendar(): void;
  onAddEvent(event: UtdEventCandidate): Promise<void>;
}

export function UpcomingCalendarView({
  anchorDate,
  weekStartsOn,
  calendarEvents,
  onChangeAnchor,
  onShowMyCalendar,
  onAddEvent,
}: UpcomingCalendarViewProps) {
  const [displayMode, setDisplayMode] = useState<DisplayMode>("for-you");
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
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
    loading,
    refreshing,
    message,
    setMessage,
    load,
  } = useUpcomingCalendarData({
    anchorDate,
    weekStartsOn,
    calendarEvents,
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

  const {
    addedEventIds,
    filtered,
    allDayByDay,
    timedByDay,
    agendaByDay,
    recommendations,
    nextEvents,
    freeCount,
    conflictCount,
  } = buildUpcomingWeekModel({
    officialEvents: response?.events ?? [],
    aiEvents,
    calendarEvents,
    days,
    filter,
    query,
    hideAdded,
    freeOnly,
    weekAvailabilityResolved,
    availabilityById,
  });
  const activeFilterCount = Number(filter !== "all") + Number(freeOnly) + Number(!hideAdded);
  const daySheetEvents = daySheetIndex === null ? [] : agendaByDay[daySheetIndex] ?? [];
  const daySheetDate = daySheetIndex === null ? null : days[daySheetIndex];

  function clearFilters() {
    setFilter("all");
    setFreeOnly(false);
    setHideAdded(true);
    setQuery("");
  }

  function showOverflow(overflow: TimedEventOverflow): void {
    setOverflowEvents(overflow.hiddenEvents);
  }

  async function addSelected() {
    if (!selected || adding || addedEventIds.has(selected.externalId)) return;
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
    <div className={styles.shell}>
      <header className={styles.topbar}>
        <div className={styles.identity}>
          <div className={styles.calendarTabs} role="tablist" aria-label="Calendar type">
            <button type="button" role="tab" aria-selected="false" onClick={onShowMyCalendar}>My Calendar</button>
            <button type="button" role="tab" aria-selected="true">Upcoming</button>
          </div>
          <div className={styles.headingRow}>
            <div>
              <h1>Upcoming</h1>
              <p>{weekTitle(days)} · {filtered.length} visible events</p>
            </div>
            <div className={styles.weekNav}>
              <button type="button" onClick={() => onChangeAnchor(new Date())}>Today</button>
              <button type="button" aria-label="Previous week" onClick={() => onChangeAnchor(addDays(anchorDate, -7))}><ChevronLeft size={17} /></button>
              <button type="button" aria-label="Next week" onClick={() => onChangeAnchor(addDays(anchorDate, 7))}><ChevronRight size={17} /></button>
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

      <nav className={styles.viewNav} aria-label="Upcoming views">
        <button type="button" data-active={displayMode === "for-you"} onClick={() => changeDisplayMode("for-you")}>
          <Sparkles size={15} /> For You
        </button>
        <button type="button" data-active={displayMode === "week"} onClick={() => changeDisplayMode("week")}>
          <CalendarDays size={15} /> Week
        </button>
        <button type="button" data-active={displayMode === "agenda"} onClick={() => changeDisplayMode("agenda")}>Agenda</button>
      </nav>

      <section className={styles.commandBar} aria-label="Upcoming search and filters">
        <label className={styles.searchBox}>
          <Search size={16} aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Search events, places, organizers" />
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={14} /></button>}
        </label>
        <button
          type="button"
          className={styles.freeToggle}
          data-active={freeOnly}
          disabled={weekAvailabilityLoading && !weekAvailabilityResolved}
          onClick={() => setFreeOnly((current) => !current)}
        >
          <Check size={14} />
          {weekAvailabilityLoading && !weekAvailabilityResolved ? "Checking schedule" : "Free only"}
        </button>
        <button type="button" className={styles.filterButton} data-active={filtersOpen || activeFilterCount > 0} onClick={() => setFiltersOpen((current) => !current)}>
          <ListFilter size={15} /> Filters {activeFilterCount > 0 && <span>{activeFilterCount}</span>}
        </button>
      </section>

      {filtersOpen && (
        <section className={styles.filterPanel} aria-label="Upcoming filters">
          <div className={styles.filterPanelHeader}>
            <div><strong>Show me</strong><span>Keep the main screen quiet. Narrow only when you need to.</span></div>
            <button type="button" onClick={clearFilters}>Reset</button>
          </div>
          <div className={styles.categoryGrid}>
            {FILTERS.map((option) => (
              <button key={option.id} type="button" data-active={filter === option.id} onClick={() => setFilter(option.id)}>{option.label}</button>
            ))}
          </div>
          <label className={styles.checkboxRow}>
            <input type="checkbox" checked={hideAdded} onChange={(event) => setHideAdded(event.currentTarget.checked)} />
            <span><strong>Hide events already on My Calendar</strong><small>They stay saved. This only removes them from discovery.</small></span>
          </label>
        </section>
      )}

      {message && <p className={styles.message} role="status">{message}</p>}

      {loading && !response ? (
        <div className={styles.loadingState}>Loading Upcoming…</div>
      ) : displayMode === "for-you" ? (
        <UpcomingForYou
          filteredCount={filtered.length}
          recommendations={recommendations}
          nextEvents={nextEvents}
          weekAvailabilityResolved={weekAvailabilityResolved}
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
          calendarEvents={calendarEvents}
          availabilityById={availabilityById}
          weekAvailabilityLoading={weekAvailabilityLoading}
          onSelect={setSelected}
        />
      )}

      {!loading && filtered.length === 0 && <div className={styles.emptyState}>No Upcoming events match these filters this week.</div>}

      {daySheetIndex !== null && daySheetDate && (
        <ModalSheet label="Day events" onClose={() => setDaySheetIndex(null)} busy={false} className={styles.sheet}>
          <div className={styles.sheetHeader}>
            <div><span>Day view</span><h2>{daySheetDate.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h2></div>
            <button type="button" aria-label="Close" onClick={() => setDaySheetIndex(null)}><X size={18} /></button>
          </div>
          <div className={styles.sheetList}>
            {daySheetEvents.length === 0 ? <p>No matching events.</p> : daySheetEvents.map((event) => (
              <button key={`day-${event.externalId}`} type="button" onClick={() => { setDaySheetIndex(null); setSelected(event); }}>
                <span>{eventTime(event)}</span>
                <strong>{event.title}</strong>
                <small>{[categoryLabel(event), event.location].filter(Boolean).join(" · ")}</small>
              </button>
            ))}
          </div>
        </ModalSheet>
      )}

      {overflowEvents && (
        <ModalSheet label="More events" onClose={() => setOverflowEvents(null)} busy={false} className={styles.sheet}>
          <div className={styles.sheetHeader}>
            <div><span>Crowded time</span><h2>{overflowEvents.length} more events</h2></div>
            <button type="button" aria-label="Close" onClick={() => setOverflowEvents(null)}><X size={18} /></button>
          </div>
          <div className={styles.sheetList}>
            {overflowEvents.map((event) => (
              <button key={`overflow-${event.externalId}`} type="button" onClick={() => { setOverflowEvents(null); setSelected(event); }}>
                <span>{eventTime(event)}</span>
                <strong>{event.title}</strong>
                <small>{[categoryLabel(event), event.location].filter(Boolean).join(" · ")}</small>
              </button>
            ))}
          </div>
        </ModalSheet>
      )}

      {selected && (
        <ModalSheet label={selected.title} onClose={() => setSelected(null)} busy={adding} className={styles.detailSheet}>
          <div className={styles.detailHeader}>
            <div>
              <span>{categoryLabel(selected)} · {sourceLabel(selected)}</span>
              <h2>{selected.title}</h2>
              <div className={styles.detailPills}>
                {selected.priority && selected.priority !== "skip" && <span data-priority={selected.priority}>{PRIORITY_LABELS[selected.priority]}</span>}
                {eventStatus(selected, calendarEvents, availabilityById, availabilityLoading) && (
                  <span data-state={eventStatus(selected, calendarEvents, availabilityById, availabilityLoading)?.state}>
                    {eventStatus(selected, calendarEvents, availabilityById, availabilityLoading)?.label}
                  </span>
                )}
              </div>
            </div>
            <button type="button" aria-label="Close" onClick={() => setSelected(null)}><X size={18} /></button>
          </div>
          <div className={styles.detailBody}>
            <div className={styles.detailWhen}><strong>{eventDay(selected)}</strong><span>{eventTime(selected)}</span>{selected.location && <span>{selected.location}</span>}</div>
            {!addedEventIds.has(selected.externalId) && (
              <div className={styles.availabilityBox} data-state={availabilityLoading ? "checking" : availability?.free ? "free" : availability ? "conflict" : "unknown"}>
                <strong>{availabilityLoading ? "Checking My Calendar…" : availability?.free ? "This fits your schedule" : availability ? "This conflicts with My Calendar" : "Availability unavailable"}</strong>
                {availability && !availability.free && (
                  <div>{availability.conflicts.slice(0, 4).map((conflict) => <span key={`${conflict.kind}-${conflict.id}-${conflict.start}`}>{conflict.title} · {conflictTime(conflict.start, conflict.end)}</span>)}</div>
                )}
              </div>
            )}
            {selected.priorityReason && <div className={styles.reasonBox}><span>Why LifeOS surfaced it</span><p>{selected.priorityReason}</p></div>}
            {selected.description && <p className={styles.description}>{selected.description}</p>}
          </div>
          <div className={styles.detailActions}>
            <a href={selected.url} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Official source</a>
            <button type="button" className={styles.addButton} disabled={adding || addedEventIds.has(selected.externalId)} onClick={() => void addSelected()}>
              <Plus size={15} />
              {addedEventIds.has(selected.externalId) ? "Already in My Calendar" : adding ? "Adding…" : availability && !availability.free ? "Add anyway" : "Add to My Calendar"}
            </button>
          </div>
        </ModalSheet>
      )}
    </div>
  );
}
