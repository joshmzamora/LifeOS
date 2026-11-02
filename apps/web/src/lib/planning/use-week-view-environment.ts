"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { isSameLocalDay } from "@/lib/dates/calendar";
import {
  loadStoredWeekAnchor,
  saveStoredWeekAnchor,
} from "@/lib/planning/week-view-preferences";

interface UseWeekViewEnvironmentInput {
  anchorDate: Date;
  onChangeAnchor(date: Date): void;
  focusedDayIndex: number | null;
  showUpcoming: boolean;
  wholeDay: boolean;
  timelineScroll: RefObject<HTMLDivElement | null>;
  searchInput: RefObject<HTMLInputElement | null>;
}

function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

export function useWeekViewEnvironment({
  anchorDate,
  onChangeAnchor,
  focusedDayIndex,
  showUpcoming,
  wholeDay,
  timelineScroll,
  searchInput,
}: UseWeekViewEnvironmentInput) {
  const [now, setNow] = useState(() => new Date());
  const [desktopCalendarLayout, setDesktopCalendarLayout] = useState(false);
  const [timelineViewportHeight, setTimelineViewportHeight] = useState(0);
  const restoredAnchor = useRef(false);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 900px)");
    const sync = () => setDesktopCalendarLayout(media.matches);
    queueMicrotask(sync);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!desktopCalendarLayout || focusedDayIndex === null) return;
    const measure = () => {
      const height = timelineScroll.current?.clientHeight ?? 0;
      setTimelineViewportHeight((current) => Math.abs(current - height) >= 1 ? height : current);
    };
    const frame = window.requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
    };
  }, [desktopCalendarLayout, focusedDayIndex, showUpcoming, timelineScroll, wholeDay]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!desktopCalendarLayout) return;
    const handleKeyboard = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // Dialogs own their keyboard input, even when focus sits on a button.
      if (document.querySelector('dialog[open], [aria-modal="true"], .sheet-backdrop')) return;
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && (
        target.tagName === "INPUT"
        || target.tagName === "TEXTAREA"
        || target.tagName === "SELECT"
        || target.isContentEditable
      ));
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchInput.current?.focus();
        return;
      }
      if (typing) return;
      const key = event.key.toLowerCase();
      if (key === "t") document.querySelector<HTMLButtonElement>(".lifeos-outlook-today")?.click();
      // The shared navigation shell already owns N (including its modal guard).
      if (key === "[" || key === "]") {
        const navigation = document.querySelectorAll<HTMLButtonElement>(".lifeos-outlook-nav-button");
        navigation.item(key === "[" ? 0 : 1)?.click();
      }
    };
    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
  }, [desktopCalendarLayout, searchInput]);

  useEffect(() => {
    if (!standaloneApp()) return;
    if (!restoredAnchor.current) {
      restoredAnchor.current = true;
      const stored = loadStoredWeekAnchor();
      if (stored && !isSameLocalDay(stored, anchorDate)) {
        onChangeAnchor(stored);
        return;
      }
    }
    saveStoredWeekAnchor(anchorDate);
  }, [anchorDate, onChangeAnchor]);

  return { now, desktopCalendarLayout, timelineViewportHeight };
}
