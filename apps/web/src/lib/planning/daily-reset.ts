import type { LifeOSSnapshot } from "@lifeos/core";
import { expandEvents, startOfLocalDay, endOfLocalDay } from "@/lib/dates/calendar";

export interface MorningBrief {
  firstCommitment?: { title: string; start: string };
  eventCount: number;
  openTaskCount: number;
  plannedSessionMinutes: number;
  message: string;
}

export interface EveningReset {
  completedTasks: number;
  openTasks: number;
  completedSessions: number;
  slippedSessions: number;
  message: string;
}

export function createMorningBrief(snapshot: LifeOSSnapshot, date = new Date()): MorningBrief {
  const occurrences = expandEvents(snapshot.events, startOfLocalDay(date), endOfLocalDay(date))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const sessions = snapshot.workSessions.filter((session) => {
    const start = new Date(session.plannedStart);
    return start >= startOfLocalDay(date) && start <= endOfLocalDay(date);
  });
  const openTasks = snapshot.tasks.filter((task) => !task.completed);
  const plannedSessionMinutes = sessions.reduce((sum, session) => {
    const duration = new Date(session.plannedEnd).getTime() - new Date(session.plannedStart).getTime();
    return sum + Math.max(0, Math.round(duration / 60_000));
  }, 0);
  const first = occurrences[0];
  return {
    firstCommitment: first ? { title: first.title, start: first.start.toISOString() } : undefined,
    eventCount: occurrences.length,
    openTaskCount: openTasks.length,
    plannedSessionMinutes,
    message: first
      ? `${first.title} is first. You have ${occurrences.length} fixed commitment${occurrences.length === 1 ? "" : "s"} today.`
      : "No fixed commitments are on the calendar yet. Keep the day intentional, not artificially full.",
  };
}

export function createEveningReset(snapshot: LifeOSSnapshot, date = new Date()): EveningReset {
  const end = endOfLocalDay(date);
  const start = startOfLocalDay(date);
  const sessions = snapshot.workSessions.filter((session) => {
    const planned = new Date(session.plannedStart);
    return planned >= start && planned <= end;
  });
  const completedTasks = snapshot.tasks.filter((task) => {
    if (!task.completed || !task.completedAt) return false;
    const completedAt = new Date(task.completedAt);
    return completedAt >= start && completedAt <= end;
  }).length;
  const openTasks = snapshot.tasks.filter((task) => !task.completed).length;
  const completedSessions = sessions.filter((session) => session.status === "completed").length;
  const slippedSessions = sessions.filter((session) => session.status === "planned" && new Date(session.plannedEnd) < date).length;
  return {
    completedTasks,
    openTasks,
    completedSessions,
    slippedSessions,
    message: slippedSessions > 0
      ? `${slippedSessions} planned session${slippedSessions === 1 ? "" : "s"} slipped. Rebuild tomorrow around what still matters.`
      : "The day is reconciled. Carry forward only work that still deserves time tomorrow.",
  };
}
