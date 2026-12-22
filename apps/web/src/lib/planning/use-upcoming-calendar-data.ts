"use client";

import type { Event as LifeOSEvent, Task, WorkSession } from "@lifeos/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getWeekDays } from "@/lib/dates/calendar";
import {
  fetchClientViewSnapshot,
  isCompleteUpcomingFeed,
  isUsableUpcomingFeed,
  readClientViewSnapshot,
  UPCOMING_FULL_CACHE,
  UPCOMING_PREVIEW_CACHE,
  type UpcomingFeed,
} from "@/lib/integrations/utd/client-view-cache";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { CalendarAvailability } from "@/lib/planning/calendar-availability";
import { upcomingWeekEvents } from "@/lib/planning/upcoming-calendar-data";
import { eventIsInCalendar, isOngoingUpcomingEvent } from "@/lib/planning/upcoming-calendar-presentation";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";

const RETAINED_VIEW_REFRESH_MS = 5 * 60_000;

function readSavedFeed({ key, maxAgeMs }: { key: string; maxAgeMs: number }): UpcomingFeed | null {
  const saved = readClientViewSnapshot<UpcomingFeed>(key, maxAgeMs);
  return isUsableUpcomingFeed(saved) ? saved : null;
}

interface AvailabilityBatchResponse {
  results?: Array<CalendarAvailability & { id: string }>;
}

interface UseUpcomingCalendarDataInput {
  anchorDate: Date;
  weekStartsOn: 0 | 1;
  calendarEvents: LifeOSEvent[];
  workSessions: WorkSession[];
  tasks: Task[];
  selected: UtdEventCandidate | null;
}

export function useUpcomingCalendarData({
  anchorDate,
  weekStartsOn,
  calendarEvents,
  workSessions,
  tasks,
  selected,
}: UseUpcomingCalendarDataInput) {
  const lastAutomaticLoadAt = useRef(0);
  const latestLoad = useRef(0);
  const resolvedWeekAvailability = useRef<{
    key: string;
    calendarEvents: LifeOSEvent[];
    workSessions: WorkSession[];
    tasks: Task[];
    at: number;
    results: Record<string, CalendarAvailability>;
  } | null>(null);
  const [initialFeed] = useState(() => {
    const full = readSavedFeed(UPCOMING_FULL_CACHE);
    return {
      response: full ?? readSavedFeed(UPCOMING_PREVIEW_CACHE),
      hasFullResponse: Boolean(full),
    };
  });
  const [response, setResponse] = useState<UpcomingFeed | null>(initialFeed.response);
  const hasFullResponse = useRef(initialFeed.hasFullResponse);
  const [aiEvents, setAiEvents] = useState<UtdEventCandidate[]>([]);
  const [availability, setAvailability] = useState<CalendarAvailability | null>(null);
  const [availabilityById, setAvailabilityById] = useState<Record<string, CalendarAvailability>>({});
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [weekAvailabilityLoading, setWeekAvailabilityLoading] = useState(false);
  const [weekAvailabilityResolved, setWeekAvailabilityResolved] = useState(false);
  const [weekAvailabilityError, setWeekAvailabilityError] = useState(false);
  const [availabilityRetry, setAvailabilityRetry] = useState(0);
  const [loading, setLoading] = useState(!initialFeed.response);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const days = useMemo(() => getWeekDays(anchorDate, weekStartsOn), [anchorDate, weekStartsOn]);
  const retryWeekAvailability = useCallback(() => {
    resolvedWeekAvailability.current = null;
    setAvailabilityRetry((value) => value + 1);
  }, []);

  const loadAiEvents = useCallback(async (): Promise<UtdEventCandidate[]> => {
    const result = await fetch("/api/upcoming/events", {
      headers: { [WORKSPACE_HEADER]: getWorkspaceId() },
      cache: "no-store",
    });
    // Throw, so a failed request keeps the AI events already shown.
    if (!result.ok) throw new Error("AI discovery unavailable");
    const payload = await result.json() as UpcomingFeed;
    return Array.isArray(payload.events) ? payload.events : [];
  }, []);

  const load = useCallback(async (force = false) => {
    const loadId = ++latestLoad.current;
    // Explicit Refresh must also invalidate the retained availability result.
    if (force) resolvedWeekAvailability.current = null;
    if (force) setRefreshing(true);
    else setLoading(true);
    setMessage(null);
    setLoadError(false);

    // AI discovery is optional and must not hold the full feed's loading state open.
    // Ignore late results from older refreshes, and retain AI events on failure.
    void loadAiEvents()
      .then((ai) => {
        if (loadId === latestLoad.current) {
          setAiEvents((previous) => previous.length === 0 && ai.length === 0 ? previous : ai);
        }
      })
      .catch(() => {
        // Optional discovery failure must not erase previously loaded AI events.
      });
    // A preview only helps before the first complete feed. Once a full feed is
    // visible, refreshing the smaller listing costs bandwidth with no UI benefit.
    let partialSize = -1;
    if (!hasFullResponse.current) {
      void fetchClientViewSnapshot<UpcomingFeed>(
        UPCOMING_PREVIEW_CACHE.key,
        UPCOMING_PREVIEW_CACHE.url,
        { ...UPCOMING_PREVIEW_CACHE, maxAgeMs: RETAINED_VIEW_REFRESH_MS, force, shouldCache: isCompleteUpcomingFeed },
      ).then((preview) => {
        // Late previews must not replace full results or newer refreshes.
        if (loadId === latestLoad.current && !hasFullResponse.current && isUsableUpcomingFeed(preview)
          && preview.events.length > partialSize) setResponse(preview);
      }).catch(() => {
        // A preview failure must not prevent the complete feed.
      });
    }

    try {
      const full = await fetchClientViewSnapshot<UpcomingFeed>(
        UPCOMING_FULL_CACHE.key,
        UPCOMING_FULL_CACHE.url,
        { ...UPCOMING_FULL_CACHE, maxAgeMs: RETAINED_VIEW_REFRESH_MS, force, shouldCache: isCompleteUpcomingFeed },
      );
      if (!isUsableUpcomingFeed(full)) throw new Error("Upcoming events are unavailable");
      if (loadId === latestLoad.current && full.incomplete) {
        // Better than nothing, but never better than a longer list already on screen.
        partialSize = full.events.length;
        if (!hasFullResponse.current) setResponse((shown) => (shown?.events?.length ?? -1) > partialSize ? shown : full);
        setLoadError(true);
        setMessage("Some UTD events couldn’t load. Try again.");
      } else if (loadId === latestLoad.current) {
        hasFullResponse.current = true;
        setResponse(full);
      }
    } catch {
      if (loadId === latestLoad.current) {
        setLoadError(true);
        setMessage("Could not update Upcoming events. Try again.");
      }
    } finally {
      // An older request must not hide the spinner or re-enable Refresh for a newer one.
      if (loadId === latestLoad.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [loadAiEvents]);

  useEffect(() => {
    // React Activity disconnects and reconnects effects when a retained screen
    // is hidden/revealed. Re-entering a tab must not refetch everything.
    const loadIfStale = () => {
      if (Date.now() - lastAutomaticLoadAt.current < RETAINED_VIEW_REFRESH_MS) return;
      lastAutomaticLoadAt.current = Date.now();
      void load(false);
    };
    const timer = window.setTimeout(loadIfStale, 0);
    // An installed app returns from the background without reconnecting effects.
    const onVisibility = () => { if (document.visibilityState !== "hidden") loadIfStale(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  useEffect(() => {
    // Ongoing spans would conflict with everything; they're never checked.
    const candidates = upcomingWeekEvents(response?.events ?? [], aiEvents, days)
      .filter((event) => !isOngoingUpcomingEvent(event) && !eventIsInCalendar(event, calendarEvents));
    let active = true;

    if (candidates.length === 0) {
      queueMicrotask(() => {
        if (!active) return;
        setAvailabilityById({});
        setWeekAvailabilityLoading(false);
        setWeekAvailabilityResolved(true);
        setWeekAvailabilityError(false);
      });
      return () => { active = false; };
    }

    const requestKey = [
      days[0]?.toDateString() ?? "",
      ...candidates.map((event) => `${event.externalId}:${event.start}:${event.end}`),
    ].join("|");
    const resolved = resolvedWeekAvailability.current;
    if (resolved?.key === requestKey
      && resolved.calendarEvents === calendarEvents
      && resolved.workSessions === workSessions
      && resolved.tasks === tasks
      && Date.now() - resolved.at < RETAINED_VIEW_REFRESH_MS) {
      // Restore the cached week's results after visiting an empty week.
      // Otherwise the request is skipped while availabilityById stays empty.
      queueMicrotask(() => {
        if (!active) return;
        setAvailabilityById(resolved.results);
        setWeekAvailabilityLoading(false);
        setWeekAvailabilityResolved(true);
        setWeekAvailabilityError(false);
      });
      return () => { active = false; };
    }

    queueMicrotask(() => {
      if (!active) return;
      setWeekAvailabilityLoading(true);
      setWeekAvailabilityResolved(false);
      setWeekAvailabilityError(false);
      setAvailabilityById({});
    });

    const controller = new AbortController();
    const chunks: UtdEventCandidate[][] = [];
    for (let index = 0; index < candidates.length; index += 100) {
      chunks.push(candidates.slice(index, index + 100));
    }

    void Promise.all(chunks.map(async (chunk) => {
      const result = await fetch("/api/calendar/availability", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "content-type": "application/json",
          [WORKSPACE_HEADER]: getWorkspaceId(),
        },
        body: JSON.stringify({
          ranges: chunk.map((event) => ({
            id: event.externalId,
            start: event.start,
            end: event.end,
          })),
        }),
      });
      if (!result.ok) throw new Error("Availability unavailable");
      return result.json() as Promise<AvailabilityBatchResponse>;
    }))
      .then((responses) => {
        if (!active) return;
        const next: Record<string, CalendarAvailability> = {};
        const requestedIds = new Set(candidates.map((event) => event.externalId));
        for (const batch of responses) {
          if (!Array.isArray(batch.results)) throw new Error("Incomplete availability response");
          for (const item of batch.results) {
            if (!item || !requestedIds.has(item.id) || typeof item.free !== "boolean" || !Array.isArray(item.conflicts)) {
              throw new Error("Invalid availability response");
            }
            const { id, ...availabilityResult } = item;
            next[id] = availabilityResult;
          }
        }
        if (Object.keys(next).length !== requestedIds.size) throw new Error("Incomplete availability response");
        resolvedWeekAvailability.current = { key: requestKey, calendarEvents, workSessions, tasks, at: Date.now(), results: next };
        setAvailabilityById(next);
        setWeekAvailabilityResolved(true);
        setWeekAvailabilityError(false);
      })
      .catch(() => {
        if (!active) return;
        resolvedWeekAvailability.current = null;
        setAvailabilityById({});
        setWeekAvailabilityResolved(false);
        setWeekAvailabilityError(true);
      })
      .finally(() => {
        if (active) setWeekAvailabilityLoading(false);
      });

    return () => { active = false; controller.abort(); };
  }, [aiEvents, calendarEvents, days, response, workSessions, tasks, availabilityRetry]);

  useEffect(() => {
    const selectedAdded = selected ? eventIsInCalendar(selected, calendarEvents) : false;
    let active = true;

    if (!selected || selectedAdded || isOngoingUpcomingEvent(selected)) {
      queueMicrotask(() => {
        if (!active) return;
        setAvailability(null);
        setAvailabilityLoading(false);
      });
      return () => { active = false; };
    }

    const known = weekAvailabilityResolved ? availabilityById[selected.externalId] : undefined;
    if (known) {
      queueMicrotask(() => {
        if (!active) return;
        setAvailability(known);
        setAvailabilityLoading(false);
      });
      return () => { active = false; };
    }

    queueMicrotask(() => {
      if (!active) return;
      setAvailability(null);
      setAvailabilityLoading(true);
    });

    const controller = new AbortController();
    void fetch("/api/calendar/availability", {
      method: "POST",
      signal: controller.signal,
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

    return () => { active = false; controller.abort(); };
  }, [availabilityById, calendarEvents, workSessions, tasks, selected, weekAvailabilityResolved, availabilityRetry]);

  return {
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
  };
}
