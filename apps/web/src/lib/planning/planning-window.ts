import type { SchedulerWindow } from "@lifeos/scheduler";
import { startOfLocalDay } from "../dates/calendar";

/** The whole local day, which is 23 or 25 hours long when the clocks change. */
export function planningWindowForDate(date: Date): SchedulerWindow {
  const start = startOfLocalDay(date);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}
