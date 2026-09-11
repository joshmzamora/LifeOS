"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./calendar-visibility-controls.module.css";

type CalendarFilter = "all" | "classes" | "events" | "work";

const STORAGE_KEY = "lifeos.calendar-filter.v1";
const ROOT_SELECTOR = '[data-week-calendar="true"]';
const TARGET_SELECTOR = '[data-week-calendar="true"] .calendar-key';
const FILTERS: Array<{ id: CalendarFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "classes", label: "Classes" },
  { id: "events", label: "Events" },
  { id: "work", label: "Work" },
];

function initialFilter(): CalendarFilter {
  if (typeof window === "undefined") return "all";
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return FILTERS.some((item) => item.id === value) ? value as CalendarFilter : "all";
  } catch {
    return "all";
  }
}

export function CalendarVisibilityControls() {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [filter, setFilter] = useState<CalendarFilter>(initialFilter);

  useEffect(() => {
    let frame = 0;
    const resolve = () => {
      frame = 0;
      const nextRoot = document.querySelector<HTMLElement>(ROOT_SELECTOR);
      const nextTarget = document.querySelector<HTMLElement>(TARGET_SELECTOR);
      setRoot((current) => current === nextRoot ? current : nextRoot);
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
    if (!root) return;
    root.dataset.calendarFilter = filter;
    try { window.localStorage.setItem(STORAGE_KEY, filter); } catch {}
    return () => {
      if (root.dataset.calendarFilter === filter) delete root.dataset.calendarFilter;
    };
  }, [filter, root]);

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
