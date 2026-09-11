"use client";

import type { Event as LifeOSEvent } from "@lifeos/core";
import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink, Plus, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { addDays, getWeekDays, isSameLocalDay } from "@/lib/dates/calendar";
import {
  fetchClientViewSnapshot,
  readClientViewSnapshot,
  UPCOMING_FULL_CACHE,
  UPCOMING_PREVIEW_CACHE,
} from "@/lib/integrations/utd/client-view-cache";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { dedupeUpcomingEvents } from "@/lib/integrations/utd/upcoming-radar";
import { ModalSheet } from "./modal-sheet";
import styles from "./upcoming-calendar-view.module.css";

interface UpcomingResponse {
  events?: UtdEventCandidate[];
  unavailable?: boolean;
  message?: string;
}

interface UpcomingCalendarViewProps {
  anchorDate: Date;
  weekStartsOn: 0 | 1;
  calendarEvents: LifeOSEvent[];
  onChangeAnchor(date: Date): void;
  onShowMyCalendar(): void;
  onAddEvent(event: UtdEventCandidate): Promise<void>;
}

type FilterId = "all" | "career" | "engineering" | "clubs" | "academic" | "research" | "sports" | "arts" | "wellness" | "honors";

const FILTERS: Array<{ id: FilterId; label: string; sources: string[] }> = [
  { id: "all", label: "All", sources: [] },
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
const HOUR_HEIGHT = 58;
const DAY_HEIGHT = (END_HOUR - START_HOUR) * HOUR_HEIGHT;

function comparableTitle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function eventIsInCalendar(candidate: UtdEventCandidate, calendarEvents: LifeOSEvent[]): boolean {
  const marker = `UTD event ID: ${candidate.externalId}`;
  const title = comparableTitle(candidate.title);
  const start = Date.parse(candidate.start);
  return calendarEvents.some((event) => (
    event.notes?.includes(marker) ||
    (comparableTitle(event.title) === title && Math.abs(Date.parse(event.start) - start) < 60_000)
  ));
}

function filterMatches(event: UtdEventCandidate, filter: FilterId): boolean {
  if (filter === "all") return true;
  const sources = FILTERS.find((item) => item.id === filter)?.sources ?? [];
  if (event.sourceIds.some((source) => sources.includes(source))) return true;
  const haystack = `${event.title} ${event.description ?? ""} ${event.organizer ?? ""}`;
  if (filter === "career") return /career|internship|recruit|employer|network/i.test(haystack);
  if (filter === "engineering") return /engineering|robot|mechanical|electrical|computer science|\becs\b/i.test(haystack);
  if (filter === "clubs") return /club|student org|organization/i.test(haystack);
  if (filter === "academic") return /academic|registrar|class|exam|registration/i.test(haystack);
  if (filter === "research") return /research|seminar|symposium/i.test(haystack);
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

function eventPosition(event: UtdEventCandidate): { top: number; height: number } {
  const start = new Date(event.start);
  const end = new Date(event.end);
  const startMinutes = start.getHours() * 60 + start.getMinutes();
  const endMinutes = end.getHours() * 60 + end.getMinutes();
  const visibleStart = START_HOUR * 60;
  const visibleEnd = END_HOUR * 60;
  const clippedStart = Math.max(visibleStart, Math.min(visibleEnd, startMinutes));
  const clippedEnd = Math.max(clippedStart + 15, Math.min(visibleEnd, endMinutes));
  return {
    top: ((clippedStart - visibleStart) / 60) * HOUR_HEIGHT,
    height: Math.max(28, ((clippedEnd - clippedStart) / 60) * HOUR_HEIGHT),
  };
}

function weekTitle(days: Date[]): string {
  const first = days[0];
  const last = days[6];
  if (first.getMonth() === last.getMonth()) return first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  return `${first.toLocaleDateString(undefined, { month: "short" })} – ${last.toLocaleDateString(undefined, { month: "short", year: "numeric" })}`;
}

function sourceLabel(event: UtdEventCandidate): string {
  if (event.organizer) return event.organizer;
  if (event.sourceIds.includes("career-events")) return "Career Center";
  if (event.sourceIds.includes("ecs-events")) return "ECS";
  if (event.sourceIds.includes("utd-clubs")) return "UTD Clubs";
  if (event.sourceIds.includes("athletics-events")) return "Athletics";
  if (event.sourceIds.includes("honors-events")) return "Honors";
  return "UT Dallas";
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
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<UtdEventCandidate | null>(null);
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const days = getWeekDays(anchorDate, weekStartsOn);
  const weekStart = days[0].getTime();
  const weekEnd = addDays(days[6], 1).getTime();

  async function load(force = false) {
    if (force) setRefreshing(true);
    else setLoading(true);
    setMessage(null);
    try {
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
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Upcoming events could not be loaded.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (cached) {
      void load(false);
      return;
    }
    void load(false);
    // Load once when this calendar is mounted; cache handles repeat visits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return dedupeUpcomingEvents(response?.events ?? [])
      .filter((event) => {
        const start = Date.parse(event.start);
        const end = Date.parse(event.end);
        return Number.isFinite(start) && Number.isFinite(end) && end > weekStart && start < weekEnd;
      })
      .filter((event) => filterMatches(event, filter))
      .filter((event) => !normalizedQuery || `${event.title} ${event.location ?? ""} ${event.organizer ?? ""}`.toLowerCase().includes(normalizedQuery))
      .sort((left, right) => left.start.localeCompare(right.start));
  }, [filter, query, response?.events, weekEnd, weekStart]);

  const allDayByDay = days.map((day) => filtered.filter((event) => event.allDay && isSameLocalDay(new Date(event.start), day)));
  const timedByDay = days.map((day) => filtered.filter((event) => !event.allDay && isSameLocalDay(new Date(event.start), day)));
  const hours = Array.from({ length: END_HOUR - START_HOUR }, (_, index) => START_HOUR + index);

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
            <button type="button" role="tab" aria-selected="true">Upcoming Calendar</button>
          </div>
          <h1>{weekTitle(days)}</h1>
          <p>Campus events shown directly from Upcoming. Nothing here is added to your real calendar unless you choose it.</p>
        </div>
        <div className={styles.headerActions}>
          <button type="button" onClick={() => onChangeAnchor(new Date())}>Today</button>
          <button type="button" aria-label="Previous week" onClick={() => onChangeAnchor(addDays(anchorDate, -7))}><ChevronLeft size={17} /></button>
          <button type="button" aria-label="Next week" onClick={() => onChangeAnchor(addDays(anchorDate, 7))}><ChevronRight size={17} /></button>
          <button type="button" onClick={() => void load(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? styles.spin : undefined} /> Refresh</button>
        </div>
      </header>

      <div className={styles.filters}>
        <label className={styles.search}>
          <Search size={15} aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Search Upcoming" />
        </label>
        <div className={styles.filterChips} aria-label="Upcoming calendar filters">
          {FILTERS.map((option) => (
            <button key={option.id} type="button" data-active={filter === option.id} onClick={() => setFilter(option.id)}>{option.label}</button>
          ))}
        </div>
      </div>

      {message && <p className={styles.message} role="status">{message}</p>}
      {loading && !response ? <div className={styles.empty}>Loading Upcoming calendar…</div> : (
        <section className={styles.calendar} aria-label="Upcoming events calendar">
          <div className={styles.corner}><CalendarDays size={15} /></div>
          {days.map((day) => (
            <div className={styles.dayHeader} key={day.toISOString()} data-today={isSameLocalDay(day, new Date())}>
              <span>{day.toLocaleDateString(undefined, { weekday: "short" })}</span>
              <strong>{day.getDate()}</strong>
            </div>
          ))}

          <div className={styles.allDayLabel}>all-day</div>
          {allDayByDay.map((events, index) => (
            <div className={styles.allDayColumn} key={`all-${days[index].toISOString()}`}>
              {events.map((event) => (
                <button key={event.externalId} type="button" data-added={eventIsInCalendar(event, calendarEvents)} onClick={() => setSelected(event)}>
                  {event.title}
                </button>
              ))}
            </div>
          ))}

          <div className={styles.timeAxis} style={{ height: DAY_HEIGHT }}>
            {hours.map((hour) => <span key={hour} style={{ top: (hour - START_HOUR) * HOUR_HEIGHT }}>{new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: "numeric" }).replace(" ", "")}</span>)}
          </div>
          {timedByDay.map((events, dayIndex) => (
            <div className={styles.dayColumn} key={`timed-${days[dayIndex].toISOString()}`} style={{ height: DAY_HEIGHT }}>
              {hours.map((hour) => <i key={hour} style={{ top: (hour - START_HOUR) * HOUR_HEIGHT }} />)}
              {events.map((event, eventIndex) => {
                const position = eventPosition(event);
                return (
                  <button
                    key={event.externalId}
                    type="button"
                    className={styles.event}
                    data-added={eventIsInCalendar(event, calendarEvents)}
                    style={{ top: position.top, height: position.height, left: `${4 + (eventIndex % 3) * 3}%`, right: "4%" }}
                    onClick={() => setSelected(event)}
                  >
                    <strong>{event.title}</strong>
                    <span>{eventTime(event)}</span>
                    {event.location && <small>{event.location}</small>}
                  </button>
                );
              })}
            </div>
          ))}
        </section>
      )}

      {!loading && filtered.length === 0 && <div className={styles.empty}>No Upcoming events match this week and filter.</div>}

      {selected && (
        <ModalSheet label={selected.title} onClose={() => setSelected(null)} busy={adding} className={styles.detailSheet}>
          <div className={styles.detailHeader}>
            <div>
              <span>{sourceLabel(selected)}</span>
              <h2>{selected.title}</h2>
            </div>
            <button type="button" aria-label="Close" onClick={() => setSelected(null)}><X size={18} /></button>
          </div>
          <div className={styles.detailBody}>
            <p><strong>{new Date(selected.start).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</strong> · {eventTime(selected)}</p>
            {selected.location && <p>{selected.location}</p>}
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
              {eventIsInCalendar(selected, calendarEvents) ? "Already in My Calendar" : adding ? "Adding…" : "Add to My Calendar"}
            </button>
          </div>
        </ModalSheet>
      )}
    </div>
  );
}
