import type { LifeOSSnapshot, WorkSessionStatus } from "@lifeos/core";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";

export type UpcomingFilter = "all" | "career" | "engineering";

export function sessionStatusLabel(status: WorkSessionStatus): string {
  if (status === "in_progress") return "In progress";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function hoursLabel(minutes: number): string {
  const hours = minutes / 60;
  return `${hours.toFixed(hours % 1 === 0 ? 0 : 1)}h`;
}

export function hourLabel(hour: number, preferences: LifeOSPreferences): string {
  const date = new Date(2000, 0, 1, hour, 0);
  if (preferences.timeFormat === "24-hour") {
    return new Intl.DateTimeFormat("en", { hour: "2-digit", hourCycle: "h23" }).format(date);
  }
  return new Intl.DateTimeFormat("en", { hour: "numeric", hour12: true }).format(date).replace(" ", "");
}

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function taskCalendarLabel(task: LifeOSSnapshot["tasks"][number], now: Date): string {
  if (!task.due) return "No date";
  const due = new Date(task.due);
  const dueDay = startOfLocalDay(due);
  const today = startOfLocalDay(now);
  if (dueDay < today) return "Overdue";
  if (dueDay === today) return "Due today";
  return due.toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" });
}

export function classTaskCalendarLabel(task: LifeOSSnapshot["tasks"][number], now: Date): string {
  return task.due ? taskCalendarLabel(task, now) : "";
}

export function taskClassTitle(task: LifeOSSnapshot["tasks"][number]): string | null {
  const match = task.notes?.match(/(?:^|\n)Class:\s*(.+?)(?:\n|$)/i);
  return match?.[1]?.trim() || null;
}

function courseCode(value: string): string | null {
  return value.trim().match(/^([A-Z]{2,6}\s+\d[A-Z0-9]{2,3})\b/i)?.[1]?.replace(/\s+/g, " ").toUpperCase() ?? null;
}

export function sameCourse(taskClass: string, eventTitle: string): boolean {
  if (taskClass.trim().toLowerCase() === eventTitle.trim().toLowerCase()) return true;
  const taskCode = courseCode(taskClass);
  const eventCode = courseCode(eventTitle);
  return Boolean(taskCode && eventCode && taskCode === eventCode);
}

export function matchesUpcomingFilter(event: UtdEventCandidate, filter: UpcomingFilter): boolean {
  if (filter === "all") return true;
  if (filter === "career") return event.sourceIds.includes("career-events");
  return event.sourceIds.some((id) => id === "ecs-events" || id === "research-events" || id === "innovation-events");
}

function comparableCalendarTitle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function upcomingAlreadyAdded(candidate: UtdEventCandidate, events: LifeOSSnapshot["events"]): boolean {
  const marker = `UTD event ID: ${candidate.externalId}`;
  const title = comparableCalendarTitle(candidate.title);
  const start = Date.parse(candidate.start);
  return events.some((event) => (
    event.notes?.includes(marker)
    || (comparableCalendarTitle(event.title) === title && Math.abs(Date.parse(event.start) - start) < 60_000)
  ));
}

export function weekTitle(days: Date[]): string {
  const first = days[0];
  const last = days[6];
  if (first.getFullYear() !== last.getFullYear()) {
    return `${first.toLocaleDateString("en", { month: "long", year: "numeric" })} – ${last.toLocaleDateString("en", { month: "long", year: "numeric" })}`;
  }
  if (first.getMonth() !== last.getMonth()) {
    return `${first.toLocaleDateString("en", { month: "long" })} – ${last.toLocaleDateString("en", { month: "long", year: "numeric" })}`;
  }
  return first.toLocaleDateString("en", { month: "long", year: "numeric" });
}

export function outlookWeekTitle(days: Date[]): string {
  const first = days[0];
  const last = days[6];
  if (first.getFullYear() !== last.getFullYear()) {
    return `${first.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })} – ${last.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}`;
  }
  if (first.getMonth() !== last.getMonth()) {
    return `${first.toLocaleDateString("en", { month: "short", day: "numeric" })} – ${last.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}`;
  }
  return `${first.toLocaleDateString("en", { month: "long" })} ${first.getDate()}–${last.getDate()}, ${last.getFullYear()}`;
}

export function weekRangeLabel(days: Date[]): string {
  return `${days[0].toLocaleDateString("en", { month: "short", day: "numeric" })}–${days[6].toLocaleDateString("en", { month: "short", day: "numeric" })}`;
}
