import type { Event } from "@lifeos/core";
import type { TimeFormat, WeekStartsOn } from "../preferences/preferences";

export interface EventOccurrence extends Omit<Event, "start" | "end"> {
  eventId: string;
  occurrenceId: string;
  start: Date;
  end: Date;
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function endOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

export function localDayTimestamp(date: Date): number {
  return startOfLocalDay(date).getTime();
}

export function startOfWeek(date: Date, weekStartsOn: WeekStartsOn = 1): Date {
  const offset = (date.getDay() - weekStartsOn + 7) % 7;
  const result = startOfLocalDay(date);
  result.setDate(result.getDate() - offset);
  return result;
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function getWeekDays(anchor: Date, weekStartsOn: WeekStartsOn = 1): Date[] {
  const weekStart = startOfWeek(anchor, weekStartsOn);
  return Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
}

export function toDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isSameLocalDay(first: Date, second: Date): boolean {
  return toDateInputValue(first) === toDateInputValue(second);
}

function localCalendarDayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / (24 * 60 * 60 * 1000);
}

export function expandEvents(events: Event[], rangeStart: Date, rangeEnd: Date): EventOccurrence[] {
  const occurrences: EventOccurrence[] = [];

  for (const event of events) {
    const originalStart = new Date(event.start);
    const originalEnd = new Date(event.end);
    const duration = originalEnd.getTime() - originalStart.getTime();

    if (!event.recurrence) {
      if (originalStart < rangeEnd && originalEnd > rangeStart) {
        occurrences.push({
          ...event,
          eventId: event.id,
          occurrenceId: event.id,
          start: originalStart,
          end: originalEnd,
        });
      }
      continue;
    }

    const recurrenceEnd = event.recurrence.until ? new Date(event.recurrence.until) : rangeEnd;
    const days = event.recurrence.daysOfWeek ?? [originalStart.getDay()];
    const anchorWeek = startOfWeek(originalStart);
    const searchStart = startOfLocalDay(new Date(rangeStart.getTime() - Math.max(0, duration)));

    for (
      let day = searchStart;
      day < rangeEnd;
      day = addDays(day, 1)
    ) {
      if (day < startOfLocalDay(originalStart) || !days.includes(day.getDay())) {
        continue;
      }

      const weeksFromAnchor = Math.floor(
        (localCalendarDayNumber(startOfWeek(day)) - localCalendarDayNumber(anchorWeek)) / 7,
      );
      if (weeksFromAnchor % event.recurrence.interval !== 0) continue;

      const occurrenceStart = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        originalStart.getHours(),
        originalStart.getMinutes(),
      );
      const occurrenceEnd = new Date(occurrenceStart.getTime() + duration);
      if (
        occurrenceStart < originalStart ||
        occurrenceStart > recurrenceEnd ||
        occurrenceStart >= rangeEnd ||
        occurrenceEnd <= rangeStart
      ) {
        continue;
      }
      occurrences.push({
        ...event,
        eventId: event.id,
        occurrenceId: `${event.id}:${toDateInputValue(day)}`,
        start: occurrenceStart,
        end: occurrenceEnd,
      });
    }
  }

  return occurrences.sort((first, second) => first.start.getTime() - second.start.getTime());
}

export function formatTime(date: Date, timeFormat: TimeFormat = "12-hour"): string {
  return new Intl.DateTimeFormat(
    "en",
    timeFormat === "24-hour"
      ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
      : { hour: "numeric", minute: "2-digit", hour12: true },
  ).format(date);
}

export function formatClockTime(value: string, timeFormat: TimeFormat = "12-hour"): string {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  return formatTime(new Date(2000, 0, 1, hours, minutes), timeFormat);
}

export function minutesScheduled(occurrences: EventOccurrence[]): number {
  return occurrences.reduce(
    (total, occurrence) => total + Math.max(0, occurrence.end.getTime() - occurrence.start.getTime()) / 60000,
    0,
  );
}
