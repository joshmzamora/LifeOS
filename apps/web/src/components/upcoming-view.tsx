"use client";

import type { Event as LifeOSEvent, WorkSession } from "@lifeos/core";
import { useEffect, useState } from "react";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { DEFAULT_PREFERENCES, loadPreferences } from "@/lib/preferences/preferences";
import { LIFEOS_CORE_NAVIGATE_EVENT } from "./navigation";
import { UpcomingCalendarView } from "./upcoming-calendar-view";

interface UpcomingViewProps {
  calendarEvents: LifeOSEvent[];
  workSessions: WorkSession[];
  onAddEvent(event: UtdEventCandidate): Promise<void>;
}

export function UpcomingView({ calendarEvents, workSessions, onAddEvent }: UpcomingViewProps) {
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [weekStartsOn, setWeekStartsOn] = useState<0 | 1>(DEFAULT_PREFERENCES.weekStartsOn);

  useEffect(() => {
    setWeekStartsOn(loadPreferences(window.localStorage).weekStartsOn);
  }, []);

  return (
    <UpcomingCalendarView
      anchorDate={anchorDate}
      weekStartsOn={weekStartsOn}
      calendarEvents={calendarEvents}
      workSessions={workSessions}
      onChangeAnchor={setAnchorDate}
      onShowMyCalendar={() => {
        window.dispatchEvent(new CustomEvent(LIFEOS_CORE_NAVIGATE_EVENT, { detail: "week" }));
      }}
      onAddEvent={onAddEvent}
    />
  );
}
