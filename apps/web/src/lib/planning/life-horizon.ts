import type { LifeOSSnapshot } from "@lifeos/core";
import { expandEvents } from "@/lib/dates/calendar";

export type PlanningHorizon = "now" | "today" | "week" | "semester";

export interface HorizonSummary {
  horizon: PlanningHorizon;
  label: string;
  description: string;
  openTasks: number;
  fixedCommitments: number;
  plannedSessions: number;
}

function within(start: Date, end: Date, value: string | undefined): boolean {
  if (!value) return false;
  const time = new Date(value).getTime();
  return Number.isFinite(time) && time >= start.getTime() && time <= end.getTime();
}

function overlaps(start: Date, end: Date, valueStart: string, valueEnd: string): boolean {
  const itemStart = new Date(valueStart).getTime();
  const itemEnd = new Date(valueEnd).getTime();
  return Number.isFinite(itemStart)
    && Number.isFinite(itemEnd)
    && itemStart < end.getTime()
    && itemEnd > start.getTime();
}

function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(23, 59, 59, 999);
  return next;
}

export function planningHorizonWindow(horizon: PlanningHorizon, now: Date): { start: Date; end: Date } {
  if (horizon === "now") {
    return { start: new Date(now), end: new Date(now.getTime() + 2 * 60 * 60 * 1000) };
  }
  if (horizon === "today") return { start: startOfDay(now), end: endOfDay(now) };
  if (horizon === "week") {
    const start = startOfDay(now);
    const day = start.getDay();
    start.setDate(start.getDate() - day);
    const end = endOfDay(start);
    end.setDate(end.getDate() + 6);
    return { start, end };
  }
  const start = startOfDay(now);
  const end = endOfDay(now);
  end.setMonth(end.getMonth() + 5);
  return { start, end };
}

export function summarizePlanningHorizon(
  snapshot: LifeOSSnapshot,
  horizon: PlanningHorizon,
  now = new Date(),
): HorizonSummary {
  const { start, end } = planningHorizonWindow(horizon, now);
  return {
    horizon,
    label: horizon === "now" ? "Now" : horizon === "today" ? "Today" : horizon === "week" ? "This week" : "Semester",
    description: horizon === "now"
      ? "What deserves attention in the next couple of hours."
      : horizon === "today"
        ? "Commitments, flexible work, meals and routines for this day."
        : horizon === "week"
          ? "Workload, deadlines and movable work across the week."
          : "Long-range academic and personal load that should influence the weeks ahead.",
    openTasks: snapshot.tasks.filter((task) => !task.completed && within(start, end, task.due)).length,
    fixedCommitments: expandEvents(snapshot.events, start, end).length,
    plannedSessions: snapshot.workSessions.filter((session) => overlaps(start, end, session.plannedStart, session.plannedEnd)).length,
  };
}
