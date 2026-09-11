"use client";

import type { Event as LifeOSEvent } from "@lifeos/core";
import { CalendarDays, Check, ChevronLeft, ChevronRight, ExternalLink, Plus, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { addDays, getWeekDays, isSameLocalDay } from "@/lib/dates/calendar";
import {
  fetchClientViewSnapshot,
  readClientViewSnapshot,
  UPCOMING_FULL_CACHE,
  UPCOMING_PREVIEW_CACHE,
} from "@/lib/integrations/utd/client-view-cache";
import type { UtdEventCandidate, UpcomingEventPriority } from "@/lib/integrations/utd/localist";
import { dedupeUpcomingEvents } from "@/lib/integrations/utd/upcoming-radar";
import type { CalendarAvailability } from "@/lib/planning/calendar-availability";
import { layoutUpcomingTimedEvents, type TimedEventOverflow } from "@/lib/planning/upcoming-calendar-layout";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { ModalSheet } from "./modal-sheet";
import styles from "./upcoming-calendar-view.module.css";

interface UpcomingResponse {
  events?: UtdEventCandidate[];
  unavailable?: boolean;
  message?: string;
}

interface AvailabilityBatchResponse {
  results?: Array<CalendarAvailability & { id: string }>;
}

interface UpcomingCalendarViewProps {
  anchorDate: Date;
  weekStartsOn: 0 | 1;
  calendarEvents: LifeOSEvent[];
  onChangeAnchor(date: Date): void;
  onShowMyCalendar(): void;
  onAddEvent(event: UtdEventCandidate): Promise<void>;
}

type FilterId = "all" | "top" | "career" | "engineering" | "clubs" | "academic" | "research" | "sports" | "arts" | "wellness" | "honors";
type DisplayMode = "week" | "day" | "agenda";
type AvailabilityScope = "all" | "free";

const FILTERS: Array<{ id: FilterId; label: string; sources: string[] }> = [
  { id: "all", label: "All", sources: [] },
  { id: "top", label: "Top picks", sources: [] },
  { id: "career", label: "Career", sources: ["career-events"] },
  { id: "engineering", label: "Engineering", sources: ["ecs-events"] },
  { id: "clubs", label: "Clubs", sources: ["utd-clubs", "student-organizations"] },
  { id: "academic", label: "Academic", sources: ["academic-calendar"] },
  { id: "research", label: "Research", sources: ["research-events"] },
  { id: "sports", label: "Sports", sources: ["athletics-events", "urec-events"] },
  { id: "arts", label: "Arts", sources: ["arts-events", "bass-events"] },
  { id: "wellness", label: "Wellness", sources: ["health-events"] },
  { id: "honors", label: "Honors", sources: ["honors-events"] },
];

const START_HOUR = 7;
const END_HOUR = 23;
const HOUR_HEIGHT = 52;
const DAY_HEIGHT = (END_HOUR - START_HOUR) * HOUR_HEIGHT;
const DISPLAY_MODE_STORAGE_KEY = "lifeos.upcoming-display.v2";
const PRIORITY_LABELS: Record<UpcomingEventPriority, string> = {
  must_attend: "Must attend",
  high_value: "High value",
  optional: "Optional",
  skip: "Skip",
};

function initialDisplayMode(): DisplayMode {
  if (typeof window === "undefined") return "week";
  try {
    const saved = window.localStorage.getItem(DISPLAY_MODE_STORAGE_KEY);
    if (saved === "week" || saved === "day" || saved === "agenda") return saved;
    return window.matchMedia("(max-width: 720px)").matches ? "agenda" : "week";
  } catch {
    return "week";
  }
}

function saveDisplayMode(mode: DisplayMode): void {
  try {
    window.localStorage.setItem(DISPLAY_MODE_STORAGE_KEY, mode);
  } catch {
    // View preference is optional.
  }
}

function comparableTitle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function eventIsInCalendar(candidate: UtdEventCandidate, calendarEvents: LifeOSEvent[]): boolean {
  const utdMarker = `UTD event ID: ${candidate.externalId}`;
  const upcomingMarker = `Upcoming event ID: ${candidate.externalId}`;
  const title = comparableTitle(candidate.title);
  const start = Date.parse(candidate.start);
  return calendarEvents.some((event) => (
    event.notes?.includes(utdMarker)
    || event.notes?.includes(upcomingMarker)
    || (comparableTitle(event.title) === title && Math.abs(Date.parse(event.start) - start) < 60_000)
  ));
}

function filterMatches(event: UtdEventCandidate, filter: FilterId): boolean {
  if (filter === "all") return event.priority !== "skip";
  if (filter === "top") return event.priority === "must_attend" || event.priority === "high_value";
  const sources = FILTERS.find((item) => item.id === filter)?.sources ?? [];
  if (event.sourceIds.some((source) => sources.includes(source))) return true;
  const haystack = `${event.title} ${event.description ?? ""} ${event.organizer ?? ""}`;
  if (filter === "career") return /career|internship|recruit|employer|network/i.test(haystack);
  if (filter === "engineering") return /engineering|robot|mechanical|electrical|semiconductor|hardware|embedded|mechatronic|computer science|\becs\b/i.test(haystack);
  if (filter === "clubs") return /club|student org|organization/i.test(haystack);
  if (filter === "academic") return /academic|registrar|class|exam|registration/i.test(haystack);
  if (filter === "research") return /research|seminar|symposium|lab/i.test(haystack);
  if (filter === "sports") return /sport|basketball|soccer|volleyball|baseball|fitness|intramural/i.test(haystack);
  if (filter === "arts") return /arts|concert|theatre|theater|gallery|performance/i.test(haystack);
  if (filter === "wellness") return /health|wellness|counseling/i.test(haystack);
  if (filter === "honors") return /honors|hobson|collegium|national merit/i.test(haystack);
  return false;
}

function eventTime(event: UtdEventCandidate): string {
  if (event.allDay) return "All day";
  const start = new Date(event.start);
  const end = new Date(event.end);
  return `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

function conflictTime(startValue: string, endValue: string): string {
  const start = new Date(startValue);
  const end = new Date(endValue);
  return `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

function rangePosition(startValue: string, endValue: string): { top: number; height: number } {
  const start = new Date(startValue);
  const end = new Date(endValue);
  const startMinutes = start.getHours() * 60 + start.getMinutes();
  const endMinutes = end.getHours() * 60 + end.getMinutes();
  const visibleStart = START_HOUR * 60;
  const visibleEnd = END_HOUR * 60;
  const clippedStart = Math.max(visibleStart, Math.min(visibleEnd, startMinutes));
  const clippedEnd = Math.max(clippedStart + 15, Math.min(visibleEnd, endMinutes));
  return {
    top: ((clippedStart - visibleStart) / 60) * HOUR_HEIGHT,
    height: Math.max(26, ((clippedEnd - clippedStart) / 60) * HOUR_HEIGHT),
  };
}

function eventPosition(event: UtdEventCandidate): { top: number; height: number } {
  return rangePosition(event.start, event.end);
}

function weekTitle(days: Date[]): string {
  const first = days[0];
  const last = days[6];
  if (first.getMonth() === last.getMonth()) return first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  return `${first.toLocaleDateString(undefined, { month: "short" })} – ${last.toLocaleDateString(undefined, { month: "short", year: "numeric" })}`;
}

function sourceLabel(event: UtdEventCandidate): string {
  if (event.organizer) return event.organizer;
  if (event.ingestionSource === "ai") return "LifeOS discovery";
  if (event.sourceIds.includes("career-events")) return "Career Center";
  if (event.sourceIds.includes("ecs-events")) return "ECS";
  if (event.sourceIds.includes("utd-clubs")) return "UTD Clubs";
  if (event.sourceIds.includes("athletics-events")) return "Athletics";
  if (event.sourceIds.includes("honors-events")) return "Honors";
  return "UT Dallas";
}

function mergeDiscoveryEvents(officialEvents: UtdEventCandidate[], aiEvents: UtdEventCandidate[]): UtdEventCandidate[] {
  const merged = new Map<string, UtdEventCandidate>();
  for (const event of dedupeUpcomingEvents(officialEvents)) merged.set(event.externalId, event);
  for (const event of aiEvents) {
    const existing = merged.get(event.externalId);
    if (!existing) {
      merged.set(event.externalId, event);
      continue;
    }
    merged.set(event.externalId, {
      ...existing,
      ...event,
      location: event.location || existing.location,
      description: event.description || existing.description,
      organizer: event.organizer || existing.organizer,
      sourceIds: [...new Set([...existing.sourceIds, ...event.sourceIds])],
    });
  }
  return dedupeUpcomingEvents([...merged.values()]);
}

function priorityWeight(event: UtdEventCandidate): number {
  if (event.priority === "must_attend") return 3;
  if (event.priority === "high_value") return 2;
  return 1;
}

function availabilityText(
  event: UtdEventCandidate,
  calendarEvents: LifeOSEvent[],
  availabilityById: Record<string, CalendarAvailability>,
  loading: boolean,
): string | null {
  if (eventIsInCalendar(event, calendarEvents)) return "Added";
  const availability = availabilityById[event.externalId];
  if (availability?.free) return "Free";
  if (availability && !availability.free) return "Conflict";
  return loading ? "Checking" : null;
}

export function UpcomingCalendarView({
  anchorDate,
  weekStartsOn,
  calendarEvents,
  onChangeAnchor,
  onShowMyCalendar,
  onAddEvent,
}: UpcomingCalendarViewProps) {
  const cached = readClientViewSnapshot<UpcomingResponse>(UPCOMING_FULL_CACHE.key, UPCOMING_FULL_CACHE.maxAgeMs)
    ?? readClientViewSnapshot<UpcomingResponse>(UPCOMING_PREVIEW_CACHE.key, UPCOMING_PREVIEW_CACHE.maxAgeMs);
  const [response, setResponse] = useState<UpcomingResponse | null>(cached);
  const [aiEvents, setAiEvents] = useState<UtdEventCandidate[]>([]);
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [displayMode, setDisplayMode] = useState<DisplayMode>(initialDisplayMode);
  const [availabilityScope, setAvailabilityScope] = useState<AvailabilityScope>("all");
  const [showAdded, setShowAdded] = useState(false);
  const [selectedDayIndex, setSelectedDayIndex] = useState(0);
  const [selected, setSelected] = useState<UtdEventCandidate | null>(null);
  const [overflowEvents, setOverflowEvents] = useState<UtdEventCandidate[] | null>(null);
  const [availability, setAvailability] = useState<CalendarAvailability | null>(null);
  const [availabilityById, setAvailabilityById] = useState<Record<string, CalendarAvailability>>({});
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [weekAvailabilityLoading, setWeekAvailabilityLoading] = useState(false);
  const [weekAvailabilityResolved, setWeekAvailabilityResolved] = useState(false);
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const days = getWeekDays(anchorDate, weekStartsOn);
  const weekStart = days[0].getTime();
  const weekEnd = addDays(days[6], 1).getTime();
  const selectedDay = days[Math.min(selectedDayIndex, 6)] ?? days[0];
  const calendarFingerprint = useMemo(
    () => calendarEvents.map((event) => `${event.id}:${event.updatedAt}:${event.start}:${event.end}`).join("|"),
    [calendarEvents],
  );

  function changeDisplayMode(mode: DisplayMode): void {
    setDisplayMode(mode);
    saveDisplayMode(mode);
  }

  async function loadAiEvents(): Promise<UtdEventCandidate[]> {
    const result = await fetch("/api/upcoming/events", {
      headers: { [WORKSPACE_HEADER]: getWorkspaceId() },
      cache: "no-store",
    });
    if (!result.ok) return [];
    const payload = await result.json() as UpcomingResponse;
    return Array.isArray(payload.events) ? payload.events : [];
  }

  async function load(force = false) {
    if (force) setRefreshing(true);
    else setLoading(true);
    setMessage(null);
    try {
      const aiPromise = loadAiEvents();
      const preview = await fetchClientViewSnapshot<UpcomingResponse>(
        UPCOMING_PREVIEW_CACHE.key,
        UPCOMING_PREVIEW_CACHE.url,
        { ...UPCOMING_PREVIEW_CACHE, force },
      );
      setResponse(preview);
      const full = await fetchClientViewSnapshot<UpcomingResponse>(
        UPCOMING_FULL_CACHE.key,
        UPCOMING_FULL_CACHE.url,
        { ...UPCOMING_FULL_CACHE, force },
      );
      setResponse(full);
      setAiEvents(await aiPromise);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Upcoming events could not be loaded.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load(false);
    // Load once when this calendar is mounted; caches handle repeat visits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const todayIndex = days.findIndex((day) => isSameLocalDay(day, new Date()));
    setSelectedDayIndex(todayIndex >= 0 ? todayIndex : 0);
    // The week start is the stable identity of the visible week.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart]);

  const weekEvents = useMemo(() => mergeDiscoveryEvents(response?.events ?? [], aiEvents)
    .filter((event) => {
      const start = Date.parse(event.start);
      const end = Date.parse(event.end);
      return Number.isFinite(start) && Number.isFinite(end) && end > weekStart && start < weekEnd;
    })
    .sort((left, right) => left.start.localeCompare(right.start)), [aiEvents, response?.events, weekEnd, weekStart]);

  useEffect(() => {
    const candidates = weekEvents.filter((event) => !eventIsInCalendar(event, calendarEvents));
    if (candidates.length === 0) {
      setAvailabilityById({});
      setWeekAvailabilityLoading(false);
      setWeekAvailabilityResolved(true);
      return;
    }

    let active = true;
    setWeekAvailabilityLoading(true);
    setWeekAvailabilityResolved(false);
    const chunks: UtdEventCandidate[][] = [];
    for (let index = 0; index < candidates.length; index += 100) chunks.push(candidates.slice(index, index + 100));

    void Promise.all(chunks.map(async (chunk) => {
      const result = await fetch("/api/calendar/availability", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [WORKSPACE_HEADER]: getWorkspaceId(),
        },
        body: JSON.stringify({
          ranges: chunk.map((event) => ({ id: event.externalId, start: event.start, end: event.end })),
        }),
      });
      if (!result.ok) throw new Error("Availability unavailable");
      return result.json() as Promise<AvailabilityBatchResponse>;
    }))
      .then((responses) => {
        if (!active) return;
        const next: Record<string, CalendarAvailability> = {};
        for (const response of responses) {
          for (const item of response.results ?? []) {
            const { id, ...availabilityResult } = item;
            next[id] = availabilityResult;
          }
        }
        setAvailabilityById(next);
        setWeekAvailabilityResolved(true);
      })
      .catch(() => {
        if (!active) return;
        setAvailabilityById({});
        setWeekAvailabilityResolved(false);
      })
      .finally(() => {
        if (active) setWeekAvailabilityLoading(false);
      });

    return () => { active = false; };
  }, [calendarEvents, calendarFingerprint, weekEvents]);

  useEffect(() => {
    if (!selected || eventIsInCalendar(selected, calendarEvents)) {
      setAvailability(null);
      setAvailabilityLoading(false);
      return;
    }
    const known = availabilityById[selected.externalId];
    if (known) {
      setAvailability(known);
      setAvailabilityLoading(false);
      return;
    }
    let active = true;
    setAvailability(null);
    setAvailabilityLoading(true);
    void fetch("/api/calendar/availability", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [WORKSPACE_HEADER]: getWorkspaceId(),
      },
      body: JSON.stringify({ start: selected.start, end: selected.end }),
    })
      .then(async (result) => {
        if (!result.ok) throw new Error("Availability unavailable");
        return result.json() as Promise<CalendarAvailability>;
      })
      .then((next) => { if (active) setAvailability(next); })
      .catch(() => { if (active) setAvailability(null); })
      .finally(() => { if (active) setAvailabilityLoading(false); });
    return () => { active = false; };
  }, [availabilityById, calendarEvents, selected]);

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return weekEvents
      .filter((event) => filterMatches(event, filter))
      .filter((event) => showAdded || !eventIsInCalendar(event, calendarEvents))
      .filter((event) => (
        availabilityScope !== "free"
        || !weekAvailabilityResolved
        || availabilityById[event.externalId]?.free === true
      ))
      .filter((event) => !normalizedQuery || `${event.title} ${event.location ?? ""} ${event.organizer ?? ""} ${event.priorityReason ?? ""}`.toLowerCase().includes(normalizedQuery));
  }, [availabilityById, availabilityScope, calendarEvents, filter, query, showAdded, weekAvailabilityResolved, weekEvents]);

  const allDayByDay = days.map((day) => filtered.filter((event) => event.allDay && isSameLocalDay(new Date(event.start), day)));
  const timedByDay = days.map((day) => filtered.filter((event) => !event.allDay && isSameLocalDay(new Date(event.start), day)));
  const agendaByDay = days.map((day) => filtered.filter((event) => isSameLocalDay(new Date(event.start), day)));
  const hours = Array.from({ length: END_HOUR - START_HOUR }, (_, index) => START_HOUR + index);
  const topPickCount = filtered.filter((event) => event.priority === "must_attend" || event.priority === "high_value").length;
  const freeCount = filtered.filter((event) => availabilityById[event.externalId]?.free).length;
  const highlights = filtered
    .filter((event) => event.priority === "must_attend" || event.priority === "high_value")
    .sort((left, right) => (
      Number(Boolean(availabilityById[right.externalId]?.free)) - Number(Boolean(availabilityById[left.externalId]?.free))
      || priorityWeight(right) - priorityWeight(left)
      || left.start.localeCompare(right.start)
    ))
    .slice(0, 4);
  const dayEvents = agendaByDay[Math.min(selectedDayIndex, 6)] ?? [];
  const dayAllDay = allDayByDay[Math.min(selectedDayIndex, 6)] ?? [];
  const dayTimed = timedByDay[Math.min(selectedDayIndex, 6)] ?? [];
  const weekLayouts = timedByDay.map((events) => layoutUpcomingTimedEvents(events, 3));
  const dayLayout = layoutUpcomingTimedEvents(dayTimed, 5);

  function showOverflow(overflow: TimedEventOverflow): void {
    setOverflowEvents(overflow.hiddenEvents);
  }

  async function addSelected() {
    if (!selected || adding || eventIsInCalendar(selected, calendarEvents)) return;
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
    <div className={styles.view}>
      <header className={styles.header}>
        <div>
          <div className={styles.calendarTabs} role="tablist" aria-label="Calendar type">
            <button type="button" role="tab" aria-selected="false" onClick={onShowMyCalendar}>My Calendar</button>
            <button type="button" role="tab" aria-selected="true">Upcoming</button>
          </div>
          <div className={styles.titleRow}>
            <h1>{weekTitle(days)}</h1>
            <span>
              {filtered.length} events
              {topPickCount ? ` · ${topPickCount} top picks` : ""}
              {weekAvailabilityResolved && freeCount ? ` · ${freeCount} free` : ""}
            </span>
          </div>
          <p>{filtered.length > 30 ? "Busy week. Use Day or Agenda when the week grid gets crowded." : "Discovery from AI and UTD sources. Add only what you want to My Calendar."}</p>
        </div>
        <div className={styles.headerActions}>
          <button type="button" onClick={() => onChangeAnchor(new Date())}>Today</button>
          <button type="button" aria-label="Previous week" onClick={() => onChangeAnchor(addDays(anchorDate, -7))}><ChevronLeft size={17} /></button>
          <button type="button" aria-label="Next week" onClick={() => onChangeAnchor(addDays(anchorDate, 7))}><ChevronRight size={17} /></button>
          <button type="button" onClick={() => void load(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? styles.spin : undefined} /> Refresh</button>
        </div>
      </header>

      <div className={styles.toolbar}>
        <label className={styles.search}>
          <Search size={15} aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Search title, place, organizer" />
        </label>
        <div className={styles.viewToggle} aria-label="Upcoming display">
          <button type="button" data-active={displayMode === "week"} onClick={() => changeDisplayMode("week")}>Week</button>
          <button type="button" data-active={displayMode === "day"} onClick={() => changeDisplayMode("day")}>Day</button>
          <button type="button" data-active={displayMode === "agenda"} onClick={() => changeDisplayMode("agenda")}>Agenda</button>
        </div>
      </div>

      <div className={styles.filterRow}>
        <div className={styles.filterChips} aria-label="Upcoming calendar filters">
          {FILTERS.map((option) => (
            <button key={option.id} type="button" data-active={filter === option.id} onClick={() => setFilter(option.id)}>{option.label}</button>
          ))}
        </div>
        <div className={styles.scopeControls}>
          <button
            type="button"
            data-active={availabilityScope === "free"}
            disabled={weekAvailabilityLoading && !weekAvailabilityResolved}
            onClick={() => setAvailabilityScope((current) => current === "free" ? "all" : "free")}
          >
            <Check size={13} aria-hidden="true" /> {weekAvailabilityLoading && !weekAvailabilityResolved ? "Checking free time" : "Free only"}
          </button>
          <button type="button" data-active={!showAdded} onClick={() => setShowAdded((current) => !current)}>
            Hide added
          </button>
        </div>
      </div>

      {highlights.length > 0 && filter === "all" && !query.trim() && (
        <section className={styles.highlights} aria-label="Best events this week">
          <span className={styles.highlightsLabel}>Best this week</span>
          <div>
            {highlights.map((event) => {
              const status = availabilityText(event, calendarEvents, availabilityById, weekAvailabilityLoading);
              return (
                <button key={`highlight-${event.externalId}`} type="button" data-priority={event.priority} onClick={() => setSelected(event)}>
                  <small>{PRIORITY_LABELS[event.priority ?? "optional"]} · {new Date(event.start).toLocaleDateString(undefined, { weekday: "short" })} · {eventTime(event)}</small>
                  <strong>{event.title}</strong>
                  {status && <span data-state={status.toLowerCase()}>{status}</span>}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {message && <p className={styles.message} role="status">{message}</p>}
      {loading && !response ? <div className={styles.empty}>Loading Upcoming…</div> : displayMode === "week" ? (
        <section className={styles.calendar} aria-label="Upcoming events week calendar">
          <div className={styles.corner}><CalendarDays size={15} /></div>
          {days.map((day, index) => (
            <button
              type="button"
              className={styles.dayHeader}
              key={day.toISOString()}
              data-today={isSameLocalDay(day, new Date())}
              onClick={() => { setSelectedDayIndex(index); changeDisplayMode("day"); }}
              aria-label={`Open ${day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })} day view`}
            >
              <span>{day.toLocaleDateString(undefined, { weekday: "short" })}</span>
              <strong>{day.getDate()}</strong>
              <small>{agendaByDay[index]?.length ?? 0}</small>
            </button>
          ))}

          <div className={styles.allDayLabel}>all-day</div>
          {allDayByDay.map((events, index) => (
            <div className={styles.allDayColumn} key={`all-${days[index].toISOString()}`}>
              {events.slice(0, 3).map((event) => (
                <button key={event.externalId} type="button" data-added={eventIsInCalendar(event, calendarEvents)} data-priority={event.priority} onClick={() => setSelected(event)}>
                  {event.title}
                </button>
              ))}
              {events.length > 3 && <button type="button" className={styles.moreEvents} onClick={() => setOverflowEvents(events.slice(3))}>+{events.length - 3} more</button>}
            </div>
          ))}

          <div className={styles.timeAxis} style={{ height: DAY_HEIGHT }}>
            {hours.map((hour) => <span key={hour} style={{ top: (hour - START_HOUR) * HOUR_HEIGHT }}>{new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: "numeric" }).replace(" ", "")}</span>)}
          </div>
          {weekLayouts.map(({ layouts, overflows }, dayIndex) => (
            <div className={styles.dayColumn} key={`timed-${days[dayIndex].toISOString()}`} style={{ height: DAY_HEIGHT }}>
              {hours.map((hour) => <i key={hour} style={{ top: (hour - START_HOUR) * HOUR_HEIGHT }} />)}
              {layouts.map(({ event, lane, laneCount }) => {
                const position = eventPosition(event);
                const width = 100 / laneCount;
                const status = availabilityText(event, calendarEvents, availabilityById, weekAvailabilityLoading);
                return (
                  <button
                    key={event.externalId}
                    type="button"
                    className={styles.event}
                    data-added={eventIsInCalendar(event, calendarEvents)}
                    data-priority={event.priority}
                    data-availability={status?.toLowerCase()}
                    style={{ top: position.top, height: position.height, left: `calc(${lane * width}% + 3px)`, width: `calc(${width}% - 6px)` }}
                    onClick={() => setSelected(event)}
                  >
                    <strong>{event.title}</strong>
                    <span>{eventTime(event)}</span>
                    {position.height >= 48 && event.location && <small>{event.location}</small>}
                  </button>
                );
              })}
              {overflows.map((overflow) => {
                const position = rangePosition(overflow.start, overflow.end);
                const width = 100 / overflow.laneCount;
                return (
                  <button
                    key={`overflow-${overflow.groupId}`}
                    type="button"
                    className={styles.timedMore}
                    style={{ top: position.top + 2, left: `calc(${overflow.lane * width}% + 3px)`, width: `calc(${width}% - 6px)` }}
                    onClick={() => showOverflow(overflow)}
                  >
                    +{overflow.hiddenEvents.length} more
                  </button>
                );
              })}
            </div>
          ))}
        </section>
      ) : displayMode === "day" ? (
        <section className={styles.dayView} aria-label="Upcoming events day calendar">
          <div className={styles.dayStrip}>
            {days.map((day, index) => (
              <button key={`day-choice-${day.toISOString()}`} type="button" data-active={index === selectedDayIndex} data-today={isSameLocalDay(day, new Date())} onClick={() => setSelectedDayIndex(index)}>
                <span>{day.toLocaleDateString(undefined, { weekday: "short" })}</span>
                <strong>{day.getDate()}</strong>
                <small>{agendaByDay[index]?.length ?? 0}</small>
              </button>
            ))}
          </div>
          <header className={styles.dayViewTitle}>
            <div>
              <span>Selected day</span>
              <h2>{selectedDay.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h2>
            </div>
            <span>{dayEvents.length} {dayEvents.length === 1 ? "event" : "events"}</span>
          </header>
          {dayAllDay.length > 0 && (
            <div className={styles.dayAllDay}>
              <span>all-day</span>
              <div>{dayAllDay.map((event) => <button key={`day-all-${event.externalId}`} type="button" onClick={() => setSelected(event)}>{event.title}</button>)}</div>
            </div>
          )}
          <div className={styles.dayTimeline}>
            <div className={styles.timeAxis} style={{ height: DAY_HEIGHT }}>
              {hours.map((hour) => <span key={`day-hour-${hour}`} style={{ top: (hour - START_HOUR) * HOUR_HEIGHT }}>{new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: "numeric" }).replace(" ", "")}</span>)}
            </div>
            <div className={styles.dayColumn} style={{ height: DAY_HEIGHT }}>
              {hours.map((hour) => <i key={`day-line-${hour}`} style={{ top: (hour - START_HOUR) * HOUR_HEIGHT }} />)}
              {dayLayout.layouts.map(({ event, lane, laneCount }) => {
                const position = eventPosition(event);
                const width = 100 / laneCount;
                const status = availabilityText(event, calendarEvents, availabilityById, weekAvailabilityLoading);
                return (
                  <button
                    key={`day-event-${event.externalId}`}
                    type="button"
                    className={`${styles.event} ${styles.dayEvent}`}
                    data-priority={event.priority}
                    data-availability={status?.toLowerCase()}
                    style={{ top: position.top, height: position.height, left: `calc(${lane * width}% + 4px)`, width: `calc(${width}% - 8px)` }}
                    onClick={() => setSelected(event)}
                  >
                    <strong>{event.title}</strong>
                    <span>{eventTime(event)}{event.location ? ` · ${event.location}` : ""}</span>
                    {status && <small>{status}</small>}
                  </button>
                );
              })}
              {dayLayout.overflows.map((overflow) => {
                const position = rangePosition(overflow.start, overflow.end);
                const width = 100 / overflow.laneCount;
                return (
                  <button
                    key={`day-overflow-${overflow.groupId}`}
                    type="button"
                    className={`${styles.timedMore} ${styles.dayTimedMore}`}
                    style={{ top: position.top + 2, left: `calc(${overflow.lane * width}% + 4px)`, width: `calc(${width}% - 8px)` }}
                    onClick={() => showOverflow(overflow)}
                  >
                    +{overflow.hiddenEvents.length} more
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      ) : (
        <section className={styles.agenda} aria-label="Upcoming events agenda">
          {agendaByDay.map((events, index) => events.length > 0 ? (
            <div className={styles.agendaDay} key={days[index].toISOString()}>
              <header data-today={isSameLocalDay(days[index], new Date())}>
                <strong>{days[index].toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</strong>
                <span>{events.length} {events.length === 1 ? "event" : "events"}</span>
              </header>
              {events.map((event) => {
                const status = availabilityText(event, calendarEvents, availabilityById, weekAvailabilityLoading);
                return (
                  <button key={event.externalId} type="button" className={styles.agendaEvent} data-added={eventIsInCalendar(event, calendarEvents)} data-priority={event.priority} onClick={() => setSelected(event)}>
                    <span className={styles.agendaTime}>{eventTime(event)}</span>
                    <span className={styles.agendaMain}>
                      <strong>{event.title}</strong>
                      <small>{[event.location, sourceLabel(event)].filter(Boolean).join(" · ")}</small>
                    </span>
                    <span className={styles.agendaMeta}>
                      {status && <small data-state={status.toLowerCase()}>{status}</small>}
                      {event.priority && event.priority !== "skip" && <span className={styles.priorityBadge} data-priority={event.priority}>{PRIORITY_LABELS[event.priority]}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null)}
        </section>
      )}

      {!loading && filtered.length === 0 && <div className={styles.empty}>No Upcoming events match these filters this week.</div>}

      {overflowEvents && (
        <ModalSheet label="More events" onClose={() => setOverflowEvents(null)} busy={false} className={styles.overflowSheet}>
          <div className={styles.overflowHeader}>
            <div><span>Crowded time</span><h2>{overflowEvents.length} more events</h2></div>
            <button type="button" aria-label="Close" onClick={() => setOverflowEvents(null)}><X size={18} /></button>
          </div>
          <div className={styles.overflowList}>
            {overflowEvents.map((event) => (
              <button key={`overflow-item-${event.externalId}`} type="button" onClick={() => { setOverflowEvents(null); setSelected(event); }}>
                <span>{eventTime(event)}</span>
                <strong>{event.title}</strong>
                <small>{[event.location, sourceLabel(event)].filter(Boolean).join(" · ")}</small>
              </button>
            ))}
          </div>
        </ModalSheet>
      )}

      {selected && (
        <ModalSheet label={selected.title} onClose={() => setSelected(null)} busy={adding} className={styles.detailSheet}>
          <div className={styles.detailHeader}>
            <div>
              <span>{sourceLabel(selected)}</span>
              <h2>{selected.title}</h2>
              {selected.priority && selected.priority !== "skip" && <div className={styles.detailPriority} data-priority={selected.priority}>{PRIORITY_LABELS[selected.priority]}</div>}
            </div>
            <button type="button" aria-label="Close" onClick={() => setSelected(null)}><X size={18} /></button>
          </div>
          <div className={styles.detailBody}>
            <p><strong>{new Date(selected.start).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</strong> · {eventTime(selected)}</p>
            {selected.location && <p>{selected.location}</p>}
            {!eventIsInCalendar(selected, calendarEvents) && (
              <div className={styles.availability} data-state={availabilityLoading ? "checking" : availability?.free ? "free" : availability ? "busy" : "unknown"}>
                <strong>{availabilityLoading ? "Checking My Calendar…" : availability?.free ? "You’re free" : availability ? "Schedule conflict" : "Availability unavailable"}</strong>
                {availability && !availability.free && (
                  <div>
                    {availability.conflicts.slice(0, 3).map((conflict) => (
                      <span key={`${conflict.kind}-${conflict.id}-${conflict.start}`}>{conflict.title} · {conflictTime(conflict.start, conflict.end)}</span>
                    ))}
                    {availability.conflicts.length > 3 && <span>+{availability.conflicts.length - 3} more conflict{availability.conflicts.length - 3 === 1 ? "" : "s"}</span>}
                  </div>
                )}
              </div>
            )}
            {selected.priorityReason && <p className={styles.why}><strong>Why:</strong> {selected.priorityReason}</p>}
            {selected.description && <p>{selected.description}</p>}
          </div>
          <div className={styles.detailActions}>
            <a href={selected.url} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Official source</a>
            <button
              type="button"
              className={styles.addButton}
              disabled={adding || eventIsInCalendar(selected, calendarEvents)}
              onClick={() => void addSelected()}
            >
              <Plus size={15} />
              {eventIsInCalendar(selected, calendarEvents)
                ? "Already in My Calendar"
                : adding
                  ? "Adding…"
                  : availability && !availability.free
                    ? "Add anyway"
                    : "Add to My Calendar"}
            </button>
          </div>
        </ModalSheet>
      )}
    </div>
  );
}
