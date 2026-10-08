"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { calendarVisibilityControlsStyles as styles } from "@/components/lifeos-style-classes";

type CalendarFilter = "all" | "classes" | "events" | "work" | "tasks";

const STORAGE_KEY = "lifeos.calendar-filter.v1";
const ROOT_SELECTOR = '[data-week-calendar="true"]';
const TARGET_SELECTOR = '[data-week-calendar="true"] .calendar-key';
const FILTERS: Array<{ id: CalendarFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "classes", label: "Classes" },
  { id: "events", label: "Events" },
  { id: "work", label: "Work" },
  { id: "tasks", label: "Tasks" },
];

function initialFilter(): CalendarFilter {
  if (typeof window === "undefined") return "all";
  try {
    const value = profileLocalStorage().getItem(STORAGE_KEY);
    return FILTERS.some((item) => item.id === value) ? value as CalendarFilter : "all";
  } catch {
    return "all";
  }
}

export function CalendarVisibilityControls() {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [filter, setFilter] = useState<CalendarFilter>(initialFilter);

  useEffect(() => {
    let frame = 0;
    const resolve = () => {
      frame = 0;
      const nextTarget = document.querySelector<HTMLElement>(TARGET_SELECTOR);
      setTarget((current) => current === nextTarget ? current : nextTarget);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(resolve);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const calendarRoot = document.querySelector<HTMLElement>(ROOT_SELECTOR);
    if (!calendarRoot) return;
    calendarRoot.dataset.calendarFilter = filter;
    try { profileLocalStorage().setItem(STORAGE_KEY, filter); } catch {}
    return () => {
      if (calendarRoot.dataset.calendarFilter === filter) delete calendarRoot.dataset.calendarFilter;
    };
  }, [filter, target]);

  if (!target) return null;

  return createPortal(
    <span className={styles.controls} role="group" aria-label="Show on My Calendar">
      {FILTERS.map((item) => (
        <button
          key={item.id}
          type="button"
          data-active={filter === item.id}
          aria-pressed={filter === item.id}
          onClick={() => setFilter(item.id)}
        >
          {item.label}
        </button>
      ))}
    </span>,
    target,
  );
}
