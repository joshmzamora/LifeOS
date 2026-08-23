"use client";

import { useEffect } from "react";

function visibleCalendar(): HTMLElement | null {
  const calendar = document.querySelector<HTMLElement>('[data-week-calendar="true"]');
  if (!calendar || calendar.getClientRects().length === 0) return null;
  return calendar;
}

/** Calendar Add always means Event. To Do keeps its Task / Shopping picker. */
export function CalendarDirectAddBridge() {
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (!event.isTrusted) return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      const add = target.closest<HTMLButtonElement>(
        ".mobile-quick-add, .sidebar-add, .desktop-web-tool-primary",
      );
      if (!add) return;

      const calendar = visibleCalendar();
      if (!calendar) return;

      const eventAdd = calendar.querySelector<HTMLButtonElement>('button[aria-label^="Add on "]');
      if (!eventAdd) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      eventAdd.click();
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, []);

  return null;
}
