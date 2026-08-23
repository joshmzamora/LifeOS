"use client";

import { useEffect } from "react";
import { WEEK_HOUR_HEIGHT } from "@/lib/planning/week-calendar-layout";

const DESKTOP_QUERY = "(min-width: 900px)";
const WHOLE_DAY_STORAGE_KEY = "lifeos.week-whole-day.v1";
const OPENING_HOUR = 6;

function desktopCalendarEnabled(): boolean {
  return window.matchMedia(DESKTOP_QUERY).matches
    && document.documentElement.dataset.lifeosDesktopWeb === "true";
}

function weekRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

function modeButtons(root: HTMLElement): HTMLButtonElement[] {
  const group = root.querySelector<HTMLElement>('[role="group"][aria-label="Week view mode"]');
  return Array.from(group?.querySelectorAll<HTMLButtonElement>(":scope > button") ?? []);
}

function clickWithoutChangingStoredPreference(button: HTMLButtonElement): void {
  let previous: string | null = null;
  try {
    previous = window.localStorage.getItem(WHOLE_DAY_STORAGE_KEY);
  } catch {
    // Storage is optional. The visual behavior still works without it.
  }

  button.click();

  window.queueMicrotask(() => {
    try {
      if (previous === null) window.localStorage.removeItem(WHOLE_DAY_STORAGE_KEY);
      else window.localStorage.setItem(WHOLE_DAY_STORAGE_KEY, previous);
    } catch {
      // Do not let persistence failures affect the calendar.
    }
  });
}

function afterFrames(callback: () => void, frames = 4): void {
  const step = (remaining: number) => {
    if (remaining <= 0) {
      callback();
      return;
    }
    window.requestAnimationFrame(() => step(remaining - 1));
  };
  step(frames);
}

function scrollToMorning(root: HTMLElement): void {
  const scroller = root.querySelector<HTMLElement>(
    'section[aria-label="Week calendar"] [class*="timelineScroll"]',
  );
  if (!scroller || scroller.dataset.lifeosDesktopMorningScroll === "true") return;

  scroller.dataset.lifeosDesktopMorningScroll = "true";
  scroller.scrollTop = Math.max(0, OPENING_HOUR * WEEK_HOUR_HEIGHT - WEEK_HOUR_HEIGHT / 2);
}

/**
 * Desktop calendar polish only.
 *
 * The native WeekView keeps its mobile/planning-range preference untouched.
 * On desktop we temporarily use its existing Full day mode so midnight through
 * midnight remains scrollable, then open the viewport around 6 AM. When the
 * viewport leaves the desktop breakpoint, the original range state is restored.
 */
export function DesktopCalendarDayWindow() {
  useEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY);
    let activeRoot: HTMLElement | null = null;
    let originalWholeDay: boolean | null = null;
    let pendingRangeChange = false;

    const sync = () => {
      const root = weekRoot();

      if (!root) {
        activeRoot = null;
        originalWholeDay = null;
        pendingRangeChange = false;
        return;
      }

      const [calendarButton, fullDayButton, workloadButton] = modeButtons(root);
      if (!calendarButton || !fullDayButton) return;

      const fullDayActive = fullDayButton.dataset.active === "true";
      const workloadActive = workloadButton?.dataset.active === "true";

      if (desktopCalendarEnabled()) {
        if (activeRoot !== root) {
          activeRoot = root;
          originalWholeDay = fullDayActive;
          pendingRangeChange = false;
        }

        /* Workload is a separate mode. Never pull the user out of it just to
           enforce the calendar's desktop day window. */
        if (workloadActive) return;

        if (!fullDayActive && !pendingRangeChange) {
          pendingRangeChange = true;
          clickWithoutChangingStoredPreference(fullDayButton);
          afterFrames(() => {
            pendingRangeChange = false;
            const currentRoot = weekRoot();
            if (currentRoot) scrollToMorning(currentRoot);
          });
          return;
        }

        afterFrames(() => {
          const currentRoot = weekRoot();
          if (currentRoot) scrollToMorning(currentRoot);
        }, 2);
        return;
      }

      if (activeRoot === root && originalWholeDay === false && fullDayActive && !pendingRangeChange) {
        pendingRangeChange = true;
        clickWithoutChangingStoredPreference(calendarButton);
        afterFrames(() => {
          pendingRangeChange = false;
        }, 2);
      }

      activeRoot = null;
      originalWholeDay = null;
    };

    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-active", "data-active-view"],
    });
    media.addEventListener("change", sync);
    window.addEventListener("resize", sync);
    sync();

    return () => {
      observer.disconnect();
      media.removeEventListener("change", sync);
      window.removeEventListener("resize", sync);
    };
  }, []);

  return null;
}
