"use client";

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
      setWeekStartsOn(loadPreferences(window.localStorage).weekStartsOn);
      setReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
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
