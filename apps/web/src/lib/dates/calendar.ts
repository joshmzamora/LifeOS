import type { Event } from "@lifeos/core";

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

export function startOfWeek(date: Date): Date {
  const day = date.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const result = startOfLocalDay(date);
  result.setDate(result.getDate() + mondayOffset);
  return result;
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function getWeekDays(anchor: Date): Date[] {
  const monday = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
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

export function expandEvents(events: Event[], rangeStart: Date, rangeEnd: Date): EventOccurrence[] {
  const occurrences: EventOccurrence[] = [];

  for (const event of events) {
    const originalStart = new Date(event.start);
    const originalEnd = new Date(event.end);
    const duration = originalEnd.getTime() - originalStart.getTime();

    if (!event.recurrence) {
      if (originalStart <= rangeEnd && originalEnd >= rangeStart) {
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

    for (
      let day = startOfLocalDay(rangeStart);
      day <= rangeEnd;
      day = addDays(day, 1)
    ) {
      if (day < startOfLocalDay(originalStart) || day > recurrenceEnd || !days.includes(day.getDay())) {
        continue;
      }

      const weeksFromAnchor = Math.floor(
        (startOfWeek(day).getTime() - anchorWeek.getTime()) / (7 * 24 * 60 * 60 * 1000),
      );
      if (weeksFromAnchor % event.recurrence.interval !== 0) continue;

      const occurrenceStart = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        originalStart.getHours(),
        originalStart.getMinutes(),
      );
      occurrences.push({
        ...event,
        eventId: event.id,
        occurrenceId: `${event.id}:${toDateInputValue(day)}`,
        start: occurrenceStart,
        end: new Date(occurrenceStart.getTime() + duration),
      });
    }
  }

  return occurrences.sort((first, second) => first.start.getTime() - second.start.getTime());
}

export function formatTime(date: Date): string {
  return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(date);
}

export function minutesScheduled(occurrences: EventOccurrence[]): number {
  return occurrences.reduce(
    (total, occurrence) => total + Math.max(0, occurrence.end.getTime() - occurrence.start.getTime()) / 60000,
    0,
  );
}
