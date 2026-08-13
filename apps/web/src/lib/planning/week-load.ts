import type { LifeOSSnapshot } from "@lifeos/core";
import { endOfLocalDay, startOfLocalDay } from "@/lib/dates/calendar";

export interface DayLoad {
  date: string;
  fixedMinutes: number;
  plannedMinutes: number;
  dueTasks: number;
  load: "light" | "balanced" | "heavy" | "overloaded";
}

function overlapMinutes(start: Date, end: Date, dayStart: Date, dayEnd: Date): number {
  const left = Math.max(start.getTime(), dayStart.getTime());
  const right = Math.min(end.getTime(), dayEnd.getTime());
  return Math.max(0, Math.round((right - left) / 60_000));
}

function classify(totalMinutes: number, dueTasks: number): DayLoad["load"] {
  const adjusted = totalMinutes + dueTasks * 30;
  if (adjusted >= 720) return "overloaded";
  if (adjusted >= 540) return "heavy";
  if (adjusted >= 300) return "balanced";
  return "light";
}

export function summarizeWeekLoad(snapshot: LifeOSSnapshot, anchor: Date): DayLoad[] {
  const start = startOfLocalDay(anchor);
  start.setDate(start.getDate() - start.getDay());

  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    const dayStart = startOfLocalDay(day);
    const dayEnd = endOfLocalDay(day);
    const fixedMinutes = snapshot.events.reduce((sum, event) => {
      const eventStart = new Date(event.start);
      const eventEnd = new Date(event.end);
      return sum + overlapMinutes(eventStart, eventEnd, dayStart, dayEnd);
    }, 0);
    const plannedMinutes = snapshot.workSessions.reduce((sum, session) => {
      const sessionStart = new Date(session.plannedStart);
      const sessionEnd = new Date(session.plannedEnd);
      return sum + overlapMinutes(sessionStart, sessionEnd, dayStart, dayEnd);
    }, 0);
    const dueTasks = snapshot.tasks.filter((task) => {
      if (!task.due || task.completed) return false;
      const due = new Date(task.due);
      return due >= dayStart && due <= dayEnd;
    }).length;
    return {
      date: dayStart.toISOString(),
      fixedMinutes,
      plannedMinutes,
      dueTasks,
      load: classify(fixedMinutes + plannedMinutes, dueTasks),
    };
  });
}
