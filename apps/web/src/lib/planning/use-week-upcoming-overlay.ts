"use client";

import { useEffect, useRef, useState } from "react";
import {
  fetchClientViewSnapshot,
  readClientViewSnapshot,
  UPCOMING_PREVIEW_CACHE,
} from "@/lib/integrations/utd/client-view-cache";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { UpcomingFilter } from "@/lib/planning/week-view-presentation";

interface UpcomingPreviewResponse {
  events?: UtdEventCandidate[];
}

export function useWeekUpcomingOverlay(
  onAddUpcomingEvent?: (event: UtdEventCandidate) => Promise<void>,
) {
  const [showUpcoming, setShowUpcoming] = useState(false);
  const [upcomingFilter, setUpcomingFilter] = useState<UpcomingFilter>("all");
  const [upcomingFreeOnly, setUpcomingFreeOnly] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<UtdEventCandidate[]>(() =>
    readClientViewSnapshot<UpcomingPreviewResponse>(
      UPCOMING_PREVIEW_CACHE.key,
      UPCOMING_PREVIEW_CACHE.maxAgeMs,
    )?.events ?? [],
  );
  const [upcomingLoading, setUpcomingLoading] = useState(false);
  const [upcomingLoaded, setUpcomingLoaded] = useState(false);
  const addedUpcomingIds = useRef(new Set<string>());
  const addingUpcomingIdRef = useRef<string | null>(null);
  const [selectedUpcoming, setSelectedUpcoming] = useState<UtdEventCandidate | null>(null);
  const [addingUpcomingId, setAddingUpcomingId] = useState<string | null>(null);
  const [upcomingError, setUpcomingError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchClientViewSnapshot<UpcomingPreviewResponse>(
      UPCOMING_PREVIEW_CACHE.key,
      UPCOMING_PREVIEW_CACHE.url,
      UPCOMING_PREVIEW_CACHE,
    )
      .then((response) => {
        if (active) {
          setUpcomingEvents((response.events ?? []).filter((event) => !addedUpcomingIds.current.has(event.externalId)));
          setUpcomingLoaded(true);
        }
      })
      .catch(() => {
        // Prefetch stays quiet until the layer is opened.
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!showUpcoming) {
      queueMicrotask(() => {
        if (!active) return;
        setUpcomingLoading(false);
        setUpcomingError(null);
      });
      return () => { active = false; };
    }
    if (upcomingLoaded || upcomingEvents.length > 0) return () => { active = false; };

    queueMicrotask(() => {
      if (!active) return;
      setUpcomingLoading(true);
      setUpcomingError(null);
    });

    void fetchClientViewSnapshot<UpcomingPreviewResponse>(
      UPCOMING_PREVIEW_CACHE.key,
      UPCOMING_PREVIEW_CACHE.url,
      { ...UPCOMING_PREVIEW_CACHE, force: true },
    )
      .then((response) => {
        if (active) {
          setUpcomingEvents((response.events ?? []).filter((event) => !addedUpcomingIds.current.has(event.externalId)));
          setUpcomingLoaded(true);
        }
      })
      .catch(() => {
        if (active) setUpcomingError("Upcoming events could not be loaded.");
      })
      .finally(() => {
        if (active) setUpcomingLoading(false);
      });

    return () => { active = false; };
  }, [showUpcoming, upcomingLoaded, upcomingEvents.length]);

  async function addUpcomingCandidate(candidate: UtdEventCandidate) {
    if (!onAddUpcomingEvent || addingUpcomingIdRef.current || addedUpcomingIds.current.has(candidate.externalId)) return;
    addingUpcomingIdRef.current = candidate.externalId;
    setAddingUpcomingId(candidate.externalId);
    setUpcomingError(null);
    try {
      await onAddUpcomingEvent(candidate);
      addedUpcomingIds.current.add(candidate.externalId);
      setUpcomingEvents((events) => events.filter((event) => event.externalId !== candidate.externalId));
      setSelectedUpcoming((selected) => selected?.externalId === candidate.externalId ? null : selected);
    } catch (error) {
      setUpcomingError(error instanceof Error ? error.message : "That event could not be added.");
    } finally {
      addingUpcomingIdRef.current = null;
      setAddingUpcomingId(null);
    }
  }

  return {
    showUpcoming,
    setShowUpcoming,
    upcomingFilter,
    setUpcomingFilter,
    upcomingFreeOnly,
    setUpcomingFreeOnly,
    upcomingEvents,
    upcomingLoading,
    selectedUpcoming,
    setSelectedUpcoming,
    addingUpcomingId,
    upcomingError,
    addUpcomingCandidate,
  };
}
