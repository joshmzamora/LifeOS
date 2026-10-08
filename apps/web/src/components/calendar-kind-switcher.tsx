"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { LIFEOS_CORE_NAVIGATE_EVENT } from "./navigation";
import { calendarKindSwitcherStyles as styles } from "@/components/lifeos-style-classes";

const TARGET_SELECTOR = '[data-week-calendar="true"] .week-header > div:first-child';

export function CalendarKindSwitcher() {
  const [target, setTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let frame = 0;
    const resolve = () => {
      frame = 0;
      const next = document.querySelector<HTMLElement>(TARGET_SELECTOR);
      setTarget((current) => current === next ? current : next);
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(resolve);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  if (!target) return null;

  return createPortal(
    <div className={styles.switcher} role="tablist" aria-label="Calendar type">
      <button type="button" role="tab" aria-selected="true" aria-label="My Calendar">
        <span className={styles.desktopLabel}>My Calendar</span>
        <span className={styles.phoneLabel} aria-hidden="true">Mine</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected="false"
        aria-label="Upcoming Calendar"
        onClick={() => window.dispatchEvent(new CustomEvent(LIFEOS_CORE_NAVIGATE_EVENT, { detail: "upcoming" }))}
      >
        <span className={styles.desktopLabel}>Upcoming Calendar</span>
        <span className={styles.phoneLabel} aria-hidden="true">Upcoming</span>
      </button>
    </div>,
    target,
  );
}
