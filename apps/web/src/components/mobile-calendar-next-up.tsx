"use client";

import { Clock3 } from "lucide-react";
import { LIFEOS_CORE_VIEW_CHANGED_EVENT } from "@/components/navigation";
import { toDateInputValue } from "@/lib/dates/calendar";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

type NextUp = {
  label: "Now" | "Next" | "First";
  title: string;
  time: string;
  relative: string;
  target: HTMLButtonElement;
};

const MOBILE_QUERY = "(max-width: 720px)";
function isWeekVisible(): boolean {
  return document.documentElement.dataset.lifeosActiveView === "week";
}

function sameNextUp(previous: NextUp | null, next: NextUp | null): boolean {
  return previous === next || Boolean(previous && next
    && previous.target === next.target
    && previous.label === next.label
    && previous.title === next.title
    && previous.time === next.time
    && previous.relative === next.relative);
}

function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

// The visible weekday tabs own the exact local date, including weeks that cross
// month/year boundaries. Never infer it from a translated or abbreviated header.
function selectedCalendarDate(root: HTMLElement): Date {
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('section[aria-label="Week calendar"] button[class*="dayTab"]'));
  const selected = tabs.find((tab) => tab.dataset.selected === "true" || tab.getAttribute("aria-pressed") === "true") ?? tabs[0];
  const value = selected?.dataset.calendarDate;
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return startOfDay(new Date());
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return toDateInputValue(date) === value ? date : startOfDay(new Date());
}

function compactDuration(milliseconds: number): string {
  const minutes = Math.max(1, Math.round(milliseconds / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

function nextUpFromCalendar(root: HTMLElement): NextUp | null {
  const selected = selectedCalendarDate(root);
  const now = new Date();
  const today = startOfDay(selected).getTime() === startOfDay(now).getTime();
  const future = selected > startOfDay(now);
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('section[aria-label="Week calendar"] [class*="dayColumn"][data-selected="true"] button[class*="timedEvent"]'));
  const events = buttons.flatMap((button) => {
    const title = button.querySelector("strong")?.textContent?.trim();
    const time = button.dataset.calendarTime;
    const start = new Date(button.dataset.calendarStart ?? "");
    const end = new Date(button.dataset.calendarEnd ?? "");
    if (!title || !time || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return [];
    return [{ title, time, start, end, target: button }];
  }).sort((a, b) => a.start.getTime() - b.start.getTime());

  if (!events.length) return null;
  if (today) {
    const active = events.find((event) => event.start <= now && event.end > now);
    if (active) {
      return {
        label: "Now",
        title: active.title,
        time: active.time,
        relative: `ends in ${compactDuration(active.end.getTime() - now.getTime())}`,
        target: active.target,
      };
    }
    const next = events.find((event) => event.start > now);
    return next ? {
      label: "Next",
      title: next.title,
      time: next.time,
      relative: `in ${compactDuration(next.start.getTime() - now.getTime())}`,
      target: next.target,
    } : null;
  }
  if (future) {
    const first = events[0];
    return {
      label: "First",
      title: first.title,
      time: first.time,
      relative: selected.toLocaleDateString([], { weekday: "short" }),
      target: first.target,
    };
  }
  return null;
}

function focusCalendarEvent(target: HTMLButtonElement): void {
  target.scrollIntoView({ block: "center", behavior: "smooth" });
  target.dataset.mobileCalendarFocus = "true";
  window.setTimeout(() => {
    if (target.dataset.mobileCalendarFocus === "true") delete target.dataset.mobileCalendarFocus;
  }, 1_200);
  try {
    navigator.vibrate?.(5);
  } catch {
    // Haptics are optional.
  }
}

export function MobileCalendarNextUp() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [nextUp, setNextUp] = useState<NextUp | null>(null);

  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY);
    let inserted: HTMLElement | null = null;
    let frame = 0;
    let timer = 0;
    let observing = false;

    const sync = () => {
      frame = 0;
      if (!media.matches || !isWeekVisible()) {
        setHost(null);
        setNextUp(null);
        return;
      }
      const root = document.querySelector<HTMLElement>('[data-week-calendar="true"]');
      const shell = root?.querySelector<HTMLElement>('section[aria-label="Week calendar"]');
      if (!root || !shell) {
        setHost(null);
        setNextUp(null);
        return;
      }
      if (!inserted || !inserted.isConnected) {
        inserted = document.createElement("div");
        inserted.dataset.mobileCalendarNextUp = "true";
        shell.parentElement?.insertBefore(inserted, shell);
      }
      setHost(inserted);
      // A document observer also sees our portal's changes. Reuse unchanged
      // state to avoid a scan -> render -> mutation -> scan feedback loop.
      const next = nextUpFromCalendar(root);
      setNextUp(previous => sameNextUp(previous, next) ? previous : next);
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };

    const observer = new MutationObserver(schedule);
    const activate = () => {
      if (!media.matches || !isWeekVisible()) return;
      if (!observing) {
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["data-selected", "aria-pressed", "data-active-view"],
        });
        observing = true;
      }
      if (!timer) timer = window.setInterval(schedule, 60_000);
      schedule();
    };

    const deactivate = () => {
      if (observing) {
        observer.disconnect();
        observing = false;
      }
      if (timer) {
        window.clearInterval(timer);
        timer = 0;
      }
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
      inserted?.remove();
      inserted = null;
      setHost(null);
      setNextUp(null);
    };

    const onContextChange = () => {
      if (media.matches && isWeekVisible()) activate();
      else deactivate();
    };

    media.addEventListener?.("change", onContextChange);
    window.addEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, onContextChange);
    onContextChange();

    return () => {
      media.removeEventListener?.("change", onContextChange);
      window.removeEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, onContextChange);
      deactivate();
    };
  }, []);

  if (!host || !nextUp) return null;
  return createPortal(
    <button
      type="button"
      className="mobile-calendar-next-up"
      aria-label={`${nextUp.label}: ${nextUp.title}, ${nextUp.time}, ${nextUp.relative}. Jump to event.`}
      onClick={() => focusCalendarEvent(nextUp.target)}
    >
      <span className="mobile-calendar-next-up-icon"><Clock3 aria-hidden="true" size={16} /></span>
      <span className="mobile-calendar-next-up-label">{nextUp.label}</span>
      <strong>{nextUp.title}</strong>
      <span className="mobile-calendar-next-up-time">{nextUp.relative} · {nextUp.time}</span>
    </button>,
    host,
  );
}
