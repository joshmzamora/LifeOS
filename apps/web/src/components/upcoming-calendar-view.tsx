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
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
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

type FilterId = "all" | "top" | "career" | "engineering" | "research" | "innovation" | "honors" | "clubs" | "academic" | "sports" | "arts" | "wellness";
type DisplayMode = "for-you" | "week" | "agenda";

const FILTERS: Array<{ id: FilterId; label: string; sources: string[] }> = [
  { id: "all", label: "Everything", sources: [] },
  { id: "top", label: "Top picks", sources: [] },
  { id: "career", label: "Career", sources: ["career-events"] },
  { id: "engineering", label: "Engineering", sources: ["ecs-events"] },
  { id: "research", label: "Research", sources: ["research-events"] },
  { id: "innovation", label: "Innovation", sources: ["innovation-events"] },
  { id: "honors", label: "Honors", sources: ["honors-events"] },
  { id: "clubs", label: "Clubs", sources: ["utd-clubs", "student-organizations"] },
  { id: "academic", label: "Academic", sources: ["academic-calendar"] },
  { id: "sports", label: "Sports", sources: ["athletics-events", "urec-events"] },
  { id: "arts", label: "Arts", sources: ["arts-events", "bass-events"] },
  { id: "wellness", label: "Wellness", sources: ["health-events"] },
];

const START_HOUR = 7;
const END_HOUR = 23;
const MOBILE_HOUR_HEIGHT = 50;
const DESKTOP_HOUR_HEIGHT = 64;
const DISPLAY_MODE_STORAGE_KEY = "lifeos.upcoming-display.v3";
const DISPLAY_MODE_CHANGE_EVENT = "lifeos:upcoming-display-change";

let displayModeFallback: DisplayMode = "for-you";

const PRIORITY_LABELS: Record<UpcomingEventPriority, string> = {
  must_attend: "Must attend",
  high_value: "High value",
  optional: "Optional",
  skip: "Skip",
};

function restoreDisplayMode(): DisplayMode {
  if (typeof window === "undefined") return "for-you";
  try {
    const saved = window.localStorage.getItem(DISPLAY_MODE_STORAGE_KEY);
    if (saved === "for-you" || saved === "week" || saved === "agenda") {
      displayModeFallback = saved;
      return saved;
    }
  } catch {
    // Preference is optional.
  }
  return displayModeFallback;
}

function saveDisplayMode(mode: DisplayMode): void {
  displayModeFallback = mode;
  try {
    window.localStorage.setItem(DISPLAY_MODE_STORAGE_KEY, mode);
  } catch {
    // Preference is optional.
  }
  window.dispatchEvent(new Event(DISPLAY_MODE_CHANGE_EVENT));
}

function subscribeDisplayMode(onStoreChange: () => void): () => void {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(DISPLAY_MODE_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(DISPLAY_MODE_CHANGE_EVENT, onStoreChange);
  };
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

async function fetchUpcomingEvents(
  force: boolean,
  onPreview: (preview: UpcomingResponse) => void,
): Promise<{ full: UpcomingResponse; aiEvents: UtdEventCandidate[] }> {
  const aiPromise = loadAiEvents().catch(() => []);
  const preview = await fetchClientViewSnapshot<UpcomingResponse>(
    UPCOMING_PREVIEW_CACHE.key,
    UPCOMING_PREVIEW_CACHE.url,
    { ...UPCOMING_PREVIEW_CACHE, force },
  );
  onPreview(preview);
  const full = await fetchClientViewSnapshot<UpcomingResponse>(
    UPCOMING_FULL_CACHE.key,
    UPCOMING_FULL_CACHE.url,
    { ...UPCOMING_FULL_CACHE, force },
  );
  return { full, aiEvents: await aiPromise };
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
  if (filter === "research") return /research|seminar|symposium|lab/i.test(haystack);
  if (filter === "innovation") return /entrepreneur|innovation|startup|founder|pitch|venture/i.test(haystack);
  if (filter === "honors") return /honors|hobson|collegium|national merit/i.test(haystack);
  if (filter === "clubs") return /club|student org|organization/i.test(haystack);
  if (filter === "academic") return /academic|registrar|class|exam|registration/i.test(haystack);
  if (filter === "sports") return /sport|basketball|soccer|volleyball|baseball|fitness|intramural/i.test(haystack);
  if (filter === "arts") return /arts|concert|theatre|theater|gallery|performance/i.test(haystack);
  if (filter === "wellness") return /health|wellness|counseling/i.test(haystack);
  return false;
}

function eventTime(event: UtdEventCandidate): string {
  if (event.allDay) return "All day";
  const start = new Date(event.start);
  const end = new Date(event.end);
  return `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

function eventDay(event: UtdEventCandidate): string {
  return new Date(event.start).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function conflictTime(startValue: string, endValue: string): string {
  const start = new Date(startValue);
  const end = new Date(endValue);
  return `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

function rangePosition(startValue: string, endValue: string, hourHeight: number): { top: number; height: number } {
  const start = new Date(startValue);
  const end = new Date(endValue);
  const startMinutes = start.getHours() * 60 + start.getMinutes();
  const endMinutes = end.getHours() * 60 + end.getMinutes();
  const visibleStart = START_HOUR * 60;
  const visibleEnd = END_HOUR * 60;
  const clippedStart = Math.max(visibleStart, Math.min(visibleEnd, startMinutes));
  const clippedEnd = Math.max(clippedStart + 15, Math.min(visibleEnd, endMinutes));
  return {
    top: ((clippedStart - visibleStart) / 60) * hourHeight,
    height: Math.max(hourHeight >= DESKTOP_HOUR_HEIGHT ? 30 : 25, ((clippedEnd - clippedStart) / 60) * hourHeight),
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
  if (event.ingestionSource === "ai") return "LifeOS discovery";
  if (event.sourceIds.includes("career-events")) return "Career Center";
  if (event.sourceIds.includes("ecs-events")) return "ECS";
  if (event.sourceIds.includes("utd-clubs")) return "UTD Clubs";
  if (event.sourceIds.includes("athletics-events")) return "Athletics";
  if (event.sourceIds.includes("honors-events")) return "Honors";
  if (event.sourceIds.includes("research-events")) return "Research";
  if (event.sourceIds.includes("innovation-events")) return "Innovation";
  return "UT Dallas";
}

function categoryLabel(event: UtdEventCandidate): string {
  const ordered: Array<[string, string]> = [
    ["career-events", "Career"],
    ["ecs-events", "Engineering"],
    ["research-events", "Research"],
    ["innovation-events", "Innovation"],
    ["honors-events", "Honors"],
    ["utd-clubs", "Clubs"],
    ["student-organizations", "Clubs"],
    ["academic-calendar", "Academic"],
    ["athletics-events", "Sports"],
    ["urec-events", "Sports"],
    ["arts-events", "Arts"],
    ["bass-events", "Arts"],
    ["health-events", "Wellness"],
  ];
  return ordered.find(([source]) => event.sourceIds.includes(source))?.[1] ?? "Campus";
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
  if (event.priority === "must_attend") return 5;
  if (event.priority === "high_value") return 4;
  if (event.priority === "optional") return 2;
  if (event.priority === "skip") return 0;
  return 1;
}

function interestWeight(event: UtdEventCandidate): number {
  let score = 0;
  if (event.sourceIds.includes("career-events")) score += 30;
  if (event.sourceIds.includes("ecs-events")) score += 30;
  if (event.sourceIds.includes("research-events")) score += 25;
  if (event.sourceIds.includes("innovation-events")) score += 25;
  if (event.sourceIds.includes("honors-events")) score += 16;
  return score;
}

function recommendationScore(event: UtdEventCandidate, availability?: CalendarAvailability): number {
  const explicit = priorityWeight(event) * 100;
  const fit = availability?.free ? 18 : availability ? -12 : 0;
  const ai = event.ingestionSource === "ai" ? 8 : 0;
  return explicit + interestWeight(event) + fit + ai;
}

function eventStatus(
  event: UtdEventCandidate,
  calendarEvents: LifeOSEvent[],
  availabilityById: Record<string, CalendarAvailability>,
  loading: boolean,
): { label: string; state: "added" | "free" | "conflict" | "checking" } | null {
  if (eventIsInCalendar(event, calendarEvents)) return { label: "Added", state: "added" };
  const availability = availabilityById[event.externalId];
  if (availability?.free) return { label: "Free", state: "free" };
  if (availability && !availability.free) return { label: "Conflict", state: "conflict" };
  return loading ? { label: "Checking", state: "checking" } : null;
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
  const displayMode = useSyncExternalStore(subscribeDisplayMode, restoreDisplayMode, () => "for-you");
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [freeOnly, setFreeOnly] = useState(false);
  const [hideAdded, setHideAdded] = useState(true);
  const [desktopCalendarLayout, setDesktopCalendarLayout] = useState(false);
  const [selected, setSelected] = useState<UtdEventCandidate | null>(null);
  const [overflowEvents, setOverflowEvents] = useState<UtdEventCandidate[] | null>(null);
  const [daySheetIndex, setDaySheetIndex] = useState<number | null>(null);
  const [weekAvailabilityState, setWeekAvailabilityState] = useState<{
    key: string;
    status: "resolved" | "failed";
    values: Record<string, CalendarAvailability>;
  }>({ key: "", status: "failed", values: {} });
  const [selectedAvailabilityState, setSelectedAvailabilityState] = useState<{
    key: string;
    value: CalendarAvailability | null;
  }>({ key: "", value: null });
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const anchorTimestamp = anchorDate.getTime();
  const days = useMemo(() => getWeekDays(new Date(anchorTimestamp), weekStartsOn), [anchorTimestamp, weekStartsOn]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const sync = () => setDesktopCalendarLayout(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  function changeDisplayMode(mode: DisplayMode): void {
    saveDisplayMode(mode);
  }

  async function refreshUpcoming() {
    setRefreshing(true);
    setMessage(null);
    try {
      const { full, aiEvents: nextAiEvents } = await fetchUpcomingEvents(true, setResponse);
      setResponse(full);
      setAiEvents(nextAiEvents);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Upcoming events could not be loaded.");
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    let active = true;
    void fetchUpcomingEvents(false, (preview) => {
      if (active) setResponse(preview);
    })
      .then(({ full, aiEvents: nextAiEvents }) => {
        if (!active) return;
        setResponse(full);
        setAiEvents(nextAiEvents);
      })
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : "Upcoming events could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const weekEvents = useMemo(() => {
    const weekDays = getWeekDays(new Date(anchorTimestamp), weekStartsOn);
    const weekStart = weekDays[0].getTime();
    const weekEnd = addDays(weekDays[6], 1).getTime();
    return mergeDiscoveryEvents(response?.events ?? [], aiEvents)
      .filter((event) => {
        const start = Date.parse(event.start);
        const end = Date.parse(event.end);
        return Number.isFinite(start) && Number.isFinite(end) && end > weekStart && start < weekEnd;
      })
      .sort((left, right) => left.start.localeCompare(right.start));
  }, [aiEvents, anchorTimestamp, response?.events, weekStartsOn]);

  const addedEventIds = useMemo(() => {
    const ids = new Set<string>();
    for (const event of weekEvents) if (eventIsInCalendar(event, calendarEvents)) ids.add(event.externalId);
    return ids;
  }, [calendarEvents, weekEvents]);

  const availabilityCandidates = useMemo(
    () => weekEvents.filter((event) => !addedEventIds.has(event.externalId)),
    [addedEventIds, weekEvents],
  );
  const weekAvailabilityKey = availabilityCandidates
    .map((event) => `${event.externalId}:${event.start}:${event.end}`)
    .join("|");
  const weekAvailabilityIsCurrent = weekAvailabilityState.key === weekAvailabilityKey;
  const availabilityById = useMemo(
    () => (weekAvailabilityIsCurrent ? weekAvailabilityState.values : {}),
    [weekAvailabilityIsCurrent, weekAvailabilityState.values],
  );
  const weekAvailabilityLoading = availabilityCandidates.length > 0 && !weekAvailabilityIsCurrent;
  const weekAvailabilityResolved = availabilityCandidates.length === 0
    || (weekAvailabilityIsCurrent && weekAvailabilityState.status === "resolved");

  useEffect(() => {
    if (availabilityCandidates.length === 0) return;

    let active = true;
    const chunks: UtdEventCandidate[][] = [];
    for (let index = 0; index < availabilityCandidates.length; index += 100) {
      chunks.push(availabilityCandidates.slice(index, index + 100));
    }

    void Promise.all(chunks.map(async (chunk) => {
      const result = await fetch("/api/calendar/availability", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [WORKSPACE_HEADER]: getWorkspaceId(),
        },
        body: JSON.stringify({ ranges: chunk.map((event) => ({ id: event.externalId, start: event.start, end: event.end })) }),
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
        setWeekAvailabilityState({ key: weekAvailabilityKey, status: "resolved", values: next });
      })
      .catch(() => {
        if (!active) return;
        setWeekAvailabilityState({ key: weekAvailabilityKey, status: "failed", values: {} });
      });

    return () => { active = false; };
  }, [availabilityCandidates, weekAvailabilityKey]);

  const selectedIsAdded = selected ? addedEventIds.has(selected.externalId) : false;
  const knownSelectedAvailability = selected ? availabilityById[selected.externalId] : undefined;
  const selectedAvailabilityKey = selected && !selectedIsAdded && !knownSelectedAvailability
    ? `${selected.externalId}:${selected.start}:${selected.end}`
    : "";
  const selectedAvailabilityIsCurrent = selectedAvailabilityState.key === selectedAvailabilityKey;
  const availability = knownSelectedAvailability
    ?? (selectedAvailabilityIsCurrent ? selectedAvailabilityState.value : null);
  const availabilityLoading = selectedAvailabilityKey.length > 0 && !selectedAvailabilityIsCurrent;

  useEffect(() => {
    if (!selected || !selectedAvailabilityKey) return;

    let active = true;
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
      .then((next) => {
        if (active) setSelectedAvailabilityState({ key: selectedAvailabilityKey, value: next });
      })
      .catch(() => {
        if (active) setSelectedAvailabilityState({ key: selectedAvailabilityKey, value: null });
      });
    return () => { active = false; };
  }, [selected, selectedAvailabilityKey]);

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return weekEvents
      .filter((event) => filterMatches(event, filter))
      .filter((event) => !hideAdded || !addedEventIds.has(event.externalId))
      .filter((event) => !freeOnly || !weekAvailabilityResolved || availabilityById[event.externalId]?.free === true)
      .filter((event) => !normalizedQuery || `${event.title} ${event.location ?? ""} ${event.organizer ?? ""} ${event.priorityReason ?? ""}`.toLowerCase().includes(normalizedQuery));
  }, [addedEventIds, availabilityById, filter, freeOnly, hideAdded, query, weekAvailabilityResolved, weekEvents]);

  const allDayByDay = days.map((day) => filtered.filter((event) => event.allDay && isSameLocalDay(new Date(event.start), day)));
  const timedByDay = days.map((day) => filtered.filter((event) => !event.allDay && isSameLocalDay(new Date(event.start), day)));
  const agendaByDay = days.map((day) => filtered.filter((event) => isSameLocalDay(new Date(event.start), day)));
  const hours = Array.from({ length: END_HOUR - START_HOUR }, (_, index) => START_HOUR + index);
  const hourHeight = desktopCalendarLayout ? DESKTOP_HOUR_HEIGHT : MOBILE_HOUR_HEIGHT;
  const dayHeight = (END_HOUR - START_HOUR) * hourHeight;
  const weekLayouts = timedByDay.map((events) => layoutUpcomingTimedEvents(events, desktopCalendarLayout ? 2 : 3));

  const recommendations = useMemo(() => filtered
    .filter((event) => event.priority !== "skip" && (priorityWeight(event) >= 4 || interestWeight(event) > 0))
    .sort((left, right) => (
      recommendationScore(right, availabilityById[right.externalId]) - recommendationScore(left, availabilityById[left.externalId])
      || left.start.localeCompare(right.start)
    ))
    .slice(0, 5), [availabilityById, filtered]);

  const recommendationIds = useMemo(() => new Set(recommendations.map((event) => event.externalId)), [recommendations]);
  const nextEvents = filtered.filter((event) => !recommendationIds.has(event.externalId)).slice(0, 10);
  const freeCount = filtered.filter((event) => availabilityById[event.externalId]?.free).length;
  const conflictCount = filtered.filter((event) => availabilityById[event.externalId] && !availabilityById[event.externalId]?.free).length;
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
          <button type="button" className={styles.refreshButton} onClick={() => void refreshUpcoming()} disabled={refreshing}>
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
        <main className={styles.forYou}>
          <section className={styles.summaryStrip} aria-label="Upcoming summary">
            <div><strong>{filtered.length}</strong><span>this week</span></div>
            <div><strong>{recommendations.length}</strong><span>recommended</span></div>
            <div><strong>{weekAvailabilityResolved ? freeCount : "…"}</strong><span>fit your schedule</span></div>
            <div><strong>{weekAvailabilityResolved ? conflictCount : "…"}</strong><span>conflicts</span></div>
          </section>

          <section className={styles.recommendationSection}>
            <div className={styles.sectionHeading}>
              <div><span>Decision first</span><h2>Worth your attention</h2></div>
              <small>AI priority + engineering, career, research, honors and innovation signals</small>
            </div>
            {recommendations.length === 0 ? (
              <div className={styles.sectionEmpty}>No strongly matched events are showing under these filters.</div>
            ) : (
              <div className={styles.recommendationGrid}>
                {recommendations.map((event, index) => {
                  const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
                  return (
                    <button key={event.externalId} type="button" className={styles.recommendationCard} data-priority={event.priority} onClick={() => setSelected(event)}>
                      <div className={styles.cardTopline}>
                        <span>{event.priority && event.priority !== "optional" ? PRIORITY_LABELS[event.priority] : categoryLabel(event)}</span>
                        {status && <small data-state={status.state}>{status.label}</small>}
                      </div>
                      <strong>{event.title}</strong>
                      <p>{event.priorityReason || `${categoryLabel(event)} event from ${sourceLabel(event)}. LifeOS ranked it above general campus events for this week.`}</p>
                      <div className={styles.cardMeta}>
                        <span>{eventDay(event)}</span>
                        <span>{eventTime(event)}</span>
                        {event.location && <span>{event.location}</span>}
                      </div>
                      {index === 0 && <i>Best match</i>}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className={styles.nextSection}>
            <div className={styles.sectionHeading}>
              <div><span>Chronological</span><h2>More this week</h2></div>
              <button type="button" onClick={() => changeDisplayMode("agenda")}>Open full agenda</button>
            </div>
            {nextEvents.length === 0 ? (
              <div className={styles.sectionEmpty}>Nothing else matches these filters.</div>
            ) : (
              <div className={styles.compactList}>
                {nextEvents.map((event) => {
                  const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
                  return (
                    <button key={`next-${event.externalId}`} type="button" onClick={() => setSelected(event)}>
                      <span className={styles.compactDate}>{eventDay(event)}<small>{eventTime(event)}</small></span>
                      <span className={styles.compactMain}><strong>{event.title}</strong><small>{[categoryLabel(event), event.location, sourceLabel(event)].filter(Boolean).join(" · ")}</small></span>
                      {status && <span className={styles.statusPill} data-state={status.state}>{status.label}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      ) : displayMode === "week" ? (
        <section className={styles.weekFrame} aria-label="Upcoming week calendar">
          <div className={styles.weekCorner} />
          {days.map((day, index) => (
            <button key={day.toISOString()} type="button" className={styles.weekDayHeader} data-today={isSameLocalDay(day, new Date())} onClick={() => setDaySheetIndex(index)}>
              <span>{day.toLocaleDateString(undefined, { weekday: "short" })}</span>
              <strong>{day.getDate()}</strong>
              <small>{agendaByDay[index]?.length ?? 0}</small>
            </button>
          ))}

          <div className={styles.allDayLabel}>all-day</div>
          {allDayByDay.map((events, index) => (
            <div className={styles.allDayCell} key={`all-day-${days[index].toISOString()}`}>
              {events.slice(0, 2).map((event) => (
                <button key={event.externalId} type="button" data-priority={event.priority} onClick={() => setSelected(event)}>{event.title}</button>
              ))}
              {events.length > 2 && <button type="button" className={styles.moreButton} onClick={() => setOverflowEvents(events.slice(2))}>+{events.length - 2} more</button>}
            </div>
          ))}

          <div className={styles.timeRail} style={{ height: dayHeight }}>
            {hours.map((hour) => <span key={hour} style={{ top: (hour - START_HOUR) * hourHeight }}>{new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: "numeric" }).replace(" ", "")}</span>)}
          </div>
          {weekLayouts.map(({ layouts, overflows }, dayIndex) => (
            <div className={styles.dayColumn} key={`column-${days[dayIndex].toISOString()}`} style={{ height: dayHeight }}>
              {hours.map((hour) => <i key={hour} style={{ top: (hour - START_HOUR) * hourHeight }} />)}
              {layouts.map(({ event, lane, laneCount }) => {
                const position = rangePosition(event.start, event.end, hourHeight);
                const width = 100 / laneCount;
                const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
                const timeThreshold = desktopCalendarLayout ? 32 : 38;
                const locationThreshold = desktopCalendarLayout ? 52 : 58;
                return (
                  <button
                    key={event.externalId}
                    type="button"
                    className={styles.weekEvent}
                    data-priority={event.priority}
                    data-status={status?.state}
                    title={`${event.title} · ${eventTime(event)}${event.location ? ` · ${event.location}` : ""}`}
                    style={{ top: position.top, height: position.height, left: `calc(${lane * width}% + 3px)`, width: `calc(${width}% - 6px)` }}
                    onClick={() => setSelected(event)}
                  >
                    <strong>{event.title}</strong>
                    {position.height >= timeThreshold && <span>{eventTime(event)}</span>}
                    {position.height >= locationThreshold && event.location && <small>{event.location}</small>}
                  </button>
                );
              })}
              {overflows.map((overflow) => {
                const position = rangePosition(overflow.start, overflow.end, hourHeight);
                const width = 100 / overflow.laneCount;
                return (
                  <button
                    key={`overflow-${overflow.groupId}`}
                    type="button"
                    className={styles.stackOverflow}
                    title={`${overflow.hiddenEvents.length} more events`}
                    style={{ top: position.top + 2, left: `calc(${overflow.lane * width}% + 3px)`, width: `calc(${width}% - 6px)` }}
                    onClick={() => showOverflow(overflow)}
                  >+{overflow.hiddenEvents.length}</button>
                );
              })}
            </div>
          ))}
        </section>
      ) : (
        <section className={styles.agenda} aria-label="Upcoming agenda">
          {agendaByDay.map((events, index) => events.length > 0 ? (
            <section className={styles.agendaDay} key={days[index].toISOString()}>
              <header data-today={isSameLocalDay(days[index], new Date())}>
                <div><strong>{days[index].toLocaleDateString(undefined, { weekday: "long" })}</strong><span>{days[index].toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span></div>
                <small>{events.length} {events.length === 1 ? "event" : "events"}</small>
              </header>
              <div>
                {events.map((event) => {
                  const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
                  return (
                    <button key={event.externalId} type="button" className={styles.agendaRow} data-priority={event.priority} onClick={() => setSelected(event)}>
                      <span className={styles.agendaTime}>{eventTime(event)}</span>
                      <span className={styles.agendaMain}><strong>{event.title}</strong><small>{[categoryLabel(event), event.location, sourceLabel(event)].filter(Boolean).join(" · ")}</small></span>
                      <span className={styles.agendaAside}>
                        {event.priority && (event.priority === "must_attend" || event.priority === "high_value") && <span className={styles.priorityPill} data-priority={event.priority}>{PRIORITY_LABELS[event.priority]}</span>}
                        {status && <span className={styles.statusPill} data-state={status.state}>{status.label}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null)}
        </section>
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
