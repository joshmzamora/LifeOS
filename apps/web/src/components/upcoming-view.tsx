"use client";

import type { Event as LifeOSEvent } from "@lifeos/core";
import { CalendarPlus, ExternalLink, RefreshCw, Search, Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  fetchClientViewSnapshot,
  readClientViewSnapshot,
  UPCOMING_FULL_CACHE,
  UPCOMING_PREVIEW_CACHE,
} from "@/lib/integrations/utd/client-view-cache";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  UTD_MORE_UPCOMING_SOURCES,
  UTD_PRIMARY_UPCOMING_SOURCES,
} from "@/lib/integrations/utd/upcoming-sources";
import styles from "./upcoming-view.module.css";

interface UpcomingViewProps {
  calendarEvents: LifeOSEvent[];
  onAddEvent(event: UtdEventCandidate): Promise<void>;
}

interface UpcomingResponse {
  events?: UtdEventCandidate[];
  unavailable?: boolean;
  message?: string;
  fetchedAt?: string;
  source?: string;
  sourceUrl?: string;
}

const SOURCE_OPTIONS = [
  { id: "soon", label: "Soon" },
  { id: "all", label: "All" },
  { id: "utd-clubs", label: "UTD Clubs" },
  { id: "academic-calendar", label: "Academic" },
  { id: "career-events", label: "Career" },
  { id: "ecs-events", label: "ECS" },
  { id: "student-organizations", label: "Student life" },
  { id: "athletics-events", label: "Athletics" },
  { id: "urec-events", label: "UREC" },
  { id: "arts-events", label: "Arts" },
  { id: "bass-events", label: "Bass" },
  { id: "health-events", label: "Wellness" },
  { id: "library-events", label: "Library" },
  { id: "research-events", label: "Research" },
  { id: "innovation-events", label: "Innovation" },
  { id: "honors-events", label: "Honors" },
] as const;

const SOURCE_LABELS: Record<string, string> = Object.fromEntries(
  SOURCE_OPTIONS.filter((source) => source.id !== "all" && source.id !== "soon").map((source) => [source.id, source.label]),
);
const UPCOMING_STORAGE_KEY = "lifeos.upcoming.v1";

function readFollowedSources(): string[] {
  try {
    const raw = window.localStorage.getItem(UPCOMING_STORAGE_KEY);
    const ids = raw ? (JSON.parse(raw) as { followedSourceIds?: unknown }).followedSourceIds : [];
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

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

function sourceLabel(event: UtdEventCandidate): string {
  const classified = event.sourceIds.find((source) => source !== "comet-calendar" && SOURCE_LABELS[source]);
  return classified ? SOURCE_LABELS[classified] : "Comet Calendar";
}

function dayKey(event: UtdEventCandidate): string {
  const date = new Date(event.start);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dayHeading(value: string): string {
  const date = new Date(`${value}T12:00:00`);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === tomorrow.toDateString()) return "Tomorrow";
  return date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
}

function eventTime(event: UtdEventCandidate): string {
  if (event.allDay) return "All day";
  const start = new Date(event.start);
  const end = new Date(event.end);
  return `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export function UpcomingView({ calendarEvents, onAddEvent }: UpcomingViewProps) {
  const [initialSnapshot] = useState<UpcomingResponse | null>(() => (
    readClientViewSnapshot<UpcomingResponse>(UPCOMING_FULL_CACHE.key, UPCOMING_FULL_CACHE.maxAgeMs)
      ?? readClientViewSnapshot<UpcomingResponse>(UPCOMING_PREVIEW_CACHE.key, UPCOMING_PREVIEW_CACHE.maxAgeMs)
  ));
  const hasInitialEvents = (initialSnapshot?.events?.length ?? 0) > 0;
  const [events, setEvents] = useState<UtdEventCandidate[]>(initialSnapshot?.events ?? []);
  const [loading, setLoading] = useState(!hasInitialEvents);
  const [expanding, setExpanding] = useState(hasInitialEvents);
  const [soonReference, setSoonReference] = useState(() => Date.now());
  const [refreshVersion, setRefreshVersion] = useState(0);
  const hasVisibleEvents = hasInitialEvents || refreshVersion > 0;
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("soon");
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [followedSources, setFollowedSources] = useState<string[]>(() => typeof window === "undefined" ? [] : readFollowedSources());

  useEffect(() => {
    const refresh = () => setFollowedSources(readFollowedSources());
    window.addEventListener("lifeos:upcoming-updated", refresh);
    return () => window.removeEventListener("lifeos:upcoming-updated", refresh);
  }, []);

  useEffect(() => {
    window.localStorage.setItem(UPCOMING_STORAGE_KEY, JSON.stringify({ followedSourceIds: followedSources }));
  }, [followedSources]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(!hasVisibleEvents);
      setExpanding(hasVisibleEvents);
      setSoonReference(Date.now());
      setError(null);
      let hasPreview = hasVisibleEvents;
      try {
        if (!hasVisibleEvents) {
          const body = await fetchClientViewSnapshot<UpcomingResponse>(
            UPCOMING_PREVIEW_CACHE.key,
            UPCOMING_PREVIEW_CACHE.url,
            UPCOMING_PREVIEW_CACHE,
          );
          if (cancelled) return;
          if (body.unavailable) throw new Error(body.message ?? "UT Dallas events are temporarily unavailable.");
          setEvents(body.events ?? []);
          hasPreview = true;
          setLoading(false);
          setExpanding(true);
        }

        const fullBody = await fetchClientViewSnapshot<UpcomingResponse>(
          UPCOMING_FULL_CACHE.key,
          UPCOMING_FULL_CACHE.url,
          { ...UPCOMING_FULL_CACHE, force: true },
        );
        if (cancelled) return;
        if (!fullBody.unavailable) setEvents(fullBody.events ?? []);
      } catch (loadError) {
        if (cancelled) return;
        if (!hasPreview) setError(loadError instanceof Error ? loadError.message : "UT Dallas events could not be loaded.");
      } finally {
        if (!cancelled) {
          setLoading(false);
          setExpanding(false);
        }
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [hasVisibleEvents, refreshVersion]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const soonCutoff = soonReference + 14 * 24 * 60 * 60 * 1_000;
    return events.filter((event) => {
      if (source === "soon" && Date.parse(event.start) > soonCutoff) return false;
      if (source === "following" && !event.sourceIds.some((id) => followedSources.includes(id))) return false;
      if (source !== "all" && source !== "soon" && source !== "following" && !event.sourceIds.includes(source)) return false;
      if (!needle) return true;
      return `${event.title} ${event.location ?? ""} ${event.description ?? ""}`.toLowerCase().includes(needle);
    });
  }, [events, followedSources, query, soonReference, source]);

  const grouped = useMemo(() => {
    const groups = new Map<string, UtdEventCandidate[]>();
    for (const event of filtered) {
      const key = dayKey(event);
      groups.set(key, [...(groups.get(key) ?? []), event]);
    }
    return [...groups.entries()];
  }, [filtered]);

  const availableSources = useMemo(() => new Set(events.flatMap((event) => event.sourceIds)), [events]);
  async function addEvent(event: UtdEventCandidate) {
    setAdding(event.externalId);
    setError(null);
    try {
      await onAddEvent(event);
      setAdded((current) => new Set(current).add(event.externalId));
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : "That event could not be added.");
    } finally {
      setAdding(null);
    }
  }

  return (
    <div className={`view ${styles.view}`} data-upcoming-view="true">
      <header className={styles.header}>
        <h1>Upcoming</h1>
      </header>

      <div className={styles.tools}>
        <label>
          <Search aria-hidden="true" size={17} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search events, places, or topics" aria-label="Search upcoming events" />
        </label>
        <button type="button" onClick={() => setRefreshVersion((version) => version + 1)} disabled={loading || expanding}>
          <RefreshCw aria-hidden="true" size={15} /> {loading || expanding ? "Checking" : "Refresh"}
        </button>
      </div>

      <nav className={styles.filters} aria-label="Filter upcoming events by source">
        {followedSources.length > 0 && <button type="button" data-active={source === "following"} onClick={() => setSource("following")}><Star size={11} fill="currentColor" /> Following</button>}
        {SOURCE_OPTIONS.filter((option) => option.id === "all" || option.id === "soon" || availableSources.has(option.id)).map((option) => (
          <button type="button" key={option.id} data-active={source === option.id} onClick={() => setSource(option.id)}>
            {option.label}
          </button>
        ))}
        {source !== "all" && source !== "soon" && source !== "following" && <button className={styles.followButton} type="button" data-following={followedSources.includes(source)} onClick={() => setFollowedSources((current) => current.includes(source) ? current.filter((id) => id !== source) : [...current, source])}>
          <Star size={11} fill={followedSources.includes(source) ? "currentColor" : "none"} /> {followedSources.includes(source) ? "Following" : "Follow source"}
        </button>}
      </nav>

      {error && <div className={styles.alert} role="alert"><span>{error}</span><button type="button" onClick={() => setRefreshVersion((version) => version + 1)}>Try again</button></div>}

      {loading ? (
        <div className={styles.loading} aria-label="Loading upcoming events">{[0, 1, 2, 3, 4].map((item) => <span key={item} />)}</div>
      ) : grouped.length === 0 ? (
        <section className={styles.empty}>
          <CalendarPlus aria-hidden="true" size={24} />
          <h2>No matching events</h2>
          <p>Try another source or clear the search.</p>
        </section>
      ) : (
        <div className={styles.days}>
          {grouped.map(([date, items]) => (
            <section className={styles.day} key={date}>
              <header><h2>{dayHeading(date)}</h2><span>{items.length}</span></header>
              <div>
                {items.map((event) => {
                  const inCalendar = added.has(event.externalId) || eventIsInCalendar(event, calendarEvents);
                  return (
                    <article key={event.externalId}>
                      <div className={styles.time}><strong>{eventTime(event)}</strong><span>{sourceLabel(event)}</span></div>
                      <div className={styles.eventCopy}>
                        <h3>{event.title}</h3>
                        <p>{event.location || "UT Dallas"}</p>
                      </div>
                      <div className={styles.actions}>
                        <button type="button" disabled={inCalendar || adding === event.externalId} onClick={() => void addEvent(event)}>
                          <CalendarPlus aria-hidden="true" size={15} />
                          {inCalendar ? "Added" : adding === event.externalId ? "Adding…" : "Add"}
                        </button>
                        <a href={event.url} target="_blank" rel="noreferrer" aria-label={`Open ${event.title} on its official source`}><ExternalLink aria-hidden="true" size={15} /></a>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <footer className={styles.sourceNote}>
        <div className={styles.primarySources} aria-label="Primary UTD event sources">
          {UTD_PRIMARY_UPCOMING_SOURCES.map((item) => (
            <a key={item.id} href={item.officialUrl} target="_blank" rel="noreferrer" title={item.description}>
              {item.label} <ExternalLink aria-hidden="true" size={12} />
            </a>
          ))}
        </div>
        <details className={styles.moreSources}>
          <summary>More UTD sources</summary>
          <div>
            {UTD_MORE_UPCOMING_SOURCES.map((item) => (
              <a key={item.id} href={item.officialUrl} target="_blank" rel="noreferrer" title={item.description}>
                <span>{item.label}</span>
                <ExternalLink aria-hidden="true" size={12} />
              </a>
            ))}
          </div>
        </details>
      </footer>
    </div>
  );
}
