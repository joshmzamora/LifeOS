"use client";

import type { Event as LifeOSEvent, Task, WorkSession } from "@lifeos/core";
import { useEffect } from "react";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { UpcomingCalendarView } from "./upcoming-calendar-view";

interface UpcomingViewProps {
  anchorDate: Date;
  weekStartsOn: 0 | 1;
  onChangeAnchor(date: Date): void;
  calendarEvents: LifeOSEvent[];
  workSessions: WorkSession[];
  tasks: Task[];
  onAddEvent?(event: UtdEventCandidate): Promise<void>;
  discoveryOnly?: boolean;
}

export function UpcomingView({ anchorDate, weekStartsOn, onChangeAnchor, calendarEvents, workSessions, tasks, onAddEvent, discoveryOnly = false }: UpcomingViewProps) {
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable) return;
      if (document.querySelector('dialog[open], [aria-modal="true"], .sheet-backdrop')) return;
      const input = document.querySelector<HTMLInputElement>('[aria-label="Upcoming search and filters"] input');
      // A retained Upcoming screen may be hidden when the Calendar shortcut fires.
      if (!input || !input.getClientRects().length) return;
      event.preventDefault();
      input.focus();
      input.select();
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  return (
    <UpcomingCalendarView
      anchorDate={anchorDate}
      weekStartsOn={weekStartsOn}
      onChangeAnchor={onChangeAnchor}
      calendarEvents={calendarEvents}
      workSessions={workSessions}
      tasks={tasks}
      discoveryOnly={discoveryOnly}
      onAddEvent={onAddEvent}
    />
  );
}
