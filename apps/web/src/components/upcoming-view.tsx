"use client";

import type { Event as LifeOSEvent } from "@lifeos/core";
import { CalendarPlus, ChevronDown, ExternalLink, RefreshCw, Search, SlidersHorizontal, Star, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  fetchClientViewSnapshot,
  readClientViewSnapshot,
  UPCOMING_FULL_CACHE,
  UPCOMING_PREVIEW_CACHE,
} from "@/lib/integrations/utd/client-view-cache";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  scoreUpcomingEvent,
  upcomingCalendarFit,
  upcomingEventBadges,
} from "@/lib/integrations/utd/upcoming-radar";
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

type RangeId = "for-you" | "today" | "week" | "weekend" | "all" | "following";
type TopicId = "all" | "career" | "engineering" | "clubs" | "free-food" | "sports" | "arts" | "academic" | "research" | "innovation" | "honors";

const RANGE_OPTIONS: Array<{ id: Exclude<RangeId, "following">; label: string }> = [
  { id: "for-you", label: "For You" },
  { id: "today", label: "Today" },
  { id: "week", label: "Week" },
  { id: "weekend", label: "Weekend" },
  { id: "all", label: "All" },
];

const TOPIC_OPTIONS: Array<{ id: TopicId; label: string }> = [
  { id: "all", label: "All topics" },
  { id: "career", label: "Career" },
  { id: "engineering", label: "Engineering" },
  { id: "clubs", label: "Clubs" },
  { id: "free-food", label: "Free food" },
  { id: "sports", label: "Sports" },
  { id: "arts", label: "Arts" },
  { id: "academic", label: "Academic" },
  { id: "research", label: "Research" },
  { id: "innovation", label: "Innovation" },
  { id: "honors", label: "Honors" },
];

const SOURCE_LABELS: Record<string, string> = {
  "comet-calendar": "Comet Calendar",
  "utd-clubs": "UTD Clubs",
  "academic-calendar": "Academic",
  "career-events": "Career",
  "ecs-events": "ECS",
  "student-organizations": "Student life",
  "athletics-events": "Athletics",
  "urec-events": "UREC",
  "arts-events": "Arts",
  "bass-events": "Bass",
  "health-events": "Wellness",
  "library-events": "Library",
  "research-events": "Research",
  "innovation-events": "Innovation",
  "honors-events": "Honors",
};

const UPCOMING_STORAGE_KEY = "lifeos.upcoming.v1";
const DAY_MS = 24 * 60 * 60 * 1_000;

interface UpcomingPreferences {
  followedSourceIds: string[];
  followedOrganizers: string[];
}

function readUpcomingPreferences(): UpcomingPreferences {
  try {
    const raw = window.localStorage.getItem(UPCOMING_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as { followedSourceIds?: unknown; followedOrganizers?: unknown } : {};
    return {
      followedSourceIds: Array.isArray(parsed.followedSourceIds)
        ? parsed.followedSourceIds.filter((id): id is string => typeof id === "string")
        : [],
      followedOrganizers: Array.isArray(parsed.followedOrganizers)
        ? parsed.followedOrganizers.filter((name): name is string => typeof name === "string")
        : [],
    };
  } catch {
    return { followedSourceIds: [], followedOrganizers: [] };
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
  if (event.organizer && event.sourceIds.includes("utd-clubs")) return event.organizer;
  const classified = event.sourceIds.find((source) => source !== "comet-calendar" && SOURCE_LABELS[source]);
  return classified ? SOURCE_LABELS[classified] : "Comet Calendar";
}

function followableSource(event: UtdEventCandidate): string {
  return event.sourceIds.find((source) => source !== "comet-calendar" && SOURCE_LABELS[source]) ?? "comet-calendar";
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

function startOfLocalDay(value: number): number {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function weekendWindow(now: number): [number, number] {
  const date = new Date(startOfLocalDay(now));
  const day = date.getDay();
  if (day === 0) date.setDate(date.getDate() - 1);
  else if (day !== 6) date.setDate(date.getDate() + (6 - day));
  const start = date.getTime();
  return [start, start + 2 * DAY_MS];
}

function eventMatchesRange(event: UtdEventCandidate, range: RangeId, now: number, preferences: UpcomingPreferences, calendarEvents: LifeOSEvent[], searching: boolean): boolean {
  const start = Date.parse(event.start);
  if (!Number.isFinite(start)) return false;
  if (range === "all") return true;
  if (range === "today") return start >= startOfLocalDay(now) && start < startOfLocalDay(now) + DAY_MS;
  if (range === "week") return start >= now && start <= now + 7 * DAY_MS;
  if (range === "weekend") {
    const [weekendStart, weekendEnd] = weekendWindow(now);
    return start >= weekendStart && start < weekendEnd;
  }
  if (range === "following") {
    const followsSource = event.sourceIds.some((id) => preferences.followedSourceIds.includes(id));
    const followsOrganizer = Boolean(event.organizer && preferences.followedOrganizers.some((name) => name.toLowerCase() === event.organizer?.toLowerCase()));
    return followsSource || followsOrganizer;
  }
  if (start < now || start > now + 21 * DAY_MS) return false;
  return searching || scoreUpcomingEvent(event, {
    now,
    calendarEvents,
    followedSourceIds: preferences.followedSourceIds,
    followedOrganizers: preferences.followedOrganizers,
  }) >= 8;
}

function eventMatchesTopic(event: UtdEventCandidate, topic: TopicId): boolean {
  if (topic === "all") return true;
  if (topic === "career") return event.sourceIds.includes("career-events") || upcomingEventBadges(event).some((badge) => badge.id === "career");
  if (topic === "engineering") return event.sourceIds.includes("ecs-events") || /engineering|robotics?|embedded|hardware|controls?|automation/i.test(`${event.title} ${event.description ?? ""}`);
  if (topic === "clubs") return event.sourceIds.includes("utd-clubs") || event.sourceIds.includes("student-organizations");
  if (topic === "free-food") return upcomingEventBadges(event).some((badge) => badge.id === "free-food");
  if (topic === "sports") return event.sourceIds.includes("athletics-events") || event.sourceIds.includes("urec-events");
  if (topic === "arts") return event.sourceIds.includes("arts-events") || event.sourceIds.includes("bass-events");
  if (topic === "academic") return event.sourceIds.includes("academic-calendar");
  if (topic === "research") return event.sourceIds.includes("research-events");
  if (topic === "innovation") return event.sourceIds.includes("innovation-events");
  return event.sourceIds.includes("honors-events");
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
  const [nowReference, setNowReference] = useState(() => Date.now());
  const [refreshVersion, setRefreshVersion] = useState(0);
  const hasVisibleEvents = hasInitialEvents || refreshVersion > 0;
  const [query, setQuery] = useState("");
  const [range, setRange] = useState<RangeId>("for-you");
  const [topic, setTopic] = useState<TopicId>("all");
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [mobileTapTargetEnabled, setMobileTapTargetEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<UpcomingPreferences>(() => typeof window === "undefined"
    ? { followedSourceIds: [], followedOrganizers: [] }
    : readUpcomingPreferences());

  useEffect(() => {
    const refresh = () => setPreferences(readUpcomingPreferences());
    window.addEventListener("lifeos:upcoming-updated", refresh);
    return () => window.removeEventListener("lifeos:upcoming-updated", refresh);
  }, []);

  useEffect(() => {
    window.localStorage.setItem(UPCOMING_STORAGE_KEY, JSON.stringify(preferences));
  }, [preferences]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 720px)");
    const sync = () => setMobileTapTargetEnabled(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(!hasVisibleEvents);
      setExpanding(hasVisibleEvents);
      setNowReference(Date.now());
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

  const availableTopics = useMemo(() => new Set<TopicId>([
    "all",
    ...TOPIC_OPTIONS.filter((option) => option.id !== "all" && events.some((event) => eventMatchesTopic(event, option.id))).map((option) => option.id),
  ]), [events]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return events
      .filter((event) => eventMatchesRange(event, range, nowReference, preferences, calendarEvents, Boolean(needle)))
      .filter((event) => eventMatchesTopic(event, topic))
      .filter((event) => !needle || `${event.title} ${event.location ?? ""} ${event.description ?? ""} ${event.organizer ?? ""}`.toLowerCase().includes(needle))
      .sort((left, right) => left.start.localeCompare(right.start));
  }, [calendarEvents, events, nowReference, preferences, query, range, topic]);

  const grouped = useMemo(() => {
    const groups = new Map<string, UtdEventCandidate[]>();
    for (const event of filtered) {
      const key = dayKey(event);
      groups.set(key, [...(groups.get(key) ?? []), event]);
    }
    return [...groups.entries()];
  }, [filtered]);

  const hasFollowing = preferences.followedSourceIds.length > 0 || preferences.followedOrganizers.length > 0;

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

  function toggleOrganizerFollow(organizer: string) {
    setPreferences((current) => {
      const alreadyFollowing = current.followedOrganizers.some((name) => name.toLowerCase() === organizer.toLowerCase());
      return {
        ...current,
        followedOrganizers: alreadyFollowing
          ? current.followedOrganizers.filter((name) => name.toLowerCase() !== organizer.toLowerCase())
          : [...current.followedOrganizers, organizer],
      };
    });
  }

  function toggleSourceFollow(sourceId: string) {
    setPreferences((current) => ({
      ...current,
      followedSourceIds: current.followedSourceIds.includes(sourceId)
        ? current.followedSourceIds.filter((id) => id !== sourceId)
        : [...current.followedSourceIds, sourceId],
    }));
  }

  function chooseMobileRange(nextRange: RangeId) {
    setRange(nextRange);
    setShowMobileFilters(false);
  }

  function chooseMobileTopic(nextTopic: TopicId) {
    setTopic(nextTopic);
    setShowMobileFilters(false);
  }

  return (
    <div className={`view ${styles.view}`} data-upcoming-view="true">
      <header className={styles.header}>
        <h1>Upcoming</h1>
      </header>

      <div className={styles.tools}>
        <label>
          <Search aria-hidden="true" size={17} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search events, places, clubs, or topics" aria-label="Search upcoming events" />
        </label>
        <button type="button" onClick={() => setRefreshVersion((version) => version + 1)} disabled={loading || expanding}>
          <RefreshCw aria-hidden="true" size={15} /> {loading || expanding ? "Checking" : "Refresh"}
        </button>
      </div>

      <nav className={styles.rangeFilters} aria-label="Choose upcoming time range">
        {RANGE_OPTIONS.map((option) => (
          <button
            type="button"
            key={option.id}
            data-active={range === option.id}
            data-mobile-primary={option.id === "for-you" || option.id === "today" || option.id === "week"}
            onClick={() => setRange(option.id)}
          >
            {option.label}
          </button>
        ))}
        {hasFollowing && <button type="button" data-active={range === "following"} data-mobile-primary="false" onClick={() => setRange("following")}><Star size={11} fill="currentColor" /> Following</button>}
        <button className={styles.mobileFilterButton} type="button" onClick={() => setShowMobileFilters(true)} aria-haspopup="dialog" aria-expanded={showMobileFilters}>
          <SlidersHorizontal aria-hidden="true" size={15} /> Filters
        </button>
      </nav>

      <nav className={styles.topicFilters} aria-label="Filter upcoming events by topic">
        {TOPIC_OPTIONS.filter((option) => availableTopics.has(option.id)).map((option) => (
          <button type="button" key={option.id} data-active={topic === option.id} onClick={() => setTopic(option.id)}>{option.label}</button>
        ))}
      </nav>

      {showMobileFilters && (
        <div className={styles.mobileFilterBackdrop} role="presentation" onClick={() => setShowMobileFilters(false)}>
          <section className={styles.mobileFilterSheet} role="dialog" aria-modal="true" aria-label="Upcoming filters" onClick={(event) => event.stopPropagation()}>
            <header>
              <div><span>UPCOMING</span><h2>Filters</h2></div>
              <button type="button" onClick={() => setShowMobileFilters(false)} aria-label="Close filters"><X aria-hidden="true" size={20} /></button>
            </header>
            <div className={styles.mobileFilterSection}>
              <h3>When</h3>
              <div>
                {RANGE_OPTIONS.map((option) => <button type="button" key={option.id} data-active={range === option.id} onClick={() => chooseMobileRange(option.id)}>{option.label}</button>)}
                {hasFollowing && <button type="button" data-active={range === "following"} onClick={() => chooseMobileRange("following")}><Star size={13} fill="currentColor" /> Following</button>}
              </div>
            </div>
            <div className={styles.mobileFilterSection}>
              <h3>What</h3>
              <div>
                {TOPIC_OPTIONS.filter((option) => availableTopics.has(option.id)).map((option) => <button type="button" key={option.id} data-active={topic === option.id} onClick={() => chooseMobileTopic(option.id)}>{option.label}</button>)}
              </div>
            </div>
          </section>
        </div>
      )}

      {error && <div className={styles.alert} role="alert"><span>{error}</span><button type="button" onClick={() => setRefreshVersion((version) => version + 1)}>Try again</button></div>}

      {loading ? (
        <div className={styles.loading} aria-label="Loading upcoming events">{[0, 1, 2, 3, 4].map((item) => <span key={item} />)}</div>
      ) : grouped.length === 0 ? (
        <section className={styles.empty}>
          <CalendarPlus aria-hidden="true" size={24} />
          <h2>No matching events</h2>
          <p>Try another time range, topic, or search.</p>
        </section>
      ) : (
        <div className={styles.days}>
          {grouped.map(([date, items]) => (
            <section className={styles.day} key={date}>
              <header><h2>{dayHeading(date)}</h2><span>{items.length}</span></header>
              <div>
                {items.map((event) => {
                  const inCalendar = added.has(event.externalId) || eventIsInCalendar(event, calendarEvents);
                  const badges = upcomingEventBadges(event).slice(0, 2);
                  const fit = upcomingCalendarFit(event, calendarEvents);
                  const expanded = expandedId === event.externalId;
                  const sourceId = followableSource(event);
                  const sourceFollowing = preferences.followedSourceIds.includes(sourceId);
                  const organizer = event.organizer;
                  const organizerFollowing = Boolean(organizer && preferences.followedOrganizers.some((name) => name.toLowerCase() === organizer.toLowerCase()));
                  return (
                    <article className={styles.event} key={event.externalId} data-expanded={expanded}>
                      <div className={styles.eventRow}>
                        {mobileTapTargetEnabled && (
                          <button
                            type="button"
                            tabIndex={-1}
                            aria-hidden={true}
                            onClick={() => setExpandedId(expanded ? null : event.externalId)}
                            style={{
                              position: "absolute",
                              inset: 0,
                              zIndex: 3,
                              padding: 0,
                              border: 0,
                              background: "transparent",
                              cursor: "pointer",
                              touchAction: "manipulation",
                            }}
                          />
                        )}
                        <div className={styles.time}><strong>{eventTime(event)}</strong><span>{sourceLabel(event)}</span></div>
                        <button className={styles.eventCopy} type="button" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : event.externalId)}>
                          <span className={styles.eventTitle}>{event.title}</span>
                          <span className={styles.eventSubline}>{event.location || "UT Dallas"}</span>
                          {badges.length > 0 && <span className={styles.inlineBadges}>{badges.map((badge) => <span key={badge.id}>{badge.label}</span>)}</span>}
                          <ChevronDown className={styles.chevron} aria-hidden="true" size={14} />
                        </button>
                        <div className={styles.actions}>
                          <button type="button" disabled={inCalendar || adding === event.externalId} onClick={() => void addEvent(event)}>
                            <CalendarPlus aria-hidden="true" size={16} />
                            {inCalendar ? "Added" : adding === event.externalId ? "Adding…" : "Add"}
                          </button>
                          <a href={event.url} target="_blank" rel="noreferrer" aria-label={`Open ${event.title} on its official source`}><ExternalLink aria-hidden="true" size={15} /></a>
                        </div>
                      </div>
                      {expanded && (
                        <>
                          <button className={styles.detailBackdrop} type="button" aria-label="Close event details" onClick={() => setExpandedId(null)} />
                          <div className={styles.eventDetails}>
                            <div className={styles.mobileDetailHeader}>
                              <div><span>{eventTime(event)}</span><h3>{event.title}</h3></div>
                              <button type="button" onClick={() => setExpandedId(null)} aria-label="Close event details"><X aria-hidden="true" size={20} /></button>
                            </div>
                            {event.description && <p>{event.description}</p>}
                            <div className={styles.detailMeta}>
                              {organizer && <span>Hosted by {organizer}</span>}
                              <span>{sourceLabel(event)}</span>
                              <span data-fit={fit.status}>{fit.label}</span>
                            </div>
                            {upcomingEventBadges(event).length > 0 && <div className={styles.badges}>{upcomingEventBadges(event).map((badge) => <span key={badge.id}>{badge.label}</span>)}</div>}
                            <div className={styles.detailActions}>
                              <button type="button" disabled={inCalendar || adding === event.externalId} onClick={() => void addEvent(event)}>
                                <CalendarPlus aria-hidden="true" size={14} /> {inCalendar ? "Added" : adding === event.externalId ? "Adding…" : "Add to calendar"}
                              </button>
                              {organizer ? (
                                <button type="button" data-following={organizerFollowing} onClick={() => toggleOrganizerFollow(organizer)}>
                                  <Star size={12} fill={organizerFollowing ? "currentColor" : "none"} /> {organizerFollowing ? `Following ${organizer}` : `Follow ${organizer}`}
                                </button>
                              ) : (
                                <button type="button" data-following={sourceFollowing} onClick={() => toggleSourceFollow(sourceId)}>
                                  <Star size={12} fill={sourceFollowing ? "currentColor" : "none"} /> {sourceFollowing ? `Following ${SOURCE_LABELS[sourceId] ?? sourceId}` : `Follow ${SOURCE_LABELS[sourceId] ?? sourceId}`}
                                </button>
                              )}
                              <a href={event.url} target="_blank" rel="noreferrer">Official source <ExternalLink aria-hidden="true" size={12} /></a>
                            </div>
                          </div>
                        </>
                      )}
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
