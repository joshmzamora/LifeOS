"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import type { Event as LifeOSEvent } from "@lifeos/core";
import { useEffect, useState } from "react";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { DEFAULT_PREFERENCES, loadPreferences } from "@/lib/preferences/preferences";
import { LIFEOS_CORE_NAVIGATE_EVENT } from "./navigation";
import { UpcomingCalendarView } from "./upcoming-calendar-view";

interface UpcomingViewProps {
  calendarEvents: LifeOSEvent[];
  onAddEvent(event: UtdEventCandidate): Promise<void>;
}

export function UpcomingView({ calendarEvents, onAddEvent }: UpcomingViewProps) {
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [weekStartsOn, setWeekStartsOn] = useState<0 | 1>(DEFAULT_PREFERENCES.weekStartsOn);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setWeekStartsOn(loadPreferences(profileLocalStorage()).weekStartsOn);
      setReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable) return;
      const input = document.querySelector<HTMLInputElement>('[aria-label="Upcoming search and filters"] input');
      if (!input) return;
      event.preventDefault();
      input.focus();
      input.select();
    }

    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  if (!ready) return null;

  return (
    <UpcomingCalendarView
      anchorDate={anchorDate}
      weekStartsOn={weekStartsOn}
      calendarEvents={calendarEvents}
      onChangeAnchor={setAnchorDate}
      onShowMyCalendar={() => {
        window.dispatchEvent(new CustomEvent(LIFEOS_CORE_NAVIGATE_EVENT, { detail: "week" }));
      }}
      onAddEvent={onAddEvent}
    />
  );
}
