"use client";

import { ModalSheet } from "./modal-sheet";
import { displayDate } from "@/lib/dates/display-date";

import type { Event as LifeOSEvent } from "@lifeos/core";
import { Bell, BellRing, CalendarPlus, ChevronDown, ExternalLink, Heart, RefreshCw, Search, SlidersHorizontal, Star, ThumbsDown, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  fetchClientViewSnapshot,
  readClientViewSnapshot,
  UPCOMING_FULL_CACHE,
  UPCOMING_PREVIEW_CACHE,
} from "@/lib/integrations/utd/client-view-cache";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  dedupeUpcomingEvents,
  learnedUpcomingPreferenceScore,
  scoreUpcomingEvent,
  upcomingCalendarFit,
  upcomingEventBadges,
  whyUpcomingEvent,
  type UpcomingEventFeedback,
} from "@/lib/integrations/utd/upcoming-radar";
import {
  UTD_MORE_UPCOMING_SOURCES,
  UTD_PRIMARY_UPCOMING_SOURCES,
} from "@/lib/integrations/utd/upcoming-sources";
import { ensureNotificationPermission } from "@/lib/permissions/browser-permissions";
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
const UPCOMING_VIEW_STORAGE_KEY = "lifeos.upcoming.view.v1";
const DAY_MS = 24 * 60 * 60 * 1_000;
const MINUTE_MS = 60 * 1_000;

interface UpcomingPreferences {
  followedSourceIds: string[];
  followedOrganizers: string[];
  feedbackByEventId: Record<string, UpcomingEventFeedback>;
  smartAlertedEventIds: string[];
  remindedEventIds: string[];
  alertsEnabled: boolean;
}

interface UpcomingViewState {
  range: RangeId;
  topic: TopicId;
}

const EMPTY_UPCOMING_PREFERENCES: UpcomingPreferences = {
  followedSourceIds: [],
  followedOrganizers: [],
  feedbackByEventId: {},
  smartAlertedEventIds: [],
  remindedEventIds: [],
  alertsEnabled: false,
};

const DEFAULT_UPCOMING_VIEW: UpcomingViewState = { range: "for-you", topic: "all" };

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function readUpcomingPreferences(): UpcomingPreferences {
  try {
    const raw = window.localStorage.getItem(UPCOMING_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    const rawFeedback = parsed.feedbackByEventId;
    const feedbackByEventId = rawFeedback && typeof rawFeedback === "object" && !Array.isArray(rawFeedback)
      ? Object.fromEntries(Object.entries(rawFeedback).filter(([, value]) => value === "interested" || value === "not_interested")) as Record<string, UpcomingEventFeedback>
      : {};
    return {
      followedSourceIds: stringArray(parsed.followedSourceIds),
      followedOrganizers: stringArray(parsed.followedOrganizers),
      feedbackByEventId,
      smartAlertedEventIds: stringArray(parsed.smartAlertedEventIds),
      remindedEventIds: stringArray(parsed.remindedEventIds),
      alertsEnabled: parsed.alertsEnabled === true,
    };
  } catch {
    return EMPTY_UPCOMING_PREFERENCES;
  }
}

function isRangeId(value: unknown): value is RangeId {
  return value === "for-you" || value === "today" || value === "week" || value === "weekend" || value === "all" || value === "following";
}

function isTopicId(value: unknown): value is TopicId {
  return TOPIC_OPTIONS.some((option) => option.id === value);
}

function readUpcomingViewState(): UpcomingViewState {
  try {
    const raw = window.localStorage.getItem(UPCOMING_VIEW_STORAGE_KEY);
    if (!raw) return DEFAULT_UPCOMING_VIEW;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      range: isRangeId(parsed.range) ? parsed.range : DEFAULT_UPCOMING_VIEW.range,
      topic: isTopicId(parsed.topic) ? parsed.topic : DEFAULT_UPCOMING_VIEW.topic,
    };
  } catch {
    return DEFAULT_UPCOMING_VIEW;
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

function dayHeading(value: string): string { return displayDate(new Date(`${value}T12:00:00`)); }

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

function eventMatchesRange(
  event: UtdEventCandidate,
  range: RangeId,
  now: number,
  preferences: UpcomingPreferences,
  calendarEvents: LifeOSEvent[],
  learningEvents: UtdEventCandidate[],
  searching: boolean,
): boolean {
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
    feedbackByEventId: preferences.feedbackByEventId,
    learningEvents,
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

function reminderKey(event: UtdEventCandidate): string {
  return `${event.externalId}:${event.start}`;
}

function reminderLeadMs(event: UtdEventCandidate): number {
  const badges = upcomingEventBadges(event);
  if (badges.some((badge) => badge.id === "deadline" || badge.id === "rsvp")) return DAY_MS;
  if (badges.some((badge) => badge.id === "career")) return 3 * 60 * MINUTE_MS;
  return 60 * MINUTE_MS;
}

function reminderTitle(event: UtdEventCandidate, now: number): string {
  const untilStart = Date.parse(event.start) - now;
  if (untilStart <= 75 * MINUTE_MS) return `${event.title} starts soon`;
  if (untilStart <= 4 * 60 * MINUTE_MS) return `${event.title} is later today`;
  return `${event.title} is coming up`;
}

async function showUpcomingNotification(event: UtdEventCandidate, title: string): Promise<boolean> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  const options: NotificationOptions = {
    body: `${eventTime(event)}${event.location ? ` · ${event.location}` : ""}`,
    tag: `lifeos-upcoming:${event.externalId}`,
    data: { url: event.url },
  };
  try {
    if ("serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(title, options);
    } else {
      new Notification(title, options);
    }
    return true;
  } catch {
    return false;
  }
}

export function UpcomingView({ calendarEvents, onAddEvent }: UpcomingViewProps) {
  const [initialSnapshot] = useState<UpcomingResponse | null>(() => (
    readClientViewSnapshot<UpcomingResponse>(UPCOMING_FULL_CACHE.key, UPCOMING_FULL_CACHE.maxAgeMs)
      ?? readClientViewSnapshot<UpcomingResponse>(UPCOMING_PREVIEW_CACHE.key, UPCOMING_PREVIEW_CACHE.maxAgeMs)
  ));
  const [initialViewState] = useState<UpcomingViewState>(() => typeof window === "undefined" ? DEFAULT_UPCOMING_VIEW : readUpcomingViewState());
  const initialEvents = dedupeUpcomingEvents(initialSnapshot?.events ?? []);
  const hasInitialEvents = initialEvents.length > 0;
  const [events, setEvents] = useState<UtdEventCandidate[]>(initialEvents);
  const [loading, setLoading] = useState(!hasInitialEvents);
  const [expanding, setExpanding] = useState(hasInitialEvents);
  const [nowReference, setNowReference] = useState(() => Date.now());
  const [refreshVersion, setRefreshVersion] = useState(0);
  const hasVisibleEvents = hasInitialEvents || refreshVersion > 0;
  const [query, setQuery] = useState("");
  const [range, setRange] = useState<RangeId>(initialViewState.range);
  const [topic, setTopic] = useState<TopicId>(initialViewState.topic);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [mobileTapTargetEnabled, setMobileTapTargetEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<{ id: string; title: string } | null>(null);
  const [preferences, setPreferences] = useState<UpcomingPreferences>(() => typeof window === "undefined"
    ? EMPTY_UPCOMING_PREFERENCES
    : readUpcomingPreferences());
  const smartAlertSentThisSession = useRef(false);
  const lastReminderAt = useRef(0);
  const hasFollowing = preferences.followedSourceIds.length > 0 || preferences.followedOrganizers.length > 0;

  useEffect(() => {
    const refresh = () => setPreferences(readUpcomingPreferences());
    window.addEventListener("lifeos:upcoming-updated", refresh);
    return () => window.removeEventListener("lifeos:upcoming-updated", refresh);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(UPCOMING_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Upcoming still works when local storage is unavailable.
    }
  }, [preferences]);

  useEffect(() => {
    try {
      window.localStorage.setItem(UPCOMING_VIEW_STORAGE_KEY, JSON.stringify({ range, topic } satisfies UpcomingViewState));
    } catch {
      // Remembering filters is a convenience only.
    }
  }, [range, topic]);

  useEffect(() => {
    if (range === "following" && !hasFollowing) setRange("for-you");
  }, [hasFollowing, range]);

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
          setEvents(dedupeUpcomingEvents(body.events ?? []));
          hasPreview = true;
          setLoading(false);
          setExpanding(true);
        }

        const fullBody = await fetchClientViewSnapshot<UpcomingResponse>(
          UPCOMING_FULL_CACHE.key,
          UPCOMING_FULL_CACHE.url,
          { ...UPCOMING_FULL_CACHE, force: refreshVersion > 0 },
        );
        if (cancelled) return;
        if (!fullBody.unavailable) setEvents(dedupeUpcomingEvents(fullBody.events ?? []));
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

  useEffect(() => {
    if (!preferences.alertsEnabled || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    let cancelled = false;

    const checkAlerts = async () => {
      if (cancelled) return;
      const now = Date.now();
      const interestedReminder = events
        .filter((event) => preferences.feedbackByEventId[event.externalId] === "interested")
        .filter((event) => {
          const key = reminderKey(event);
          return !preferences.remindedEventIds.includes(key) && !preferences.remindedEventIds.includes(event.externalId);
        })
        .filter((event) => {
          const start = Date.parse(event.start);
          return Number.isFinite(start) && start > now && start - now <= reminderLeadMs(event);
        })
        .sort((left, right) => left.start.localeCompare(right.start))[0];

      if (interestedReminder && now - lastReminderAt.current >= 5 * MINUTE_MS) {
        const shown = await showUpcomingNotification(interestedReminder, reminderTitle(interestedReminder, now));
        if (shown && !cancelled) {
          lastReminderAt.current = now;
          const key = reminderKey(interestedReminder);
          setPreferences((current) => ({
            ...current,
            remindedEventIds: current.remindedEventIds.includes(key)
              ? current.remindedEventIds
              : [...current.remindedEventIds, key],
          }));
          return;
        }
      }

      if (smartAlertSentThisSession.current || Object.keys(preferences.feedbackByEventId).length < 2) return;
      const candidate = events
        .filter((event) => !preferences.feedbackByEventId[event.externalId])
        .filter((event) => !preferences.smartAlertedEventIds.includes(event.externalId))
        .filter((event) => {
          const start = Date.parse(event.start);
          return Number.isFinite(start) && start > now && start - now <= 72 * 60 * MINUTE_MS;
        })
        .map((event) => ({
          event,
          learned: learnedUpcomingPreferenceScore(event, {
            feedbackByEventId: preferences.feedbackByEventId,
            learningEvents: events,
          }),
          score: scoreUpcomingEvent(event, {
            now,
            calendarEvents,
            followedSourceIds: preferences.followedSourceIds,
            followedOrganizers: preferences.followedOrganizers,
            feedbackByEventId: preferences.feedbackByEventId,
            learningEvents: events,
          }),
        }))
        .filter((item) => item.learned >= 14 && item.score >= 24)
        .sort((left, right) => right.score - left.score)[0];

      if (!candidate) return;
      const shown = await showUpcomingNotification(candidate.event, `Event you may like: ${candidate.event.title}`);
      if (shown && !cancelled) {
        smartAlertSentThisSession.current = true;
        setPreferences((current) => ({
          ...current,
          smartAlertedEventIds: current.smartAlertedEventIds.includes(candidate.event.externalId)
            ? current.smartAlertedEventIds
            : [...current.smartAlertedEventIds, candidate.event.externalId],
        }));
      }
    };

    void checkAlerts();
    const interval = window.setInterval(() => void checkAlerts(), MINUTE_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [calendarEvents, events, preferences]);

  const availableTopics = useMemo(() => new Set<TopicId>([
    "all",
    ...TOPIC_OPTIONS.filter((option) => option.id !== "all" && events.some((event) => eventMatchesTopic(event, option.id))).map((option) => option.id),
  ]), [events]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const scoreOptions = {
      now: nowReference,
      calendarEvents,
      followedSourceIds: preferences.followedSourceIds,
      followedOrganizers: preferences.followedOrganizers,
      feedbackByEventId: preferences.feedbackByEventId,
      learningEvents: events,
    };
    return events
      .filter((event) => preferences.feedbackByEventId[event.externalId] !== "not_interested")
      .filter((event) => eventMatchesRange(event, range, nowReference, preferences, calendarEvents, events, Boolean(needle)))
      .filter((event) => eventMatchesTopic(event, topic))
      .filter((event) => !needle || `${event.title} ${event.location ?? ""} ${event.description ?? ""} ${event.organizer ?? ""}`.toLowerCase().includes(needle))
      .sort((left, right) => {
        if (range !== "for-you") return left.start.localeCompare(right.start);
        const dayDifference = dayKey(left).localeCompare(dayKey(right));
        if (dayDifference !== 0) return dayDifference;
        const scoreDifference = scoreUpcomingEvent(right, scoreOptions) - scoreUpcomingEvent(left, scoreOptions);
        return scoreDifference || left.start.localeCompare(right.start);
      });
  }, [calendarEvents, events, nowReference, preferences, query, range, topic]);

  const grouped = useMemo(() => {
    const groups = new Map<string, UtdEventCandidate[]>();
    for (const event of filtered) {
      const key = dayKey(event);
      groups.set(key, [...(groups.get(key) ?? []), event]);
    }
    return [...groups.entries()];
  }, [filtered]);

  const feedbackCount = Object.keys(preferences.feedbackByEventId).length;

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

  function setEventFeedback(event: UtdEventCandidate, next: UpcomingEventFeedback) {
    const existing = preferences.feedbackByEventId[event.externalId];
    setPreferences((current) => {
      const feedbackByEventId = { ...current.feedbackByEventId };
      if (feedbackByEventId[event.externalId] === next) delete feedbackByEventId[event.externalId];
      else feedbackByEventId[event.externalId] = next;
      return { ...current, feedbackByEventId };
    });
    if (next === "not_interested" && existing !== "not_interested") {
      setExpandedId(null);
      setFeedbackNotice({ id: event.externalId, title: event.title });
    } else {
      setFeedbackNotice(null);
    }
  }

  function undoNotInterested() {
    if (!feedbackNotice) return;
    setPreferences((current) => {
      const feedbackByEventId = { ...current.feedbackByEventId };
      delete feedbackByEventId[feedbackNotice.id];
      return { ...current, feedbackByEventId };
    });
    setFeedbackNotice(null);
  }

  async function toggleSmartAlerts() {
    if (preferences.alertsEnabled) {
      setPreferences((current) => ({ ...current, alertsEnabled: false }));
      return;
    }
    const permission = await ensureNotificationPermission();
    if (permission === "granted") {
      setPreferences((current) => ({ ...current, alertsEnabled: true }));
      setError(null);
      return;
    }
    setError(permission === "denied"
      ? "Upcoming alerts are blocked in your browser or system notification settings."
      : "This browser could not enable Upcoming alerts.");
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

      <nav className={`${styles.rangeFilters} lifeos-filters`} aria-label="Choose upcoming time range">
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

      <nav className={`${styles.topicFilters} lifeos-filters`} aria-label="Filter upcoming events by topic">
        {TOPIC_OPTIONS.filter((option) => availableTopics.has(option.id)).map((option) => (
          <button type="button" key={option.id} data-active={topic === option.id} onClick={() => setTopic(option.id)}>{option.label}</button>
        ))}
      </nav>

      <div className={styles.alert} data-upcoming-learning="true">
        <span>{feedbackCount === 0
          ? "Mark events Interested or Not interested and For You will learn what you like."
          : `For You is learning from ${feedbackCount} event${feedbackCount === 1 ? "" : "s"} you rated.`}</span>
        <button type="button" onClick={() => void toggleSmartAlerts()} aria-pressed={preferences.alertsEnabled}>
          {preferences.alertsEnabled ? <BellRing aria-hidden="true" size={13} /> : <Bell aria-hidden="true" size={13} />}
          {preferences.alertsEnabled ? "Smart alerts on" : "Enable smart alerts"}
        </button>
      </div>

      {feedbackNotice && (
        <div className={styles.alert} role="status">
          <span>Got it. I’ll show you less like “{feedbackNotice.title}.”</span>
          <button type="button" onClick={undoNotInterested}>Undo</button>
        </div>
      )}

      {showMobileFilters && (
        <ModalSheet className={styles.mobileFilterSheet} label="Upcoming filters" onClose={() => setShowMobileFilters(false)}>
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
        </ModalSheet>
      )}

      {error && <div className={`${styles.alert} error-banner`} role="alert"><span>{error}</span><button type="button" onClick={() => setRefreshVersion((version) => version + 1)}>Try again</button></div>}

      {loading ? (
        <div className={styles.loading} aria-label="Loading upcoming events">{[0, 1, 2, 3, 4].map((item) => <span key={item} />)}</div>
      ) : grouped.length === 0 ? (
        <section className={`${styles.empty} lifeos-empty`}>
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
                  const feedback = preferences.feedbackByEventId[event.externalId];
                  const why = whyUpcomingEvent(event, {
                    now: nowReference,
                    calendarEvents,
                    followedSourceIds: preferences.followedSourceIds,
                    followedOrganizers: preferences.followedOrganizers,
                    feedbackByEventId: preferences.feedbackByEventId,
                    learningEvents: events,
                  });
                  return (
                    <article className={styles.event} key={event.externalId} data-expanded={expanded} data-feedback={feedback ?? "neutral"}>
                      <div
                        className={styles.eventRow}
                        style={mobileTapTargetEnabled ? { gridTemplateColumns: "minmax(0, 1fr) auto" } : undefined}
                      >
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
                          <span className={styles.eventSubline}>{event.location || "UT Dallas"}{range === "for-you" ? ` · ${why}` : ""}</span>
                          {badges.length > 0 && <span className={styles.inlineBadges}>{badges.map((badge) => <span key={badge.id}>{badge.label}</span>)}</span>}
                          <ChevronDown className={styles.chevron} aria-hidden="true" size={14} />
                        </button>
                        <div className={styles.actions}>
                          <button
                            type="button"
                            aria-label="Interested"
                            title="Interested"
                            aria-pressed={feedback === "interested"}
                            onClick={() => setEventFeedback(event, "interested")}
                          >
                            <Heart aria-hidden="true" size={16} fill={feedback === "interested" ? "currentColor" : "none"} />
                          </button>
                          <button
                            type="button"
                            aria-label="Not interested"
                            title="Not interested"
                            aria-pressed={feedback === "not_interested"}
                            onClick={() => setEventFeedback(event, "not_interested")}
                          >
                            <ThumbsDown aria-hidden="true" size={16} fill={feedback === "not_interested" ? "currentColor" : "none"} />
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
                              <span>{why}</span>
                            </div>
                            {upcomingEventBadges(event).length > 0 && <div className={styles.badges}>{upcomingEventBadges(event).map((badge) => <span key={badge.id}>{badge.label}</span>)}</div>}
                            <div className={styles.detailActions}>
                              <button type="button" disabled={inCalendar || adding === event.externalId} onClick={() => void addEvent(event)}>
                                <CalendarPlus aria-hidden="true" size={14} /> {inCalendar ? "Added" : adding === event.externalId ? "Adding…" : "Add to calendar"}
                              </button>
                              <button type="button" data-following={feedback === "interested"} aria-pressed={feedback === "interested"} onClick={() => setEventFeedback(event, "interested")}>
                                <Heart size={12} fill={feedback === "interested" ? "currentColor" : "none"} /> Interested
                              </button>
                              <button type="button" onClick={() => setEventFeedback(event, "not_interested")}>
                                <ThumbsDown size={12} /> Not interested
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
