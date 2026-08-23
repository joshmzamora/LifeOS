"use client";

import { useEffect } from "react";

const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const GENERIC_ADD_CLASSES = ["mobile-quick-add", "sidebar-add", "desktop-web-tool-primary"] as const;

function visibleCalendar(): HTMLElement | null {
  const calendar = document.querySelector<HTMLElement>('[data-week-calendar="true"]');
  if (!calendar || calendar.getClientRects().length === 0) return null;
  return calendar;
}

function hasCalendarAddContext(): boolean {
  try {
    return Boolean(window.sessionStorage.getItem(SELECTED_DATE_STORAGE_KEY));
  } catch {
    return false;
  }
}

function letPresetClickReachReact(add: HTMLButtonElement): void {
  // AddFlowEnhancer listens at document capture and normally turns shared Add
  // controls into the Event / Task / Shopping picker. WeekView has already
  // chosen Event and stored the selected date/time, so briefly remove the
  // generic marker classes for this synchronous click. React still receives
  // the button click and opens the Event editor directly; classes are restored
  // before the browser gets a chance to paint.
  const removed = GENERIC_ADD_CLASSES.filter((className) => add.classList.contains(className));
  removed.forEach((className) => add.classList.remove(className));
  queueMicrotask(() => {
    removed.forEach((className) => add.classList.add(className));
  });
}

/** Calendar Add always means Event. To Do keeps its Task / Shopping picker. */
export function CalendarDirectAddBridge() {
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const add = target.closest<HTMLButtonElement>(
        ".mobile-quick-add, .sidebar-add, .desktop-web-tool-primary",
      );
      if (!add) return;

      const calendar = visibleCalendar();
      if (!calendar) return;

      // WeekView's slot/date launch path has already stored exactly where the
      // event belongs. Do not bounce it back through the Calendar header Add,
      // which loses the dragged time and can recurse into this bridge.
      if (hasCalendarAddContext()) {
        letPresetClickReachReact(add);
        return;
      }

      const eventAdd = calendar.querySelector<HTMLButtonElement>('button[aria-label^="Add on "]');
      if (!eventAdd) return;

      // Calendar always owns Add as an Event action. The Calendar header will
      // establish the selected-date context, and its relay will then pass
      // straight through to the Event editor on the next click.
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      eventAdd.click();
    };

    // Capture at window level so this runs before AddFlowEnhancer's
    // document-level picker handler on both desktop and mobile.
    window.addEventListener("click", handleClick, true);
    return () => window.removeEventListener("click", handleClick, true);
  }, []);

  return null;
}
