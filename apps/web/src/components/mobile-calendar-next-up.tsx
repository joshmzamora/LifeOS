"use client";
import { profileSessionStorage } from "@/lib/storage/profile-storage";

import { Clock3 } from "lucide-react";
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
const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function addDays(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function selectedCalendarDate(root: HTMLElement): Date {
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('section[aria-label="Week calendar"] button[class*="dayTab"]'));
  if (tabs.length !== 7) return startOfDay(new Date());
  const selectedIndex = Math.max(0, tabs.findIndex((tab) => tab.dataset.selected === "true" || tab.getAttribute("aria-pressed") === "true"));
  const firstDayNumber = Number(tabs[0]?.querySelector("strong")?.textContent);
  if (!Number.isFinite(firstDayNumber)) return startOfDay(new Date());
  const title = root.querySelector<HTMLElement>("header h1");
  const range = root.querySelector<HTMLElement>('header [class*="range"]');
  const text = `${title?.textContent ?? ""} ${range?.textContent ?? ""}`.toLowerCase();
  const monthIndex = MONTHS.findIndex((month) => text.includes(month));
  let year = Number(text.match(/\b(20\d{2})\b/)?.[1]);
  if (!Number.isFinite(year)) {
    try {
      const stored = profileSessionStorage().getItem("lifeos.week-anchor.v1");
      const anchor = stored ? new Date(stored) : null;
      if (anchor && Number.isFinite(anchor.getTime())) year = anchor.getFullYear();
    } catch {
      // Current-year fallback below.
    }
  }
  if (!Number.isFinite(year)) year = new Date().getFullYear();
  const first = new Date(year, monthIndex >= 0 ? monthIndex : new Date().getMonth(), firstDayNumber);
  first.setHours(0, 0, 0, 0);
  return addDays(first, selectedIndex);
}

function parseClock(token: string, day: Date): Date | null {
  const match = token.replace(/\u202f/g, " ").trim().match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  const meridiem = match[3]?.toUpperCase();
  if (meridiem === "AM" && hour === 12) hour = 0;
  if (meridiem === "PM" && hour < 12) hour += 12;
  if (hour > 23 || minute > 59) return null;
  const value = new Date(day);
  value.setHours(hour, minute, 0, 0);
  return value;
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
    const time = button.querySelector(":scope > span")?.textContent?.trim();
    if (!title || !time) return [];
    const [startToken, endToken] = time.split(/\s*[–—-]\s*/, 2);
    const start = parseClock(startToken ?? "", selected);
    let end = parseClock(endToken ?? "", selected);
    if (!start || !end) return [];
    if (end <= start) end = addDays(end, 1);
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
      if (!media.matches) {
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
      setNextUp(nextUpFromCalendar(root));
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };

    const observer = new MutationObserver(schedule);
    const activate = () => {
      if (!media.matches) return;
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

    const onMediaChange = () => {
      if (media.matches) activate();
      else deactivate();
    };

    media.addEventListener?.("change", onMediaChange);
    if (media.matches) activate();

    return () => {
      media.removeEventListener?.("change", onMediaChange);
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
