"use client";

import { useEffect, useSyncExternalStore } from "react";
import { toDateInputValue } from "./calendar";

// One local-midnight timer serves every mounted task list and calendar grid.
// React Activity disconnects subscriptions while hidden and reconnects them on reveal.
const listeners = new Set<() => void>();
let timer: number | null = null;
let observedDay: string | null = null;

function localDay(): string {
  return toDateInputValue(new Date());
}

function notifyOnDayChange(): void {
  const today = localDay();
  if (today === observedDay) return;
  observedDay = today;
  for (const listener of listeners) listener();
}

function scheduleMidnight(): void {
  if (timer !== null) window.clearTimeout(timer);
  const now = new Date();
  // Calendar-day arithmetic handles daylight-saving days of 23 or 25 hours.
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  timer = window.setTimeout(() => {
    notifyOnDayChange();
    scheduleMidnight();
  }, Math.max(1, nextMidnight - now.getTime() + 25));
}

function onResume(): void {
  if (document.visibilityState === "hidden") return;
  notifyOnDayChange();
  scheduleMidnight();
}

function subscribe(listener: () => void): () => void {
  const firstListener = listeners.size === 0;
  listeners.add(listener);
  if (firstListener) {
    observedDay = localDay();
    scheduleMidnight();
    window.addEventListener("focus", onResume);
    document.addEventListener("visibilitychange", onResume);
  } else {
    // React Activity reconnects external-store subscriptions when a retained
    // view becomes visible; refresh its snapshot even without a window focus.
    notifyOnDayChange();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      observedDay = null;
      window.removeEventListener("focus", onResume);
      document.removeEventListener("visibilitychange", onResume);
    }
  };
}

/** Local calendar day, refreshed at midnight and when a retained view reactivates. */
export function useLocalDay(): string {
  const day = useSyncExternalStore(subscribe, localDay, localDay);
  useEffect(() => { notifyOnDayChange(); });
  return day;
}
